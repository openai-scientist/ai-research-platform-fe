"use client";

import { useEffect, useRef, useState } from "react";

import { Eye, EyeOff, Package, Sheet } from "lucide-react";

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
import { formatSize, timeAgo } from "./dataset-format";
import { DatasetPackageBuilderDialog } from "./dataset-package-builder";
import { issuesToReview, useDatasetProfile } from "./dataset-profile";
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
        triggerVariant="default"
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
  const summary: { label: string; value: string }[] = [
    { label: "Rows", value: version.row_count.toLocaleString("en-US") },
    { label: "Columns", value: version.column_names.length.toLocaleString("en-US") },
    {
      label: "Exact duplicate rows",
      value: table?.stats ? table.stats.exact_duplicate_rows.toLocaleString("en-US") : "–",
    },
    { label: "Personal data columns", value: table ? String(table.personal_columns.length) : "–" },
    { label: "Issues to review", value: table?.findings ? String(issuesToReview(table.findings)) : "–" },
  ];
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
      <div className="grid min-w-0 items-start gap-6 border-t pt-5 lg:grid-cols-[minmax(0,1fr)_15rem] lg:gap-0">
        <div className="flex min-w-0 flex-col gap-3 lg:pr-6">
          <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 text-xs">
              <h2 className="min-w-0 break-words font-semibold text-base text-foreground">
                {version.original_filename}
              </h2>
              <span className="text-muted-foreground tabular-nums">
                {formatSize(versionDataBytes(version))} · {version.row_count.toLocaleString("en-US")} rows ·{" "}
                {versionColumnCount(version).toLocaleString("en-US")} columns
              </span>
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
        {/* the explorer stays in view while the table scrolls, below the app header (h-12) */}
        <aside
          aria-label="Data explorer"
          className="min-w-0 border-t pt-5 lg:sticky lg:top-16 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6"
        >
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-0.5">
              <h2 className="font-medium text-foreground text-sm">Data explorer</h2>
              <p className="text-muted-foreground text-xs tabular-nums">
                Version {version.version_number} · {formatSize(versionDataBytes(version))} · preview of the first 100
                rows
              </p>
            </div>
            <div className="flex min-w-0 items-center gap-2 rounded-md bg-muted/70 px-2.5 py-1.5 text-sm">
              <Sheet className="size-4 shrink-0 text-foreground/75" strokeWidth={1.75} aria-hidden="true" />
              <span className="truncate" title={version.original_filename}>
                {version.original_filename}
              </span>
            </div>
            <div className="border-t pt-4">
              <h3 className="font-medium text-foreground text-sm">Summary</h3>
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs lg:grid-cols-1">
                {summary.map((item) => (
                  <div key={item.label} className="flex items-baseline justify-between gap-3">
                    <dt className="text-muted-foreground">{item.label}</dt>
                    <dd className="font-medium tabular-nums">{item.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}
