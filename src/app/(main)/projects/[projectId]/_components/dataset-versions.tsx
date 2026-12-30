"use client";

import { useEffect, useRef, useState } from "react";

import { Eye, EyeOff, Package, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { useDatasetFileTypes } from "@/hooks/use-dataset-file-types";
import { usePackageFeatureAvailable } from "@/hooks/use-dataset-packages";
import { useCreateDatasetVersionMutation } from "@/hooks/use-datasets-query";
import { isPackageVersion } from "@/lib/api/services/dataset-package-schemas";
import type { DatasetItem, DatasetVersionItem } from "@/lib/api/services/fetch-datasets";
import { datasetFileAccept, describeDatasetFileTypes } from "@/lib/dataset-file";
import { versionColumnCount, versionDataBytes } from "@/lib/dataset-version-size";

import { CsvFileInput } from "./csv-file-input";
import { DatasetCsvPreview } from "./dataset-csv-preview";
import { fileReadingNotes } from "./dataset-file-notes";
import { formatSize, timeAgo } from "./dataset-format";
import { DatasetPackageBuilderDialog } from "./dataset-package-builder";
import { useDatasetProfile } from "./dataset-profile";
import { WorkspaceFormDialog } from "./workspace-form-dialog";
import { ListState, perform, validateDatasetFile } from "./workspace-ui";

/** Adds a CSV as the dataset's next version; earlier versions stay as they are. */
export function UploadVersionButton({ dataset, projectId }: { dataset: DatasetItem; projectId: string }) {
  const upload = useCreateDatasetVersionMutation(projectId, dataset.id);
  const fileTypes = useDatasetFileTypes(projectId);
  const packageAvailable = usePackageFeatureAvailable();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [packageFiles, setPackageFiles] = useState<File[]>([]);
  const [packageBuilderOpen, setPackageBuilderOpen] = useState(false);
  const packageInputRef = useRef<HTMLInputElement>(null);
  const next = (dataset.latest_version?.version_number ?? 0) + 1;
  const packageAccept = `${datasetFileAccept(fileTypes.types)},.zip,application/zip`;

  return (
    <>
      <WorkspaceFormDialog
        title="Upload new version"
        description={`Adds the file as v${next} of ${dataset.name}. Earlier versions are kept.`}
        submitLabel={`Upload as v${next}`}
        triggerLabel="Upload new version"
        triggerVariant="outline"
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        pending={upload.isPending}
        disabled={!fileTypes.ready || !fileTypes.types.length}
        noValidate
        onSubmit={async (event) => {
          event.preventDefault();
          if (!fileTypes.ready || !validateDatasetFile(file, fileTypes.types)) return;
          if (
            await perform(() => upload.mutateAsync(file), { title: `Uploaded as v${next}`, description: dataset.name })
          ) {
            setFile(null);
            setFileKey((key) => key + 1);
            return true;
          }
        }}
      >
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="dataset-version-file">Dataset file</FieldLabel>
            <CsvFileInput
              key={fileKey}
              id="dataset-version-file"
              file={file}
              onChange={setFile}
              disabled={upload.isPending || !fileTypes.ready || !fileTypes.types.length}
              types={fileTypes.types}
            />
            <FieldDescription>
              {describeDatasetFileTypes(fileTypes.types)} files with a header row, up to 50 MiB. Excel uses the first
              sheet.
            </FieldDescription>
          </Field>
          {packageAvailable && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed bg-muted/25 px-3 py-2.5 text-xs">
              <span className="text-muted-foreground">Have multiple files or a .zip archive?</span>
              <input
                ref={packageInputRef}
                type="file"
                multiple
                accept={packageAccept}
                className="hidden"
                onChange={(event) => {
                  const picked = Array.from(event.target.files ?? []);
                  event.target.value = "";
                  if (!picked.length) return;
                  setDialogOpen(false);
                  setPackageFiles(picked);
                  setPackageBuilderOpen(true);
                }}
              />
              <Button type="button" variant="outline" size="sm" onClick={() => packageInputRef.current?.click()}>
                <Package data-icon="inline-start" />
                Create a package
              </Button>
            </div>
          )}
        </FieldGroup>
      </WorkspaceFormDialog>
      {packageAvailable && (
        <DatasetPackageBuilderDialog
          open={packageBuilderOpen}
          onOpenChange={setPackageBuilderOpen}
          projectId={projectId}
          datasetId={dataset.id}
          datasetName={dataset.name}
          initialFiles={packageFiles}
        />
      )}
    </>
  );
}

