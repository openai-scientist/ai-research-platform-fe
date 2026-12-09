"use client";

import { type ReactNode, useEffect, useMemo, useState } from "react";

import Link from "next/link";

import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import {
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Database,
  Lock,
  Plug,
  Search,
  Table2,
  Upload,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { fetchDatasets } from "@/lib/api/services/fetch-datasets";
import type { ExploreSource } from "@/lib/api/services/fetch-explore";

import { useDatasetVersionPreview } from "../../_components/dataset-sheet-utils";
import { datasetDetailHref, datasetsListHref } from "../../workspaces/_components/data-studio/data-studio-errors";
import {
  allGroupVersions,
  type ExploreSourceGroup,
  filterExploreSourceGroups,
  formatSourceUnreadableReason,
  formatTableDimensionsLine,
  getSourceSealInfo,
  groupExploreSources,
  inferPreviewColumnMark,
  isSourceSelectable,
  isTableLimitReached,
  MAX_EXPLORE_SOURCES,
  resolveInitialGroupVersionId,
} from "./explore-model";
import type { ColumnMark } from "./thread-tree";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";
const REDACTED = "[REDACTED]";
const MASKED_LABEL = "Hidden to protect personal data";
const SAMPLE_ROW_LIMIT = 5;
const numberFormat = new Intl.NumberFormat("en-US");

function PreviewTypeMark({ mark }: { mark: ColumnMark }) {
  if (mark === "date") {
    return <CalendarDays className="size-3 shrink-0 text-muted-foreground" aria-label="date" />;
  }
  return <span className="shrink-0 font-mono font-normal text-[10px] text-muted-foreground">{mark}</span>;
}

function MaskedPreviewCell() {
  return (
    <span
      title={MASKED_LABEL}
      className="inline-flex select-none items-center rounded bg-muted px-1.5 py-px text-[10px] text-muted-foreground tracking-[0.2em]"
    >
      <span aria-hidden="true">••••••</span>
      <span className="sr-only">{MASKED_LABEL}</span>
    </span>
  );
}

/**
 * Expandable sample panel under one inline table preview item:
 * - Unsealed versions: columns with inferred type marks + first 5 masked preview rows (`reveal = false`).
 * - Sealed versions: columns only (never fetches raw rows) + seal explanation.
 */
function TablePreviewSample({
  projectId,
  source,
  cachedColumns,
}: {
  projectId: string;
  source: ExploreSource;
  cachedColumns?: readonly string[];
}) {
  const isSealed = source.sealed_in.length > 0;
  const sealInfo = getSourceSealInfo(source);

  // Unsealed only: reuse the shared masked preview hook from the data sheet.
  const preview = useDatasetVersionPreview(projectId, source.dataset_id, source.version_id, !isSealed);

  // Sealed (or fallback): fetch version column names lazily if not already cached.
  const versionsQuery = useQuery({
    queryKey: ["projects", "detail", projectId, "explore-version-columns", source.dataset_id],
    queryFn: async ({ signal }) =>
      (await fetchDatasets.getVersions(projectId, source.dataset_id, { limit: 100 }, signal)).data,
    enabled: Boolean(projectId && source.dataset_id) && isSealed && (!cachedColumns || cachedColumns.length === 0),
    refetchOnWindowFocus: false,
    staleTime: 60_000,
  });

  const sealedColumns = useMemo(() => {
    if (cachedColumns && cachedColumns.length > 0) return cachedColumns;
    const match = versionsQuery.data?.find((item) => item.id === source.version_id);
    return match?.column_names ?? [];
  }, [cachedColumns, source.version_id, versionsQuery.data]);

  if (isSealed) {
    let sealedBody: ReactNode;
    if (versionsQuery.isLoading && sealedColumns.length === 0) {
      sealedBody = (
        <div role="status" aria-label="Loading columns" className="flex flex-wrap gap-1.5">
          <Skeleton className="h-5 w-16 rounded" />
          <Skeleton className="h-5 w-20 rounded" />
          <Skeleton className="h-5 w-14 rounded" />
        </div>
      );
    } else if (sealedColumns.length > 0) {
      sealedBody = (
        <div className="flex flex-wrap gap-1">
          {sealedColumns.map((col) => (
            <span
              key={col}
              className="inline-flex items-center gap-1 rounded bg-background px-1.5 py-0.5 font-mono text-[11px] text-foreground ring-1 ring-border/80"
            >
              {col}
            </span>
          ))}
        </div>
      );
    } else {
      sealedBody = (
        <p className="text-[11px] text-muted-foreground">
          {source.columns > 0
            ? `${numberFormat.format(source.columns)} ${source.columns === 1 ? "column" : "columns"} (names unavailable)`
            : "No column metadata available."}
        </p>
      );
    }

    return (
      <div className="mt-2 flex flex-col gap-1.5 rounded-lg bg-muted/30 px-2.5 py-2 ring-1 ring-border/70">
        {sealedBody}
        <p className="text-[11px] text-muted-foreground leading-snug">
          Columns only
          {sealInfo.kind === "sealed_one"
            ? ` · sealed in ${sealInfo.workspace.workspace_name} (only exploration rows are read when asking).`
            : " · rows hidden for sealed versions."}
        </p>
      </div>
    );
  }

  if (preview.loading) {
    return (
      <div
        role="status"
        aria-label="Loading table preview"
        className="mt-2 flex flex-col gap-1.5 rounded-lg bg-muted/30 p-2.5 ring-1 ring-border/70"
      >
        <Skeleton className="h-4 w-3/4 rounded" />
        <Skeleton className="h-4 w-full rounded" />
        <Skeleton className="h-4 w-5/6 rounded" />
      </div>
    );
  }

  const columns = preview.data?.columns ?? [];
  const sampleRows = (preview.data?.rows ?? []).slice(0, SAMPLE_ROW_LIMIT);

  if (columns.length === 0) {
    if (cachedColumns && cachedColumns.length > 0) {
      return (
        <div className="mt-2 flex flex-wrap gap-1 rounded-lg bg-muted/30 px-2.5 py-2 ring-1 ring-border/70">
          {cachedColumns.map((col) => (
            <span
              key={col}
              className="rounded bg-background px-1.5 py-0.5 font-mono text-[11px] text-foreground ring-1 ring-border/80"
            >
              {col}
            </span>
          ))}
        </div>
      );
    }
    return (
      <p className="mt-2 rounded-lg bg-muted/30 px-2.5 py-2 text-[11px] text-muted-foreground ring-1 ring-border/70">
        Preview is not available for this version.
      </p>
    );
  }

  const marks = columns.map((_col, index) => inferPreviewColumnMark(sampleRows, index));

  return (
    <div className="mt-2 flex flex-col overflow-hidden rounded-lg bg-card ring-1 ring-border/80">
      <div className="max-w-full overflow-x-auto">
        <table className="w-auto min-w-full border-separate border-spacing-0 text-xs">
          <thead className="bg-muted/40">
            <tr>
              {columns.map((col, idx) => (
                <th
                  key={col}
                  scope="col"
                  className="h-7 whitespace-nowrap border-b px-2.5 text-left font-medium text-[11px] text-foreground"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <PreviewTypeMark mark={marks[idx]} />
                    <span>{col}</span>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sampleRows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-2.5 py-2 text-muted-foreground text-xs">
                  No preview rows available.
                </td>
              </tr>
            ) : (
              sampleRows.map((row, rowIndex) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: preview sample rows have no stable key
                <tr key={rowIndex} className="hover:bg-muted/30">
                  {columns.map((col, colIndex) => {
                    const cell = row[colIndex] ?? "";
                    const right = marks[colIndex] === "#" || marks[colIndex] === "1.2";
                    return (
                      <td
                        key={col}
                        className={cn(
                          "h-7 max-w-44 truncate whitespace-nowrap border-b px-2.5 text-[11px] text-foreground/90",
                          rowIndex === sampleRows.length - 1 && "border-b-0",
                          right && "text-right font-mono tabular-nums",
                        )}
                        title={cell === REDACTED ? MASKED_LABEL : cell}
                      >
                        {cell === REDACTED ? <MaskedPreviewCell /> : cell}
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/25 px-2.5 py-1 text-[10.5px] text-muted-foreground">
        <span>
          Showing {sampleRows.length}
          {typeof source.rows === "number" ? ` of ${numberFormat.format(source.rows)}` : ""}{" "}
          {sampleRows.length === 1 ? "row" : "rows"}
          {preview.data?.masking_applied ? " · personal values masked" : ""}
        </span>
      </div>
    </div>
  );
}

/**
 * One Data Formulator-style inline table preview for a single dataset:
 * - Table icon, dataset name, quiet version dropdown (when multiple versions exist), seal badge + tooltip
 * - `N rows · M cols` line + collapsed-by-default `Show preview` toggle
 * - Per-item `Load table` secondary button -> green `✓ Loaded` (swaps to `Remove` on hover/focus)
 * - Unreadable / multi-sealed versions stay greyed with reason + `Upload again` link and no Load button
 */
export function InlineTablePreviewItem({
  projectId,
  group,
  loadedVersionIds,
  canAsk,
  busyVersionId = null,
  busy = false,
  compact = false,
  columnsByVersion,
  onLoadVersion,
  onRemoveVersion,
}: {
  projectId: string;
  group: ExploreSourceGroup;
  loadedVersionIds: readonly string[];
  canAsk: boolean;
  busyVersionId?: string | null;
  busy?: boolean;
  compact?: boolean;
  columnsByVersion?: ReadonlyMap<string, readonly string[]>;
  onLoadVersion: (source: ExploreSource) => Promise<void> | void;
  onRemoveVersion: (source: ExploreSource) => Promise<void> | void;
}) {
  const versions = useMemo(() => allGroupVersions(group), [group]);
  const [selectedVersionId, setSelectedVersionId] = useState<string>(() =>
    resolveInitialGroupVersionId(group, loadedVersionIds),
  );
  const [previewOpen, setPreviewOpen] = useState(false);

  // Keep selected version valid if the group's version list changes.
  useEffect(() => {
    if (!versions.some((v) => v.version_id === selectedVersionId)) {
      setSelectedVersionId(resolveInitialGroupVersionId(group, loadedVersionIds));
    }
  }, [group, loadedVersionIds, selectedVersionId, versions]);

  const activeVersion = versions.find((v) => v.version_id === selectedVersionId) ?? group.primary;
  const isLoaded = loadedVersionIds.includes(activeVersion.version_id);
  const selectable = isSourceSelectable(activeVersion);
  const sealInfo = getSourceSealInfo(activeVersion);
  const dimsLine = formatTableDimensionsLine(activeVersion);
  const limitReached = isTableLimitReached(loadedVersionIds);
  const isItemBusy = busyVersionId === activeVersion.version_id;
  const showUploadLink =
    !activeVersion.readable &&
    (activeVersion.reason === "DATASET_FILE_MISSING" || activeVersion.reason === "PARENT_UNREADABLE");

  let unavailableReason: string | null = null;
  if (!activeVersion.readable) {
    unavailableReason = formatSourceUnreadableReason(activeVersion.reason);
  } else if (sealInfo.kind === "sealed_several") {
    unavailableReason = sealInfo.explanation;
  }

  return (
    <div className={cn("flex flex-col", compact ? "py-2" : "py-2.5")}>
      <div className="flex items-start justify-between gap-3">
        <div className={cn("flex min-w-0 flex-1 items-start gap-2.5", !selectable && "opacity-65")}>
          <Table2
            className={cn("mt-0.5 shrink-0 text-muted-foreground", compact ? "size-3.5" : "size-4")}
            aria-hidden="true"
          />

          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span
                className={cn("min-w-0 truncate font-medium text-foreground", compact ? "text-xs" : "text-sm")}
                title={activeVersion.dataset_name}
              >
                {activeVersion.dataset_name}
              </span>

              {versions.length > 1 ? (
                <Select
                  value={activeVersion.version_id}
                  onValueChange={(nextId) => {
                    setSelectedVersionId(nextId);
                    setPreviewOpen(false);
                  }}
                >
                  <SelectTrigger
                    size="sm"
                    aria-label={`Version for ${activeVersion.dataset_name}`}
                    className="h-5.5 gap-1 border-0 bg-muted/60 px-1.5 py-0 font-mono text-[10.5px] text-muted-foreground shadow-none hover:bg-muted hover:text-foreground"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start">
                    <SelectGroup>
                      {versions.map((version) => (
                        <SelectItem key={version.version_id} value={version.version_id} className="text-xs">
                          <span className="font-mono text-[11px]">{version.version_label}</span>
                          {loadedVersionIds.includes(version.version_id) && (
                            <span className="ml-1.5 text-[10.5px] text-emerald-700 dark:text-emerald-400">loaded</span>
                          )}
                          {!version.readable && (
                            <span className="ml-1.5 text-[10.5px] text-muted-foreground">(unreadable)</span>
                          )}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              ) : (
                <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground">
                  {activeVersion.version_label}
                </span>
              )}

              {activeVersion.readable && sealInfo.kind === "sealed_one" && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Badge variant="secondary" className="h-5 gap-1 px-1.5 font-normal text-[10.5px]">
                      <Lock className="size-3" aria-hidden="true" />
                      {sealInfo.badge}
                    </Badge>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="max-w-xs">
                    {sealInfo.explanation}
                  </TooltipContent>
                </Tooltip>
              )}

              {activeVersion.readable && sealInfo.kind === "sealed_several" && (
                <Badge
                  variant="outline"
                  className="h-5 gap-1 border-destructive/40 px-1.5 font-normal text-[10.5px] text-destructive"
                >
                  <Lock className="size-3" aria-hidden="true" />
                  {sealInfo.badge}
                </Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-muted-foreground text-xs">
              {dimsLine && <span className="tabular-nums">{dimsLine}</span>}
              {activeVersion.readable && (
                <button
                  type="button"
                  aria-expanded={previewOpen}
                  onClick={() => setPreviewOpen((prev) => !prev)}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-0.5 rounded-sm text-[11.5px] text-muted-foreground transition-colors hover:text-foreground",
                    FOCUS,
                  )}
                >
                  {previewOpen ? (
                    <ChevronDown className="size-3" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="size-3" aria-hidden="true" />
                  )}
                  <span>{previewOpen ? "Hide preview" : "Show preview"}</span>
                </button>
              )}
            </div>

            {unavailableReason && (
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11.5px] text-muted-foreground leading-snug">
                <span>{unavailableReason}</span>
                {showUploadLink && (
                  <Link
                    href={datasetDetailHref(projectId, activeVersion.dataset_id)}
                    className={cn(
                      "inline-flex items-center gap-0.5 font-medium text-foreground underline underline-offset-2 hover:text-foreground/80",
                      FOCUS,
                    )}
                  >
                    Upload again
                    <ArrowUpRight className="size-3" aria-hidden="true" />
                  </Link>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right action: per-item Load table -> green ✓ Loaded (hover: Remove). Hidden when unreadable/multi-sealed. */}
        {canAsk && selectable && (
          <div className="shrink-0 pt-0.5">
            {isLoaded ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                aria-label={`Remove ${activeVersion.dataset_name}`}
                onClick={() => void onRemoveVersion(activeVersion)}
                className="group/loaded h-7 whitespace-nowrap bg-emerald-500/10 px-2.5 font-medium text-emerald-700 text-xs hover:bg-destructive/10 hover:text-destructive focus-visible:bg-destructive/10 focus-visible:text-destructive dark:text-emerald-400"
              >
                {isItemBusy ? (
                  <>
                    <Spinner data-icon="inline-start" />
                    <span>Removing</span>
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1 group-hover/loaded:hidden group-focus-visible/loaded:hidden">
                      <Check className="size-3.5" aria-hidden="true" />
                      Loaded
                    </span>
                    <span className="hidden items-center gap-1 group-hover/loaded:inline-flex group-focus-visible/loaded:inline-flex">
                      <X className="size-3.5" aria-hidden="true" />
                      Remove
                    </span>
                  </>
                )}
              </Button>
            ) : (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy ? true : limitReached}
                onClick={() => void onLoadVersion(activeVersion)}
                className="h-7 whitespace-nowrap px-2.5 text-xs"
              >
                {isItemBusy && <Spinner data-icon="inline-start" />}
                Load table
              </Button>
            )}
          </div>
        )}
      </div>

      {previewOpen && activeVersion.readable && (
        <div className={compact ? "pl-6" : "pl-6.5"}>
          <TablePreviewSample
            projectId={projectId}
            source={activeVersion}
            cachedColumns={columnsByVersion?.get(activeVersion.version_id)}
          />
        </div>
      )}
    </div>
  );
}

/**
 * Shared Data Formulator-style dataset picker list used across:
 * - Assistant messages in the Explore chat (`compact = false`)
 * - Composer `@` mention popover (`compact = true`, `filterQuery` controlled)
 * - Composer Paperclip popover (`compact = true`, `searchable = true`)
 *
 * One light inline preview per dataset, no checkboxes, no outer bordered list box,
 * hairline dividers between datasets, and an inline 5-table limit note shown only when reached.
 */
export function ExploreTablePickerList({
  projectId,
  sources,
  loading,
  loadedVersionIds,
  canAsk,
  busyVersionId = null,
  busy = false,
  compact = false,
  searchable = false,
  filterQuery,
  maxHeightClass,
  columnsByVersion,
  onLoadVersion,
  onRemoveVersion,
  onUploadFile,
  onImportFromConnection,
}: {
  projectId: string;
  sources: readonly ExploreSource[];
  loading: boolean;
  loadedVersionIds: readonly string[];
  canAsk: boolean;
  busyVersionId?: string | null;
  busy?: boolean;
  compact?: boolean;
  searchable?: boolean;
  filterQuery?: string;
  maxHeightClass?: string;
  columnsByVersion?: ReadonlyMap<string, readonly string[]>;
  onLoadVersion: (source: ExploreSource) => Promise<void> | void;
  onRemoveVersion: (source: ExploreSource) => Promise<void> | void;
  onUploadFile?: () => void;
  onImportFromConnection?: () => void;
}) {
  const [internalQuery, setInternalQuery] = useState("");
  const effectiveQuery = filterQuery ?? internalQuery;

  const groups = useMemo(() => groupExploreSources(sources), [sources]);
  const filteredGroups = useMemo(() => filterExploreSourceGroups(groups, effectiveQuery), [groups, effectiveQuery]);
  const limitReached = isTableLimitReached(loadedVersionIds);

  return (
    <TooltipProvider>
      <div className="flex flex-col gap-2">
        {searchable && (
          <InputGroup>
            <InputGroupAddon align="inline-start">
              <Search aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              value={internalQuery}
              onChange={(event) => setInternalQuery(event.target.value)}
              placeholder="Search datasets…"
              aria-label="Search datasets"
            />
          </InputGroup>
        )}

        {loading && (
          <div role="status" aria-label="Loading datasets" className="flex flex-col gap-2 py-1">
            <Skeleton className="h-10 w-full rounded-md" />
            <Skeleton className="h-10 w-full rounded-md" />
          </div>
        )}

        {!loading && sources.length === 0 && (
          <Empty className="border-0 bg-transparent p-4">
            <EmptyHeader>
              <Database className="size-5 text-muted-foreground" aria-hidden="true" />
              <EmptyTitle className="text-sm">No platform datasets available</EmptyTitle>
              <EmptyDescription className="text-xs">
                {canAsk && (onUploadFile || onImportFromConnection)
                  ? "Upload a file or import from a data connection to add a dataset and load it here."
                  : "Upload or import a dataset to platform storage in the project library first, then return here to explore it."}
              </EmptyDescription>
            </EmptyHeader>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {canAsk && onUploadFile && (
                <Button type="button" size="sm" variant="outline" onClick={onUploadFile}>
                  <Upload data-icon="inline-start" />
                  Upload a file
                </Button>
              )}
              {canAsk && onImportFromConnection && (
                <Button type="button" size="sm" variant="outline" onClick={onImportFromConnection}>
                  <Plug data-icon="inline-start" />
                  Import from a connection
                </Button>
              )}
              {(!canAsk || (!onUploadFile && !onImportFromConnection)) && (
                <Button asChild size="sm" variant="outline">
                  <Link href={datasetsListHref(projectId)}>
                    Open Datasets
                    <ArrowUpRight data-icon="inline-end" />
                  </Link>
                </Button>
              )}
            </div>
          </Empty>
        )}

        {!loading && sources.length > 0 && filteredGroups.length === 0 && (
          <p className="py-4 text-center text-muted-foreground text-xs">
            No datasets match &ldquo;{effectiveQuery.trim()}&rdquo;.
          </p>
        )}

        {!loading && filteredGroups.length > 0 && (
          <div
            className={cn(
              "flex flex-col divide-y divide-border/70",
              maxHeightClass && `overflow-y-auto overscroll-contain pr-1 ${maxHeightClass}`,
            )}
          >
            {filteredGroups.map((group) => (
              <InlineTablePreviewItem
                key={group.datasetId}
                projectId={projectId}
                group={group}
                loadedVersionIds={loadedVersionIds}
                canAsk={canAsk}
                busyVersionId={busyVersionId}
                busy={busy}
                compact={compact}
                columnsByVersion={columnsByVersion}
                onLoadVersion={onLoadVersion}
                onRemoveVersion={onRemoveVersion}
              />
            ))}
          </div>
        )}

        {canAsk && sources.length > 0 && (onUploadFile ?? onImportFromConnection) && (
          <div className="flex flex-wrap items-center gap-1.5 border-border/70 border-t pt-2">
            {onUploadFile && (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={busy}
                onClick={onUploadFile}
                className="h-7 whitespace-nowrap px-2 text-muted-foreground text-xs hover:text-foreground"
              >
                <Upload data-icon="inline-start" />
                Upload a file
              </Button>
            )}
            {onImportFromConnection && (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={busy}
                onClick={onImportFromConnection}
                className="h-7 whitespace-nowrap px-2 text-muted-foreground text-xs hover:text-foreground"
              >
                <Plug data-icon="inline-start" />
                Import from a connection
              </Button>
            )}
          </div>
        )}

        {limitReached && (
          <p className="text-[11.5px] text-muted-foreground leading-snug">
            Limit of {MAX_EXPLORE_SOURCES} tables reached for this session. Remove a table to load another.
          </p>
        )}
      </div>
    </TooltipProvider>
  );
}
