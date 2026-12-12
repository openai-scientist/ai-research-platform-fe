"use client";

import { useEffect, useState } from "react";

import { cn } from "cn";
import { Eye, EyeOff } from "lucide-react";

import { DialogScrollArea } from "@/components/dialog-scroll-area";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useApiQuery } from "@/hooks/use-api";
import { useDatasetAccessRefresh, useProjectAccess } from "@/hooks/use-project-access";
import { projectKeys } from "@/lib/api/query-keys";
import { isPackageVersion } from "@/lib/api/services/dataset-package-schemas";
import { type DatasetVersionItem, fetchDatasets } from "@/lib/api/services/fetch-datasets";
import { displayFilename } from "@/lib/display-filename";

import { DatasetColumnProfile } from "./dataset-column-profile";
import { ListState } from "./workspace-ui";

/** What the backend writes in place of a cell it hides when personal data is masked. */
const REDACTED = "[REDACTED]";
const MASKED_LABEL = "Hidden to protect personal data";

/** A hidden cell as a muted bar of dots, so it reads as hidden rather than as a value. */
function MaskedCell() {
  return (
    <span
      title={MASKED_LABEL}
      className="inline-flex select-none items-center rounded bg-muted px-2 py-0.5 text-muted-foreground tracking-[0.25em]"
    >
      <span aria-hidden="true">••••••</span>
      <span className="sr-only">{MASKED_LABEL}</span>
    </span>
  );
}

