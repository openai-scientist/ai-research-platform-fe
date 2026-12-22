"use client";

import { useEffect, useMemo, useState } from "react";

import Link from "next/link";

import { cn } from "cn";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Pencil,
  Sheet,
  ShieldCheck,
  Table2,
} from "lucide-react";
import { toast } from "sonner";

import { DialogScrollArea } from "@/components/dialog-scroll-area";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useApiQuery } from "@/hooks/use-api";
import { usePackageRelationSuggestionsQuery, usePackageVersionDetailQuery } from "@/hooks/use-dataset-packages";
import { useDatasetAccessRefresh, useProjectAccess } from "@/hooks/use-project-access";
import { projectKeys } from "@/lib/api/query-keys";
import {
  formatCombinedTableSummary,
  formatPackageError,
  hasExplicitPackageCombination,
  hasRelationSuggestionResources,
  isPackageRouteUnavailable,
  isTabularFormat,
  type PackageResource,
  type PackageVersionDetail,
  type ResourcePreviewData,
} from "@/lib/api/services/dataset-package-schemas";
import { type DatasetItem, type DatasetVersionItem, fetchDatasets } from "@/lib/api/services/fetch-datasets";
import { displayFilename } from "@/lib/display-filename";
import { ApiError } from "@/types/api";

import { stageUrl } from "../workspaces/_components/workspace-links";
import { DatasetCsvPreview } from "./dataset-csv-preview";
import { DatasetFileTabs, type FileTab } from "./dataset-file-tabs";
import { formatSize, timeAgo } from "./dataset-format";
import { RESOURCE_ROLE_META } from "./dataset-package-badge";
import { DatasetPackageBuilderDialog } from "./dataset-package-builder";
import { DatasetPackageCombineReport } from "./dataset-package-combine-report";
import { DatasetPackageRelations } from "./dataset-package-relations";
import { DatasetPreviewColumns } from "./dataset-preview-columns";
import { useDatasetProfile } from "./dataset-profile";
import { shortHash } from "./dataset-version-integrity";
import { ListState } from "./workspace-ui";

const REDACTED = "[REDACTED]";
/** The tab of the one table the files make; no file can have this name. */
const COMBINED = "/combined";
const MASKED_LABEL = "Hidden to protect personal data";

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

function CopyableHash({ label, hash }: { label: string; hash: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex min-w-0 items-center gap-1 text-muted-foreground text-xs">
      <span className="shrink-0">{label}</span>
      <Tooltip>
        <TooltipTrigger asChild>
          <code className="min-w-0 cursor-default truncate font-mono">{shortHash(hash)}…</code>
        </TooltipTrigger>
        <TooltipContent className="max-w-[calc(100vw-2rem)] break-all font-mono">{hash}</TooltipContent>
      </Tooltip>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="size-6 shrink-0 text-muted-foreground hover:text-foreground"
        aria-label={copied ? `${label} copied` : `Copy ${label}`}
        onClick={() =>
          navigator.clipboard.writeText(hash).then(
            () => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2000);
            },
            () => toast.error("Couldn't copy to the clipboard."),
          )
        }
      >
        {copied ? <Check className="text-emerald-600" /> : <Copy />}
      </Button>
    </div>
  );
}

