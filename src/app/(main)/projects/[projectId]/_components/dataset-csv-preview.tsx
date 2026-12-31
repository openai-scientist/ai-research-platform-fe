"use client";

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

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
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useApiQuery } from "@/hooks/use-api";
import { useDatasetAccessRefresh, useProjectAccess } from "@/hooks/use-project-access";
import { projectKeys } from "@/lib/api/query-keys";
import { isPackageVersion } from "@/lib/api/services/dataset-package-schemas";
import { type DatasetVersionItem, fetchDatasets } from "@/lib/api/services/fetch-datasets";
import { displayFilename } from "@/lib/display-filename";

import { DatasetPreviewColumns } from "./dataset-preview-columns";
import {
  ColumnList,
  ColumnSummary,
  ColumnTypeIcon,
  FindingList,
  issuesToReview,
  ProfileBadge,
  useDatasetProfile,
} from "./dataset-profile";
import { ListState } from "./workspace-ui";

/** What the backend writes in place of a cell it hides when personal data is masked. */
const REDACTED = "[REDACTED]";
const MASKED_LABEL = "Hidden to protect personal data";
/** One fixed width per column, ruled on both sides, so each column reads as one card. */
const CELL_WIDTH = "w-44 min-w-44 max-w-44 border-r border-border/70";
/** The rows of the preview drawn before someone asks for more. */
const FIRST_ROWS = 30;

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
  combined = false,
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
  /** The one table a package's files combine into; without it a package has no preview here. */
  combined?: boolean;
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const [tab, setTabState] = useState("detail");
  // the views opened once stay mounted (hidden when another is shown), so going back is instant
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set(["detail"]));
  const setTab = useCallback((next: string) => {
    setTabState(next);
    setOpened((seen) => (seen.has(next) ? seen : new Set([...seen, next])));
  }, []);
  // the column a summary card or an issue asked for, shown in the Column tab
  const [focus, setFocus] = useState<{ name: string; at: number } | null>(null);
  // the first rows are drawn at once, the rest on request: a smaller table switches views faster
  const [rowLimit, setRowLimit] = useState(FIRST_ROWS);
  const showColumn = useCallback(
    (name: string) => {
      setTab("column");
      setFocus({ name, at: Date.now() });
    },
    [setTab],
  );
  // Personal data stays hidden until someone asks; closing the preview hides it again.
  const [ownRevealed, setRevealed] = useState(false);
  const ownsSwitch = controlledRevealed === undefined;
  const revealed = controlledRevealed ?? ownRevealed;
  const open = controlledOpen ?? localOpen;
  const access = useProjectAccess(projectId);
  const canRead = Boolean(access.context?.permissions.can_read_raw_datasets);
  const isPackage = isPackageVersion(version) && !combined;
  const changeOpen = (value: boolean) => {
    if (!value) setRevealed(false);
    setLocalOpen(value);
    onOpenChange?.(value);
  };
  const query = useApiQuery(
    [
      ...projectKeys.dataset(projectId, datasetId),
      combined ? "combined-preview" : "preview",
      version.id,
      combined ? version.package_sha256 : null,
      access.userId,
      access.context?.settings_version,
      revealed,
    ],
    (signal) => fetchDatasets.preview(projectId, datasetId, version.id, signal, revealed, combined),
    { enabled: canRead && !isPackage && (inline ? true : open), gcTime: 0 },
  );
  useDatasetAccessRefresh(projectId, query.error);
  const preview = !query.isError && canRead && !isPackage ? query.data?.data : undefined;
  // Nothing hidden, nothing to show: the switch is offered only where the table holds personal data.
  const maskingAvailable = Boolean(
    preview?.masking_available && (revealed || preview.masked_cells > 0 || preview.detection_status !== "ready"),
  );
  useEffect(() => {
    onMaskingAvailable?.(maskingAvailable);
  }, [maskingAvailable, onMaskingAvailable]);
  const rows = preview ? [preview.columns.slice(0, 50), ...preview.rows] : [];
  // the upload profile (computed in the background) gives each column its summary, as a data explorer does
  const profileQuery = useDatasetProfile(
    projectId,
    datasetId,
    version.id,
    canRead && !isPackage && (inline ? true : open),
  );
  const profileTable = profileQuery.data?.tables[0];
  const profiled = useMemo(
    () => new Map((profileTable?.stats?.columns ?? []).map((column) => [column.name, column])),
    [profileTable],
  );
  // Seeing what a column holds before any seal is recorded once per version, so a Data Workspace
  // that later seals on that column says it was seen first (the backend keeps the first view).
  const viewsSent = useRef(false);
  const showsValues = tab === "detail" || tab === "column";
  useEffect(() => {
    if (viewsSent.current || !showsValues || !profileTable?.stats) return;
    const columns = profileTable.stats.columns
      .filter((column) => !column.masked && (column.histogram?.length || column.top?.length))
      .map((column) => column.name);
    if (columns.length === 0) return;
    viewsSent.current = true;
    fetchDatasets.recordProfileViews(projectId, datasetId, version.id, columns).catch(() => {
      // a view that is not recorded is tried again on the next visit
      viewsSent.current = false;
    });
  }, [datasetId, profileTable, projectId, showsValues, version.id]);
  // The rows are the heaviest part (100 rows by up to 50 columns): built once per preview and profile,
  // not on every tab change or click, so switching views stays instant.
  const body = useMemo(() => {
    if (!preview) return null;
    const names = preview.columns.slice(0, 50);
    // numbers, dates and identifiers line up better in a monospace face
    const mono = names.map((name) => {
      const column = profiled.get(name);
      return Boolean(
        column &&
          (column.type === "integer" ||
            column.type === "float" ||
            column.type === "datetime" ||
            (column.unique > 20 && column.unique === column.valid)),
      );
    });
    const plain = cn("truncate py-1.5 align-top", CELL_WIDTH);
    const monoCell = cn(plain, "font-mono text-[11.5px] tabular-nums");
    return preview.rows.slice(0, rowLimit).map((row, index) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: Row coordinates are stable in this unsorted preview.
      <TableRow key={index}>
        <TableCell className="border-border/70 border-r py-1.5 align-top text-muted-foreground tabular-nums">
          {index + 1}
        </TableCell>
        {names.map((_, column) => (
          <TableCell
            // biome-ignore lint/suspicious/noArrayIndexKey: Duplicate CSV values are valid; column position identifies each cell.
            key={column}
            className={mono[column] ? monoCell : plain}
            title={row[column] === REDACTED ? undefined : (row[column] ?? "")}
          >
            {row[column] === REDACTED ? <MaskedCell /> : (row[column] ?? "")}
          </TableCell>
        ))}
      </TableRow>
    ));
  }, [preview, profiled, rowLimit]);
  // a column hidden from top to bottom says so in its header
  const hiddenColumns = useMemo(() => {
    if (!preview || preview.rows.length === 0) return new Set<number>();
    const names = preview.columns.slice(0, 50);
    return new Set(names.flatMap((_, index) => (preview.rows.every((row) => row[index] === REDACTED) ? [index] : [])));
  }, [preview]);
  // the summary card under each header, built once per profile
  const summaryRow = useMemo(() => {
    if (!preview || !profileTable) return null;
    const statsFailed = profileTable.checks.find((c) => c.check === "column_stats")?.status === "failed";
    return (
      <TableRow className="bg-background hover:bg-background">
        <TableHead className="border-border/70 border-r" />
        {preview.columns.slice(0, 50).map((name, index) => {
          const column = profiled.get(name);
          let cell: ReactNode;
          if (column) {
            cell = (
              <button
                type="button"
                onClick={() => showColumn(name)}
                title={`Open the details of ${name}`}
                className="-m-1 block w-[calc(100%+0.5rem)] cursor-pointer rounded-md p-1 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ColumnSummary column={column} revealed={revealed} />
              </button>
            );
          } else if (statsFailed) {
            cell = <div className="flex h-[88px] items-center text-muted-foreground text-xs">No summary</div>;
          } else {
            cell = <Skeleton className="h-[88px] w-full" />;
          }
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: Column positions are fixed in this immutable preview.
            <TableHead key={index} className={cn("h-auto px-2.5 py-2.5 align-top font-normal", CELL_WIDTH)}>
              {cell}
            </TableHead>
          );
        })}
      </TableRow>
    );
  }, [preview, profileTable, profiled, showColumn, revealed]);
  if (!canRead || isPackage) return null;
  const cellWidth = CELL_WIDTH;

  const renderTable = (withSummary: boolean) => (
    <DialogScrollArea
      horizontal
      contentLabel="CSV preview table"
      className={cn(
        "rounded-lg border border-border",
        inline ? "max-h-[max(16rem,calc(100dvh-22rem))] sm:max-h-[max(16rem,calc(100dvh-19rem))]" : "max-h-[55dvh]",
      )}
      contentClassName="p-0!"
    >
      <Table className="table-fixed text-xs">
        <TableHeader className={cn("sticky top-0 z-10 bg-background", !withSummary && "[&>tr:nth-child(2)]:hidden")}>
          <TableRow className="bg-muted/60 hover:bg-muted/60">
            <TableHead className="h-9 w-12 min-w-12 border-border/70 border-r text-[11px] text-muted-foreground">
              Row
            </TableHead>
            {rows[0]?.map((column, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: Column positions are fixed in this immutable preview.
              <TableHead key={index} className={cn("h-9", cellWidth)}>
                <span className="flex min-w-0 items-center gap-1.5" title={column || `Column ${index + 1}`}>
                  <ColumnTypeIcon column={profiled.get(column)} />
                  <span className="truncate font-medium text-xs">{column || `Column ${index + 1}`}</span>
                  {hiddenColumns.has(index) && (
                    <EyeOff className="size-3.5 shrink-0 text-muted-foreground" aria-label={MASKED_LABEL}>
                      <title>{MASKED_LABEL}</title>
                    </EyeOff>
                  )}
                </span>
              </TableHead>
            ))}
          </TableRow>
          {summaryRow}
        </TableHeader>
        <TableBody>{body}</TableBody>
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
      {ownsSwitch && maskingAvailable && (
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
        <Tabs value={tab} onValueChange={setTab} className="min-w-0 gap-3">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b">
            <TabsList variant="line">
              <TabsTrigger value="detail">Detail</TabsTrigger>
              <TabsTrigger value="compact">Compact</TabsTrigger>
              <TabsTrigger value="column">Column</TabsTrigger>
              {profileTable?.findings && profileTable.findings.length > 0 && (
                <TabsTrigger value="issues">
                  Issues
                  {issuesToReview(profileTable.findings) > 0 && (
                    <span className="ml-1 rounded-full bg-amber-500/15 px-1.5 text-[11px] text-amber-800 tabular-nums dark:text-amber-300">
                      {issuesToReview(profileTable.findings)}
                    </span>
                  )}
                </TabsTrigger>
              )}
            </TabsList>
            <ProfileBadge projectId={projectId} datasetId={datasetId} versionId={version.id} table={profileTable} />
          </div>
          {/* One table for Detail and Compact, kept mounted under the other views: coming back
              rebuilds no rows, and Compact only hides the summary row. */}
          <div className="flex min-w-0 flex-col gap-2" hidden={tab !== "detail" && tab !== "compact"}>
            {renderTable(tab === "detail")}
            {preview && preview.rows.length > rowLimit && (
              <Button
                variant="ghost"
                size="sm"
                className="self-start text-muted-foreground"
                onClick={() => setRowLimit(preview.rows.length)}
              >
                Show {preview.rows.length - rowLimit} more rows
              </Button>
            )}
          </div>
          {opened.has("column") && (
            <div className="min-w-0" hidden={tab !== "column"}>
              {profileTable?.stats ? (
                <ColumnList table={profileTable} focus={focus} />
              ) : (
                <DatasetPreviewColumns columns={preview?.columns ?? []} />
              )}
            </div>
          )}
          {opened.has("issues") && profileTable?.findings && profileTable.findings.length > 0 && (
            <div className="min-w-0" hidden={tab !== "issues"}>
              <FindingList table={profileTable} onColumn={profileTable.stats ? showColumn : undefined} />
            </div>
          )}
        </Tabs>
      )}
      {note && (
        <p className="text-muted-foreground text-xs">
          Preview shows up to 100 rows and 50 columns from the first 1 MiB. Download CSV to view the complete dataset.
        </p>
      )}
      {preview?.truncated && (tab === "detail" || tab === "compact") && (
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
