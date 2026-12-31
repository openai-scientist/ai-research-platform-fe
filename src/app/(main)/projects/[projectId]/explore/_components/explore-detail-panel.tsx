"use client";

import { type ReactNode, useEffect, useMemo, useState } from "react";

import Link from "next/link";

import { cn } from "cn";
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Database,
  EyeOff,
  FileText,
  Lock,
  Maximize2,
  Minimize2,
  Package,
  Plug,
  Table2,
  Upload,
  X,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { ExploreSessionDataState } from "@/hooks/use-explore";
import { PACKAGE_RESOURCE_ROLES, type PackageResourceRole } from "@/lib/api/services/dataset-package-schemas";
import type { SchemaColumn } from "@/lib/api/services/fetch-data-ask";
import type {
  ExploreReportChartBlock,
  ExploreSession,
  ExploreSessionDataColumn,
  ExploreSessionDataTable,
  ExploreSource,
  ExploreStep,
} from "@/lib/api/services/fetch-explore";
import type { PaperIndexItem, PaperProfileRecord, UpdatePaperProfileInput } from "@/lib/api/services/fetch-papers";

import { PackageBadge, ResourceRoleBadge } from "../../_components/dataset-package-badge";
import {
  datasetDetailHref,
  type StudioErrorAction,
  type StudioInlineError,
} from "../../workspaces/_components/data-studio/data-studio-errors";
import { StudioErrorAlert } from "../../workspaces/_components/data-studio/studio-error-alert";
import { ExploreDocumentPreview } from "./explore-document-preview";
import { formatResultCell, inferColumnPercentMode } from "./explore-format";
import { ExploreHistoryPanel } from "./explore-history-panel";
import type { ExploreIngestJob } from "./explore-ingest";
import { ExploreIngestList } from "./explore-ingest-list";
import {
  countLoadedTables,
  findActiveSessionDataEntry,
  formatSourceUnreadableReason,
  groupSessionDataTables,
  MAX_EXPLORE_TABLES,
  type ThreadChainItem,
} from "./explore-model";
import { type ExplorePanelTab, type ExploreWorkspaceMode, getVisiblePanelTabs } from "./explore-panel";
import { ExplorePaperGuide } from "./explore-paper-guide";
import { type ActivePaperCitationTarget, getPaperDisplayTitle } from "./explore-papers";
import { ExplorePdfViewer } from "./explore-pdf-viewer";
import { insightTargetKey } from "./explore-report";
import { ExploreReportView } from "./explore-report-view";
import { ExploreSourcePicker } from "./explore-source-picker";
import { StepResult } from "./step-result";

const numberFormat = new Intl.NumberFormat("en-US");
const NUMERIC_DTYPE_RE = /(int|float|double|decimal|number|numeric|uint)/i;
const DATE_DTYPE_RE = /(date|time|timestamp)/i;
const BOOL_DTYPE_RE = /(bool)/i;

function getDtypeBadgeTone(dtype: string): string {
  if (NUMERIC_DTYPE_RE.test(dtype)) return "text-sky-700 dark:text-sky-300";
  if (DATE_DTYPE_RE.test(dtype)) return "text-amber-700 dark:text-amber-300";
  if (BOOL_DTYPE_RE.test(dtype)) return "text-emerald-700 dark:text-emerald-300";
  return "text-muted-foreground";
}

/** A column's type in a reader's words: "Int64" says nothing to someone who does not write code. */
function dtypeWords(dtype: string): string {
  if (BOOL_DTYPE_RE.test(dtype)) return "yes / no";
  if (/int/i.test(dtype)) return "whole number";
  if (NUMERIC_DTYPE_RE.test(dtype)) return "number";
  if (DATE_DTYPE_RE.test(dtype)) return "date";
  if (/(string|object|str|categor|utf8)/i.test(dtype)) return "text";
  return dtype;
}

const KNOWN_PACKAGE_ROLES = new Set<string>(PACKAGE_RESOURCE_ROLES);

function isKnownPackageRole(role: string | null | undefined): role is PackageResourceRole {
  return typeof role === "string" && KNOWN_PACKAGE_ROLES.has(role);
}