/** "0 duplicate rows", "1 duplicate row". */
function countOf(count: number, noun: string) {
  return `${count.toLocaleString("en-US")} ${noun}${count === 1 ? "" : "s"}`;
}

/** The rows of the version being looked at: the latest one, or an older one picked in the history. */
export function DatasetPreview({
  dataset,
  projectId,
  version,
  onShowLatest,
}: {
  dataset: DatasetItem;
  projectId: string;
  version: DatasetVersionItem | null;
  onShowLatest: () => void;
}) {
  // Personal data stays hidden until asked for, and again for each version.
  const [revealed, setRevealed] = useState(false);
  const [maskingAvailable, setMaskingAvailable] = useState(false);
  const versionId = version?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: switching to another version hides personal data again.
  useEffect(() => setRevealed(false), [versionId]);
  // the same query (and cache) as the preview's: the summary reads the upload profile
  const profile = useDatasetProfile(projectId, dataset.id, versionId ?? "", Boolean(versionId));
  if (!version)
    return <ListState pending={false} failed={false} empty title="Dataset versions" retry={() => undefined} />;
  // Package versions use DatasetPackageView and per-resource preview, never the ordinary CSV preview.
  if (isPackageVersion(version)) return null;
  const older = version.id !== dataset.latest_version?.id;
  const table = profile.data?.tables[0];
  const facts = [
    formatSize(versionDataBytes(version)),
    // The page heading gives the latest version's size; an older one says its own.
    older && `${version.row_count.toLocaleString("en-US")} rows`,
    older && `${versionColumnCount(version).toLocaleString("en-US")} columns`,
    table?.stats && countOf(table.stats.exact_duplicate_rows, "duplicate row"),
    table && countOf(table.personal_columns.length, "personal data column"),
    version.row_count > 100 && "preview of the first 100 rows",
  ].filter(Boolean);
  const notes = fileReadingNotes(version);
  return (
    <section aria-label={`Preview of version ${version.version_number}`} className="flex min-w-0 flex-col gap-2">
      {older && (
        <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-amber-500/10 px-3 py-1.5 text-amber-900 text-sm dark:text-amber-200">
          <span className="font-medium">
            Viewing v{version.version_number}
            <span className="font-normal text-muted-foreground">
              {` · from ${timeAgo(version.created_at)} · ${version.row_count.toLocaleString("en-US")} rows`}
            </span>
          </span>
          <Button variant="outline" size="sm" className="ml-auto h-7" onClick={onShowLatest}>
            Back to latest (v{dataset.latest_version?.version_number})
          </Button>
        </div>
      )}
      <div className="flex min-w-0 flex-col gap-3 border-t pt-5">
        <div className="flex min-h-7 min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 text-xs">
            <h2 className="min-w-0 break-words font-medium text-foreground text-sm">{version.original_filename}</h2>
            <span className="text-muted-foreground tabular-nums">{facts.join(" · ")}</span>
          </div>
          {maskingAvailable && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 whitespace-nowrap px-2 text-xs"
              aria-pressed={revealed}
              title={
                revealed
                  ? "Showing the original values. This view is recorded."
                  : "Personal data is hidden here; downloads hold the original."
              }
              onClick={() => setRevealed((value) => !value)}
            >
              {revealed ? <EyeOff data-icon="inline-start" /> : <Eye data-icon="inline-start" />}
              {revealed ? "Hide personal data" : "Show personal data"}
            </Button>
          )}
        </div>
        {notes.length > 0 && (
          <div className="flex gap-2.5 rounded-lg bg-amber-500/10 px-3 py-2.5 text-amber-900 text-sm dark:text-amber-200">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div className="flex min-w-0 flex-col gap-1">
              <p className="font-medium">Check how this file was read</p>
              <ul className="flex flex-col gap-0.5">
                {notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
              <p className="text-xs opacity-80">To correct it, fix the file and choose “Upload new version”.</p>
            </div>
          </div>
        )}
        <DatasetCsvPreview
          key={version.id}
          projectId={projectId}
          datasetId={dataset.id}
          version={version}
          inline
          note={false}
          revealed={revealed}
          onMaskingAvailable={setMaskingAvailable}
        />
      </div>
    </section>
  );
}