export function DatasetCsvPreview({
  projectId,
  datasetId,
  version,
  open: controlledOpen,
  onOpenChange,
  showTrigger = true,
  inline = false,
  note = true,
  revealed: controlledRevealed,
  onMaskingAvailable,
}: {
  projectId: string;
  datasetId: string;
  version: DatasetVersionItem;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  showTrigger?: boolean;
  inline?: boolean;
  /** The line on what the preview leaves out; off when the caller says it elsewhere. */
  note?: boolean;
  /**
   * Whether the original values are shown, when the caller owns the switch (and puts it next to its own
   * heading); left out, the preview keeps the switch above its table.
   */
  revealed?: boolean;
  /** Told whether the project masks personal data, so the caller knows to offer the switch. */
  onMaskingAvailable?: (available: boolean) => void;
}) {
  const [localOpen, setLocalOpen] = useState(false);
  // Personal data stays hidden until someone asks; closing the preview hides it again.
  const [ownRevealed, setRevealed] = useState(false);
  const ownsSwitch = controlledRevealed === undefined;
  const revealed = controlledRevealed ?? ownRevealed;
  const open = controlledOpen ?? localOpen;
  const access = useProjectAccess(projectId);
  const canRead = Boolean(access.context?.permissions.can_read_raw_datasets);
  const isPackage = isPackageVersion(version);
  const changeOpen = (value: boolean) => {
    if (!value) setRevealed(false);
    setLocalOpen(value);
    onOpenChange?.(value);
  };
  const query = useApiQuery(
    [
      ...projectKeys.dataset(projectId, datasetId),
      "preview",
      version.id,
      access.userId,
      access.context?.settings_version,
      revealed,
    ],
    (signal) => fetchDatasets.preview(projectId, datasetId, version.id, signal, revealed),
    { enabled: canRead && !isPackage && (inline ? true : open), gcTime: 0 },
  );
  useDatasetAccessRefresh(projectId, query.error);
  const preview = !query.isError && canRead && !isPackage ? query.data?.data : undefined;
  const maskingAvailable = Boolean(preview?.masking_available);
  useEffect(() => {
    onMaskingAvailable?.(maskingAvailable);
  }, [maskingAvailable, onMaskingAvailable]);
  const rows = preview ? [preview.columns.slice(0, 50), ...preview.rows] : [];
  if (!canRead || isPackage) return null;

  const previewTable = (
    <DialogScrollArea
      horizontal
      contentLabel="CSV preview table"
      className={cn(
        "rounded-lg border border-border",
        inline ? "max-h-[max(16rem,calc(100dvh-22rem))] sm:max-h-[max(16rem,calc(100dvh-19rem))]" : "max-h-[55dvh]",
      )}
      contentClassName="p-0!"
    >
      <Table>
        <TableHeader className="sticky top-0 bg-muted">
          <TableRow>
            <TableHead className="w-12">Row</TableHead>
            {rows[0]?.map((column, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: Column positions are fixed in this immutable preview.
              <TableHead key={index} className="min-w-36 whitespace-normal break-words">
                <span className="inline-flex items-center gap-1.5">
                  {column || `Column ${index + 1}`}
                  {/* A column hidden from top to bottom says so in its header. */}
                  {rows.length > 1 && rows.slice(1).every((row) => row[index] === REDACTED) && (
                    <EyeOff className="size-3.5 text-muted-foreground" aria-label={MASKED_LABEL}>
                      <title>{MASKED_LABEL}</title>
                    </EyeOff>
                  )}
                </span>
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.slice(1).map((row, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: Row coordinates are stable in this unsorted preview.
            <TableRow key={index}>
              <TableCell className="align-top text-muted-foreground">{index + 1}</TableCell>
              {rows[0]?.map((_, column) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: Duplicate CSV values are valid; column position identifies each cell.
                <TableCell key={column} className="max-w-80 whitespace-pre-wrap break-words align-top">
                  {row[column] === REDACTED ? <MaskedCell /> : (row[column] ?? "")}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </DialogScrollArea>
  );

  const content = (
    <div className="flex min-h-0 min-w-0 flex-col gap-3">
      <ListState
        pending={query.isFetching && !query.data}
        failed={query.isError}
        empty={!query.isFetching && !query.isError && rows.length <= 1}
        title="CSV rows"
        retry={query.refetch}
      />
      {ownsSwitch && preview?.masking_available && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-muted-foreground text-xs">
            {revealed
              ? "Showing the original values. This view is recorded."
              : "Personal data is hidden here; downloads hold the original."}
          </p>
          <Button variant="outline" size="sm" onClick={() => setRevealed((value) => !value)} aria-pressed={revealed}>
            {revealed ? <EyeOff data-icon="inline-start" /> : <Eye data-icon="inline-start" />}
            {revealed ? "Hide personal data" : "Show personal data"}
          </Button>
        </div>
      )}
      {rows.length > 1 && (
        <Tabs defaultValue="detail" className="min-w-0">
          <TabsList variant="line">
            <TabsTrigger value="detail">Detail</TabsTrigger>
            <TabsTrigger value="compact">Compact</TabsTrigger>
            <TabsTrigger value="column">Column</TabsTrigger>
          </TabsList>
          <TabsContent value="detail" className="min-w-0">
            <div className="flex flex-wrap gap-x-5 gap-y-1 border-y bg-muted/25 px-3 py-3 text-muted-foreground text-xs">
              <span>{version.row_count.toLocaleString("en-US")} rows</span>
              <span>{preview?.columns.length ?? 0} columns</span>
              <span>Preview of {preview?.rows.length ?? 0} rows</span>
            </div>
            {maskingAvailable ? (
              <p className="px-3 py-2 text-muted-foreground text-xs">
                Column profiles are unavailable while preview masking is enabled.
              </p>
            ) : (
              <DatasetColumnProfile projectId={projectId} datasetId={datasetId} versionId={version.id} compact />
            )}

            {previewTable}
          </TabsContent>
          <TabsContent value="compact" className="min-w-0">
            {previewTable}
          </TabsContent>
          <TabsContent value="column">
            {maskingAvailable ? (
              <p className="py-4 text-muted-foreground text-sm">
                Column profiles are unavailable while preview masking is enabled. Use Detail or Compact to view rows
                under the current preview settings.
              </p>
            ) : (
              <DatasetColumnProfile projectId={projectId} datasetId={datasetId} versionId={version.id} />
            )}
          </TabsContent>
        </Tabs>
      )}
      {note && (
        <p className="text-muted-foreground text-xs">
          Preview shows up to 100 rows and 50 columns from the first 1 MiB. Download CSV to view the complete dataset.
        </p>
      )}
      {preview?.truncated && (
        <p className="text-muted-foreground text-xs">More rows are available in the full dataset.</p>
      )}
    </div>
  );

  if (inline) return content;

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      {showTrigger && (
        <DialogTrigger asChild>
          <Button variant="outline" size="sm">
            Preview CSV
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-4 overflow-hidden sm:max-w-5xl">
        <DialogHeader className="shrink-0 pr-8">
          <DialogTitle className="break-words" title={version.original_filename}>
            {displayFilename(version.original_filename)}
          </DialogTitle>
          <DialogDescription>
            Version {version.version_number} · {version.row_count.toLocaleString()} rows · {version.column_names.length}{" "}
            columns
          </DialogDescription>
        </DialogHeader>
        {content}
        <DialogFooter className="shrink-0">
          <DialogClose asChild>
            <Button variant="secondary">Close</Button>
          </DialogClose>
          <Button asChild variant="outline">
            <a href={fetchDatasets.getVersionDownloadUrl(projectId, datasetId, version.id)}>Download CSV</a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
