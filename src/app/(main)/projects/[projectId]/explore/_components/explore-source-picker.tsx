"use client";

import { type ReactNode, useEffect, useMemo, useState } from "react";

import Link from "next/link";

import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import {
  AlertCircle,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Database,
  FileText,
  Info,
  Lock,
  Package,
  Plug,
  RotateCcw,
  Search,
  Table2,
  Trash2,
  Upload,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { FieldLegend, FieldSet } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { PACKAGE_RESOURCE_ROLES, type PackageResourceRole } from "@/lib/api/services/dataset-package-schemas";
import { fetchDatasets } from "@/lib/api/services/fetch-datasets";
import type { ExploreSource } from "@/lib/api/services/fetch-explore";
import type { PaperIndexItem } from "@/lib/api/services/fetch-papers";
import type { DocumentClassificationType, ProjectFileItem } from "@/lib/api/services/fetch-project-files";

import { PackageBadge, ResourceRoleBadge } from "../../_components/dataset-package-badge";
import { useDatasetVersionPreview } from "../../_components/dataset-sheet-utils";
import {
  DocumentClassificationPopover,
  DocumentClassificationRow,
} from "../../_components/document-classification-control";
import { datasetDetailHref, datasetsListHref } from "../../workspaces/_components/data-studio/data-studio-errors";
import {
  allGroupVersions,
  countLoadedTables,
  type ExploreSourceGroup,
  filterExploreSourceGroups,
  formatTableDimensionsLine,
  getExploreSourceResources,
  getSourceDisabledReason,
  getSourceSealInfo,
  getSourceUnavailableReason,
  groupExploreSources,
  inferPreviewColumnMark,
  isPackageExploreSource,
  isSourceSelectable,
  isSourceUnreadable,
  isTableLimitReached,
  isUncombinedCollectionSource,
  MAX_EXPLORE_TABLES,
  resolveAutoSelectedCollectionResource,
  resolveInitialGroupVersionId,
} from "./explore-model";
import {
  formatPaperProfilePreviewLine,
  getPaperDisplayTitle,
  getPaperStatusMeta,
  isPaperSelectable,
  PAPER_AI_NOTICE,
  type PaperStatusDotTone,
} from "./explore-papers";
import type { ColumnMark } from "./thread-tree";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";
const REDACTED = "[REDACTED]";
const MASKED_LABEL = "Hidden to protect personal data";
const SAMPLE_ROW_LIMIT = 5;
const numberFormat = new Intl.NumberFormat("en-US");
const KNOWN_PACKAGE_ROLES = new Set<string>(PACKAGE_RESOURCE_ROLES);

function isKnownPackageRole(role: string | null | undefined): role is PackageResourceRole {
  return typeof role === "string" && KNOWN_PACKAGE_ROLES.has(role);
}

function ExploreResourceRolePill({ role }: { role: string | null | undefined }) {
  const trimmed = role?.trim();
  if (!trimmed) return null;
  if (isKnownPackageRole(trimmed)) {
    return <ResourceRoleBadge role={trimmed} className="h-4 px-1.5 text-[10px]" />;
  }
  return (
    <Badge variant="outline" className="h-4 shrink-0 px-1.5 font-normal text-[10px]">
      {trimmed}
    </Badge>
  );
}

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
  allSources = [],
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
  allSources?: readonly ExploreSource[];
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
  const isPackage = isPackageExploreSource(activeVersion);
  const packageResources = useMemo(() => getExploreSourceResources(activeVersion), [activeVersion]);
  const isUncombinedCollection = isUncombinedCollectionSource(activeVersion);
  const soleCollectionResource = resolveAutoSelectedCollectionResource(activeVersion);
  const unreadable = isSourceUnreadable(activeVersion);
  const selectable = isSourceSelectable(activeVersion);
  const sealInfo = getSourceSealInfo(activeVersion);
  const dimsLine = formatTableDimensionsLine(activeVersion);
  const isItemBusy = busyVersionId === activeVersion.version_id;
  const showUploadLink =
    unreadable &&
    (activeVersion.reason === "DATASET_FILE_MISSING" ||
      activeVersion.reason === "PARENT_UNREADABLE" ||
      activeVersion.reason === "PACKAGE_FILE_MISSING" ||
      activeVersion.reason === "RESOURCE_FILE_MISSING");

  const unavailableReason = getSourceUnavailableReason(activeVersion);
  const capacityDisabledReason =
    !isLoaded && selectable ? getSourceDisabledReason(activeVersion, loadedVersionIds, allSources) : null;
  let loadLabel = "Load table";
  if (isUncombinedCollection) {
    loadLabel = soleCollectionResource ? "Load table" : "Choose table";
  } else if (isPackage) {
    loadLabel = "Load package";
  }

  let actionControl: ReactNode = null;
  if (canAsk && selectable) {
    if (isLoaded) {
      actionControl = (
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
      );
    } else if (capacityDisabledReason) {
      actionControl = (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled
                className="h-7 whitespace-nowrap px-2.5 text-xs"
              >
                {loadLabel}
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-xs">
            {capacityDisabledReason}
          </TooltipContent>
        </Tooltip>
      );
    } else {
      actionControl = (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => void onLoadVersion(activeVersion)}
          className="h-7 whitespace-nowrap px-2.5 text-xs"
        >
          {isItemBusy && <Spinner data-icon="inline-start" />}
          {loadLabel}
        </Button>
      );
    }
  }

  return (
    <div className={cn("flex flex-col", compact ? "py-2" : "py-2.5")}>
      <div className="flex items-start justify-between gap-3">
        <div className={cn("flex min-w-0 flex-1 items-start gap-2.5", !selectable && "opacity-65")}>
          {isPackage ? (
            <Package
              className={cn("mt-0.5 shrink-0 text-muted-foreground", compact ? "size-3.5" : "size-4")}
              aria-hidden="true"
            />
          ) : (
            <Table2
              className={cn("mt-0.5 shrink-0 text-muted-foreground", compact ? "size-3.5" : "size-4")}
              aria-hidden="true"
            />
          )}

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
                          {isSourceUnreadable(version) && (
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

              {isPackage && (
                <PackageBadge
                  count={packageResources.length > 0 ? packageResources.length : null}
                  className="h-5 px-1.5 text-[10.5px]"
                />
              )}

              {!unreadable && sealInfo.kind === "sealed_one" && (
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

              {!unreadable && sealInfo.kind === "sealed_several" && (
                <Badge
                  variant="outline"
                  className="h-5 gap-1 border-destructive/40 px-1.5 font-normal text-[10.5px] text-destructive"
                >
                  <Lock className="size-3" aria-hidden="true" />
                  {sealInfo.badge}
                </Badge>
              )}
            </div>

            {isPackage ? (
              packageResources.length > 0 && (
                <ul
                  aria-label={`Resources in ${activeVersion.dataset_name}`}
                  className="mt-1 flex flex-col gap-1 rounded-lg bg-muted/30 px-2 py-1.5 ring-1 ring-border/60"
                >
                  {packageResources.map((resource) => (
                    <li
                      key={resource.name}
                      className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px]"
                    >
                      <Table2 className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="min-w-0 truncate font-mono text-foreground" title={resource.name}>
                        {resource.name}
                      </span>
                      <ExploreResourceRolePill role={resource.role} />
                      {typeof resource.row_count === "number" && Number.isFinite(resource.row_count) && (
                        <span className="ml-auto shrink-0 text-muted-foreground tabular-nums">
                          {numberFormat.format(resource.row_count)} {resource.row_count === 1 ? "row" : "rows"}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )
            ) : (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-muted-foreground text-xs">
                {dimsLine && <span className="tabular-nums">{dimsLine}</span>}
                {!unreadable && (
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
            )}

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

        {/* Right action: per-item Load table/package -> green ✓ Loaded (hover: Remove). Hidden when unreadable/multi-sealed. */}
        {actionControl && <div className="shrink-0 pt-0.5">{actionControl}</div>}
      </div>

      {!isPackage && previewOpen && !unreadable && (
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
  onSelectDatasetResource?: (source: ExploreSource, resourceName: string) => Promise<void> | void;
  onUploadFile?: () => void;
  onImportFromConnection?: () => void;
}) {
  const [internalQuery, setInternalQuery] = useState("");
  const effectiveQuery = filterQuery ?? internalQuery;

  const groups = useMemo(() => groupExploreSources(sources), [sources]);
  const filteredGroups = useMemo(() => filterExploreSourceGroups(groups, effectiveQuery), [groups, effectiveQuery]);
  const limitReached = isTableLimitReached(loadedVersionIds, sources);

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
                allSources={sources}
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
            Limit of {MAX_EXPLORE_TABLES} tables reached for this session. Remove a table to load another.
          </p>
        )}
      </div>
    </TooltipProvider>
  );
}

const PAPER_DOT_COLOR: Record<PaperStatusDotTone, string> = {
  ready: "bg-emerald-500",
  pending: "bg-amber-500",
  error: "bg-destructive",
  working: "bg-sky-500",
  muted: "bg-muted-foreground/50",
};

function PaperStatusDot({ tone, inProgress }: { tone: PaperStatusDotTone; inProgress: boolean }) {
  if (tone === "working" && inProgress) {
    return <Spinner className="size-3 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />;
  }
  return <span className={cn("size-2 shrink-0 rounded-full", PAPER_DOT_COLOR[tone])} aria-hidden="true" />;
}

/** One dataset row inside the unified NotebookLM-style Sources panel with a checkbox. */
function DatasetCheckboxRow({
  projectId,
  group,
  allSources,
  loadedVersionIds,
  datasetResources,
  hasPackages = false,
  canAsk,
  busyVersionId,
  busy,
  onLoadVersion,
  onRemoveVersion,
  onSelectDatasetResource,
}: {
  projectId: string;
  group: ExploreSourceGroup;
  allSources: readonly ExploreSource[];
  loadedVersionIds: readonly string[];
  datasetResources?: Record<string, string[]>;
  hasPackages?: boolean;
  canAsk: boolean;
  busyVersionId: string | null;
  busy: boolean;
  onLoadVersion: (source: ExploreSource) => Promise<void> | void;
  onRemoveVersion: (source: ExploreSource) => Promise<void> | void;
  onSelectDatasetResource?: (source: ExploreSource, resourceName: string) => Promise<void> | void;
}) {
  const versions = useMemo(() => allGroupVersions(group), [group]);
  const [selectedVersionId, setSelectedVersionId] = useState<string>(() =>
    resolveInitialGroupVersionId(group, loadedVersionIds),
  );
  const [resourcesExpanded, setResourcesExpanded] = useState(false);

  useEffect(() => {
    if (!versions.some((v) => v.version_id === selectedVersionId)) {
      setSelectedVersionId(resolveInitialGroupVersionId(group, loadedVersionIds));
    }
  }, [group, loadedVersionIds, selectedVersionId, versions]);

  const activeVersion = versions.find((v) => v.version_id === selectedVersionId) ?? group.primary;
  const isLoaded = loadedVersionIds.includes(activeVersion.version_id);
  const isPackage = isPackageExploreSource(activeVersion);
  const packageResources = useMemo(() => getExploreSourceResources(activeVersion), [activeVersion]);
  const unreadable = isSourceUnreadable(activeVersion);
  const selectable = isSourceSelectable(activeVersion);
  const selectedResourceNames = datasetResources?.[activeVersion.version_id] ?? [];
  const isUncombinedCollection = isUncombinedCollectionSource(activeVersion);
  const soleCollectionResource = resolveAutoSelectedCollectionResource(activeVersion);
  const needsResourceSelection = isLoaded && isUncombinedCollection && selectedResourceNames.length === 0;
  const showCollectionTablePicker = Boolean(
    isPackage &&
      onSelectDatasetResource &&
      selectable &&
      (isUncombinedCollection ? packageResources.length >= 1 : packageResources.length > 1),
  );
  const tablesVisible =
    showCollectionTablePicker &&
    (resourcesExpanded ||
      needsResourceSelection ||
      (isLoaded && (selectedResourceNames.length > 0 || (isUncombinedCollection && packageResources.length > 1))));
  const sealInfo = getSourceSealInfo(activeVersion);
  const dimsLine = formatTableDimensionsLine(activeVersion);
  const isItemBusy = busyVersionId === activeVersion.version_id;
  const unavailableReason = getSourceUnavailableReason(activeVersion);
  const capacityDisabledReason =
    !isLoaded && selectable
      ? getSourceDisabledReason(activeVersion, loadedVersionIds, allSources, datasetResources)
      : null;
  const checkboxDisabled = !canAsk || busy || (!isLoaded && (!selectable || Boolean(capacityDisabledReason)));
  const showUploadLink =
    unreadable &&
    (activeVersion.reason === "DATASET_FILE_MISSING" ||
      activeVersion.reason === "PARENT_UNREADABLE" ||
      activeVersion.reason === "PACKAGE_FILE_MISSING" ||
      activeVersion.reason === "RESOURCE_FILE_MISSING");

  const handleToggle = () => {
    if (checkboxDisabled) return;
    if (!isLoaded) {
      if (soleCollectionResource && onSelectDatasetResource) {
        void onSelectDatasetResource(activeVersion, soleCollectionResource);
        return;
      }
      if (isUncombinedCollection && packageResources.length > 1 && onSelectDatasetResource) {
        setResourcesExpanded((prev) => !prev);
        return;
      }
      void onLoadVersion(activeVersion);
    } else {
      void onRemoveVersion(activeVersion);
    }
  };

  const showErrorDot = unreadable || sealInfo.kind === "sealed_several";

  const selectButton = (
    <button
      id={`source-ds-${activeVersion.version_id}`}
      type="button"
      aria-pressed={isLoaded}
      disabled={checkboxDisabled}
      aria-label={`Select dataset ${activeVersion.dataset_name}`}
      onClick={handleToggle}
      className={cn(
        "flex min-w-0 flex-1 items-center gap-2.5 rounded-lg text-left outline-none disabled:cursor-not-allowed disabled:opacity-60",
        !checkboxDisabled && "cursor-pointer",
        FOCUS,
      )}
    >
      <span
        className={cn(
          "grid size-7 shrink-0 place-items-center rounded-lg transition-colors",
          isLoaded
            ? "bg-teal-500/15 text-teal-700 ring-1 ring-teal-500/30 dark:bg-teal-500/20 dark:text-teal-300 dark:ring-teal-500/35"
            : "bg-muted/70 text-muted-foreground group-hover/row:text-teal-700 dark:group-hover/row:text-teal-300",
        )}
        aria-hidden="true"
      >
        {isPackage ? <Package className="size-3.5" /> : <Table2 className="size-3.5" />}
      </span>

      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span
          className={cn(
            "min-w-0 truncate font-medium text-[13px] leading-tight",
            selectable ? "text-foreground" : "text-foreground/75",
          )}
          title={activeVersion.dataset_name}
        >
          {activeVersion.dataset_name}
        </span>

        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground">
          {versions.length <= 1 && (
            <span className="shrink-0 font-mono text-[10px]">{activeVersion.version_label}</span>
          )}

          {isPackage ? (
            <>
              <PackageBadge
                count={packageResources.length > 0 ? packageResources.length : null}
                className="h-4 px-1 text-[10px]"
              />
              {isLoaded && selectedResourceNames.length > 0 && (
                <span className="truncate font-mono text-[10.5px] text-teal-700 dark:text-teal-300">
                  {selectedResourceNames[0]}
                </span>
              )}
              {needsResourceSelection && (
                <span className="truncate font-medium text-[10.5px] text-amber-700 dark:text-amber-300">
                  Select a table
                </span>
              )}
            </>
          ) : (
            <>
              {hasPackages && (
                <Badge
                  variant="outline"
                  className="h-4 border-border/70 px-1 font-normal text-[10px] text-muted-foreground"
                >
                  Dataset
                </Badge>
              )}
              {dimsLine && <span className="truncate tabular-nums">{dimsLine}</span>}
            </>
          )}

          {!unreadable && sealInfo.kind === "sealed_one" && (
            <Badge variant="secondary" className="h-4 gap-0.5 px-1 font-normal text-[10px]">
              <Lock className="size-2.5" aria-hidden="true" />
              Sealed
            </Badge>
          )}

          {!unreadable && sealInfo.kind === "sealed_several" && (
            <Badge
              variant="outline"
              className="h-4 gap-0.5 border-destructive/40 px-1 font-normal text-[10px] text-destructive"
            >
              <Lock className="size-2.5" aria-hidden="true" />
              {sealInfo.badge}
            </Badge>
          )}
        </span>
      </span>
    </button>
  );

  return (
    <div
      data-source-layout={isPackage ? "package" : "dataset"}
      data-selected={isLoaded ? "true" : undefined}
      className={cn(
        "group/row flex min-w-0 flex-col gap-1 rounded-xl px-2 py-1.5 transition-colors duration-150",
        isLoaded
          ? "bg-teal-500/8 ring-1 ring-teal-500/25 dark:bg-teal-500/12 dark:ring-teal-500/30"
          : "hover:bg-muted/45",
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        {capacityDisabledReason ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="flex min-w-0 flex-1">{selectButton}</span>
            </TooltipTrigger>
            <TooltipContent side="right" className="max-w-xs">
              {capacityDisabledReason}
            </TooltipContent>
          </Tooltip>
        ) : (
          selectButton
        )}

        {versions.length > 1 && (
          <Select
            value={activeVersion.version_id}
            onValueChange={(nextId) => {
              setSelectedVersionId(nextId);
              setResourcesExpanded(false);
            }}
          >
            <SelectTrigger
              size="sm"
              aria-label={`Version for ${activeVersion.dataset_name}`}
              className="h-5.5 shrink-0 gap-0.5 border-0 bg-muted/70 px-1.5 py-0 font-mono text-[10.5px] text-muted-foreground shadow-none hover:bg-muted hover:text-foreground"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              <SelectGroup>
                {versions.map((version) => (
                  <SelectItem key={version.version_id} value={version.version_id} className="text-xs">
                    <span className="font-mono text-[11px]">{version.version_label}</span>
                    {loadedVersionIds.includes(version.version_id) && (
                      <span className="ml-1.5 text-[10.5px] text-emerald-700 dark:text-emerald-400">selected</span>
                    )}
                    {isSourceUnreadable(version) && (
                      <span className="ml-1.5 text-[10.5px] text-muted-foreground">(unreadable)</span>
                    )}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        )}

        <span className="flex size-5 shrink-0 items-center justify-center" aria-hidden="true">
          {isItemBusy && <Spinner className="size-3.5 text-muted-foreground" />}
          {!isItemBusy && showErrorDot && <span className="size-2 rounded-full bg-destructive" />}
          {!isItemBusy && !showErrorDot && isLoaded && <Check className="size-4 text-teal-600 dark:text-teal-400" />}
          {!isItemBusy &&
            !showErrorDot &&
            !isLoaded &&
            isUncombinedCollection &&
            !soleCollectionResource &&
            showCollectionTablePicker && (
              <ChevronDown
                className={cn(
                  "size-3.5 text-muted-foreground transition-transform motion-reduce:transition-none",
                  tablesVisible && "rotate-180",
                )}
              />
            )}
        </span>
      </div>

      {showCollectionTablePicker && !tablesVisible && !isUncombinedCollection && (
        <button
          type="button"
          onClick={() => setResourcesExpanded(true)}
          className={cn(
            "flex items-center gap-1 self-start rounded pl-9.5 text-[11px] text-muted-foreground hover:text-foreground",
            FOCUS,
          )}
        >
          <ChevronRight className="size-3 shrink-0" aria-hidden="true" />
          <span>Choose a single table ({packageResources.length})</span>
        </button>
      )}

      {tablesVisible && onSelectDatasetResource && (
        <div
          data-collection-tables={activeVersion.version_id}
          className="mt-0.5 ml-3.5 flex flex-col gap-1 border-border/60 border-l pl-3"
        >
          <span
            className={cn(
              "text-[10.5px]",
              needsResourceSelection ? "font-medium text-amber-700 dark:text-amber-300" : "text-muted-foreground",
            )}
          >
            {(() => {
              if (needsResourceSelection) return "Select a table from this collection before asking";
              if (!isUncombinedCollection) return "Select 1 table from this package";
              return packageResources.length === 1
                ? "Collection table · 1 table selected when active"
                : "Uncombined collection · select 1 table to explore";
            })()}
          </span>
          <div className="flex flex-col gap-0.5">
            {packageResources.map((res) => {
              const isSelectedResource = isLoaded && selectedResourceNames.includes(res.name);
              return (
                <button
                  key={res.name}
                  type="button"
                  disabled={!canAsk || busy}
                  aria-pressed={isSelectedResource}
                  onClick={() => {
                    if (isSelectedResource) {
                      void onRemoveVersion(activeVersion);
                      return;
                    }
                    void onSelectDatasetResource(activeVersion, res.name);
                  }}
                  className={cn(
                    "flex min-w-0 cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                    isSelectedResource
                      ? "bg-teal-500/12 font-medium text-teal-800 ring-1 ring-teal-500/25 dark:bg-teal-500/18 dark:text-teal-200 dark:ring-teal-500/35"
                      : "text-foreground/85 hover:bg-muted/60",
                    FOCUS,
                  )}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <Table2 className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="truncate font-mono text-[11.5px]">{res.name}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {typeof res.row_count === "number" && (
                      <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                        {numberFormat.format(res.row_count)} rows
                      </span>
                    )}
                    {isSelectedResource && (
                      <Check className="size-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {unavailableReason && (
        <div className="flex flex-wrap items-center gap-1.5 pl-9.5 text-[11px] text-muted-foreground leading-snug">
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
  );
}

/** One paper row inside the unified NotebookLM-style Sources panel with checkbox, status dot, and profile preview. */
function PaperCheckboxRow({
  projectId,
  paper,
  papersEnabled,
  isChecked,
  canAsk,
  busy,
  isItemBusy,
  onToggle,
  onOpenPaper,
  onReindexPaper,
  onRemovePaperFromIndex,
}: {
  projectId: string;
  paper: PaperIndexItem;
  papersEnabled: boolean;
  isChecked: boolean;
  canAsk: boolean;
  busy: boolean;
  isItemBusy: boolean;
  onToggle: (nextChecked: boolean) => void;
  onOpenPaper?: (paper: PaperIndexItem) => void;
  onReindexPaper?: (paper: PaperIndexItem) => Promise<void> | void;
  onRemovePaperFromIndex?: (paper: PaperIndexItem) => Promise<void> | void;
}) {
  const title = getPaperDisplayTitle(paper);
  const meta = getPaperStatusMeta(paper);
  const profileLine = formatPaperProfilePreviewLine(paper);
  const checkboxDisabled = !canAsk || busy || (!isChecked && !meta.checkable);
  const canRemoveIndex =
    canAsk &&
    onRemovePaperFromIndex &&
    (paper.status === "ready" || paper.status === "searchable" || paper.status === "failed");
  const classification = paper.classification;

  return (
    <div
      className={cn(
        "group/row flex min-w-0 flex-col gap-1 rounded-xl px-2 py-1.5 transition-colors duration-150",
        isChecked
          ? "bg-violet-500/8 ring-1 ring-violet-500/25 dark:bg-violet-500/12 dark:ring-violet-500/30"
          : "hover:bg-muted/45",
      )}
      data-paper-status={paper.status}
      data-selected={isChecked ? "true" : undefined}
    >
      <div className="flex min-w-0 items-center gap-2">
        <button
          id={`source-paper-${paper.project_file_id}`}
          type="button"
          aria-pressed={isChecked}
          disabled={checkboxDisabled}
          aria-label={`Select paper ${title}`}
          onClick={() => {
            if (!checkboxDisabled) onToggle(!isChecked);
          }}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-2.5 rounded-lg text-left outline-none disabled:cursor-not-allowed disabled:opacity-60",
            !checkboxDisabled && "cursor-pointer",
            FOCUS,
          )}
        >
          <span
            className={cn(
              "grid size-7 shrink-0 place-items-center rounded-lg transition-colors",
              isChecked
                ? "bg-violet-500/15 text-violet-700 ring-1 ring-violet-500/30 dark:bg-violet-500/20 dark:text-violet-300 dark:ring-violet-500/35"
                : "bg-muted/70 text-muted-foreground group-hover/row:text-violet-700 dark:group-hover/row:text-violet-300",
            )}
            aria-hidden="true"
          >
            <FileText className="size-3.5" />
          </span>

          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="min-w-0 truncate font-medium text-[13px] text-foreground leading-tight" title={title}>
              {title}
            </span>

            {profileLine ? (
              <span className="truncate text-[11px] text-muted-foreground" title={profileLine}>
                {profileLine}
              </span>
            ) : (
              paper.status !== "ready" && (
                <span className="text-[11px] text-muted-foreground tabular-nums">{meta.label}</span>
              )
            )}

            {meta.profilePending && profileLine && (
              <span className="text-[10.5px] text-muted-foreground">Profile pending</span>
            )}

            {meta.profileFailed && (
              <span className="flex items-center gap-1 text-[10.5px] text-amber-700 leading-snug dark:text-amber-400">
                <AlertCircle className="size-3 shrink-0" aria-hidden="true" />
                <span className="truncate" title={paper.profile_error ?? undefined}>
                  Profile unavailable{paper.profile_error ? `: ${paper.profile_error}` : ""}
                </span>
              </span>
            )}
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          {classification && (
            <DocumentClassificationPopover
              projectId={projectId}
              fileId={paper.project_file_id}
              filename={paper.filename ?? title}
              classification={classification}
              canWrite={canAsk}
              papersEnabled={papersEnabled}
              align="end"
            />
          )}

          {onOpenPaper && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Open ${title}`}
                  onClick={() => onOpenPaper(paper)}
                  className="size-6 shrink-0 text-muted-foreground opacity-70 transition-opacity hover:text-foreground group-focus-within/row:opacity-100 group-hover/row:opacity-100"
                >
                  <ArrowUpRight className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">Open source guide &amp; PDF</TooltipContent>
            </Tooltip>
          )}

          {canRemoveIndex && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled={busy || isItemBusy}
                  aria-label={`Remove ${title} from index`}
                  onClick={() => void onRemovePaperFromIndex(paper)}
                  className="size-6 shrink-0 text-muted-foreground opacity-70 transition-opacity hover:text-destructive group-focus-within/row:opacity-100 group-hover/row:opacity-100"
                >
                  <Trash2 />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">Remove from index (keeps project file)</TooltipContent>
            </Tooltip>
          )}

          <span className="flex size-5 shrink-0 items-center justify-center">
            {isItemBusy && <Spinner className="size-3.5 text-muted-foreground" aria-hidden="true" />}
            {!isItemBusy && paper.status !== "ready" && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span role="img" className="inline-flex items-center" aria-label={`Status: ${meta.label}`}>
                    <PaperStatusDot tone={meta.tone} inProgress={meta.inProgress} />
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top">{meta.label}</TooltipContent>
              </Tooltip>
            )}
            {!isItemBusy && paper.status === "ready" && isChecked && (
              <Check className="size-4 text-violet-600 dark:text-violet-400" aria-hidden="true" />
            )}
          </span>
        </div>
      </div>

      {paper.status === "failed" && (
        <div className="mt-0.5 flex flex-wrap items-center gap-2 pl-9.5">
          <p className="min-w-0 flex-1 text-[11px] text-destructive leading-snug">
            {paper.error?.trim() || "Indexing failed."}
          </p>
          {canAsk && onReindexPaper && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={busy || isItemBusy}
              onClick={() => void onReindexPaper(paper)}
              className="h-6 shrink-0 whitespace-nowrap px-2 text-[11px]"
            >
              {isItemBusy ? <Spinner data-icon="inline-start" /> : <RotateCcw data-icon="inline-start" />}
              Retry
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Unified NotebookLM-style Sources panel with two checkbox groups (Datasets, Papers):
 * - Checked items directly define the session's `dataset_version_ids` and `paper_file_ids`.
 * - Papers group has "Select all", per-paper status dots (`queued`, `parsing`, `embedding`, `searchable`,
 *   `profiling`, `ready`, `failed` with reason + Retry), profile field/topics line, third-party notice,
 *   and an Upload button using the project file upload (auto-indexing on backend, no manual Index dialog).
 * - Hides the Papers group completely when `papersEnabled` is false.
 */
export function ExploreSourcePicker({
  projectId,
  papersEnabled,
  datasetsHeader,
  sources,
  sourcesLoading,
  loadedVersionIds,
  datasetResources,
  papers,
  papersLoading,
  loadedPaperFileIds,
  projectDocuments = [],
  canAsk,
  busyVersionId = null,
  busyPaperId = null,
  uploadingPaper = false,
  busy = false,
  searchable = true,
  externalQuery,
  section = "all",
  hideSectionHeader = false,
  onLoadVersion,
  onRemoveVersion,
  onSelectDatasetResource,
  onUploadFile,
  onImportFromConnection,
  onLoadPaper,
  onRemovePaper,
  onSelectAllPapers,
  onUploadPaper,
  onReindexPaper,
  onRemovePaperFromIndex,
  onOpenPaper,
  onConfirmDocumentClassification,
  onRequestDocumentClassification,
}: {
  projectId: string;
  papersEnabled: boolean;
  datasetsHeader?: ReactNode;
  sources: readonly ExploreSource[];
  sourcesLoading: boolean;
  loadedVersionIds: readonly string[];
  datasetResources?: Record<string, string[]>;
  papers: readonly PaperIndexItem[];
  papersLoading: boolean;
  loadedPaperFileIds: readonly string[];
  projectDocuments?: readonly ProjectFileItem[];
  canAsk: boolean;
  busyVersionId?: string | null;
  busyPaperId?: string | null;
  uploadingPaper?: boolean;
  busy?: boolean;
  searchable?: boolean;
  /** Optional external filter string driven by a parent search bar. */
  externalQuery?: string;
  /** Optional section filter when rendered inside tabbed composer popover / mobile sheet. */
  section?: "all" | "datasets" | "documents";
  /** Hides the inner section title row when the parent tab bar already provides section context & actions. */
  hideSectionHeader?: boolean;
  onLoadVersion: (source: ExploreSource) => Promise<void> | void;
  onRemoveVersion: (source: ExploreSource) => Promise<void> | void;
  onSelectDatasetResource?: (source: ExploreSource, resourceName: string) => Promise<void> | void;
  onUploadFile?: () => void;
  onImportFromConnection?: () => void;
  onLoadPaper: (paper: PaperIndexItem) => Promise<void> | void;
  onRemovePaper: (paper: PaperIndexItem) => Promise<void> | void;
  onSelectAllPapers?: (nextPaperFileIds: string[]) => Promise<void> | void;
  onUploadPaper?: () => void;
  onReindexPaper?: (paper: PaperIndexItem) => Promise<void> | void;
  onRemovePaperFromIndex?: (paper: PaperIndexItem) => Promise<void> | void;
  onOpenPaper?: (paper: PaperIndexItem) => void;
  onConfirmDocumentClassification?: (
    fileId: string,
    type: DocumentClassificationType,
    filename: string,
  ) => Promise<void> | void;
  onRequestDocumentClassification?: (fileId: string, filename: string) => Promise<void> | void;
}) {
  const [internalQuery, setInternalQuery] = useState("");
  const query = externalQuery ?? internalQuery;
  const [showOtherDocs, setShowOtherDocs] = useState(false);
  const datasetGroups = useMemo(() => groupExploreSources(sources), [sources]);
  const filteredDatasetGroups = useMemo(() => filterExploreSourceGroups(datasetGroups, query), [datasetGroups, query]);
  const loadedTableCount = useMemo(
    () => countLoadedTables(loadedVersionIds, sources, datasetResources),
    [datasetResources, loadedVersionIds, sources],
  );
  const hasPackages = useMemo(() => sources.some((source) => isPackageExploreSource(source)), [sources]);
  const missingVersionIds = loadedVersionIds.filter((id) => !sources.some((source) => source.version_id === id));
  const limitReached = loadedTableCount >= MAX_EXPLORE_TABLES;

  const projectDocumentsById = useMemo(() => new Map(projectDocuments.map((doc) => [doc.id, doc])), [projectDocuments]);

  // Merge project-file classification onto indexed papers and exclude any confirmed as "other".
  const enrichedPapers = useMemo(
    () =>
      papers.map((paper) => {
        const mergedClassification =
          paper.classification ?? projectDocumentsById.get(paper.project_file_id)?.classification;
        return mergedClassification !== undefined ? { ...paper, classification: mergedClassification } : paper;
      }),
    [papers, projectDocumentsById],
  );

  const visiblePapers = useMemo(
    () => enrichedPapers.filter((paper) => paper.classification?.confirmed_type !== "other"),
    [enrichedPapers],
  );
  const visiblePaperFileIds = useMemo(
    () => new Set(visiblePapers.map((paper) => paper.project_file_id)),
    [visiblePapers],
  );

  const filteredPapers = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return visiblePapers;
    return visiblePapers.filter((paper) => {
      const title = getPaperDisplayTitle(paper).toLowerCase();
      const filename = paper.filename?.toLowerCase() ?? "";
      const preview = formatPaperProfilePreviewLine(paper)?.toLowerCase() ?? "";
      return title.includes(needle) || filename.includes(needle) || preview.includes(needle);
    });
  }, [visiblePapers, query]);

  const { reviewDocuments, otherDocuments } = useMemo(() => {
    const review: ProjectFileItem[] = [];
    const other: ProjectFileItem[] = [];
    for (const doc of projectDocuments) {
      if (visiblePaperFileIds.has(doc.id)) continue;
      if (doc.classification?.confirmed_type === "other") {
        other.push(doc);
      } else {
        review.push(doc);
      }
    }
    // Also surface indexed items switched to "other" if not present in projectDocuments, so user can reclassify back.
    const knownOtherIds = new Set(other.map((d) => d.id));
    for (const paper of enrichedPapers) {
      if (paper.classification?.confirmed_type === "other" && !knownOtherIds.has(paper.project_file_id)) {
        other.push({
          id: paper.project_file_id,
          project_id: projectId,
          filename: paper.filename ?? getPaperDisplayTitle(paper),
          kind: "pdf",
          content_type: "application/pdf",
          size_bytes: 0,
          sha256: paper.sha256 ?? "",
          created_by_user_id: "",
          created_at: paper.created_at ?? "",
          classification: paper.classification,
        });
      }
    }
    return { reviewDocuments: review, otherDocuments: other };
  }, [enrichedPapers, projectDocuments, projectId, visiblePaperFileIds]);

  const filteredReviewDocuments = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return reviewDocuments;
    return reviewDocuments.filter((doc) => doc.filename.toLowerCase().includes(needle));
  }, [query, reviewDocuments]);

  const filteredOtherDocuments = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return otherDocuments;
    return otherDocuments.filter((doc) => doc.filename.toLowerCase().includes(needle));
  }, [otherDocuments, query]);

  const checkablePaperFileIds = useMemo(
    () => visiblePapers.filter((paper) => isPaperSelectable(paper)).map((paper) => paper.project_file_id),
    [visiblePapers],
  );
  const checkedCheckableCount = useMemo(
    () => checkablePaperFileIds.filter((id) => loadedPaperFileIds.includes(id)).length,
    [checkablePaperFileIds, loadedPaperFileIds],
  );
  let selectAllState: boolean | "indeterminate" = false;
  if (checkablePaperFileIds.length > 0 && checkedCheckableCount === checkablePaperFileIds.length) {
    selectAllState = true;
  } else if (checkedCheckableCount > 0) {
    selectAllState = "indeterminate";
  }

  const handleSelectAllChange = (next: boolean | "indeterminate") => {
    if (!canAsk || busy || checkablePaperFileIds.length === 0) return;
    const selectAll = next === true;
    if (onSelectAllPapers) {
      void onSelectAllPapers(selectAll ? checkablePaperFileIds : []);
      return;
    }
    // Fallback if caller did not wire batch select-all
    const targets = visiblePapers.filter((paper) => isPaperSelectable(paper));
    for (const paper of targets) {
      const isChecked = loadedPaperFileIds.includes(paper.project_file_id);
      if (selectAll && !isChecked) void onLoadPaper(paper);
      else if (!selectAll && isChecked) void onRemovePaper(paper);
    }
  };

  const showDatasetsSection = section === "all" || section === "datasets";
  const showDocumentsSection = section === "all" || section === "documents";
  const hasOfflineDocuments = !papersEnabled && (reviewDocuments.length > 0 || otherDocuments.length > 0);
  const hasAnyDocuments = visiblePapers.length > 0 || reviewDocuments.length > 0 || otherDocuments.length > 0;
  const hasAnySources = sources.length > 0 || (papersEnabled && hasAnyDocuments) || hasOfflineDocuments;
  const documentsHref = `/projects/${encodeURIComponent(projectId)}/files`;

  return (
    <TooltipProvider>
      <div className="flex min-w-0 flex-col gap-3.5">
        {searchable && hasAnySources && (
          <InputGroup className="h-8 rounded-lg border-border/70 bg-background/90 shadow-none">
            <InputGroupAddon align="inline-start">
              <Search aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              value={query}
              onChange={(event) => setInternalQuery(event.target.value)}
              placeholder={papersEnabled || hasOfflineDocuments ? "Filter datasets and documents…" : "Filter datasets…"}
              aria-label={papersEnabled || hasOfflineDocuments ? "Filter datasets and documents" : "Filter datasets"}
              className="text-xs"
            />
          </InputGroup>
        )}

        {/* Group 1: Datasets */}
        {showDatasetsSection && (
          <FieldSet className="min-w-0 gap-1.5">
            {!hideSectionHeader && (
              <div className="flex items-center justify-between gap-2 px-0.5">
                <FieldLegend
                  variant="label"
                  className="mb-0 flex items-center gap-1.5 font-medium text-muted-foreground text-xs"
                >
                  <span>Datasets</span>
                  {loadedTableCount > 0 && (
                    <span
                      className="font-mono text-[11px] text-muted-foreground tabular-nums"
                      title={`${loadedTableCount} of ${MAX_EXPLORE_TABLES} tables selected`}
                    >
                      {loadedTableCount}/{MAX_EXPLORE_TABLES}
                    </span>
                  )}
                </FieldLegend>

                {canAsk && (onUploadFile ?? onImportFromConnection) && (
                  <div className="flex shrink-0 items-center gap-0.5">
                    {onUploadFile && (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={busy}
                        onClick={onUploadFile}
                        className="h-6 whitespace-nowrap rounded-md px-1.5 font-medium text-[11px] text-foreground/75 hover:bg-muted hover:text-foreground dark:text-muted-foreground dark:hover:text-foreground"
                      >
                        <Upload data-icon="inline-start" />
                        Upload
                      </Button>
                    )}
                    {onImportFromConnection && (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={busy}
                        onClick={onImportFromConnection}
                        className="h-6 whitespace-nowrap rounded-md px-1.5 font-medium text-[11px] text-foreground/75 hover:bg-muted hover:text-foreground dark:text-muted-foreground dark:hover:text-foreground"
                      >
                        <Plug data-icon="inline-start" />
                        Connect
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}

            {datasetsHeader}

            {!sourcesLoading &&
              missingVersionIds.map((id) => (
                <div key={id} className="flex items-center justify-between gap-2">
                  <span className="truncate text-muted-foreground text-xs">Unavailable source ({id})</span>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={!canAsk || busy}
                    onClick={() =>
                      void onRemoveVersion({
                        dataset_id: "",
                        dataset_name: "Unavailable source",
                        version_id: id,
                        version_label: "",
                        rows: null,
                        columns: 0,
                        source_kind: "raw",
                        readable: false,
                        reason: null,
                        sealed_in: [],
                      })
                    }
                  >
                    Remove
                  </Button>
                </div>
              ))}

            {sourcesLoading && (
              <div role="status" aria-label="Loading datasets" className="flex flex-col gap-2 py-1">
                <Skeleton className="h-9 w-full rounded-lg" />
                <Skeleton className="h-9 w-full rounded-lg" />
              </div>
            )}

            {!sourcesLoading && sources.length === 0 && (
              <div className="flex flex-col items-start gap-1.5 px-0.5 py-1">
                <p className="text-muted-foreground text-xs leading-relaxed">
                  {canAsk && (onUploadFile || onImportFromConnection)
                    ? "No datasets yet. Upload a file or import from a connection."
                    : "No platform datasets are available in this project."}
                </p>
                {(!canAsk || (!onUploadFile && !onImportFromConnection)) && (
                  <Button asChild size="xs" variant="outline">
                    <Link href={datasetsListHref(projectId)}>
                      Open Datasets
                      <ArrowUpRight data-icon="inline-end" />
                    </Link>
                  </Button>
                )}
              </div>
            )}

            {!sourcesLoading && sources.length > 0 && filteredDatasetGroups.length === 0 && (
              <p className="py-2 text-center text-muted-foreground text-xs">
                No datasets match &ldquo;{query.trim()}&rdquo;.
              </p>
            )}

            {!sourcesLoading && filteredDatasetGroups.length > 0 && (
              <div className="flex flex-col gap-1" data-slot="checkbox-group">
                {filteredDatasetGroups.map((group) => (
                  <DatasetCheckboxRow
                    key={group.datasetId}
                    projectId={projectId}
                    group={group}
                    allSources={sources}
                    loadedVersionIds={loadedVersionIds}
                    datasetResources={datasetResources}
                    hasPackages={hasPackages}
                    canAsk={canAsk}
                    busyVersionId={busyVersionId}
                    busy={busy}
                    onLoadVersion={onLoadVersion}
                    onRemoveVersion={onRemoveVersion}
                    onSelectDatasetResource={onSelectDatasetResource}
                  />
                ))}
              </div>
            )}

            {limitReached && (
              <p className="text-[11px] text-muted-foreground leading-snug">
                Limit of {MAX_EXPLORE_TABLES} tables reached. Uncheck a dataset or package to add another.
              </p>
            )}
          </FieldSet>
        )}

        {/* Group 2: Documents (canonical project-files repository; confirmed papers become searchable) */}
        {showDocumentsSection && papersEnabled && (
          <FieldSet
            className={cn("min-w-0 gap-1.5", section === "all" && "border-border/60 border-t pt-3")}
            data-sources-group="papers"
          >
            {!hideSectionHeader && (
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-0.5">
                <FieldLegend
                  variant="label"
                  className="mb-0 flex items-center gap-1.5 font-medium text-muted-foreground text-xs"
                >
                  <span>Documents</span>
                  {loadedPaperFileIds.length > 0 && (
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      {loadedPaperFileIds.length}
                    </span>
                  )}
                </FieldLegend>

                <div className="flex shrink-0 items-center gap-1">
                  {canAsk && checkablePaperFileIds.length > 0 && (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      disabled={busy}
                      aria-pressed={selectAllState === true}
                      aria-label="Select all indexed documents"
                      onClick={() => handleSelectAllChange(selectAllState !== true)}
                      className="h-6 whitespace-nowrap rounded-md px-1.5 font-medium text-[11px] text-foreground/75 hover:bg-muted hover:text-foreground dark:text-muted-foreground dark:hover:text-foreground"
                    >
                      {selectAllState === true ? "Clear all" : "Select all"}
                    </Button>
                  )}

                  {canAsk && onUploadPaper && (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      disabled={busy ? true : uploadingPaper}
                      aria-label="Upload document to Documents"
                      onClick={onUploadPaper}
                      className="h-6 whitespace-nowrap rounded-md px-1.5 font-medium text-[11px] text-foreground/75 hover:bg-muted hover:text-foreground dark:text-muted-foreground dark:hover:text-foreground"
                    >
                      {uploadingPaper ? <Spinner data-icon="inline-start" /> : <Upload data-icon="inline-start" />}
                      {uploadingPaper ? "Uploading…" : "Upload"}
                    </Button>
                  )}
                </div>
              </div>
            )}

            {papersLoading && (
              <div role="status" aria-label="Loading documents" className="flex flex-col gap-1.5 py-1">
                <Skeleton className="h-10 w-full rounded-xl" />
                <Skeleton className="h-10 w-full rounded-xl" />
              </div>
            )}

            {!papersLoading && !hasAnyDocuments && (
              <div className="flex items-start gap-2.5 rounded-xl bg-muted/40 px-3 py-2.5 text-muted-foreground text-xs leading-relaxed">
                <FileText className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <p className="min-w-0 flex-1">
                  {canAsk && onUploadPaper ? (
                    <>
                      No documents yet. Upload a PDF, Word, or text file to{" "}
                      <Link
                        href={documentsHref}
                        className={cn(
                          "font-medium text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground",
                          FOCUS,
                        )}
                      >
                        Documents
                      </Link>
                      , then confirm papers for cited search.
                    </>
                  ) : (
                    <>
                      No project documents confirmed for cited search yet. Browse{" "}
                      <Link
                        href={documentsHref}
                        className={cn(
                          "font-medium text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground",
                          FOCUS,
                        )}
                      >
                        Documents
                      </Link>
                      .
                    </>
                  )}
                </p>
              </div>
            )}

            {!papersLoading &&
              hasAnyDocuments &&
              filteredPapers.length === 0 &&
              filteredReviewDocuments.length === 0 &&
              filteredOtherDocuments.length === 0 && (
                <p className="py-2 text-center text-muted-foreground text-xs">
                  No documents match &ldquo;{query.trim()}&rdquo;.
                </p>
              )}

            {!papersLoading && filteredPapers.length > 0 && (
              <div className="flex flex-col gap-1" data-slot="checkbox-group">
                {filteredPapers.map((paper) => {
                  const isChecked = loadedPaperFileIds.includes(paper.project_file_id);
                  const isItemBusy = busyPaperId === paper.id || busyPaperId === paper.project_file_id;
                  return (
                    <PaperCheckboxRow
                      key={paper.id}
                      projectId={projectId}
                      paper={paper}
                      papersEnabled={papersEnabled}
                      isChecked={isChecked}
                      canAsk={canAsk}
                      busy={busy}
                      isItemBusy={isItemBusy}
                      onToggle={(nextChecked) => {
                        if (nextChecked) void onLoadPaper(paper);
                        else void onRemovePaper(paper);
                      }}
                      onOpenPaper={onOpenPaper}
                      onReindexPaper={onReindexPaper}
                      onRemovePaperFromIndex={onRemovePaperFromIndex}
                    />
                  );
                })}
              </div>
            )}

            {!papersLoading && filteredReviewDocuments.length > 0 && (
              <div className="flex flex-col gap-1" data-documents-review-group="true">
                {!hideSectionHeader && (
                  <div className="flex items-center justify-between gap-2 px-0.5 pt-1">
                    <span className="font-medium text-[11px] text-muted-foreground">
                      From Documents · Confirm to index as paper
                    </span>
                    <Link
                      href={documentsHref}
                      className={cn(
                        "inline-flex items-center gap-0.5 text-[11px] text-muted-foreground hover:text-foreground",
                        FOCUS,
                      )}
                    >
                      Manage
                      <ArrowUpRight className="size-3" aria-hidden="true" />
                    </Link>
                  </div>
                )}
                {filteredReviewDocuments.map((doc) => (
                  <DocumentClassificationRow
                    key={doc.id}
                    projectId={projectId}
                    fileId={doc.id}
                    filename={doc.filename}
                    classification={doc.classification}
                    canWrite={canAsk}
                    papersEnabled={papersEnabled}
                    busy={busy ? true : busyPaperId === doc.id}
                    compact={hideSectionHeader}
                    onConfirm={onConfirmDocumentClassification}
                    onSuggest={onRequestDocumentClassification}
                  />
                ))}
              </div>
            )}

            {!papersLoading && filteredOtherDocuments.length > 0 && (
              <div className="flex flex-col gap-1 pt-1" data-documents-other-group="true">
                <button
                  type="button"
                  onClick={() => setShowOtherDocs((prev) => !prev)}
                  aria-expanded={showOtherDocs || Boolean(query.trim())}
                  className={cn(
                    "flex items-center gap-1 self-start rounded px-0.5 py-0.5 text-[11px] text-muted-foreground hover:text-foreground",
                    FOCUS,
                  )}
                >
                  {showOtherDocs || query.trim() ? (
                    <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="size-3 shrink-0" aria-hidden="true" />
                  )}
                  <span>Other documents ({filteredOtherDocuments.length})</span>
                </button>
                {(showOtherDocs || Boolean(query.trim())) &&
                  filteredOtherDocuments.map((doc) => (
                    <DocumentClassificationRow
                      key={doc.id}
                      projectId={projectId}
                      fileId={doc.id}
                      filename={doc.filename}
                      classification={doc.classification}
                      canWrite={canAsk}
                      papersEnabled={papersEnabled}
                      busy={busy ? true : busyPaperId === doc.id}
                      compact={hideSectionHeader}
                      onConfirm={onConfirmDocumentClassification}
                      onSuggest={onRequestDocumentClassification}
                    />
                  ))}
              </div>
            )}

            <p className="flex items-center gap-1.5 px-0.5 pt-0.5 text-[11px] text-muted-foreground leading-snug">
              <Info className="size-3 shrink-0" aria-hidden="true" />
              <span>{PAPER_AI_NOTICE}</span>
            </p>
          </FieldSet>
        )}

        {/* Documents review fallback when paper indexing is temporarily offline */}
        {showDocumentsSection && hasOfflineDocuments && (
          <FieldSet
            className={cn("min-w-0 gap-1.5", section === "all" && "border-border/60 border-t pt-3")}
            data-sources-group="documents-offline"
          >
            <div className="flex items-center justify-between gap-2">
              <FieldLegend
                variant="label"
                className="mb-0 flex items-center gap-1.5 font-medium text-muted-foreground text-xs"
              >
                <FileText className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Documents</span>
                <Badge variant="outline" className="h-4 px-1 font-normal text-[10px] text-muted-foreground">
                  Indexing offline
                </Badge>
              </FieldLegend>
              <Link
                href={documentsHref}
                className={cn(
                  "inline-flex items-center gap-0.5 text-[11px] text-muted-foreground hover:text-foreground",
                  FOCUS,
                )}
              >
                Open Documents
                <ArrowUpRight className="size-3" aria-hidden="true" />
              </Link>
            </div>

            <p className="px-0.5 text-[11px] text-muted-foreground leading-snug">
              Paper indexing is offline. Confirming a research paper records your choice and queues indexing when the
              service is available.
            </p>

            {filteredReviewDocuments.map((doc) => (
              <DocumentClassificationRow
                key={doc.id}
                projectId={projectId}
                fileId={doc.id}
                filename={doc.filename}
                classification={doc.classification}
                canWrite={canAsk}
                papersEnabled={false}
                busy={busy ? true : busyPaperId === doc.id}
                onConfirm={onConfirmDocumentClassification}
                onSuggest={onRequestDocumentClassification}
              />
            ))}

            {filteredOtherDocuments.length > 0 && (
              <div className="flex flex-col gap-1 pt-0.5">
                <button
                  type="button"
                  onClick={() => setShowOtherDocs((prev) => !prev)}
                  aria-expanded={showOtherDocs || Boolean(query.trim())}
                  className={cn(
                    "flex items-center gap-1 self-start rounded px-0.5 py-0.5 text-[11px] text-muted-foreground hover:text-foreground",
                    FOCUS,
                  )}
                >
                  {showOtherDocs || query.trim() ? (
                    <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="size-3 shrink-0" aria-hidden="true" />
                  )}
                  <span>Other documents ({filteredOtherDocuments.length})</span>
                </button>
                {(showOtherDocs || Boolean(query.trim())) &&
                  filteredOtherDocuments.map((doc) => (
                    <DocumentClassificationRow
                      key={doc.id}
                      projectId={projectId}
                      fileId={doc.id}
                      filename={doc.filename}
                      classification={doc.classification}
                      canWrite={canAsk}
                      papersEnabled={false}
                      busy={busy ? true : busyPaperId === doc.id}
                      onConfirm={onConfirmDocumentClassification}
                      onSuggest={onRequestDocumentClassification}
                    />
                  ))}
              </div>
            )}
          </FieldSet>
        )}
      </div>
    </TooltipProvider>
  );
}
