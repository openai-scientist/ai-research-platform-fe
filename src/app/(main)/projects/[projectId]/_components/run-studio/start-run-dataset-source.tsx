"use client";

import { useEffect, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { Plug, Upload } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useDatasetFileTypes } from "@/hooks/use-dataset-file-types";
import { useProjectDetailQuery } from "@/hooks/use-projects-query";
import { projectKeys } from "@/lib/api/query-keys";
import { type DatasetItem, datasetApproval, fetchDatasets } from "@/lib/api/services/fetch-datasets";
import { getProjectAccess } from "@/lib/auth/project-access";
import { datasetFileAccept, datasetFileRejection, describeDatasetFileTypes } from "@/lib/dataset-file";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectAuth } from "@/lib/redux/slices/auth-slice";

import { DatasetConnectionImport } from "../dataset-connection-import";
import { datasetNameFor } from "../dataset-upload";

/** Add a source without leaving the research question or the rest of the run draft. */
export function StartRunDatasetSource({
  projectId,
  onSelect,
  onBusyChange,
}: {
  projectId: string;
  onSelect: (dataset: DatasetItem) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const client = useQueryClient();
  const project = useProjectDetailQuery(projectId).data?.data;
  const userId = useAppSelector(selectAuth).user?.id;
  const canWrite = Boolean(project && getProjectAccess(project.my_role, project.status).canWrite);
  const fileTypes = useDatasetFileTypes(projectId);
  const input = useRef<HTMLInputElement>(null);
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;
  const inFlight = useRef(false);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [picking, setPicking] = useState(false);
  const [importMounted, setImportMounted] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const busy = uploading || picking || importBusy;
  const uploadDisabled = busy || !canWrite || !fileTypes.ready;

  useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  function attach(dataset: DatasetItem) {
    void client.invalidateQueries({ queryKey: projectKeys.datasets(projectId) });
    void client.invalidateQueries({ queryKey: projectKeys.detail(projectId) });
    if (datasetApproval(dataset).status !== "approved") {
      toast.info("Dataset awaiting approval", {
        description: `${dataset.name} must be approved in Datasets before it can be used in a run.`,
      });
      return false;
    }
    if (!dataset.latest_version) {
      toast.info("Dataset is being prepared", {
        description: `Select ${dataset.name} from the project datasets once its version is ready.`,
      });
      return false;
    }
    selectRef.current(dataset);
    return true;
  }

  async function upload(file: File | undefined) {
    if (!file || uploadDisabled || inFlight.current) return;
    const reason = datasetFileRejection(file, fileTypes.types);
    if (reason) {
      toast.error(reason, { description: file.name });
      return;
    }
    inFlight.current = true;
    setUploading(true);
    try {
      const { data: dataset } = await fetchDatasets.create(projectId, { name: datasetNameFor(file.name), file });
      if (attach(dataset)) toast.success("Dataset uploaded and selected", { description: dataset.name });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to upload the dataset. Please try again.", {
        description: file.name,
      });
    } finally {
      inFlight.current = false;
      setUploading(false);
    }
  }

  return (
    <>
      <section
        aria-label="Add a dataset source"
        aria-busy={busy}
        className={cn(
          "flex min-w-0 flex-col gap-3 rounded-lg border border-dashed px-4 py-4 transition-colors",
          dragging ? "border-primary bg-accent" : "border-border bg-muted/20",
        )}
        onDragEnter={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          dragDepth.current += 1;
          if (!uploadDisabled) setDragging(true);
        }}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = uploadDisabled ? "none" : "copy";
        }}
        onDragLeave={(event) => {
          event.preventDefault();
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (dragDepth.current === 0) setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          dragDepth.current = 0;
          setDragging(false);
          if (uploadDisabled) return;
          const files = Array.from(event.dataTransfer.files);
          if (files.length > 1) {
            toast.error("Drop one dataset file at a time.");
            return;
          }
          void upload(files[0]);
        }}
      >
        <div className="flex min-w-0 items-start gap-3">
          {uploading ? (
            <Spinner className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
          ) : (
            <Upload className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
          )}
          <div className="flex min-w-0 flex-col gap-1">
            <p className="font-medium text-sm" role="status">
              {uploading ? "Uploading dataset…" : dragging ? "Drop your dataset here" : "Drag and drop a dataset here"}
            </p>
            <p className="text-muted-foreground text-xs">
              {fileTypes.ready ? describeDatasetFileTypes(fileTypes.types) : "Loading supported file types…"}
              {fileTypes.ready && " · up to 50 MiB"}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:pl-8">
          <input
            ref={input}
            type="file"
            accept={datasetFileAccept(fileTypes.types)}
            className="hidden"
            tabIndex={-1}
            aria-hidden="true"
            disabled={uploadDisabled}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              void upload(file);
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={uploadDisabled}
            onClick={() => input.current?.click()}
          >
            <Upload data-icon="inline-start" />
            Choose file
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || !canWrite || !userId}
            onClick={() => {
              setImportMounted(true);
              setPicking(true);
            }}
          >
            <Plug data-icon="inline-start" />
            Import from Data Connections
          </Button>
        </div>
      </section>
      {importMounted && project && userId && (
        <DatasetConnectionImport
          project={project}
          userId={userId}
          canWrite={canWrite}
          picking={picking}
          onPickingChange={setPicking}
          onBusyChange={setImportBusy}
          backLabel="Research flow"
          onComplete={attach}
        />
      )}
    </>
  );
}