function DataTableRoleBadge({ role }: { role: string | null | undefined }) {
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

function isNumericDtype(dtype: string): boolean {
  return NUMERIC_DTYPE_RE.test(dtype);
}

function nonEmpty(...values: readonly (string | null | undefined)[]): string | null {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return null;
}

function formatTableErrorCopy(table: ExploreSessionDataTable): { title: string; message: string } {
  const customMessage = nonEmpty(table.error_message);
  if (table.error === "SEALED_IN_SEVERAL") {
    return {
      title: "Sealed in several workspaces",
      message:
        customMessage ??
        "This dataset version is sealed in multiple workspaces. Explore inside one of them or pick another version.",
    };
  }
  if (
    table.error === "DATASET_FILE_MISSING" ||
    table.error === "PACKAGE_FILE_MISSING" ||
    table.error === "RESOURCE_FILE_MISSING"
  ) {
    return {
      title: "Dataset file missing",
      message: customMessage ?? formatSourceUnreadableReason(table.error),
    };
  }
  if (table.error === "PACKAGE_SEALED_UNSUPPORTED") {
    return {
      title: "Sealed package not supported",
      message: customMessage ?? formatSourceUnreadableReason("PACKAGE_SEALED_UNSUPPORTED"),
    };
  }
  if (table.error === "TOO_MANY_TABLES") {
    return {
      title: "Too many tables in session",
      message: customMessage ?? formatSourceUnreadableReason("TOO_MANY_TABLES"),
    };
  }
  return {
    title: "Table unavailable",
    message: customMessage ?? formatSourceUnreadableReason(table.error),
  };
}

/** One loaded table's schema (columns with dtype + locked hidden outcomes) and preview grid (<= 50 rows). */
function SessionDataTableView({
  projectId,
  table,
  source,
  packageName = null,
  resourceRole = null,
}: {
  projectId: string;
  table: ExploreSessionDataTable;
  source?: ExploreSource;
  packageName?: string | null;
  resourceRole?: string | null;
}) {
  const displayName = packageName
    ? (nonEmpty(table.resource_name, table.table, table.dataset_name, source?.dataset_name) ?? "Table")
    : (nonEmpty(table.dataset_name, source?.dataset_name, table.table) ?? "Table");
  const showAlias = Boolean(table.table && table.table !== displayName);
  const hiddenColumns = useMemo(() => table.columns.filter((col) => col.hidden), [table.columns]);
  const personalColumns = table.columns.filter((col) => col.personal && !col.hidden);
  const hiddenPersonal = hiddenColumns.filter((col) => col.personal).length;
  const hiddenOutcomes = hiddenColumns.length - hiddenPersonal;
  const visibleColumns = useMemo<ExploreSessionDataColumn[]>(() => {
    const nonHidden = table.columns.filter((col) => !col.hidden);
    if (nonHidden.length > 0) return nonHidden;
    if (table.preview.length > 0) {
      return Object.keys(table.preview[0]).map((name) => ({ name, dtype: "", hidden: false }));
    }
    return [];
  }, [table.columns, table.preview]);

  const percentModes = useMemo(
    () =>
      Object.fromEntries(
        visibleColumns.map((col) => [
          col.name,
          inferColumnPercentMode(
            col.name,
            table.preview.map((row) => row[col.name]),
          ),
        ]),
      ),
    [table.preview, visibleColumns],
  );

  if (table.error) {
    const copy = formatTableErrorCopy(table);
    const showUploadLink =
      source &&
      (table.error === "DATASET_FILE_MISSING" ||
        table.error === "PARENT_UNREADABLE" ||
        table.error === "PACKAGE_FILE_MISSING" ||
        table.error === "RESOURCE_FILE_MISSING");
    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Table2 className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          {packageName && (
            <span className="truncate text-muted-foreground text-xs" title={packageName}>
              {packageName} /
            </span>
          )}
          <h3 className="font-semibold text-foreground text-sm">{displayName}</h3>
          <DataTableRoleBadge role={resourceRole} />
          {showAlias && (
            <span className="rounded bg-muted px-1.5 py-px font-mono text-[11px] text-muted-foreground">
              {table.table}
            </span>
          )}
        </div>
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertTitle>{copy.title}</AlertTitle>
          <AlertDescription className="flex flex-col gap-2">
            <span>{copy.message}</span>
            {showUploadLink && (
              <Button asChild size="xs" variant="outline" className="w-fit">
                <Link href={datasetDetailHref(projectId, source.dataset_id)}>
                  Upload again
                  <ArrowUpRight data-icon="inline-end" />
                </Link>
              </Button>
            )}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-1">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Table2 className="size-4 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden="true" />
          {packageName && (
            <span className="truncate text-muted-foreground text-xs" title={packageName}>
              {packageName} /
            </span>
          )}
          <h3 className="truncate font-semibold text-foreground text-sm">{displayName}</h3>
          <DataTableRoleBadge role={resourceRole} />
          {showAlias && (
            <span className="rounded bg-muted px-1.5 py-px font-mono text-[11px] text-muted-foreground">
              {table.table}
            </span>
          )}
          {table.part === "exploration" && (
            <Badge variant="secondary" className="h-5 gap-1 px-1.5 font-normal text-[10.5px]">
              <Lock className="size-2.5" aria-hidden="true" />
              Exploration part
            </Badge>
          )}
        </div>
        <span className="text-muted-foreground text-xs tabular-nums">
          {typeof table.row_count === "number" ? `${numberFormat.format(table.row_count)} rows` : "Row count unknown"}
          {table.columns.length > 0 ? ` · ${table.columns.length} cols` : ""}
        </span>
      </div>

      {table.columns.length > 0 && (
        <section aria-label="Columns" className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-muted-foreground text-xs">Columns ({table.columns.length})</span>
            {hiddenColumns.length > 0 && (
              <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                <Lock className="size-3" aria-hidden="true" />
                <span>
                  {[
                    hiddenOutcomes > 0
                      ? `${hiddenOutcomes} hidden ${hiddenOutcomes === 1 ? "outcome" : "outcomes"}`
                      : null,
                    hiddenPersonal > 0
                      ? `${hiddenPersonal} personal ${hiddenPersonal === 1 ? "column" : "columns"} hidden`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
            )}
          </div>
          <TooltipProvider>
            <div className="flex flex-wrap gap-1.5">
              {table.columns.map((col) =>
                col.hidden ? (
                  <Tooltip key={col.name}>
                    <TooltipTrigger asChild>
                      <span className="inline-flex items-center gap-1.5 rounded-md bg-muted/70 px-2 py-1 text-muted-foreground text-xs ring-1 ring-border">
                        {col.personal ? (
                          <EyeOff className="size-3 shrink-0" aria-hidden="true" />
                        ) : (
                          <Lock className="size-3 shrink-0" aria-hidden="true" />
                        )}
                        <span className="font-mono">{col.name}</span>
                        {col.personal && <span className="text-[10px]">personal</span>}
                        {!col.personal && col.dtype && (
                          <span className="text-[10px] opacity-80">{dtypeWords(col.dtype)}</span>
                        )}
                        {!col.personal && <span className="sr-only">(locked outcome column)</span>}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top">
                      {col.personal
                        ? "Holds personal data, so neither the preview nor the assistant reads it"
                        : "Locked outcome column (omitted from preview on sealed exploration data)"}
                    </TooltipContent>
                  </Tooltip>
                ) : (
                  <span
                    key={col.name}
                    className="inline-flex items-center gap-1.5 rounded-md bg-card px-2 py-1 text-foreground text-xs ring-1 ring-border"
                  >
                    {col.personal && <EyeOff className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />}
                    <span className="font-mono">{col.name}</span>
                    {col.personal ? (
                      <span className="text-[10px] text-muted-foreground">personal</span>
                    ) : (
                      col.dtype && (
                        <span className={cn("text-[10px]", getDtypeBadgeTone(col.dtype))}>{dtypeWords(col.dtype)}</span>
                      )
                    )}
                  </span>
                ),
              )}
            </div>
          </TooltipProvider>
          {personalColumns.length > 0 && (
            <p className="text-pretty text-muted-foreground text-xs">
              Personal values are hidden. Here and in the answers, a code such as hidden-1 stands for each one.
            </p>
          )}
        </section>
      )}

      {visibleColumns.length > 0 && table.preview.length > 0 ? (
        <div className="flex min-w-0 flex-col overflow-hidden rounded-xl bg-card ring-1 ring-border">
          <div className="max-h-[28rem] min-w-0 overflow-auto">
            <table className="w-auto min-w-full border-separate border-spacing-0 text-xs">
              <thead className="sticky top-0 z-10 bg-card">
                <tr>
                  <th className="h-9 w-10 border-b px-3 text-center font-normal text-muted-foreground">#</th>
                  {visibleColumns.map((col) => {
                    const right = isNumericDtype(col.dtype) || (percentModes[col.name] ?? "none") !== "none";
                    return (
                      <th
                        key={col.name}
                        scope="col"
                        className={cn(
                          "h-9 whitespace-nowrap border-b px-3 font-medium text-foreground",
                          right ? "text-right" : "text-left",
                        )}
                      >
                        <span className={cn("inline-flex items-baseline gap-1.5", right && "flex-row-reverse")}>
                          <span>{col.name}</span>
                        </span>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {table.preview.map((row, rowIndex) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: preview rows have no stable key
                  <tr key={rowIndex} className="hover:bg-muted/40">
                    <td className="h-8 border-b px-3 text-center text-muted-foreground tabular-nums">{rowIndex + 1}</td>
                    {visibleColumns.map((col) => {
                      const percentMode = percentModes[col.name] ?? "none";
                      const cell = formatResultCell(row[col.name], { columnName: col.name, percentMode });
                      const right = isNumericDtype(col.dtype) || percentMode !== "none";
                      return (
                        <td
                          key={col.name}
                          title={cell.exact ?? undefined}
                          className={cn(
                            "h-8 max-w-56 truncate whitespace-nowrap border-b px-3 text-foreground/90",
                            right ? "text-right font-mono tabular-nums" : "text-left",
                            cell.exact && "cursor-help",
                          )}
                        >
                          {cell.display}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/35 px-3 py-2 text-[11px] text-muted-foreground">
            <span className="tabular-nums">
              Showing {numberFormat.format(table.preview.length)}
              {typeof table.row_count === "number" ? ` of ${numberFormat.format(table.row_count)}` : ""} rows
            </span>
            {hiddenColumns.length > 0 && (
              <span>
                {hiddenColumns.length} {hiddenColumns.length === 1 ? "column" : "columns"} hidden
              </span>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-xl bg-card px-4 py-6 text-center text-muted-foreground text-xs ring-1 ring-border">
          No preview rows available for this table.
        </div>
      )}
    </div>
  );
}

/**
 * Julius-style right detail panel (resizable on md+, full-screen Sheet below md):
 * - Result: full chart with existing encoding shelf, result table, and Python code
 * - Data: session's loaded tables from GET /sessions/{id}/data (columns with dtype, locked hidden outcomes, preview grid)
 * - Sources: session datasets with add/remove, file upload/drop, and connection import
 */
export function ExploreDetailPanel({
  projectId,
  workspaceMode = "data",
  activeTab,
  onTabChange,
  onClose,
  expanded = false,
  onToggleExpanded,
  step,
  chainItem,
  reportStep = null,
  reportChainItem = null,
  reportAvailable = true,
  paperTarget = null,
  paperProfileRecord = null,
  paperProfileLoading = false,
  paperProfileSaving = false,
  confirmingPaperTarget = false,
  onConfirmPaperTarget,
  onSavePaperProfile,
  onJumpToPaperPage,
  inspectingReportChartId = null,
  resultSourceStepId = null,
  loadingInsightKeys,
  unavailableInsightKeys,
  insightAvailable = true,
  highlightedCodeLines,
  codeHighlightToken = 0,
  explainAvailable = true,
  explainPending = false,
  explainRequesting = false,
  schemaColumns,
  sessionData,
  sessionDataLoading,
  sessionDataError,
  selectedDataVersionId,
  onSelectDataVersionId,
  sources,
  sourcesByVersion,
  sourcesLoading,
  sourcesError,
  loadedVersionIds,
  datasetResources,
  papersEnabled = false,
  papers = [],
  papersLoading = false,
  loadedPaperFileIds = [],
  showSourcesTab = true,
  busyPaperId = null,
  uploadingPaper = false,
  ingestJobs = [],
  canAsk,
  canUploadFiles,
  acceptedTypesLabel = "",
  busyVersionId = null,
  busy = false,
  askDisabled = false,
  onErrorAction,
  onAskQuestion,
  onInspectReportChart,
  onExplainChart,
  onExplainStep,
  onSelectCodeLines,
  onLoadVersion,
  onRemoveVersion,
  onSelectDatasetResource,
  onLoadPaper,
  onRemovePaper,
  onSelectAllPapers,
  onUploadPaper,
  onReindexPaper,
  onRemovePaperFromIndex,
  onOpenPaper,
  onSelectPaper,
  onOpenSources,
  onUploadFile,
  onImportFromConnection,
  onRetryIngest,
  onDismissIngest,
  sessions = [],
  currentSessionId = null,
  currentFirstQuestion = null,
  generatingTitleSessionIds,
  regenerateTitleAvailable = true,
  onSelectSession,
  onNewSession,
  onRenameSession,
  onRegenerateTitle,
  onDeleteSession,
}: {
  projectId: string;
  expanded?: boolean;
  onToggleExpanded?: () => void;
  workspaceMode?: ExploreWorkspaceMode;
  activeTab: ExplorePanelTab;
  onTabChange: (tab: ExplorePanelTab) => void;
  onClose: () => void;
  step: ExploreStep | null;
  chainItem: ThreadChainItem | null;
  reportStep?: ExploreStep | null;
  reportChainItem?: ThreadChainItem | null;
  reportAvailable?: boolean;
  paperTarget?: ActivePaperCitationTarget | null;
  paperProfileRecord?: PaperProfileRecord | null;
  paperProfileLoading?: boolean;
  paperProfileSaving?: boolean;
  confirmingPaperTarget?: boolean;
  onConfirmPaperTarget?: (target: ActivePaperCitationTarget) => Promise<void> | void;
  onSavePaperProfile?: (projectFileId: string, patch: UpdatePaperProfileInput) => Promise<void> | void;
  onJumpToPaperPage?: (page: number) => void;
  inspectingReportChartId?: string | null;
  resultSourceStepId?: string | null;
  loadingInsightKeys?: ReadonlySet<string>;
  unavailableInsightKeys?: ReadonlySet<string>;
  insightAvailable?: boolean;
  highlightedCodeLines?: readonly number[];
  codeHighlightToken?: number;
  explainAvailable?: boolean;
  explainPending?: boolean;
  explainRequesting?: boolean;
  schemaColumns: readonly SchemaColumn[];
  sessionData: ExploreSessionDataState | undefined;
  sessionDataLoading: boolean;
  sessionDataError: StudioInlineError | null;
  selectedDataVersionId: string | null;
  onSelectDataVersionId: (versionId: string) => void;
  sources: readonly ExploreSource[];
  sourcesByVersion: ReadonlyMap<string, ExploreSource>;
  sourcesLoading: boolean;
  sourcesError: StudioInlineError | null;
  loadedVersionIds: readonly string[];
  datasetResources?: Record<string, string[]>;
  columnsByVersion: ReadonlyMap<string, readonly string[]>;
  papersEnabled?: boolean;
  papers?: readonly PaperIndexItem[];
  papersLoading?: boolean;
  loadedPaperFileIds?: readonly string[];
  showSourcesTab?: boolean;
  busyPaperId?: string | null;
  uploadingPaper?: boolean;
  ingestJobs?: readonly ExploreIngestJob[];
  canAsk: boolean;
  canUploadFiles: boolean;
  acceptedTypesLabel?: string;
  busyVersionId?: string | null;
  busy?: boolean;
  askDisabled?: boolean;
  onErrorAction: (action: StudioErrorAction) => void;
  onAskQuestion: (question: string, parentStepId: string | null) => void;
  onInspectReportChart?: (step: ExploreStep, block: ExploreReportChartBlock) => void;
  onExplainChart?: (stepId: string, chartId?: string | null) => void;
  onExplainStep?: (stepId: string, chartId?: string | null) => void;
  onSelectCodeLines?: (stepId: string, range: [number, number], chartId?: string | null) => void;
  onLoadVersion: (source: ExploreSource) => Promise<void> | void;
  onRemoveVersion: (source: ExploreSource) => Promise<void> | void;
  onSelectDatasetResource?: (source: ExploreSource, resourceName: string) => Promise<void> | void;
  onLoadPaper?: (paper: PaperIndexItem) => Promise<void> | void;
  onRemovePaper?: (paper: PaperIndexItem) => Promise<void> | void;
  onSelectAllPapers?: (nextPaperFileIds: string[]) => Promise<void> | void;
  onUploadPaper?: () => void;
  onReindexPaper?: (paper: PaperIndexItem) => Promise<void> | void;
  onRemovePaperFromIndex?: (paper: PaperIndexItem) => Promise<void> | void;
  onOpenPaper?: (paper: PaperIndexItem) => void;
  onSelectPaper?: (paper: PaperIndexItem) => void;
  onOpenSources?: () => void;
  onUploadFile?: () => void;
  onImportFromConnection?: () => void;
  onRetryIngest?: (job: ExploreIngestJob) => void;
  onDismissIngest?: (jobId: string) => void;
  sessions?: readonly ExploreSession[];
  currentSessionId?: string | null;
  currentFirstQuestion?: string | null;
  generatingTitleSessionIds?: ReadonlySet<string>;
  regenerateTitleAvailable?: boolean;
  onSelectSession?: (sessionId: string) => void;
  onNewSession?: () => void;
  onRenameSession?: (sessionId: string, title: string) => Promise<void>;
  onRegenerateTitle?: (session: ExploreSession) => Promise<void> | void;
  onDeleteSession?: (sessionId: string) => Promise<void>;
}) {
  const tables = sessionData?.tables ?? [];
  const emptyInsightSet = useMemo(() => new Set<string>(), []);
  const resolvedLoadingInsights = loadingInsightKeys ?? emptyInsightSet;
  const resolvedUnavailableInsights = unavailableInsightKeys ?? emptyInsightSet;
  const showReportTab = reportAvailable ? true : Boolean(reportStep);
  const showPaperTab = Boolean(paperTarget) || (papersEnabled && loadedPaperFileIds.length > 0);
  const previewFilename =
    paperTarget?.filename ?? papers.find((paper) => paper.project_file_id === paperTarget?.projectFileId)?.filename;
  const isNonPdf = Boolean(previewFilename && !previewFilename.toLowerCase().endsWith(".pdf"));
  const visibleTabs = useMemo(
    () =>
      getVisiblePanelTabs({
        mode: workspaceMode,
        activeTab,
        hasStep: Boolean(step),
        hasReport: showReportTab,
        hasPaperTarget: showPaperTab,
        papersEnabled,
        showSourcesTab,
      }),
    [activeTab, papersEnabled, showPaperTab, showReportTab, showSourcesTab, step, workspaceMode],
  );
  const visibleTabSet = useMemo(() => new Set<ExplorePanelTab>(visibleTabs), [visibleTabs]);
  const resultInsightStepId = resultSourceStepId ?? step?.id ?? null;
  const resultInsightKey = resultInsightStepId ? insightTargetKey(resultInsightStepId, inspectingReportChartId) : null;
  const dataGroups = useMemo(() => groupSessionDataTables(tables, sourcesByVersion), [sourcesByVersion, tables]);
  const activeSelection = useMemo(
    () => findActiveSessionDataEntry(dataGroups, selectedDataVersionId),
    [dataGroups, selectedDataVersionId],
  );
  const activeTable = activeSelection?.entry.table ?? null;
  const hasPackageGroup = dataGroups.some((group) => group.isPackage);
  const loadedTableCount = useMemo(
    () => countLoadedTables(loadedVersionIds, sourcesByVersion, datasetResources),
    [datasetResources, loadedVersionIds, sourcesByVersion],
  );
  const loadedPaperCount = loadedPaperFileIds.length;
  const totalLoadedSourcesCount = loadedTableCount + loadedPaperCount;

  const [mountedPdfFileId, setMountedPdfFileId] = useState<string | null>(null);
  useEffect(() => {
    if (activeTab === "paper" && paperTarget?.projectFileId) setMountedPdfFileId(paperTarget.projectFileId);
  }, [activeTab, paperTarget?.projectFileId]);
  const keepPdfMounted = Boolean(
    paperTarget && (activeTab === "paper" || mountedPdfFileId === paperTarget.projectFileId),
  );
  const selectedPapers = papers.filter((paper) => loadedPaperFileIds.includes(paper.project_file_id));
  const [pdfToolbarContainer, setPdfToolbarContainer] = useState<HTMLDivElement | null>(null);
  const missingPaperCount = loadedPaperFileIds.length - selectedPapers.length;

  const activePaperItem = useMemo(
    () => (paperTarget ? (papers.find((p) => p.project_file_id === paperTarget.projectFileId) ?? null) : null),
    [paperTarget, papers],
  );

  let dataBody: ReactNode;
  if (loadedVersionIds.length === 0) {
    dataBody = (
      <Empty className="border-0 bg-transparent py-12">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Table2 />
          </EmptyMedia>
          <EmptyTitle>No tables loaded yet</EmptyTitle>
          <EmptyDescription>Add one or more datasets in Sources to inspect their columns and rows.</EmptyDescription>
        </EmptyHeader>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => (onOpenSources ? onOpenSources() : onTabChange("sources"))}
        >
          <Database data-icon="inline-start" />
          Open Sources
        </Button>
      </Empty>
    );
  } else if (sessionDataLoading) {
    dataBody = (
      <div role="status" aria-label="Loading session data" className="flex flex-col gap-3">
        <Skeleton className="h-10 w-full rounded-xl" />
        <div className="flex flex-wrap gap-1.5">
          <Skeleton className="h-6 w-20 rounded-md" />
          <Skeleton className="h-6 w-24 rounded-md" />
          <Skeleton className="h-6 w-16 rounded-md" />
        </div>
        <Skeleton className="h-56 w-full rounded-xl" />
      </div>
    );
  } else if (sessionData?.status === "unavailable") {
    dataBody = (
      <Empty className="border-0 bg-transparent py-12">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Table2 />
          </EmptyMedia>
          <EmptyTitle>Data preview not available yet</EmptyTitle>
          <EmptyDescription>
            This server does not expose session data previews yet. You can still manage loaded datasets in Sources and
            ask questions in the chat.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  } else if (sessionDataError) {
    dataBody = <StudioErrorAlert error={sessionDataError} onAction={onErrorAction} />;
  } else if (!activeTable) {
    dataBody = (
      <Empty className="border-0 bg-transparent py-12">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Table2 />
          </EmptyMedia>
          <EmptyTitle>No session tables returned</EmptyTitle>
          <EmptyDescription>Load a dataset in Sources or refresh to view table previews.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  } else {
    dataBody = (
      <div className="flex min-w-0 flex-col gap-4">
        {hasPackageGroup ? (
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0" aria-label="Session tables">
            {dataGroups.map((group) =>
              group.isPackage ? (
                <div
                  key={group.versionId}
                  className="flex flex-col gap-1.5 rounded-lg bg-card/70 px-2.5 py-2 ring-1 ring-border/70"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <Package className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="min-w-0 truncate font-medium text-foreground text-xs" title={group.datasetName}>
                      {group.datasetName}
                    </span>
                    <PackageBadge
                      count={group.source?.resources?.length || group.entries.length}
                      className="h-4.5 px-1.5 text-[10px]"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {group.entries.map((entry) => {
                      const selected = activeSelection?.entry.key === entry.key;
                      return (
                        <Button
                          key={entry.key}
                          type="button"
                          size="xs"
                          variant={selected ? "secondary" : "outline"}
                          aria-pressed={selected}
                          onClick={() => onSelectDataVersionId(entry.key)}
                          className="h-7 max-w-full gap-1.5 whitespace-nowrap text-xs"
                        >
                          <Table2 data-icon="inline-start" />
                          <span className="max-w-36 truncate font-mono text-[11px]">{entry.label}</span>
                          <DataTableRoleBadge role={entry.role} />
                          {entry.table.error && (
                            <AlertTriangle className="size-3 shrink-0 text-destructive" aria-hidden="true" />
                          )}
                        </Button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div key={group.versionId} className="flex flex-wrap items-center gap-1.5">
                  {group.entries.map((entry) => {
                    const selected = activeSelection?.entry.key === entry.key;
                    return (
                      <Button
                        key={entry.key}
                        type="button"
                        size="xs"
                        variant={selected ? "secondary" : "outline"}
                        aria-pressed={selected}
                        onClick={() => onSelectDataVersionId(entry.key)}
                        className="h-7 max-w-48 truncate whitespace-nowrap text-xs"
                      >
                        <Table2 data-icon="inline-start" />
                        <span className="truncate">{entry.label}</span>
                        {entry.table.error && (
                          <AlertTriangle className="size-3 shrink-0 text-destructive" aria-hidden="true" />
                        )}
                      </Button>
                    );
                  })}
                </div>
              ),
            )}
          </fieldset>
        ) : (
          tables.length > 1 && (
            <fieldset className="m-0 flex flex-wrap items-center gap-1.5 border-0 p-0" aria-label="Session tables">
              {dataGroups.flatMap((group) =>
                group.entries.map((entry) => {
                  const selected = activeSelection?.entry.key === entry.key;
                  return (
                    <Button
                      key={entry.key}
                      type="button"
                      size="xs"
                      variant={selected ? "secondary" : "outline"}
                      aria-pressed={selected}
                      onClick={() => onSelectDataVersionId(entry.key)}
                      className="h-7 max-w-48 truncate whitespace-nowrap text-xs"
                    >
                      <Table2 data-icon="inline-start" />
                      <span className="truncate">{entry.label}</span>
                      {entry.table.error && (
                        <AlertTriangle className="size-3 shrink-0 text-destructive" aria-hidden="true" />
                      )}
                    </Button>
                  );
                }),
              )}
            </fieldset>
          )
        )}

        <SessionDataTableView
          projectId={projectId}
          table={activeTable}
          source={sourcesByVersion.get(activeTable.dataset_version_id)}
          packageName={activeSelection?.group.isPackage ? activeSelection.group.datasetName : null}
          resourceRole={activeSelection?.entry.role ?? null}
        />
      </div>
    );
  }

  return (
    <Tabs
      value={activeTab}
      onValueChange={(value) => onTabChange(value as ExplorePanelTab)}
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-0 overflow-hidden bg-card"
    >
      {(activeTab === "paper" || activeTab === "profile") && loadedPaperFileIds.length > 0 && (
        <fieldset aria-label="Selected papers" className="flex min-w-0 shrink-0 gap-1.5 overflow-x-auto px-3.5 py-2">
          {selectedPapers.map((paper) => (
            <Button
              key={paper.project_file_id}
              type="button"
              variant={paperTarget?.projectFileId === paper.project_file_id ? "secondary" : "outline"}
              size="sm"
              aria-pressed={paperTarget?.projectFileId === paper.project_file_id}
              title={getPaperDisplayTitle(paper)}
              disabled={!onSelectPaper}
              onClick={() => onSelectPaper?.(paper)}
              className="h-7 max-w-48 shrink-0"
            >
              <span className="truncate">{getPaperDisplayTitle(paper)}</span>
            </Button>
          ))}
          {missingPaperCount > 0 && (
            <span className="self-center whitespace-nowrap text-muted-foreground text-xs">
              {missingPaperCount} {missingPaperCount === 1 ? "paper unavailable" : "papers unavailable"}
            </span>
          )}
        </fieldset>
      )}
      <div className="@container flex min-h-12 shrink-0 items-center gap-1 bg-card px-1 py-1.5 sm:px-2">
        <TabsList
          data-workspace-mode={workspaceMode}
          className="h-9 min-w-0 flex-1 justify-start gap-0 overflow-x-auto bg-transparent p-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {visibleTabSet.has("data") && (
            <TabsTrigger
              value="data"
              className="h-8 flex-none whitespace-nowrap px-2 text-xs data-active:bg-primary/10 data-active:text-primary data-active:shadow-none sm:px-2.5"
            >
              <Table2
                data-icon="inline-start"
                className={activeTab === "data" ? "text-teal-600 dark:text-teal-400" : undefined}
              />
              Data
            </TabsTrigger>
          )}
          {visibleTabSet.has("result") && (
            <TabsTrigger
              value="result"
              className="h-8 flex-none whitespace-nowrap px-2 text-xs data-active:bg-primary/10 data-active:text-primary data-active:shadow-none sm:px-2.5"
            >
              <BarChart3
                data-icon="inline-start"
                className={activeTab === "result" ? "text-sky-600 dark:text-sky-400" : undefined}
              />
              Result
            </TabsTrigger>
          )}
          {visibleTabSet.has("report") && (
            <TabsTrigger
              value="report"
              className="h-8 flex-none whitespace-nowrap px-2 text-xs data-active:bg-primary/10 data-active:text-primary data-active:shadow-none sm:px-2.5"
            >
              <FileText
                data-icon="inline-start"
                className={activeTab === "report" ? "text-indigo-600 dark:text-indigo-400" : undefined}
              />
              Report
            </TabsTrigger>
          )}
          {visibleTabSet.has("paper") && (
            <TabsTrigger
              value="paper"
              aria-label={isNonPdf ? "Document preview" : "PDF"}
              className="h-8 flex-none whitespace-nowrap px-2 text-xs data-active:bg-primary/10 data-active:text-primary data-active:shadow-none sm:px-2.5 @max-[500px]:px-1"
            >
              <BookOpen
                data-icon="inline-start"
                className={activeTab === "paper" ? "text-blue-600 dark:text-blue-400" : undefined}
              />
              <span className="@max-[500px]:hidden">{isNonPdf ? "Document" : "PDF"}</span>
            </TabsTrigger>
          )}
          {visibleTabSet.has("profile") && activePaperItem?.classification?.confirmed_type === "paper" && (
            <TabsTrigger
              value="profile"
              aria-label="Research profile"
              className="h-8 flex-none whitespace-nowrap px-2 text-xs data-active:bg-primary/10 data-active:text-primary data-active:shadow-none sm:px-2.5 @max-[500px]:px-1"
            >
              <BookOpen data-icon="inline-start" /> <span className="@max-[500px]:hidden">Research profile</span>
            </TabsTrigger>
          )}
          {visibleTabSet.has("sources") && (
            <TabsTrigger
              value="sources"
              aria-label={totalLoadedSourcesCount > 0 ? `Sources, ${totalLoadedSourcesCount} loaded` : "Sources"}
              className="h-8 flex-none whitespace-nowrap px-2 text-xs data-active:bg-primary/10 data-active:text-primary data-active:shadow-none sm:px-2.5 @max-[500px]:px-1"
            >
              <Database data-icon="inline-start" />
              <span className="@max-[500px]:hidden">Sources</span>
              {totalLoadedSourcesCount > 0 && (
                <Badge
                  variant="secondary"
                  className="ml-0.5 h-4 px-1 font-mono text-[10px] tabular-nums @max-[500px]:hidden"
                >
                  {totalLoadedSourcesCount}
                </Badge>
              )}
            </TabsTrigger>
          )}
        </TabsList>

        <div ref={setPdfToolbarContainer} className={cn("shrink-0", activeTab !== "paper" && "hidden")} />
        {onToggleExpanded && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="hidden shrink-0 md:inline-flex"
            aria-label={expanded ? "Restore panel" : "Expand panel"}
            onClick={onToggleExpanded}
          >
            {expanded ? <Minimize2 /> : <Maximize2 />}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Close panel"
          title="Close panel"
          onClick={onClose}
          className="size-7 shrink-0 text-foreground/75 hover:bg-secondary hover:text-foreground dark:text-muted-foreground dark:hover:bg-muted/60 dark:hover:text-foreground"
        >
          <X />
        </Button>
      </div>

      <TabsContent value="result" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {step && chainItem ? (
          <StepResult
            key={step.id}
            step={step}
            stepNumber={chainItem.number}
            parentNumber={chainItem.parentNumber}
            projectId={projectId}
            schemaColumns={schemaColumns}
            canWrite={canAsk}
            askDisabled={askDisabled}
            insightLoading={resultInsightKey ? resolvedLoadingInsights.has(resultInsightKey) : false}
            insightUnavailable={resultInsightKey ? resolvedUnavailableInsights.has(resultInsightKey) : false}
            insightAvailable={insightAvailable}
            highlightedCodeLines={highlightedCodeLines}
            codeHighlightToken={codeHighlightToken}
            explainAvailable={explainAvailable}
            explainPending={explainPending}
            explainRequesting={explainRequesting}
            backToReportLabel={inspectingReportChartId ? "Report" : null}
            onBackToReport={inspectingReportChartId ? () => onTabChange("report") : undefined}
            onExplainChart={
              onExplainChart && resultInsightStepId
                ? () => onExplainChart(resultInsightStepId, inspectingReportChartId)
                : undefined
            }
            onExplainStep={
              onExplainStep && resultInsightStepId
                ? () => onExplainStep(resultInsightStepId, inspectingReportChartId)
                : undefined
            }
            onSelectCodeLines={
              onSelectCodeLines && resultInsightStepId
                ? (range) => onSelectCodeLines(resultInsightStepId, range, inspectingReportChartId)
                : undefined
            }
            onAskSuggestion={(suggestion) => onAskQuestion(suggestion, resultInsightStepId ?? step.id)}
          />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center p-6">
            <Empty className="border-0 bg-transparent">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <BarChart3 />
                </EmptyMedia>
                <EmptyTitle>No result selected</EmptyTitle>
                <EmptyDescription>
                  Click any result card in the conversation or a chart inside a report to inspect its interactive chart,
                  table, and Python code.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </div>
        )}
      </TabsContent>

      {showReportTab && (
        <TabsContent value="report" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <ExploreReportView
            step={reportStep}
            stepNumber={reportChainItem?.number ?? null}
            loadingInsightKeys={resolvedLoadingInsights}
            unavailableInsightKeys={resolvedUnavailableInsights}
            insightAvailable={insightAvailable}
            canExplain={canAsk}
            onInspectChart={(targetStep, block) => onInspectReportChart?.(targetStep, block)}
            onExplainChart={(targetStep, chartId) => onExplainChart?.(targetStep.id, chartId)}
          />
        </TabsContent>
      )}

      {visibleTabSet.has("profile") && (
        <TabsContent value="profile" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {paperTarget ? (
            <ExplorePaperGuide
              paper={activePaperItem}
              title={paperTarget.title}
              profileRecord={paperProfileRecord}
              loading={paperProfileLoading}
              saving={paperProfileSaving}
              canEdit={canAsk}
              onOpenPdf={() => onTabChange("paper")}
              onOpenPage={(page) => {
                onJumpToPaperPage?.(page);
                onTabChange("paper");
              }}
              onSaveProfile={
                onSavePaperProfile ? (patch) => onSavePaperProfile(paperTarget.projectFileId, patch) : undefined
              }
            />
          ) : (
            <ExplorePdfViewer projectId={projectId} target={null} canAsk={canAsk} />
          )}
        </TabsContent>
      )}
      {visibleTabSet.has("paper") && (
        <TabsContent
          value="paper"
          forceMount
          className={cn("min-h-0 min-w-0 flex-1 flex-col overflow-hidden", activeTab === "paper" ? "flex" : "hidden")}
        >
          {paperTarget && isNonPdf ? (
            <ExploreDocumentPreview projectId={projectId} target={paperTarget} />
          ) : keepPdfMounted || !paperTarget ? (
            <ExplorePdfViewer
              projectId={projectId}
              target={paperTarget}
              canAsk={canAsk}
              confirming={confirmingPaperTarget}
              onConfirmCitation={onConfirmPaperTarget}
              toolbarContainer={pdfToolbarContainer}
            />
          ) : null}
        </TabsContent>
      )}

      <TabsContent
        value="data"
        className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain p-4"
      >
        {dataBody}
      </TabsContent>

      <TabsContent
        value="sources"
        className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain p-4"
      >
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <h3 className="font-semibold text-foreground text-sm">Session sources</h3>
              <p className="text-muted-foreground text-xs tabular-nums">
                {loadedTableCount} of {MAX_EXPLORE_TABLES} tables
                {papersEnabled ? ` · ${loadedPaperCount} ${loadedPaperCount === 1 ? "paper" : "papers"}` : ""} loaded in
                this session
              </p>
            </div>
          </div>

          {sourcesError && <StudioErrorAlert error={sourcesError} onAction={onErrorAction} />}

          <ExploreSourcePicker
            projectId={projectId}
            papersEnabled={papersEnabled}
            datasetsHeader={
              <>
                {canAsk && (canUploadFiles || onImportFromConnection) && (
                  <div className="flex flex-col gap-2.5 rounded-xl border border-border border-dashed bg-card px-3.5 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="font-medium text-foreground text-xs">Add new data to this session</span>
                        <span className="text-[11px] text-muted-foreground">
                          {canUploadFiles && acceptedTypesLabel
                            ? `Drop ${acceptedTypesLabel} files here or import from a connection.`
                            : "Import a dataset from a connected data source."}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {canUploadFiles && onUploadFile && (
                          <Button type="button" size="xs" variant="outline" disabled={busy} onClick={onUploadFile}>
                            <Upload data-icon="inline-start" />
                            Upload file
                          </Button>
                        )}
                        {onImportFromConnection && (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={busy}
                            onClick={onImportFromConnection}
                          >
                            <Plug data-icon="inline-start" />
                            Connection
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {ingestJobs.length > 0 && (
                  <ExploreIngestList
                    jobs={ingestJobs}
                    onRetry={onRetryIngest ?? (() => undefined)}
                    onDismiss={onDismissIngest ?? (() => undefined)}
                  />
                )}
              </>
            }
            sources={sources}
            sourcesLoading={sourcesLoading}
            loadedVersionIds={loadedVersionIds}
            datasetResources={datasetResources}
            papers={papers}
            papersLoading={papersLoading}
            loadedPaperFileIds={loadedPaperFileIds}
            canAsk={canAsk}
            busyVersionId={busyVersionId}
            busyPaperId={busyPaperId}
            uploadingPaper={uploadingPaper}
            busy={busy}
            searchable
            onLoadVersion={onLoadVersion}
            onRemoveVersion={onRemoveVersion}
            onSelectDatasetResource={onSelectDatasetResource}
            onUploadFile={canUploadFiles ? onUploadFile : undefined}
            onImportFromConnection={canAsk ? onImportFromConnection : undefined}
            onLoadPaper={onLoadPaper ?? (() => undefined)}
            onRemovePaper={onRemovePaper ?? (() => undefined)}
            onSelectAllPapers={onSelectAllPapers}
            onUploadPaper={onUploadPaper}
            onReindexPaper={onReindexPaper}
            onRemovePaperFromIndex={onRemovePaperFromIndex}
            onOpenPaper={onOpenPaper}
          />
        </div>
      </TabsContent>

      <TabsContent value="history" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <ExploreHistoryPanel
          sessions={sessions}
          currentSessionId={currentSessionId}
          currentFirstQuestion={currentFirstQuestion}
          sourcesByVersion={sourcesByVersion}
          canAsk={canAsk}
          busy={busy}
          generatingTitleSessionIds={generatingTitleSessionIds}
          regenerateTitleAvailable={regenerateTitleAvailable}
          onSelectSession={(sessionId) => onSelectSession?.(sessionId)}
          onNewSession={() => onNewSession?.()}
          onRenameSession={onRenameSession ?? (async () => undefined)}
          onRegenerateTitle={onRegenerateTitle}
          onDeleteSession={onDeleteSession ?? (async () => undefined)}
          onClose={onClose}
        />
      </TabsContent>
    </Tabs>
  );
}
