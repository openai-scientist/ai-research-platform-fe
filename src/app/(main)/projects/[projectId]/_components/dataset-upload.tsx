"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { cn } from "cn";
import { FileUp, Plug, Upload } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { useAllDataConnections } from "@/hooks/use-data-connections";
import { useDatasetFileTypes } from "@/hooks/use-dataset-file-types";
import { usePackageFeatureAvailable } from "@/hooks/use-dataset-packages";
import { adminKeys, projectKeys } from "@/lib/api/query-keys";
import { requestContentName } from "@/lib/api/services/content-name-suggestion";
import {
  ABORTED_COLLECTION_UPLOAD_WARNING_DESCRIPTION,
  ABORTED_COLLECTION_UPLOAD_WARNING_TITLE,
  AMBIGUOUS_UPLOAD_WARNING_DESCRIPTION,
  AMBIGUOUS_UPLOAD_WARNING_TITLE,
  formatPackageError,
  isAmbiguousUploadResponseError,
  isPackageRouteUnavailable,
  MAX_PACKAGE_RESOURCES,
  PACKAGE_ERROR_MESSAGES,
} from "@/lib/api/services/dataset-package-schemas";
import { connectionProvider } from "@/lib/api/services/fetch-data-connections";
import { type CollectionProgress, type DatasetUploadOutcome, fetchDatasets } from "@/lib/api/services/fetch-datasets";
import { type CollectionInspection, inspectDatasetCollection } from "@/lib/api/services/inspect-dataset-collection";
import { datasetFileAccept, datasetFileRejection, describeDatasetFileTypes } from "@/lib/dataset-file";
import { projectRefOf } from "@/lib/projects/project-ref";
import { projectUrl } from "@/lib/projects/project-url";

import { ConnectionLogo } from "./data-connections/connection-display";
import { DatasetCollectionDialog } from "./dataset-collection-dialog";
import { isZipFile, packageNameFor } from "./dataset-package-inspect";
import { FileUploadQueue, type FileUploadQueueItem } from "./file-upload-queue";
import { useWindowFileDrop } from "./use-window-file-drop";

type QueuedUpload = {
  id: string;
  file: File;
  progress: number | null;
  status: "queued" | "uploading" | "processing" | "done" | "failed" | "cancelled";
  datasetId?: string;
  datasetName?: string;
  errorMessage?: string;
};

type CollectionUploadPhase = "idle" | "uploading" | "processing";

/** The dataset name a file gets: its name without the extension, kept within the 2 to 160 characters allowed. */
export function datasetNameFor(fileName: string) {
  const base = fileName.replace(/\.(csv|xlsx|sav|zsav|dta|parquet)$/i, "").trim();
  return (base.length >= 2 ? base : `Dataset ${base}`.trim()).slice(0, 160);
}

