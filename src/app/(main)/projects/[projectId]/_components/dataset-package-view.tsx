"use client";

import { useEffect, useMemo, useState } from "react";

import { cn } from "cn";
import { Check, Copy, Eye, EyeOff, FileText, GitBranch, KeyRound, Pencil, Sheet, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { DialogScrollArea } from "@/components/dialog-scroll-area";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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

import { DatasetColumnProfile } from "./dataset-column-profile";
import { formatSize, timeAgo } from "./dataset-format";
import { ResourceRoleBadge } from "./dataset-package-badge";
import { DatasetPackageBuilderDialog } from "./dataset-package-builder";
import { DatasetPackageCombineReport } from "./dataset-package-combine-report";
import { DatasetPackageRelations } from "./dataset-package-relations";
import { shortHash, VersionHash } from "./dataset-version-integrity";
import { ListState } from "./workspace-ui";

const REDACTED = "[REDACTED]";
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
      <Table>
        <TableHeader className="sticky top-0 bg-muted">
          <TableRow>
            <TableHead className="w-12">Row</TableHead>
            {columns.map((column, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: Column positions are fixed in this immutable preview.
              <TableHead key={index} className="min-w-36 whitespace-normal break-words">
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
              <TableCell className="align-top text-muted-foreground tabular-nums">{index + 1}</TableCell>
              {columns.map((_, column) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: Column index identifies each cell.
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
}

function PackageResourcePreviewGrid({
  projectId,
  datasetId,
  versionId,
  resource,
  revealed,
  onMaskingAvailable,
}: {
  projectId: string;
  datasetId: string;
  versionId: string;
  resource: PackageResource;
  revealed: boolean;
  onMaskingAvailable: (available: boolean) => void;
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
            {resource.format.toUpperCase()} file · {formatSize(resource.bytes)}. Kept inside the Data Package as an
            aside file; export the package to view its contents.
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
          <TabsList variant="line" className="justify-start">
            <TabsTrigger value="detail">Detail</TabsTrigger>
            <TabsTrigger value="compact">Compact</TabsTrigger>
            <TabsTrigger value="column">Column</TabsTrigger>
          </TabsList>
          <TabsContent value="detail" className="min-w-0">
            <div className="flex flex-wrap gap-x-5 gap-y-1 border-y bg-muted/25 px-3 py-3 text-muted-foreground text-xs">
              <span>{resource.row_count?.toLocaleString("en-US") ?? "Unknown"} rows</span>
              <span>{preview.columns.length} columns</span>
              <span>Preview of {preview.rows.length} rows</span>
            </div>
            {preview.masking_available ? (
              <p className="px-3 py-2 text-muted-foreground text-xs">
                Column profiles are unavailable while preview masking is enabled.
              </p>
            ) : (
              <DatasetColumnProfile
                projectId={projectId}
                datasetId={datasetId}
                versionId={versionId}
                resourceName={resource.name}
                compact
              />
            )}
            <PackageResourcePreviewTable resourceName={resource.name} preview={preview} />
          </TabsContent>
          <TabsContent value="compact" className="min-w-0">
            <PackageResourcePreviewTable resourceName={resource.name} preview={preview} />
          </TabsContent>
          <TabsContent value="column">
            {preview.masking_available ? (
              <p className="py-4 text-muted-foreground text-sm">
                Column profiles are unavailable while preview masking is enabled. Use Detail or Compact to view rows
                under the current preview settings.
              </p>
            ) : (
              <DatasetColumnProfile
                projectId={projectId}
                datasetId={datasetId}
                versionId={versionId}
                resourceName={resource.name}
              />
            )}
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

  const orderedResources = useMemo(() => {
    const list = detail?.resources ?? [];
    const order = { primary: 0, stack: 1, lookup: 2, aside: 3 } as const;
    return [...list].sort((a, b) => order[a.role] - order[b.role] || a.position - b.position);
  }, [detail?.resources]);

  const activeResource = useMemo(() => {
    if (orderedResources.length === 0) return null;
    return orderedResources.find((item) => item.name === selectedResourceName) ?? orderedResources[0];
  }, [orderedResources, selectedResourceName]);

  // Reset revealed state when switching versions or resource tabs.
  const activeKey = `${version.id}:${activeResource?.name ?? ""}`;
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
          <Button variant="outline" size="sm" className="h-7" onClick={onShowLatest}>
            Back to latest (v{dataset.latest_version?.version_number})
          </Button>
        </div>
      )}

      {/* Individual tables & resources FIRST so collections can be inspected and used immediately */}
      <Card size="sm">
        <CardHeader>
          <CardTitle className="min-w-0 break-words">
            {activeResource
              ? displayFilename(activeResource.original_filename ?? activeResource.name)
              : "Tables & files"}{" "}
            {activeResource && (
              <span className="font-normal text-muted-foreground">({formatSize(activeResource.bytes)})</span>
            )}
          </CardTitle>
          {maskingAvailable && (
            <CardAction>
              <Button
                variant="outline"
                size="sm"
                className="h-7"
                aria-pressed={revealed}
                title={
                  revealed
                    ? "Showing the original values. This view is recorded."
                    : "Personal data is hidden here; exports hold the original."
                }
                onClick={() => setRevealed((value) => !value)}
              >
                {revealed ? <EyeOff data-icon="inline-start" /> : <Eye data-icon="inline-start" />}
                {revealed ? "Hide personal data" : "Show personal data"}
              </Button>
            </CardAction>
          )}
        </CardHeader>
        <CardContent className="flex min-w-0 flex-col gap-4">
          {orderedResources.length === 0 ? (
            <Empty className="border border-dashed py-8">
              <EmptyHeader>
                <EmptyTitle>No resources listed</EmptyTitle>
                <EmptyDescription>This dataset version does not contain any files yet.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <Tabs
              value={activeResource?.name ?? orderedResources[0].name}
              onValueChange={setSelectedResourceName}
              className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_15rem]"
            >
              <div className="min-w-0 overflow-x-auto lg:order-2 lg:overflow-visible">
                <p className="mb-2 font-medium text-sm">Data explorer</p>
                <p className="mb-2 text-muted-foreground text-xs">
                  Version {detail.version_number} · {formatSize(detail.size_bytes)}
                </p>
                <TabsList className="w-max min-w-full justify-start lg:h-auto lg:w-full lg:flex-col lg:items-stretch lg:gap-1 lg:bg-transparent lg:p-0">
                  {orderedResources.map((resource) => (
                    <TabsTrigger
                      key={resource.name}
                      value={resource.name}
                      className="flex-none gap-1.5 px-2.5 lg:w-full lg:justify-start"
                    >
                      {isTabularFormat(resource.format) ? (
                        <Sheet className="size-3.5 shrink-0 text-foreground/75" strokeWidth={1.75} aria-hidden="true" />
                      ) : (
                        <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      )}
                      <span className="max-w-44 truncate" title={resource.original_filename ?? resource.name}>
                        {displayFilename(resource.original_filename ?? resource.name)}
                      </span>
                      {hasExplicitCombination && (
                        <span className="rounded bg-muted px-1 py-px text-[10px] text-muted-foreground capitalize">
                          {resource.role}
                        </span>
                      )}
                    </TabsTrigger>
                  ))}
                </TabsList>
                <div className="mt-4 hidden flex-col gap-2 border-t pt-4 lg:flex">
                  <p className="font-medium text-sm">Summary</p>
                  <p className="text-muted-foreground text-xs">{orderedResources.length} files</p>
                  <p className="text-muted-foreground text-xs">
                    {orderedResources.reduce((sum, resource) => sum + resource.column_names.length, 0)} columns
                  </p>
                </div>
              </div>
              {orderedResources.map((resource) => (
                <TabsContent
                  key={resource.name}
                  value={resource.name}
                  className="mt-0 flex min-w-0 flex-col gap-3 lg:order-1"
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border bg-muted/25 px-3 py-2 text-xs">
                    {hasExplicitCombination && <ResourceRoleBadge role={resource.role} />}
                    <Badge variant="outline" className="font-mono text-[11px] uppercase">
                      {resource.format}
                    </Badge>
                    <span className="text-muted-foreground tabular-nums">{formatSize(resource.bytes)}</span>
                    {resource.row_count !== null && (
                      <span className="text-muted-foreground tabular-nums">
                        {resource.row_count.toLocaleString("en-US")} rows
                      </span>
                    )}
                    {resource.column_names.length > 0 && (
                      <span className="text-muted-foreground tabular-nums">{resource.column_names.length} columns</span>
                    )}
                    {resource.role === "lookup" && resource.key && (
                      <span className="inline-flex items-center gap-1 font-mono text-foreground">
                        <KeyRound className="size-3 text-violet-600 dark:text-violet-400" aria-hidden="true" />
                        {resource.key}
                      </span>
                    )}
                    {resource.sha256 && (
                      <div className="sm:ml-auto">
                        <VersionHash hash={resource.sha256} />
                      </div>
                    )}
                  </div>
                  <PackageResourcePreviewGrid
                    projectId={projectId}
                    datasetId={dataset.id}
                    versionId={detail.id}
                    resource={resource}
                    revealed={revealed}
                    onMaskingAvailable={setMaskingAvailable}
                  />
                </TabsContent>
              ))}
            </Tabs>
          )}
        </CardContent>
      </Card>

      {/* Relationships & combination: preserved in full when configured, optional & non-blocking otherwise */}
      {hasExplicitCombination ? (
        <>
          <DatasetPackageRelations
            resources={orderedResources}
            suggestion={relationSuggestion}
            combineReport={detail.combine}
            selectedResource={activeResource?.name}
            onSelectResource={setSelectedResourceName}
          />
          <DatasetPackageCombineReport report={detail.combine} />
        </>
      ) : (
        <Card size="sm" data-slot="optional-relationships-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <GitBranch className="size-4 text-muted-foreground" aria-hidden="true" />
              <span>Relationships &amp; combination</span>
              <Badge variant="secondary" className="h-5 px-1.5 font-normal text-[11px]">
                Optional
              </Badge>
            </CardTitle>
            <CardDescription>
              Inspect each table above on its own. Optionally configure lookup joins or stack matching tables when you
              want a combined view for downstream analysis.
            </CardDescription>
            {canWrite && (
              <CardAction>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 whitespace-nowrap"
                  onClick={() => onEditOpenChange(true)}
                >
                  <Pencil data-icon="inline-start" />
                  Configure relationships
                </Button>
              </CardAction>
            )}
          </CardHeader>
        </Card>
      )}

      {/* Integrity hashes + Package metadata */}
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Card size="sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5">
              <ShieldCheck className="size-4 text-muted-foreground" aria-hidden="true" />
              Integrity hashes
            </CardTitle>
            <CardDescription>
              One canonical SHA-256 names the whole package, alongside each resource&apos;s file hash.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex min-w-0 flex-col gap-3">
            {packageHash && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/25 px-3 py-2">
                <span className="font-medium text-xs">Package descriptor</span>
                <CopyableHash label="SHA-256" hash={packageHash} />
              </div>
            )}
            {orderedResources.length > 0 && (
              <ul className="flex min-w-0 flex-col divide-y rounded-lg border" aria-label="Per-file hashes">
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
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader>
            <CardTitle>Package metadata</CardTitle>
            <CardDescription>Frictionless Data Package v2 descriptor fields.</CardDescription>
            {canWrite && (
              <CardAction>
                <Button variant="outline" size="sm" className="h-7" onClick={() => onEditOpenChange(true)}>
                  <Pencil data-icon="inline-start" />
                  Edit package
                </Button>
              </CardAction>
            )}
          </CardHeader>
          <CardContent>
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
              <p className={cn("text-muted-foreground text-sm")}>
                No package metadata added yet.
                {canWrite && " Use Edit package to add a license, creators, keywords, or DOI."}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {canWrite && (
        <DatasetPackageBuilderDialog
          open={editOpen}
          onOpenChange={onEditOpenChange}
          projectId={projectId}
          datasetId={dataset.id}
          datasetName={dataset.name}
          initialVersion={detail}
          initialSuggestion={relationSuggestion}
        />
      )}
    </div>
  );
}