/** Renders a parsed `DatasetPreview` (`columns` + row cell arrays) by column index. */
export function PackageResourcePreviewTable({
  resourceName,
  preview,
}: {
  resourceName: string;
  preview: Pick<ResourcePreviewData, "columns" | "rows">;
}) {
  const columns = preview.columns.slice(0, 50);
  if (columns.length === 0 || preview.rows.length === 0) return null;

  return (
    <DialogScrollArea
      horizontal
      contentLabel={`Preview table for ${resourceName}`}
      className="max-h-[max(16rem,calc(100dvh-26rem))] rounded-lg border border-border"
      contentClassName="p-0!"
    >
      <Table className="text-xs">
        <TableHeader className="sticky top-0 z-10 bg-muted">
          <TableRow>
            <TableHead className="h-9 w-12 border-border/70 border-r text-[11px] text-muted-foreground">Row</TableHead>
            {columns.map((column, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: Column positions are fixed in this immutable preview.
              <TableHead
                key={index}
                className="h-9 min-w-36 max-w-72 whitespace-nowrap border-border/70 border-r text-xs"
              >
                <span className="inline-flex items-center gap-1.5">
                  {column || `Column ${index + 1}`}
                  {preview.rows.every((row) => row[index] === REDACTED) && (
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
          {preview.rows.map((row, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: Row coordinates are stable in this unsorted preview.
            <TableRow key={index}>
              <TableCell className="border-border/70 border-r py-1.5 text-muted-foreground tabular-nums">
                {index + 1}
              </TableCell>
              {columns.map((_, column) => (
                <TableCell
                  // biome-ignore lint/suspicious/noArrayIndexKey: Column index identifies each cell.
                  key={column}
                  className="max-w-72 truncate border-border/70 border-r py-1.5 tabular-nums"
                  title={row[column] === REDACTED ? undefined : (row[column] ?? "")}
                >
                  {row[column] === REDACTED ? <MaskedCell /> : (row[column] ?? "")}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </DialogScrollArea>
  );
}

/** Shows or hides the original values of the personal columns. */
function PersonalDataSwitch({
  revealed,
  onRevealedChange,
}: {
  revealed: boolean;
  onRevealedChange: (revealed: boolean) => void;
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className="h-7 whitespace-nowrap px-2 text-foreground text-xs"
      aria-pressed={revealed}
      title={
        revealed
          ? "Showing the original values. This view is recorded."
          : "Personal data is hidden here; exports hold the original."
      }
      onClick={() => onRevealedChange(!revealed)}
    >
      {revealed ? <EyeOff data-icon="inline-start" /> : <Eye data-icon="inline-start" />}
      {revealed ? "Hide personal data" : "Show personal data"}
    </Button>
  );
}

/** The table a Data run reads: its rows, the statistics of its columns and what the checks found. */
function CombinedTablePreview({
  projectId,
  version,
  rows,
  revealed,
  maskingAvailable,
  onRevealedChange,
  onMaskingAvailable,
}: {
  projectId: string;
  version: DatasetVersionItem;
  rows: number;
  revealed: boolean;
  maskingAvailable: boolean;
  onRevealedChange: (revealed: boolean) => void;
  onMaskingAvailable: (available: boolean) => void;
}) {
  // The same query (and cache) as the preview's own.
  const table = useDatasetProfile(projectId, version.dataset_id, version.id).data?.tables[0];
  const duplicates = table?.stats?.exact_duplicate_rows;
  const personal = table?.personal_columns.length;
  const facts = [
    duplicates !== undefined && `${duplicates.toLocaleString("en-US")} duplicate ${duplicates === 1 ? "row" : "rows"}`,
    personal !== undefined && `${personal} personal data ${personal === 1 ? "column" : "columns"}`,
    rows > 100 && "preview of the first 100 rows",
  ].filter(Boolean);
  return (
    <>
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-muted-foreground text-xs">
        <p className="tabular-nums">{["The table a Data run reads", ...facts].join(" · ")}</p>
        {maskingAvailable && <PersonalDataSwitch revealed={revealed} onRevealedChange={onRevealedChange} />}
      </div>
      <DatasetCsvPreview
        projectId={projectId}
        datasetId={version.dataset_id}
        version={version}
        combined
        inline
        note={false}
        revealed={revealed}
        onMaskingAvailable={onMaskingAvailable}
      />
    </>
  );
}

function PackageResourcePreviewGrid({
  projectId,
  datasetId,
  versionId,
  resource,
  revealed,
  maskingAvailable: showsSwitch,
  onRevealedChange,
  onMaskingAvailable,
  combinedSummary,
  onShowCombined,
}: {
  projectId: string;
  datasetId: string;
  versionId: string;
  resource: PackageResource;
  revealed: boolean;
  maskingAvailable: boolean;
  onRevealedChange: (revealed: boolean) => void;
  onMaskingAvailable: (available: boolean) => void;
  /** What the combined table is, in a sentence, for where its statistics are worked out. */
  combinedSummary: string;
  /** Opens the combined table; left out when the files do not combine yet. */
  onShowCombined?: () => void;
}) {
  const [view, setView] = useState("detail");
  const access = useProjectAccess(projectId);
  const canRead = Boolean(access.context?.permissions.can_read_raw_datasets);
  const tabular = isTabularFormat(resource.format);

  const query = useApiQuery(
    [
      ...projectKeys.dataset(projectId, datasetId),
      "resource-preview",
      versionId,
      resource.name,
      access.userId,
      access.context?.settings_version,
      revealed,
    ],
    (signal) => fetchDatasets.previewResource(projectId, datasetId, versionId, resource.name, signal, revealed),
    {
      enabled: canRead && tabular,
      gcTime: 0,
      silentErrorCodes: ["NOT_FOUND", "UNSUPPORTED_MEDIA_TYPE", "DATASET_FILE_MISSING"],
    },
  );
  useDatasetAccessRefresh(projectId, query.error);

  const missingFileError =
    query.error instanceof ApiError && query.error.code === "DATASET_FILE_MISSING" ? query.error : null;
  useEffect(() => {
    if (!missingFileError) return;
    toast.error(formatPackageError(missingFileError), {
      id: `package-resource-missing:${versionId}:${resource.name}`,
    });
  }, [missingFileError, resource.name, versionId]);

  const preview = !query.isError && canRead ? query.data?.data : undefined;
  const maskingAvailable = Boolean(preview?.masking_available);
  useEffect(() => {
    onMaskingAvailable(maskingAvailable);
  }, [maskingAvailable, onMaskingAvailable]);

  if (!access.context && access.isPending) {
    return <Skeleton className="h-48 w-full rounded-lg" />;
  }

  if (!canRead) {
    return (
      <p className="py-6 text-center text-muted-foreground text-sm">
        Raw dataset previews are restricted by this project&apos;s settings.
      </p>
    );
  }

  if (!tabular) {
    return (
      <Empty className="border border-dashed py-8">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FileText />
          </EmptyMedia>
          <EmptyTitle>{displayFilename(resource.original_filename ?? resource.name)}</EmptyTitle>
          <EmptyDescription>
            {resource.format.toUpperCase()} file · {formatSize(resource.bytes)}. Kept inside this dataset as a reference
            file; export the package to view its contents.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const hasRows = Boolean(preview && preview.columns.length > 0 && preview.rows.length > 0);

  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-2.5">
      <ListState
        pending={query.isFetching && !query.data}
        failed={query.isError}
        empty={!query.isFetching && !query.isError && !hasRows}
        title="Resource rows"
        retry={query.refetch}
      />
      {preview && hasRows && (
        <Tabs value={view} onValueChange={setView} className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b pb-1">
            <TabsList variant="line" className="justify-start">
              <TabsTrigger value="detail">Detail</TabsTrigger>
              <TabsTrigger value="column">Column</TabsTrigger>
            </TabsList>
            <p className="text-muted-foreground text-xs tabular-nums">
              {[
                resource.row_count !== null && `${resource.row_count.toLocaleString("en-US")} rows`,
                `${preview.columns.length} columns`,
                `${resource.format.toUpperCase()}, ${formatSize(resource.bytes)}`,
                resource.role === "lookup" && resource.key && `matched on ${resource.key}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <div className="flex items-center gap-2 text-muted-foreground text-xs sm:ml-auto">
              <Tooltip>
                <TooltipTrigger asChild>
                  <span
                    // biome-ignore lint/a11y/noNoninteractiveTabindex: the explanation must be reachable by keyboard.
                    tabIndex={0}
                    className="inline-flex cursor-help items-center gap-1.5 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="size-1.5 rounded-full bg-muted-foreground/50" aria-hidden="true" />
                    Not profiled
                  </span>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">
                  {onShowCombined
                    ? "Files are not profiled one by one. The statistics are in Combined table, the table a Data run reads."
                    : "Files are profiled as one table, once they are set to combine."}
                </TooltipContent>
              </Tooltip>
              {showsSwitch && <PersonalDataSwitch revealed={revealed} onRevealedChange={onRevealedChange} />}
            </div>
          </div>
          <TabsContent value="detail" className="min-w-0">
            <PackageResourcePreviewTable resourceName={resource.name} preview={preview} />
          </TabsContent>
          <TabsContent value="column">
            <DatasetPreviewColumns
              columns={preview.columns}
              note={
                <div className="flex flex-col gap-2 rounded-lg border bg-muted/25 px-3 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-muted-foreground">
                    This dataset is studied as one combined table ({combinedSummary}). Each column&apos;s type, missing
                    values and distinct counts are worked out on that table, not file by file.
                  </p>
                  {onShowCombined && (
                    <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={onShowCombined}>
                      Open Combined table
                    </Button>
                  )}
                </div>
              }
            />
          </TabsContent>
        </Tabs>
      )}
      {preview?.truncated && (
        <p className="text-muted-foreground text-xs">
          Showing the first {preview.rows.length} rows. Export the Data Package to access the full table.
        </p>
      )}
    </div>
  );
}

function fallbackDetailFromVersion(version: DatasetVersionItem): PackageVersionDetail | null {
  if (!version.resources && !version.descriptor && !version.combine) return null;
  return {
    id: version.id,
    dataset_id: version.dataset_id,
    version_number: version.version_number,
    original_filename: version.original_filename,
    size_bytes: version.size_bytes,
    sha256: version.sha256,
    package_sha256: version.package_sha256 ?? (version.sha256 || null),
    descriptor_key: version.descriptor_key ?? null,
    row_count: version.row_count,
    column_names: version.column_names,
    created_by_user_id: version.created_by_user_id,
    created_at: version.created_at,
    layout: "package",
    resource_count: version.resource_count ?? version.resources?.length ?? null,
    descriptor: version.descriptor ?? null,
    resources: version.resources ?? [],
    combine: version.combine ?? null,
    relations: version.relations ?? null,
  };
}

/**
 * Full Data Package version view:
 * - Relations diagram (primary center, lookups joined by key, stacks underneath)
 * - Combine report (rows each file adds, lookup misses, refusals in plain words)
 * - Resource tabs with per-resource preview grid and per-file metadata/hash
 * - Integrity hashes (package SHA-256 and per-file SHA-256/MD5) and Data Package v2 metadata
 */
export function DatasetPackageView({
  dataset,
  projectId,
  version,
  canWrite,
  onShowLatest,
  editOpen,
  onEditOpenChange,
}: {
  dataset: DatasetItem;
  projectId: string;
  version: DatasetVersionItem;
  canWrite: boolean;
  onShowLatest: () => void;
  editOpen: boolean;
  onEditOpenChange: (open: boolean) => void;
}) {
  const detailQuery = usePackageVersionDetailQuery(projectId, dataset.id, version.id, true);
  const fallbackDetail = useMemo(() => fallbackDetailFromVersion(version), [version]);
  const detail = detailQuery.data?.data ?? fallbackDetail;
  const embeddedRelations = hasRelationSuggestionResources(detail?.relations) ? detail.relations : null;
  const suggestQuery = usePackageRelationSuggestionsQuery(
    projectId,
    dataset.id,
    detail?.id,
    Boolean(detail && !embeddedRelations),
  );
  const relationSuggestion = embeddedRelations ?? suggestQuery.data?.data ?? null;
  const older = version.id !== dataset.latest_version?.id;

  const [selectedResourceName, setSelectedResourceName] = useState<string>("");
  const [revealed, setRevealed] = useState(false);
  const [maskingAvailable, setMaskingAvailable] = useState(false);
  const [technicalOpen, setTechnicalOpen] = useState(false);
  // Closed until asked for, unless the files cannot be combined yet.
  const [combineOpen, setCombineOpen] = useState<boolean | null>(null);
  const [editInitialTab, setEditInitialTab] = useState<"resources" | "metadata">("resources");

  function openPackageEditor(tab: "resources" | "metadata") {
    setEditInitialTab(tab);
    onEditOpenChange(true);
  }

  const orderedResources = useMemo(() => {
    const list = detail?.resources ?? [];
    const order = { primary: 0, stack: 1, lookup: 2, aside: 3 } as const;
    return [...list].sort((a, b) => order[a.role] - order[b.role] || a.position - b.position);
  }, [detail?.resources]);

  const activeResource = useMemo(() => {
    if (orderedResources.length === 0) return null;
    return orderedResources.find((item) => item.name === selectedResourceName) ?? orderedResources[0];
  }, [orderedResources, selectedResourceName]);
  // The combined table comes first: it is the one studied.
  const combinedRows = detail?.combine?.status === "ok" ? detail.combine.total_rows : null;
  const activeTab =
    combinedRows !== null && (selectedResourceName === "" || selectedResourceName === COMBINED)
      ? COMBINED
      : (activeResource?.name ?? "");

  // Reset revealed state when switching versions or resource tabs.
  const activeKey = `${version.id}:${activeTab}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: changing version or resource hides personal data again.
  useEffect(() => {
    setRevealed(false);
    setMaskingAvailable(false);
  }, [activeKey]);

  // Never fall back to ordinary CSV preview for a Data Package version.
  if (detailQuery.isError && isPackageRouteUnavailable(detailQuery.error) && !detail) {
    return (
      <Empty className="border border-dashed py-8">
        <EmptyHeader>
          <EmptyTitle>Data Package details unavailable</EmptyTitle>
          <EmptyDescription>{formatPackageError(detailQuery.error)}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  if (detailQuery.isPending && !detail) {
    return (
      <div role="status" className="flex flex-col gap-4" aria-label="Loading data package">
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-48 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
    );
  }

  if (detailQuery.isError && !detail) {
    return (
      <Button variant="outline" className="self-start" onClick={() => void detailQuery.refetch()}>
        Reload package version
      </Button>
    );
  }

  if (!detail) return null;

  const descriptor = detail.descriptor;
  const hasMetadata = Boolean(
    descriptor &&
      (descriptor.title ||
        descriptor.description ||
        descriptor.licenses.length > 0 ||
        descriptor.contributors.length > 0 ||
        descriptor.keywords.length > 0 ||
        descriptor.doi ||
        descriptor.homepage),
  );
  const packageHash = detail.package_sha256 ?? (detail.sha256 || null);
  const hasExplicitCombination = hasExplicitPackageCombination(detail);
  const combineRefused = Boolean(
    detail.combine && (detail.combine.status === "refused" || detail.combine.refusals.length > 0),
  );
  const analysisSummary = formatCombinedTableSummary(orderedResources, detail.combine);
  const activeLinksCount = orderedResources.filter(
    (resource) => resource.role === "lookup" || resource.role === "stack",
  ).length;
  const fileTabs: FileTab[] = orderedResources.map((resource) => ({
    value: resource.name,
    name: displayFilename(resource.original_filename ?? resource.name),
    title: resource.original_filename ?? resource.name,
    icon: isTabularFormat(resource.format) ? (
      <Sheet className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
    ) : (
      <FileText className="size-3.5 shrink-0" aria-hidden="true" />
    ),
    note: RESOURCE_ROLE_META[resource.role].shortLabel,
  }));
  if (combinedRows !== null) {
    fileTabs.unshift({
      value: COMBINED,
      name: "Combined table",
      icon: <Table2 className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />,
    });
  }
  const showMap = hasExplicitCombination && (orderedResources.length >= 4 || activeLinksCount >= 2);

  return (
    <div className="flex min-w-0 flex-col gap-6">
      {older && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-amber-900 text-sm dark:text-amber-200">
          <span>
            <span className="font-medium">Viewing v{version.version_number}</span>
            <span className="text-muted-foreground">
              {" "}
              · from {timeAgo(version.created_at)} · {detail.resources.length}{" "}
              {detail.resources.length === 1 ? "file" : "files"}
            </span>
          </span>
          <Button variant="outline" size="sm" className="h-7 whitespace-nowrap" onClick={onShowLatest}>
            Back to latest (v{dataset.latest_version?.version_number})
          </Button>
        </div>
      )}

      {/* What the files make together: one sentence, with the file-by-file account behind it */}
      <Collapsible
        open={hasExplicitCombination && (combineOpen ?? combineRefused)}
        onOpenChange={setCombineOpen}
        className="rounded-xl border bg-card"
        data-slot="package-analysis-summary"
      >
        <div className="flex min-w-0 flex-col gap-2 px-3.5 py-2.5 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 items-start gap-2 text-sm">
            <Table2 className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 break-words tabular-nums">{analysisSummary}</span>
            {combineRefused && (
              <Badge
                variant="outline"
                className="shrink-0 gap-1 border-amber-500/40 bg-amber-500/10 font-normal text-amber-900 dark:text-amber-200"
              >
                <AlertTriangle data-icon="inline-start" aria-hidden="true" />
                Needs adjustment
              </Badge>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-1">
            {hasExplicitCombination && (
              <CollapsibleTrigger asChild>
                <Button type="button" variant="ghost" size="sm" className="group whitespace-nowrap">
                  How files combine
                  <ChevronDown
                    data-icon="inline-end"
                    className="transition-transform group-data-[state=open]:rotate-180"
                  />
                </Button>
              </CollapsibleTrigger>
            )}
            {canWrite && (
              <Button
                variant="ghost"
                size="sm"
                className="whitespace-nowrap"
                aria-label="Change how files combine"
                onClick={() => openPackageEditor("resources")}
              >
                <Pencil data-icon="inline-start" />
                Change
              </Button>
            )}
          </div>
        </div>
        <CollapsibleContent className="flex min-w-0 flex-col gap-3 border-t p-3.5">
          <DatasetPackageCombineReport report={detail.combine} bare />
          {showMap && (
            <DatasetPackageRelations
              resources={orderedResources}
              suggestion={relationSuggestion}
              combineReport={detail.combine}
              selectedResource={activeTab === COMBINED ? undefined : activeResource?.name}
              onSelectResource={setSelectedResourceName}
              compact
              hideSummary
            />
          )}
        </CollapsibleContent>
      </Collapsible>

      {/* The files: pick one, then look at its rows */}
      {orderedResources.length === 0 ? (
        <Empty className="border border-dashed py-8">
          <EmptyHeader>
            <EmptyTitle>No files listed</EmptyTitle>
            <EmptyDescription>This dataset version does not contain any files yet.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Tabs value={activeTab} onValueChange={setSelectedResourceName} className="min-w-0 gap-3 border-t pt-5">
          <DatasetFileTabs tabs={fileTabs} active={activeTab} onSelect={setSelectedResourceName} />
          {combinedRows !== null && (
            <TabsContent value={COMBINED} className="mt-0 flex min-w-0 flex-col gap-2">
              <CombinedTablePreview
                key={packageHash}
                projectId={projectId}
                version={{ ...version, package_sha256: packageHash }}
                rows={combinedRows}
                revealed={revealed}
                maskingAvailable={maskingAvailable}
                onRevealedChange={setRevealed}
                onMaskingAvailable={setMaskingAvailable}
              />
            </TabsContent>
          )}
          {orderedResources.map((resource) => (
            <TabsContent key={resource.name} value={resource.name} className="mt-0 flex min-w-0 flex-col gap-2">
              <PackageResourcePreviewGrid
                projectId={projectId}
                datasetId={dataset.id}
                versionId={detail.id}
                resource={resource}
                revealed={revealed}
                maskingAvailable={maskingAvailable}
                onRevealedChange={setRevealed}
                onMaskingAvailable={setMaskingAvailable}
                combinedSummary={analysisSummary}
                onShowCombined={combinedRows !== null ? () => setSelectedResourceName(COMBINED) : undefined}
              />
            </TabsContent>
          ))}
        </Tabs>
      )}

      {/* Collapsed Technical details: Integrity hashes + Frictionless Data Package metadata */}
      <Collapsible open={technicalOpen} onOpenChange={setTechnicalOpen}>
        <Card size="sm" data-slot="package-technical-details">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <ShieldCheck className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span>Technical details</span>
            </CardTitle>
            <CardDescription className="text-xs">
              Integrity hashes (SHA-256) and Frictionless package metadata for reproducibility.
            </CardDescription>
            <CardAction>
              <CollapsibleTrigger asChild>
                <Button type="button" variant="ghost" size="sm" className="h-7 whitespace-nowrap">
                  {technicalOpen ? "Hide" : "Show"}
                  <ChevronDown
                    data-icon="inline-end"
                    className={cn("transition-transform", technicalOpen && "rotate-180")}
                  />
                </Button>
              </CollapsibleTrigger>
            </CardAction>
          </CardHeader>

          <CollapsibleContent>
            <CardContent className="border-t pt-4">
              <div className="grid min-w-0 gap-4 lg:grid-cols-2">
                <div className="flex min-w-0 flex-col gap-3 rounded-lg border bg-muted/15 p-3.5">
                  <div className="flex flex-col gap-0.5">
                    <h3 className="flex items-center gap-1.5 font-medium text-sm">
                      <ShieldCheck className="size-4 text-muted-foreground" aria-hidden="true" />
                      Integrity hashes
                    </h3>
                    <p className="text-muted-foreground text-xs">
                      One canonical SHA-256 identifies the whole package, alongside each file&apos;s hash.
                    </p>
                  </div>
                  {packageHash && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2">
                      <span className="font-medium text-xs">Package descriptor</span>
                      <CopyableHash label="SHA-256" hash={packageHash} />
                    </div>
                  )}
                  {orderedResources.length > 0 && (
                    <ul
                      className="flex min-w-0 flex-col divide-y rounded-lg border bg-background"
                      aria-label="Per-file hashes"
                    >
                      {orderedResources.map((resource) => (
                        <li key={resource.name} className="flex min-w-0 flex-col gap-1 px-3 py-2 text-xs">
                          <div className="flex min-w-0 items-center justify-between gap-2">
                            <span className="truncate font-medium" title={resource.path}>
                              {resource.name}
                            </span>
                            <span className="shrink-0 text-muted-foreground tabular-nums">
                              {resource.format.toUpperCase()} · {formatSize(resource.bytes)}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                            {resource.sha256 ? (
                              <CopyableHash label="SHA-256" hash={resource.sha256} />
                            ) : (
                              <span className="text-muted-foreground">SHA-256 pending</span>
                            )}
                            {resource.md5 && <CopyableHash label="MD5" hash={resource.md5} />}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="flex min-w-0 flex-col gap-3 rounded-lg border bg-muted/15 p-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-col gap-0.5">
                      <h3 className="font-medium text-sm">Package metadata</h3>
                      <p className="text-muted-foreground text-xs">Frictionless Data Package v2 descriptor fields.</p>
                    </div>
                    {canWrite && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 whitespace-nowrap"
                        onClick={() => openPackageEditor("metadata")}
                      >
                        <Pencil data-icon="inline-start" />
                        Edit details
                      </Button>
                    )}
                  </div>
                  {hasMetadata && descriptor ? (
                    <dl className="flex min-w-0 flex-col gap-3 text-sm">
                      {descriptor.title && (
                        <div className="flex flex-col gap-0.5">
                          <dt className="text-muted-foreground text-xs">Title</dt>
                          <dd className="break-words font-medium">{descriptor.title}</dd>
                        </div>
                      )}
                      {descriptor.description && (
                        <div className="flex flex-col gap-0.5">
                          <dt className="text-muted-foreground text-xs">Description</dt>
                          <dd className="whitespace-pre-wrap break-words text-sm">{descriptor.description}</dd>
                        </div>
                      )}
                      <div className="grid gap-3 sm:grid-cols-2">
                        {descriptor.licenses.length > 0 && (
                          <div className="flex flex-col gap-1">
                            <dt className="text-muted-foreground text-xs">License</dt>
                            <dd className="flex flex-wrap gap-1">
                              {descriptor.licenses.map((lic) => (
                                <Badge key={lic.name || lic.title} variant="outline" className="font-normal">
                                  {lic.title || lic.name}
                                </Badge>
                              ))}
                            </dd>
                          </div>
                        )}
                        {descriptor.doi && (
                          <div className="flex flex-col gap-0.5">
                            <dt className="text-muted-foreground text-xs">DOI</dt>
                            <dd className="break-all font-mono text-xs">{descriptor.doi}</dd>
                          </div>
                        )}
                      </div>
                      {descriptor.contributors.length > 0 && (
                        <div className="flex flex-col gap-1">
                          <dt className="text-muted-foreground text-xs">Creators</dt>
                          <dd className="flex flex-wrap gap-1.5 text-sm">
                            {descriptor.contributors.map((person) => (
                              <Badge key={person.title} variant="secondary" className="font-normal">
                                {person.title}
                              </Badge>
                            ))}
                          </dd>
                        </div>
                      )}
                      {descriptor.keywords.length > 0 && (
                        <div className="flex flex-col gap-1">
                          <dt className="text-muted-foreground text-xs">Keywords</dt>
                          <dd className="flex flex-wrap gap-1">
                            {descriptor.keywords.map((keyword) => (
                              <Badge key={keyword} variant="outline" className="font-normal">
                                {keyword}
                              </Badge>
                            ))}
                          </dd>
                        </div>
                      )}
                    </dl>
                  ) : (
                    <p className="text-muted-foreground text-sm">
                      No citation or descriptor metadata added yet.
                      {canWrite && " Use Edit details to add a license, creators, keywords, or DOI."}
                    </p>
                  )}
                </div>
              </div>
            </CardContent>
          </CollapsibleContent>
        </Card>
      </Collapsible>

      {canWrite && (
        <DatasetPackageBuilderDialog
          open={editOpen}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setEditInitialTab("resources");
            onEditOpenChange(nextOpen);
          }}
          projectId={projectId}
          datasetId={dataset.id}
          datasetName={dataset.name}
          initialVersion={detail}
          initialSuggestion={relationSuggestion}
          initialTab={editInitialTab}
        />
      )}
    </div>
  );
}