/** Drop or pick CSV files: each becomes a dataset named after its file, uploaded one at a time. */
export function DatasetUpload({
  projectId,
  compact,
  dragDisabled = false,
  onImport,
}: {
  projectId: string;
  compact: boolean;
  /** Pauses window-level drag-and-drop while a dialog is open. */
  dragDisabled?: boolean;
  /** Opens the choice of a saved data connection to import from. */
  onImport: () => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const fileTypes = useDatasetFileTypes(projectId);
  const packageAvailable = usePackageFeatureAvailable();
  const baseAccept = datasetFileAccept(fileTypes.types);
  const accept = packageAvailable ? `${baseAccept},.zip,application/zip` : baseAccept;
  const [pendingPackageFiles, setPendingPackageFiles] = useState<File[]>([]);
  const [collectionName, setCollectionName] = useState("");
  const [collectionNameEdited, setCollectionNameEdited] = useState(false);
  const [collectionPhase, setCollectionPhase] = useState<CollectionUploadPhase>("idle");
  const [fileProgress, setFileProgress] = useState<CollectionProgress | null>(null);
  const [collectionProgress, setCollectionProgress] = useState<number | null>(null);
  const collectionAbortRef = useRef<AbortController | null>(null);
  const [stage, setStage] = useState<"choose" | "review">("choose");
  const [importMode, setImportMode] = useState<"collection" | "separate">("collection");
  const [inspection, setInspection] = useState<CollectionInspection | null>(null);
  const [inspectionUnavailable, setInspectionUnavailable] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [inspectProgress, setInspectProgress] = useState<number | null>(null);
  const inspectAbortRef = useRef<AbortController | null>(null);
  const collectionBusy = collectionPhase !== "idle" || inspecting;
  const canDrop =
    fileTypes.ready &&
    fileTypes.types.length > 0 &&
    !dragDisabled &&
    pendingPackageFiles.length === 0 &&
    !collectionBusy;
  const connections = useAllDataConnections(projectId).data ?? [];
  const input = useRef<HTMLInputElement>(null);
  const [uploads, setUploads] = useState<QueuedUpload[]>([]);
  const running = useRef(false);
  const activeUploadRef = useRef<{ id: string; controller: AbortController } | null>(null);
  const section = useRef<HTMLElement>(null);
  // Links to #upload-dataset (from the project overview) bring this into view and flash it.
  const [highlight, setHighlight] = useState(false);
  useEffect(() => {
    if (window.location.hash !== "#upload-dataset") return;
    section.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    setHighlight(true);
    const timer = setTimeout(() => setHighlight(false), 1600);
    return () => clearTimeout(timer);
  }, []);
  /** The names of the datasets added since the last toast, by what the upload did. */
  const finished = useRef<Record<DatasetUploadOutcome, string[]>>({
    created_dataset: [],
    created_version: [],
    created_copy: [],
  });

  const patch = useCallback(
    (id: string, change: Partial<QueuedUpload>) =>
      setUploads((list) => list.map((item) => (item.id === id ? { ...item, ...change } : item))),
    [],
  );

  // Upload once per queue entry; the server applies the version/copy policy atomically.
  useEffect(() => {
    if (running.current) return;
    const next = uploads.find((item) => item.status === "queued");
    if (!next) {
      if (!uploads.some((item) => item.status === "uploading")) {
        const names = finished.current;
        const announce = (done: readonly string[], one: string, many: string) => {
          if (done.length === 1) toast.success(one, { description: done[0] });
          else if (done.length) toast.success(`${done.length} ${many}`);
        };
        announce(names.created_dataset, "Dataset uploaded", "datasets uploaded.");
        announce(names.created_version, "New version added", "new versions added.");
        announce(names.created_copy, "Separate dataset created", "separate datasets created.");
        finished.current = { created_dataset: [], created_version: [], created_copy: [] };
      }
      return;
    }
    running.current = true;
    const controller = new AbortController();
    activeUploadRef.current = { id: next.id, controller };
    patch(next.id, { status: "uploading", progress: null, errorMessage: undefined });
    void (async () => {
      const base = datasetNameFor(next.file.name);
      try {
        const { data: dataset, meta } = await fetchDatasets.create(
          projectId,
          { name: base, file: next.file },
          (progress) => {
            if (controller.signal.aborted) return;
            patch(
              next.id,
              progress >= 100 ? { status: "processing", progress: 100 } : { status: "uploading", progress },
            );
          },
          controller.signal,
        );
        patch(next.id, { status: "done", progress: 100, datasetId: dataset.id, datasetName: dataset.name });
        if (!dataset.latest_version?.name_suggestion)
          void requestContentName(projectId, "dataset", meta.upload.version_id, dataset.id).then((ok) => {
            if (ok) void queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) });
          });
        finished.current[meta.upload.outcome].push(dataset.name);
        await Promise.all(
          [projectKeys.detail(projectId), projectKeys.lists(), adminKeys.all].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        );
        // Finished rows make room once the table shows the new dataset.
        setTimeout(() => setUploads((list) => list.filter((item) => item.id !== next.id)), 2500);
      } catch (error) {
        if (controller.signal.aborted || axios.isCancel(error)) {
          patch(next.id, { status: "cancelled", progress: null });
        } else {
          const message = error instanceof Error ? error.message : "Unable to upload the dataset. Please try again.";
          patch(next.id, { status: "failed", errorMessage: message });
          toast.error(message, { description: next.file.name });
        }
      } finally {
        if (activeUploadRef.current?.id === next.id) {
          activeUploadRef.current = null;
        }
        running.current = false;
        setUploads((list) => [...list]);
      }
    })();
  }, [uploads, projectId, queryClient, patch]);

  const cancelSingleUpload = useCallback((id: string) => {
    if (activeUploadRef.current?.id === id) {
      activeUploadRef.current.controller.abort();
      return;
    }
    setUploads((list) => list.filter((item) => item.id !== id));
  }, []);

  const queueSingleFiles = useCallback(
    (files: readonly File[]) => {
      const accepted: QueuedUpload[] = [];
      for (const file of files) {
        const reason = datasetFileRejection(file, fileTypes.types);
        if (reason) toast.error(reason, { description: file.name });
        else accepted.push({ id: crypto.randomUUID(), file, progress: null, status: "queued" });
      }
      if (accepted.length) setUploads((list) => [...list, ...accepted]);
    },
    [fileTypes.types],
  );

  const add = useCallback(
    (files: FileList | null) => {
      if (!fileTypes.ready || !files?.length || collectionBusy) return;
      const list = Array.from(files);
      const isSingleZip = list.length === 1 && isZipFile(list[0]);
      // Single non-zip file stays fast: upload immediately as a single dataset.
      if (packageAvailable && (list.length > 1 || isSingleZip)) {
        if (list.length > MAX_PACKAGE_RESOURCES) {
          toast.error(PACKAGE_ERROR_MESSAGES.PACKAGE_TOO_MANY_RESOURCES);
          return;
        }
        setPendingPackageFiles(list);
        setCollectionName(packageNameFor(list));
        setCollectionNameEdited(false);
        setStage("choose");
        setImportMode("collection");
        setInspection(null);
        setInspectionUnavailable(false);
        return;
      }
      queueSingleFiles(list);
    },
    [collectionBusy, fileTypes.ready, packageAvailable, queueSingleFiles],
  );

  const continueImport = useCallback(async () => {
    if (collectionBusy || pendingPackageFiles.length === 0) return;
    if (importMode === "separate") {
      const files = pendingPackageFiles;
      setPendingPackageFiles([]);
      setCollectionName("");
      queueSingleFiles(files);
      return;
    }
    const controller = new AbortController();
    inspectAbortRef.current = controller;
    setInspecting(true);
    setInspectProgress(null);
    setInspection(null);
    setInspectionUnavailable(false);
    try {
      const result = await inspectDatasetCollection(
        projectId,
        pendingPackageFiles,
        setInspectProgress,
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setInspection(result);
        setStage("review");
      }
    } catch (error) {
      if (!controller.signal.aborted && !axios.isCancel(error)) {
        if (isPackageRouteUnavailable(error)) {
          setInspectionUnavailable(true);
          setStage("review");
        } else {
          toast.error(formatPackageError(error, "Could not inspect the selected files. Please try again."));
        }
      }
    } finally {
      if (inspectAbortRef.current === controller) inspectAbortRef.current = null;
      setInspecting(false);
      setInspectProgress(null);
    }
  }, [collectionBusy, importMode, pendingPackageFiles, projectId, queueSingleFiles]);

  const uploadCollectionAsDataset = useCallback(async () => {
    if (collectionBusy || pendingPackageFiles.length === 0) return;
    const trimmedName = collectionName.trim();
    if (trimmedName.length < 2) {
      toast.error("Dataset name must be at least 2 characters.");
      return;
    }

    const controller = new AbortController();
    collectionAbortRef.current = controller;
    setCollectionPhase("uploading");
    setCollectionProgress(null);
    setFileProgress(null);

    try {
      const created = await fetchDatasets.createPackage(
        projectId,
        { name: trimmedName, name_edited: collectionNameEdited, files: pendingPackageFiles },
        (progress) => {
          if (controller.signal.aborted) return;
          if (progress >= 100) {
            setCollectionPhase("processing");
            setCollectionProgress(100);
          } else {
            setCollectionProgress(progress);
          }
        },
        controller.signal,
        setFileProgress,
      );
      if (controller.signal.aborted) return;

      const targetDatasetId = created.data.id || created.meta.upload.dataset_id;
      if (!created.data.latest_version?.name_suggestion)
        void requestContentName(projectId, "dataset", created.meta.upload.version_id, targetDatasetId).then((ok) => {
          if (ok) void queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) });
        });
      await Promise.all(
        [
          projectKeys.detail(projectId),
          projectKeys.lists(),
          projectKeys.dataset(projectId, targetDatasetId),
          adminKeys.all,
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );

      const outcome = created.meta.upload.outcome;
      const fileCountLabel =
        pendingPackageFiles.length === 1 && isZipFile(pendingPackageFiles[0])
          ? pendingPackageFiles[0].name
          : `${pendingPackageFiles.length} files`;
      let outcomeTitle = "Dataset collection uploaded";
      if (outcome === "created_version") outcomeTitle = "New collection version added";
      else if (outcome === "created_copy") outcomeTitle = "Dataset collection uploaded as copy";
      toast.success(outcomeTitle, {
        description: `${created.data.name} · ${fileCountLabel}`,
      });
      setPendingPackageFiles([]);
      setCollectionName("");
      setStage("choose");
      setInspection(null);
      router.push(projectUrl(projectRefOf(projectId), `/datasets/${targetDatasetId}`));
    } catch (error) {
      if (controller.signal.aborted || axios.isCancel(error)) {
        // Browser abort cannot guarantee server rollback; refresh project datasets before any manual retry.
        void Promise.all(
          [projectKeys.detail(projectId), projectKeys.lists(), adminKeys.all].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        );
        toast.warning(ABORTED_COLLECTION_UPLOAD_WARNING_TITLE, {
          description: ABORTED_COLLECTION_UPLOAD_WARNING_DESCRIPTION,
        });
      } else if (isAmbiguousUploadResponseError(error)) {
        // Server may have committed before the connection dropped; refresh list before any manual retry.
        void Promise.all(
          [projectKeys.detail(projectId), projectKeys.lists(), adminKeys.all].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        );
        toast.warning(AMBIGUOUS_UPLOAD_WARNING_TITLE, {
          description: AMBIGUOUS_UPLOAD_WARNING_DESCRIPTION,
        });
      } else if (isPackageRouteUnavailable(error)) {
        toast.info(formatPackageError(error));
      } else {
        toast.error(formatPackageError(error, "Could not upload the file collection. Please try again."));
      }
    } finally {
      if (collectionAbortRef.current === controller) {
        collectionAbortRef.current = null;
      }
      setCollectionPhase("idle");
      setCollectionProgress(null);
    }
  }, [collectionBusy, collectionName, collectionNameEdited, pendingPackageFiles, projectId, queryClient, router]);

  useEffect(() => {
    if (!packageAvailable && pendingPackageFiles.length > 0) {
      setPendingPackageFiles([]);
      setCollectionName("");
    }
  }, [packageAvailable, pendingPackageFiles.length]);

  const dragging = useWindowFileDrop({ enabled: canDrop, onDropFiles: add });

  const shownConnections = connections.filter((connection) => connection.kind !== "google").slice(0, 3);
  const acceptedTypesLabel = describeDatasetFileTypes(fileTypes.types);
  const canUploadPendingSeparately = pendingPackageFiles.every((file) => !isZipFile(file));
  const pendingTotalBytes = useMemo(
    () => pendingPackageFiles.reduce((sum, file) => sum + file.size, 0),
    [pendingPackageFiles],
  );
  const pendingQueueItems = useMemo<FileUploadQueueItem[]>(() => {
    let status: FileUploadQueueItem["status"] = "uploading";
    let detail: string | null = null;
    if (collectionPhase === "idle") {
      status = "ready";
    } else if (collectionPhase === "processing") {
      status = "processing";
      detail = "Processing collection…";
    } else {
      detail = "Uploading with collection…";
    }
    return pendingPackageFiles.map((file, idx) => ({
      id: `${file.name}:${file.size}:${file.lastModified}:${idx}`,
      name: file.name,
      size: file.size,
      status:
        fileProgress?.files[idx]?.status === "committed"
          ? "done"
          : fileProgress?.files[idx]?.status === "failed" || fileProgress?.files[idx]?.status === "rolled_back"
            ? "failed"
            : status,
      progress: null,
      detail: fileProgress?.files[idx]?.status.replaceAll("_", " ") ?? detail,
      cancellable: false,
      kind: isZipFile(file) ? "archive" : "table",
    }));
  }, [collectionPhase, fileProgress, pendingPackageFiles]);
  const singleUploadQueueItems = useMemo<FileUploadQueueItem[]>(
    () =>
      uploads.map((item) => {
        let detail: string | undefined;
        if (item.status === "done") detail = `Added as ${item.datasetName}`;
        else if (item.status === "failed") detail = item.errorMessage ?? "Upload failed";
        else if (item.status === "processing") detail = "Checking file…";
        return {
          id: item.id,
          name: item.file.name,
          size: item.file.size,
          status: item.status,
          progress: item.progress,
          detail,
          cancellable: item.status === "queued" || item.status === "uploading",
          kind: "table",
        };
      }),
    [uploads],
  );

  return (
    <>
      <section
        ref={section}
        id="upload-dataset"
        aria-label="Upload datasets"
        className={cn(
          "scroll-mt-6 overflow-hidden rounded-xl border bg-card transition-shadow duration-500",
          highlight && "ring-3 ring-sky-500/40",
        )}
      >
        <input
          ref={input}
          type="file"
          accept={accept}
          disabled={!fileTypes.ready || !fileTypes.types.length}
          multiple
          className="hidden"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            add(event.target.files);
            event.target.value = "";
          }}
        />
        <div className="p-3">
          <button
            type="button"
            disabled={!fileTypes.ready || !fileTypes.types.length}
            onClick={() => input.current?.click()}
            className={cn(
              "flex w-full cursor-pointer items-center rounded-lg border-2 border-dashed text-center outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
              compact ? "flex-row justify-center gap-3 px-4 py-4" : "flex-col justify-center gap-3 px-6 py-12",
              dragging ? "border-sky-500 bg-sky-500/5" : "border-border hover:border-foreground/25 hover:bg-muted/40",
            )}
          >
            <span
              className={cn(
                "grid shrink-0 place-items-center rounded-full transition-colors",
                compact ? "size-9" : "size-12",
                dragging ? "bg-sky-500/15 text-sky-600 dark:text-sky-400" : "bg-muted text-muted-foreground",
              )}
            >
              <FileUp className={compact ? "size-4" : "size-5"} aria-hidden="true" />
            </span>
            <span className={cn("flex flex-col gap-0.5", compact && "items-start text-left")}>
              <span className="font-medium text-sm">
                {dragging ? (
                  "Drop to upload"
                ) : (
                  <>
                    <span className="sm:hidden">Tap to choose dataset files</span>
                    <span className="hidden sm:inline">Drag dataset files here, or click to browse</span>
                  </>
                )}
              </span>
              <span className="text-muted-foreground text-xs">
                {acceptedTypesLabel} files · up to 50 MiB each
                {packageAvailable
                  ? " · several files or a .zip become one multi-table dataset (up to 256 MiB together)"
                  : " · existing names follow the project's version/copy policy"}
              </span>
            </span>
          </button>
        </div>
        {packageAvailable && pendingPackageFiles.length > 0 && (
          <DatasetCollectionDialog
            stage={stage}
            mode={importMode}
            setMode={setImportMode}
            separateAvailable={canUploadPendingSeparately}
            files={pendingQueueItems}
            totalBytes={pendingTotalBytes}
            accept={accept}
            onAdd={(selected) => {
              const additions = Array.from(selected);
              if (pendingPackageFiles.length + additions.length > MAX_PACKAGE_RESOURCES) {
                toast.error(PACKAGE_ERROR_MESSAGES.PACKAGE_TOO_MANY_RESOURCES);
                return;
              }
              if ([...pendingPackageFiles, ...additions].some(isZipFile)) {
                toast.error("A ZIP archive must be imported on its own.");
                return;
              }
              const accepted = additions.filter((file) => {
                const reason = datasetFileRejection(file, fileTypes.types);
                if (reason) toast.error(reason, { description: file.name });
                return !reason;
              });
              setPendingPackageFiles((current) => [...current, ...accepted]);
              setInspection(null);
            }}
            onRemove={(id) => {
              const index = pendingQueueItems.findIndex((item) => item.id === id);
              if (index < 0) return;
              setPendingPackageFiles((current) => current.filter((_, itemIndex) => itemIndex !== index));
              setInspection(null);
            }}
            name={collectionName}
            setName={(name) => {
              setCollectionName(name);
              setCollectionNameEdited(true);
            }}
            inspection={inspection}
            inspectionUnavailable={inspectionUnavailable}
            inspecting={inspecting}
            inspectProgress={inspectProgress}
            collectionPhase={collectionPhase}
            collectionProgress={collectionProgress}
            onContinue={() => void continueImport()}
            onCreate={() => void uploadCollectionAsDataset()}
            onBack={() => {
              setStage("choose");
              setInspection(null);
              setInspectionUnavailable(false);
            }}
            onClose={() => {
              setPendingPackageFiles([]);
              setCollectionName("");
              setStage("choose");
              setInspection(null);
            }}
            onCancelTransfer={() =>
              inspecting ? inspectAbortRef.current?.abort() : collectionAbortRef.current?.abort()
            }
          />
        )}
        {singleUploadQueueItems.length > 0 && (
          <FileUploadQueue
            title="Files"
            items={singleUploadQueueItems}
            onCancel={cancelSingleUpload}
            onRetry={(id) => patch(id, { status: "queued", progress: null, errorMessage: undefined })}
            onRemove={(id) => setUploads((list) => list.filter((upload) => upload.id !== id))}
            className="border-t bg-card"
          />
        )}
        <div className="flex flex-wrap items-center gap-2 border-t bg-muted/30 px-4 py-3">
          <Button
            variant="outline"
            disabled={!fileTypes.ready || !fileTypes.types.length}
            onClick={() => input.current?.click()}
          >
            <Upload data-icon="inline-start" />
            Upload files
          </Button>
          <Button variant="outline" onClick={onImport}>
            {shownConnections.length > 0 ? (
              <span className="-ml-1 flex shrink-0 -space-x-1.5" aria-hidden="true">
                {shownConnections.map((connection) => (
                  <span
                    key={connection.id}
                    className="grid size-5 place-items-center rounded-full bg-background ring-2 ring-background [&_img]:size-3.5 [&_svg]:size-3.5"
                  >
                    <ConnectionLogo kind={connectionProvider(connection)} />
                  </span>
                ))}
              </span>
            ) : (
              <Plug data-icon="inline-start" />
            )}
            Import from a connection
          </Button>
        </div>
      </section>
      {dragging && (
        <Empty
          className="pointer-events-none absolute inset-0 z-20 border-2 border-primary bg-background/95"
          role="status"
        >
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Upload />
            </EmptyMedia>
            <EmptyTitle>Drop files to upload</EmptyTitle>
            <EmptyDescription>
              {acceptedTypesLabel} files · Up to 50 MiB for a single file.
              {packageAvailable && " Several files or a .zip are kept together in one dataset, up to 256 MiB in all."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </>
  );
}
