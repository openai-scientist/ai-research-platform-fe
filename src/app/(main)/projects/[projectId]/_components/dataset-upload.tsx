"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { cn } from "cn";
import { FileUp, Layers, Package, Plug, SlidersHorizontal, Upload, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { useAllDataConnections } from "@/hooks/use-data-connections";
import { useDatasetFileTypes } from "@/hooks/use-dataset-file-types";
import { usePackageFeatureAvailable } from "@/hooks/use-dataset-packages";
import { adminKeys, projectKeys } from "@/lib/api/query-keys";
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
import { datasetFileAccept, datasetFileRejection, describeDatasetFileTypes } from "@/lib/dataset-file";

import { ConnectionLogo } from "./data-connections/connection-display";
import { formatSize } from "./dataset-format";
import { DatasetPackageBuilderDialog } from "./dataset-package-builder";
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
  const [collectionPhase, setCollectionPhase] = useState<CollectionUploadPhase>("idle");
  const [fileProgress, setFileProgress] = useState<CollectionProgress | null>(null);
  const [collectionProgress, setCollectionProgress] = useState<number | null>(null);
  const collectionAbortRef = useRef<AbortController | null>(null);
  const [builderFiles, setBuilderFiles] = useState<File[]>([]);
  const [builderOpen, setBuilderOpen] = useState(false);
  const collectionBusy = collectionPhase !== "idle";
  const canDrop =
    fileTypes.ready &&
    fileTypes.types.length > 0 &&
    !dragDisabled &&
    !builderOpen &&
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
  const finished = useRef<Record<DatasetUploadOutcome, number>>({
    created_dataset: 0,
    created_version: 0,
    created_copy: 0,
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
        const counts = finished.current;
        if (counts.created_dataset)
          toast.success(`${counts.created_dataset} dataset${counts.created_dataset === 1 ? "" : "s"} uploaded.`);
        if (counts.created_version)
          toast.success(`${counts.created_version} new version${counts.created_version === 1 ? "" : "s"} added.`);
        if (counts.created_copy)
          toast.success(`${counts.created_copy} separate dataset${counts.created_copy === 1 ? "" : "s"} created.`);
        finished.current = { created_dataset: 0, created_version: 0, created_copy: 0 };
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
        finished.current[meta.upload.outcome] += 1;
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
        return;
      }
      queueSingleFiles(list);
    },
    [collectionBusy, fileTypes.ready, packageAvailable, queueSingleFiles],
  );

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
        { name: trimmedName, files: pendingPackageFiles },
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
      router.push(`/projects/${projectId}/datasets/${targetDatasetId}`);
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
  }, [collectionBusy, collectionName, pendingPackageFiles, projectId, queryClient, router]);

  useEffect(() => {
    if (!packageAvailable && pendingPackageFiles.length > 0) {
      setPendingPackageFiles([]);
      setCollectionName("");
    }
  }, [packageAvailable, pendingPackageFiles.length]);

  const dragging = useWindowFileDrop({ enabled: canDrop, onDropFiles: add });

  const shownConnections = connections.filter((connection) => connection.kind !== "google").slice(0, 3);
  const acceptedTypesLabel = describeDatasetFileTypes(fileTypes.types);
  const isPendingSingleZip = pendingPackageFiles.length === 1 && isZipFile(pendingPackageFiles[0]);
  const canUploadPendingSeparately =
    pendingPackageFiles.length > 1 && pendingPackageFiles.some((file) => !isZipFile(file));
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
                {acceptedTypesLabel} files · up to 50 MiB
                {packageAvailable
                  ? " · drop several files to upload as one multi-table dataset"
                  : " · existing names follow the project's version/copy policy"}
              </span>
            </span>
          </button>
        </div>
        {packageAvailable && pendingPackageFiles.length > 0 && (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open && !collectionBusy) {
                setPendingPackageFiles([]);
                setCollectionName("");
              }
            }}
          >
            <DialogContent
              showCloseButton={false}
              className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl"
            >
              <DialogHeader className="border-b px-4 py-4 pr-12">
                <DialogTitle>Upload dataset collection</DialogTitle>
                <DialogDescription>Review the selected files and choose how to import them.</DialogDescription>
              </DialogHeader>
              <div className="flex min-h-0 flex-col overflow-y-auto">
                <div className="flex flex-col gap-3 px-4 py-3">
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div className="flex items-center gap-2">
                      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-sky-500/12 text-sky-700 dark:text-sky-300">
                        {isPendingSingleZip ? (
                          <Package className="size-3.5" aria-hidden="true" />
                        ) : (
                          <Layers className="size-3.5" aria-hidden="true" />
                        )}
                      </span>
                      <div className="flex min-w-0 flex-col">
                        <span className="font-medium text-sm leading-tight">
                          {isPendingSingleZip
                            ? `${pendingPackageFiles[0].name} ready to import`
                            : `Upload ${pendingPackageFiles.length} files as one dataset`}
                        </span>
                        <span className="text-muted-foreground text-xs tabular-nums">
                          {isPendingSingleZip
                            ? `${formatSize(pendingTotalBytes)} · upload directly as 1 dataset, or inspect archive tables first`
                            : `${formatSize(pendingTotalBytes)} total · inspect each table right away; configure relationships later if needed`}
                        </span>
                      </div>
                    </div>
                    <div className="flex max-w-md items-center gap-2 pt-0.5">
                      <Input
                        value={collectionName}
                        disabled={collectionBusy}
                        onChange={(event) => setCollectionName(event.target.value)}
                        placeholder="Dataset collection name"
                        aria-label="Dataset collection name"
                        maxLength={160}
                        className="h-8 bg-background text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={collectionBusy || collectionName.trim().length < 2}
                      onClick={() => void uploadCollectionAsDataset()}
                      className="whitespace-nowrap"
                    >
                      {collectionBusy ? <Spinner data-icon="inline-start" /> : <Upload data-icon="inline-start" />}
                      {collectionBusy ? "Uploading…" : "Upload as 1 dataset"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={collectionBusy}
                      onClick={() => {
                        setBuilderFiles(pendingPackageFiles);
                        setPendingPackageFiles([]);
                        setCollectionName("");
                        setBuilderOpen(true);
                      }}
                      className="whitespace-nowrap"
                    >
                      {isPendingSingleZip ? (
                        <Package data-icon="inline-start" />
                      ) : (
                        <SlidersHorizontal data-icon="inline-start" />
                      )}
                      {isPendingSingleZip ? "Inspect & import archive" : "Configure relationships"}
                    </Button>
                    {canUploadPendingSeparately && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={collectionBusy}
                        onClick={() => {
                          const separate = pendingPackageFiles;
                          setPendingPackageFiles([]);
                          setCollectionName("");
                          queueSingleFiles(separate);
                        }}
                        className="whitespace-nowrap"
                      >
                        Upload separately
                      </Button>
                    )}
                    {collectionBusy && collectionPhase !== "processing" ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => collectionAbortRef.current?.abort()}
                        className="whitespace-nowrap text-muted-foreground hover:text-foreground"
                      >
                        Cancel upload
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={collectionBusy}
                        aria-label="Dismiss selected files"
                        className="absolute top-2 right-2"
                        onClick={() => {
                          setPendingPackageFiles([]);
                          setCollectionName("");
                        }}
                      >
                        <X />
                      </Button>
                    )}
                  </div>
                </div>

                {collectionBusy && (
                  <div className="flex flex-col gap-1.5 border-border/70 border-t bg-background/60 px-4 py-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                        <Spinner className="size-3 text-primary" aria-hidden="true" />
                        {collectionPhase === "uploading" && "Uploading files…"}
                        {collectionPhase === "processing" && "Processing and storing tables on server…"}
                      </span>
                      <span className="text-muted-foreground tabular-nums">
                        {collectionPhase === "uploading" && collectionProgress !== null
                          ? `${collectionProgress}% of ${formatSize(pendingTotalBytes)}`
                          : formatSize(pendingTotalBytes)}
                      </span>
                    </div>
                    {collectionPhase === "uploading" && collectionProgress !== null ? (
                      <Progress
                        value={collectionProgress}
                        className="h-1.5"
                        aria-label="Uploading dataset collection"
                      />
                    ) : (
                      <div
                        role="status"
                        aria-label="Uploading dataset collection"
                        className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
                      >
                        <div className="h-full w-1/3 animate-pulse rounded-full bg-primary/70 motion-reduce:animate-none" />
                      </div>
                    )}
                  </div>
                )}

                <FileUploadQueue
                  title="Files"
                  items={pendingQueueItems}
                  onRemove={
                    collectionBusy
                      ? undefined
                      : (id) => {
                          const idx = pendingQueueItems.findIndex((item) => item.id === id);
                          if (idx < 0) return;
                          setPendingPackageFiles((current) => {
                            const next = current.filter((_, index) => index !== idx);
                            if (next.length === 1 && !isZipFile(next[0])) {
                              queueSingleFiles(next);
                              setCollectionName("");
                              return [];
                            }
                            if (next.length === 0) setCollectionName("");
                            return next;
                          });
                        }
                  }
                  className="bg-card"
                />
              </div>
            </DialogContent>
          </Dialog>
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
              {acceptedTypesLabel} files · Up to 50 MiB per file.
              {packageAvailable && " Multiple files or a .zip can be combined into a Data Package."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {packageAvailable && (
        <DatasetPackageBuilderDialog
          open={builderOpen}
          onOpenChange={setBuilderOpen}
          projectId={projectId}
          initialFiles={builderFiles}
          onSuccess={({ datasetId }) => {
            router.push(`/projects/${projectId}/datasets/${datasetId}`);
          }}
        />
      )}
    </>
  );
}
