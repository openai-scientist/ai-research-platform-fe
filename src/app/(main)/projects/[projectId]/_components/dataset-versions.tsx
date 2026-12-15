"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "cn";
import { Eye, EyeOff, Package, Sheet } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { useDatasetFileTypes } from "@/hooks/use-dataset-file-types";
import { usePackageFeatureAvailable } from "@/hooks/use-dataset-packages";
import { useCreateDatasetVersionMutation } from "@/hooks/use-datasets-query";
import { isPackageVersion } from "@/lib/api/services/dataset-package-schemas";
import type { DatasetItem, DatasetVersionItem } from "@/lib/api/services/fetch-datasets";
import { datasetFileAccept, describeDatasetFileTypes } from "@/lib/dataset-file";

import { CsvFileInput } from "./csv-file-input";
import { DatasetCsvPreview } from "./dataset-csv-preview";
import { formatSize, timeAgo } from "./dataset-format";
import { DatasetPackageBuilderDialog } from "./dataset-package-builder";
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
  if (!version)
    return <ListState pending={false} failed={false} empty title="Dataset versions" retry={() => undefined} />;
  // Package versions use DatasetPackageView and per-resource preview, never the ordinary CSV preview.
  if (isPackageVersion(version)) return null;
  const older = version.id !== dataset.latest_version?.id;
  return (
    <section aria-label={`Preview of version ${version.version_number}`} className="flex min-w-0 flex-col gap-2">
      <div
        className={cn(
          "flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-1.5 text-sm",
          older ? "bg-amber-500/10 text-amber-900 dark:text-amber-200" : "px-0",
        )}
      >
        <span className="font-medium">
          {older ? `Viewing v${version.version_number}` : "Preview"}
          <span className="font-normal text-muted-foreground">
            {older
              ? ` · from ${timeAgo(version.created_at)} · ${version.row_count.toLocaleString("en-US")} rows`
              : ` · first 100 rows and 50 columns of v${version.version_number}`}
          </span>
        </span>
        <div className="ml-auto flex items-center gap-2">
          {maskingAvailable && (
            <Button
              variant="outline"
              size="sm"
              className="h-7"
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
          {older && (
            <Button variant="outline" size="sm" className="h-7" onClick={onShowLatest}>
              Back to latest (v{dataset.latest_version?.version_number})
            </Button>
          )}
        </div>
      </div>
      <Card size="sm">
        <CardHeader>
          <CardTitle className="min-w-0 break-words">
            {version.original_filename}{" "}
            <span className="font-normal text-muted-foreground">({formatSize(version.size_bytes)})</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_15rem]">
          <div className="min-w-0 lg:order-2">
            <p className="font-medium text-sm">Data explorer</p>
            <p className="mt-2 text-muted-foreground text-xs">
              Version {version.version_number} · {formatSize(version.size_bytes)}
            </p>
            <div className="mt-3 flex min-w-0 items-center gap-2 rounded-md bg-muted px-2.5 py-2 text-sm">
              <Sheet className="size-4 shrink-0" aria-hidden="true" />
              <span className="truncate" title={version.original_filename}>
                {version.original_filename}
              </span>
            </div>
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 border-t pt-3 text-muted-foreground text-xs lg:flex-col lg:gap-2">
              <p className="w-full font-medium text-foreground text-sm">Summary</p>
              <span>1 file</span>
              <span>{version.column_names.length} columns</span>
            </div>
          </div>
          <div className="min-w-0 lg:order-1">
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
        </CardContent>
      </Card>
    </section>
  );
}
