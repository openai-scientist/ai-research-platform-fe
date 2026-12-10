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
  Clock,
  Database,
  FilePlus2,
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useIndexableProjectFilesQuery } from "@/hooks/use-papers";
import { PACKAGE_RESOURCE_ROLES, type PackageResourceRole } from "@/lib/api/services/dataset-package-schemas";
import { fetchDatasets } from "@/lib/api/services/fetch-datasets";
import type { ExploreSource } from "@/lib/api/services/fetch-explore";
import type { PaperIndexItem } from "@/lib/api/services/fetch-papers";
import type { ProjectFileItem } from "@/lib/api/services/fetch-project-files";

import { PackageBadge, ResourceRoleBadge } from "../../_components/dataset-package-badge";
import { useDatasetVersionPreview } from "../../_components/dataset-sheet-utils";
import { datasetDetailHref, datasetsListHref } from "../../workspaces/_components/data-studio/data-studio-errors";
import {
  allGroupVersions,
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
  MAX_EXPLORE_TABLES,
  resolveInitialGroupVersionId,
} from "./explore-model";
import {
  filterIndexableProjectFiles,
  formatPaperProgress,
  getPaperDisplayTitle,
  isPaperSelectable,
  PAPER_AI_NOTICE,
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
                {isPackage ? "Load package" : "Load table"}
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
          {isPackage ? "Load package" : "Load table"}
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

const projectFilesHref = (projectId: string) => `/projects/${encodeURIComponent(projectId)}/files`;

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function PaperStatusChip({ paper }: { paper: PaperIndexItem }) {
  if (paper.status === "ready") {
    return (
      <Badge
        variant="secondary"
        className="h-5 shrink-0 gap-1 bg-emerald-500/10 px-1.5 font-normal text-[10.5px] text-emerald-700 dark:text-emerald-400"
      >
        <span className="size-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" aria-hidden="true" />
        Ready
      </Badge>
    );
  }
  if (paper.status === "parsing") {
    const pct = formatPaperProgress(paper.progress);
    return (
      <Badge variant="secondary" className="h-5 shrink-0 gap-1 px-1.5 font-normal text-[10.5px] tabular-nums">
        <Spinner className="size-2.5" />
        {pct !== null ? `Parsing ${pct}%` : "Parsing"}
      </Badge>
    );
  }
  if (paper.status === "queued") {
    return (
      <Badge variant="secondary" className="h-5 shrink-0 gap-1 px-1.5 font-normal text-[10.5px]">
        <Clock className="size-2.5" aria-hidden="true" />
        Queued
      </Badge>
    );
  }
  if (paper.status === "failed") {
    return (
      <Badge
        variant="outline"
        className="h-5 shrink-0 gap-1 border-destructive/40 px-1.5 font-normal text-[10.5px] text-destructive"
      >
        <AlertCircle className="size-2.5" aria-hidden="true" />
        Failed
      </Badge>
    );
  }
  if (paper.status === "deleting") {
    return (
      <Badge variant="outline" className="h-5 shrink-0 gap-1 px-1.5 font-normal text-[10.5px] text-muted-foreground">
        <Spinner className="size-2.5" />
        Removing
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="h-5 shrink-0 px-1.5 font-normal text-[10.5px] capitalize">
      {paper.status}
    </Badge>
  );
}

/** Modal picker listing unindexed pdf/docx/text project files and calling `POST /projects/{p}/papers`. */
function IndexDocumentDialog({
  projectId,
  indexedPapers,
  disabled,
  indexingFileId,
  onIndexFile,
}: {
  projectId: string;
  indexedPapers: readonly PaperIndexItem[];
  disabled?: boolean;
  indexingFileId?: string | null;
  onIndexFile: (file: ProjectFileItem) => Promise<void> | void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const filesQuery = useIndexableProjectFilesQuery(projectId, open);

  const candidates = useMemo(
    () => filterIndexableProjectFiles(filesQuery.data ?? [], indexedPapers),
    [filesQuery.data, indexedPapers],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return candidates;
    return candidates.filter((file) => file.filename.toLowerCase().includes(needle));
  }, [candidates, query]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="outline" disabled={disabled} className="h-7 whitespace-nowrap text-xs">
          <FilePlus2 data-icon="inline-start" />
          Index a document
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Index a document</DialogTitle>
          <DialogDescription>
            Choose a PDF, Word, or text file from Project Files to index for paper Q&amp;A. {PAPER_AI_NOTICE}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          {candidates.length > 0 && (
            <InputGroup>
              <InputGroupAddon align="inline-start">
                <Search aria-hidden="true" />
              </InputGroupAddon>
              <InputGroupInput
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Filter project files…"
                aria-label="Filter project files"
              />
            </InputGroup>
          )}

          {filesQuery.isLoading && (
            <div role="status" aria-label="Loading project files" className="flex flex-col gap-2">
              <Skeleton className="h-10 w-full rounded-md" />
              <Skeleton className="h-10 w-full rounded-md" />
            </div>
          )}

          {!filesQuery.isLoading && candidates.length === 0 && (
            <Empty className="border-0 bg-muted/30 p-4">
              <EmptyHeader>
                <FileText className="size-5 text-muted-foreground" aria-hidden="true" />
                <EmptyTitle className="text-sm">No unindexed documents found</EmptyTitle>
                <EmptyDescription className="text-xs">
                  Upload a PDF, DOCX, or text document in Project Files first, then return here to index it.
                </EmptyDescription>
              </EmptyHeader>
              <Button asChild size="sm" variant="outline">
                <Link href={projectFilesHref(projectId)} onClick={() => setOpen(false)}>
                  Open Project Files
                  <ArrowUpRight data-icon="inline-end" />
                </Link>
              </Button>
            </Empty>
          )}

          {!filesQuery.isLoading && candidates.length > 0 && filtered.length === 0 && (
            <p className="py-4 text-center text-muted-foreground text-xs">
              No files match &ldquo;{query.trim()}&rdquo;.
            </p>
          )}

          {!filesQuery.isLoading && filtered.length > 0 && (
            <ul className="flex max-h-72 flex-col divide-y divide-border/70 overflow-y-auto overscroll-contain rounded-lg ring-1 ring-border">
              {filtered.map((file) => {
                const isIndexing = indexingFileId === file.id;
                const sizeLabel = formatFileSize(file.size_bytes);
                return (
                  <li key={file.id} className="flex items-center justify-between gap-2 px-3 py-2">
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <div className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-medium text-foreground text-xs" title={file.filename}>
                          {file.filename}
                        </span>
                        <span className="text-[11px] text-muted-foreground uppercase">
                          {file.kind}
                          {sizeLabel ? ` · ${sizeLabel}` : ""}
                        </span>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="xs"
                      variant="secondary"
                      disabled={Boolean(indexingFileId)}
                      onClick={async () => {
                        await onIndexFile(file);
                        setOpen(false);
                      }}
                      className="h-7 shrink-0 whitespace-nowrap px-2.5 text-xs"
                    >
                      {isIndexing && <Spinner data-icon="inline-start" />}
                      {isIndexing ? "Indexing" : "Index"}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** List of indexed papers with parse status chips, Retry/Remove actions, session selection, and "Index a document". */
export function ExplorePaperPickerList({
  projectId,
  papers,
  loading,
  loadedPaperFileIds,
  canAsk,
  busyPaperId = null,
  indexingFileId = null,
  busy = false,
  searchable = false,
  maxHeightClass,
  onLoadPaper,
  onRemovePaper,
  onIndexFile,
  onReindexPaper,
  onRemovePaperFromIndex,
  onOpenPaper,
}: {
  projectId: string;
  papers: readonly PaperIndexItem[];
  loading: boolean;
  loadedPaperFileIds: readonly string[];
  canAsk: boolean;
  busyPaperId?: string | null;
  indexingFileId?: string | null;
  busy?: boolean;
  searchable?: boolean;
  maxHeightClass?: string;
  onLoadPaper: (paper: PaperIndexItem) => Promise<void> | void;
  onRemovePaper: (paper: PaperIndexItem) => Promise<void> | void;
  onIndexFile?: (file: ProjectFileItem) => Promise<void> | void;
  onReindexPaper?: (paper: PaperIndexItem) => Promise<void> | void;
  onRemovePaperFromIndex?: (paper: PaperIndexItem) => Promise<void> | void;
  onOpenPaper?: (paper: PaperIndexItem) => void;
}) {
  const [query, setQuery] = useState("");
  const isIndexingAny = Boolean(indexingFileId);
  const indexButtonDisabled = busy ? true : isIndexingAny;

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [...papers];
    return papers.filter((paper) => {
      const title = getPaperDisplayTitle(paper).toLowerCase();
      const filename = paper.filename?.toLowerCase() ?? "";
      return title.includes(needle) || filename.includes(needle);
    });
  }, [papers, query]);

  return (
    <TooltipProvider>
      <div className="flex flex-col gap-2.5">
        <div className="flex items-start gap-2 rounded-lg bg-muted/40 px-2.5 py-2 text-[11.5px] text-muted-foreground leading-snug ring-1 ring-border/70">
          <Info className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>{PAPER_AI_NOTICE}</span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          {searchable && papers.length > 0 ? (
            <InputGroup className="min-w-0 flex-1">
              <InputGroupAddon align="inline-start">
                <Search aria-hidden="true" />
              </InputGroupAddon>
              <InputGroupInput
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search papers…"
                aria-label="Search papers"
              />
            </InputGroup>
          ) : (
            <span className="text-muted-foreground text-xs">
              {papers.length === 0 ? "Indexed papers" : `${papers.length} ${papers.length === 1 ? "paper" : "papers"}`}
            </span>
          )}

          {canAsk && onIndexFile && (
            <IndexDocumentDialog
              projectId={projectId}
              indexedPapers={papers}
              disabled={indexButtonDisabled}
              indexingFileId={indexingFileId}
              onIndexFile={onIndexFile}
            />
          )}
        </div>

        {loading && (
          <div role="status" aria-label="Loading papers" className="flex flex-col gap-2 py-1">
            <Skeleton className="h-11 w-full rounded-md" />
            <Skeleton className="h-11 w-full rounded-md" />
          </div>
        )}

        {!loading && papers.length === 0 && (
          <Empty className="border-0 bg-transparent p-4">
            <EmptyHeader>
              <FileText className="size-5 text-muted-foreground" aria-hidden="true" />
              <EmptyTitle className="text-sm">No indexed papers yet</EmptyTitle>
              <EmptyDescription className="text-xs">
                {canAsk && onIndexFile
                  ? "Index a PDF, Word, or text file from Project Files to ask questions with page citations."
                  : "No documents have been indexed in this project yet."}
              </EmptyDescription>
            </EmptyHeader>
            {canAsk && onIndexFile ? (
              <IndexDocumentDialog
                projectId={projectId}
                indexedPapers={papers}
                disabled={indexButtonDisabled}
                indexingFileId={indexingFileId}
                onIndexFile={onIndexFile}
              />
            ) : (
              <Button asChild size="sm" variant="outline">
                <Link href={projectFilesHref(projectId)}>
                  Open Project Files
                  <ArrowUpRight data-icon="inline-end" />
                </Link>
              </Button>
            )}
          </Empty>
        )}

        {!loading && papers.length > 0 && filtered.length === 0 && (
          <p className="py-4 text-center text-muted-foreground text-xs">
            No papers match &ldquo;{query.trim()}&rdquo;.
          </p>
        )}

        {!loading && filtered.length > 0 && (
          <div
            className={cn(
              "flex flex-col divide-y divide-border/70",
              maxHeightClass && `overflow-y-auto overscroll-contain pr-1 ${maxHeightClass}`,
            )}
          >
            {filtered.map((paper) => {
              const title = getPaperDisplayTitle(paper);
              const isLoaded = loadedPaperFileIds.includes(paper.project_file_id);
              const selectable = isPaperSelectable(paper);
              const isItemBusy = busyPaperId === paper.id || busyPaperId === paper.project_file_id;
              const isActionDisabled = busy ? true : isItemBusy;
              const canRemoveIndex =
                canAsk && onRemovePaperFromIndex && (paper.status === "ready" || paper.status === "failed");

              return (
                <div key={paper.id} className="flex flex-col gap-1.5 py-2.5">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                          {selectable && onOpenPaper ? (
                            <button
                              type="button"
                              onClick={() => onOpenPaper(paper)}
                              title={title}
                              className={cn(
                                "min-w-0 cursor-pointer truncate text-left font-medium text-foreground text-sm transition-colors hover:text-primary",
                                FOCUS,
                              )}
                            >
                              {title}
                            </button>
                          ) : (
                            <span className="min-w-0 truncate font-medium text-foreground text-sm" title={title}>
                              {title}
                            </span>
                          )}
                          <PaperStatusChip paper={paper} />
                        </div>

                        {paper.filename && paper.title && paper.filename !== paper.title && (
                          <span className="truncate text-[11px] text-muted-foreground" title={paper.filename}>
                            {paper.filename}
                          </span>
                        )}

                        {paper.status === "failed" && (
                          <p className="text-[11.5px] text-destructive leading-snug">
                            {paper.error?.trim() || "Indexing failed. Try again or check the source file."}
                          </p>
                        )}

                        {paper.status === "ready" && typeof paper.chunk_count === "number" && paper.chunk_count > 0 && (
                          <span className="text-[11px] text-muted-foreground tabular-nums">
                            {numberFormat.format(paper.chunk_count)}{" "}
                            {paper.chunk_count === 1 ? "indexed passage" : "indexed passages"}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1 pt-0.5">
                      {canAsk && paper.status === "failed" && onReindexPaper && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isActionDisabled}
                          onClick={() => void onReindexPaper(paper)}
                          className="h-7 whitespace-nowrap px-2.5 text-xs"
                        >
                          {isItemBusy ? <Spinner data-icon="inline-start" /> : <RotateCcw data-icon="inline-start" />}
                          Retry
                        </Button>
                      )}

                      {canAsk &&
                        selectable &&
                        (isLoaded ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            aria-label={`Remove ${title} from session`}
                            onClick={() => void onRemovePaper(paper)}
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
                            disabled={busy}
                            onClick={() => void onLoadPaper(paper)}
                            className="h-7 whitespace-nowrap px-2.5 text-xs"
                          >
                            {isItemBusy && <Spinner data-icon="inline-start" />}
                            Add paper
                          </Button>
                        ))}

                      {canRemoveIndex && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              disabled={isActionDisabled}
                              aria-label={`Remove ${title} from index`}
                              onClick={() => void onRemovePaperFromIndex(paper)}
                              className="size-7 shrink-0 text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="top">Remove from index (keeps project file)</TooltipContent>
                        </Tooltip>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}

export type ExploreSourcePickerTab = "datasets" | "papers";

/**
 * Tabbed Sources picker (`Datasets | Papers`):
 * - Hides the Papers tab completely when `papersEnabled` is false (RAGFlow disabled / 503 PAPERS_OFF).
 * - Renders Datasets and Papers lists side-by-side in tabs when enabled.
 */
export function ExploreSourcePicker({
  projectId,
  papersEnabled,
  activeTab,
  onTabChange,
  datasetsHeader,
  sources,
  sourcesLoading,
  loadedVersionIds,
  columnsByVersion,
  papers,
  papersLoading,
  loadedPaperFileIds,
  canAsk,
  busyVersionId = null,
  busyPaperId = null,
  indexingFileId = null,
  busy = false,
  searchable = true,
  onLoadVersion,
  onRemoveVersion,
  onUploadFile,
  onImportFromConnection,
  onLoadPaper,
  onRemovePaper,
  onIndexFile,
  onReindexPaper,
  onRemovePaperFromIndex,
  onOpenPaper,
}: {
  projectId: string;
  papersEnabled: boolean;
  activeTab?: ExploreSourcePickerTab;
  onTabChange?: (tab: ExploreSourcePickerTab) => void;
  datasetsHeader?: ReactNode;
  sources: readonly ExploreSource[];
  sourcesLoading: boolean;
  loadedVersionIds: readonly string[];
  columnsByVersion?: ReadonlyMap<string, readonly string[]>;
  papers: readonly PaperIndexItem[];
  papersLoading: boolean;
  loadedPaperFileIds: readonly string[];
  canAsk: boolean;
  busyVersionId?: string | null;
  busyPaperId?: string | null;
  indexingFileId?: string | null;
  busy?: boolean;
  searchable?: boolean;
  onLoadVersion: (source: ExploreSource) => Promise<void> | void;
  onRemoveVersion: (source: ExploreSource) => Promise<void> | void;
  onUploadFile?: () => void;
  onImportFromConnection?: () => void;
  onLoadPaper: (paper: PaperIndexItem) => Promise<void> | void;
  onRemovePaper: (paper: PaperIndexItem) => Promise<void> | void;
  onIndexFile?: (file: ProjectFileItem) => Promise<void> | void;
  onReindexPaper?: (paper: PaperIndexItem) => Promise<void> | void;
  onRemovePaperFromIndex?: (paper: PaperIndexItem) => Promise<void> | void;
  onOpenPaper?: (paper: PaperIndexItem) => void;
}) {
  const [internalTab, setInternalTab] = useState<ExploreSourcePickerTab>("datasets");
  const currentTab: ExploreSourcePickerTab = papersEnabled ? (activeTab ?? internalTab) : "datasets";
  const handleTabChange = (next: string) => {
    const tab = next === "papers" ? "papers" : "datasets";
    setInternalTab(tab);
    onTabChange?.(tab);
  };

  const datasetsBody = (
    <div className="flex flex-col gap-3">
      {datasetsHeader}
      <div className="rounded-xl bg-card p-3 ring-1 ring-border">
        <ExploreTablePickerList
          projectId={projectId}
          sources={sources}
          loading={sourcesLoading}
          loadedVersionIds={loadedVersionIds}
          canAsk={canAsk}
          busyVersionId={busyVersionId}
          busy={busy}
          searchable={searchable}
          columnsByVersion={columnsByVersion}
          onLoadVersion={onLoadVersion}
          onRemoveVersion={onRemoveVersion}
          onUploadFile={onUploadFile}
          onImportFromConnection={onImportFromConnection}
        />
      </div>
    </div>
  );

  if (!papersEnabled) {
    return datasetsBody;
  }

  return (
    <Tabs value={currentTab} onValueChange={handleTabChange} className="flex min-w-0 flex-col gap-3">
      <TabsList className="grid w-full grid-cols-2">
        <TabsTrigger value="datasets" className="gap-1.5 whitespace-nowrap text-xs">
          <Database data-icon="inline-start" />
          <span>Datasets</span>
          {loadedVersionIds.length > 0 && (
            <Badge variant="secondary" className="h-4 px-1 font-mono text-[10px] tabular-nums">
              {loadedVersionIds.length}
            </Badge>
          )}
        </TabsTrigger>
        <TabsTrigger value="papers" className="gap-1.5 whitespace-nowrap text-xs">
          <FileText data-icon="inline-start" />
          <span>Papers</span>
          {loadedPaperFileIds.length > 0 && (
            <Badge variant="secondary" className="h-4 px-1 font-mono text-[10px] tabular-nums">
              {loadedPaperFileIds.length}
            </Badge>
          )}
        </TabsTrigger>
      </TabsList>

      <TabsContent value="datasets" className="m-0">
        {datasetsBody}
      </TabsContent>

      <TabsContent value="papers" className="m-0">
        <div className="rounded-xl bg-card p-3 ring-1 ring-border">
          <ExplorePaperPickerList
            projectId={projectId}
            papers={papers}
            loading={papersLoading}
            loadedPaperFileIds={loadedPaperFileIds}
            canAsk={canAsk}
            busyPaperId={busyPaperId}
            indexingFileId={indexingFileId}
            busy={busy}
            searchable={searchable}
            onLoadPaper={onLoadPaper}
            onRemovePaper={onRemovePaper}
            onIndexFile={onIndexFile}
            onReindexPaper={onReindexPaper}
            onRemovePaperFromIndex={onRemovePaperFromIndex}
            onOpenPaper={onOpenPaper}
          />
        </div>
      </TabsContent>
    </Tabs>
  );
}
