"use client";

import { useEffect, useMemo, useState } from "react";

import Link from "next/link";

import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowLeft, ChevronDown, ExternalLink, Eye, FileText, Layers, Search, Table2, X } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { inferRowEntity } from "@/lib/api/services/dataset-package-schemas";
import { fetchDatasets } from "@/lib/api/services/fetch-datasets";

import { type DswCollectionPart, type DswCollectionProvenance, shortPartName } from "./collection-provenance";

const numFmt = new Intl.NumberFormat("en-US");

export interface SourceAccent {
  dot: string;
  chipActive: string;
  topBorder: string;
  headerBg: string;
  cellBg: string;
}

const SOURCE_ACCENTS: readonly SourceAccent[] = [
  {
    dot: "bg-teal-600 dark:bg-teal-400",
    chipActive:
      "border-teal-600/45 bg-teal-500/12 text-teal-900 dark:border-teal-400/45 dark:bg-teal-500/15 dark:text-teal-200",
    topBorder: "border-t-2 border-t-teal-600/70 dark:border-t-teal-400/70",
    headerBg: "bg-teal-500/12 dark:bg-teal-500/18",
    cellBg: "bg-teal-500/[0.06] dark:bg-teal-500/[0.09]",
  },
  {
    dot: "bg-blue-600 dark:bg-blue-400",
    chipActive:
      "border-blue-600/45 bg-blue-500/12 text-blue-900 dark:border-blue-400/45 dark:bg-blue-500/15 dark:text-blue-200",
    topBorder: "border-t-2 border-t-blue-600/70 dark:border-t-blue-400/70",
    headerBg: "bg-blue-500/12 dark:bg-blue-500/18",
    cellBg: "bg-blue-500/[0.06] dark:bg-blue-500/[0.09]",
  },
  {
    dot: "bg-violet-600 dark:bg-violet-400",
    chipActive:
      "border-violet-600/45 bg-violet-500/12 text-violet-900 dark:border-violet-400/45 dark:bg-violet-500/15 dark:text-violet-200",
    topBorder: "border-t-2 border-t-violet-600/70 dark:border-t-violet-400/70",
    headerBg: "bg-violet-500/12 dark:bg-violet-500/18",
    cellBg: "bg-violet-500/[0.06] dark:bg-violet-500/[0.09]",
  },
  {
    dot: "bg-amber-600 dark:bg-amber-400",
    chipActive:
      "border-amber-600/45 bg-amber-500/12 text-amber-900 dark:border-amber-400/45 dark:bg-amber-500/15 dark:text-amber-200",
    topBorder: "border-t-2 border-t-amber-600/70 dark:border-t-amber-400/70",
    headerBg: "bg-amber-500/12 dark:bg-amber-500/18",
    cellBg: "bg-amber-500/[0.06] dark:bg-amber-500/[0.09]",
  },
  {
    dot: "bg-rose-600 dark:bg-rose-400",
    chipActive:
      "border-rose-600/45 bg-rose-500/12 text-rose-900 dark:border-rose-400/45 dark:bg-rose-500/15 dark:text-rose-200",
    topBorder: "border-t-2 border-t-rose-600/70 dark:border-t-rose-400/70",
    headerBg: "bg-rose-500/12 dark:bg-rose-500/18",
    cellBg: "bg-rose-500/[0.06] dark:bg-rose-500/[0.09]",
  },
];

export function buildSourceAccentMap(
  provenance: DswCollectionProvenance | null | undefined,
): Map<string, SourceAccent> {
  const map = new Map<string, SourceAccent>();
  if (!provenance) return map;
  const primary = provenance.parts.find((part) => part.role === "primary");
  if (primary) {
    map.set(primary.resourceName, SOURCE_ACCENTS[0]);
  }
  const lookups = provenance.parts.filter((part) => part.role === "lookup");
  lookups.forEach((part, idx) => {
    map.set(part.resourceName, SOURCE_ACCENTS[(idx + 1) % SOURCE_ACCENTS.length]);
  });
  return map;
}

function formatCompactCount(n: number | null): string | null {
  if (n === null || !Number.isFinite(n)) return null;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  return numFmt.format(n);
}

function formatCellValue(value: unknown): { text: string; masked: boolean; numeric: boolean } {
  if (value === null || value === undefined || value === "") {
    return { text: "—", masked: false, numeric: false };
  }
  if (typeof value === "number") {
    return { text: Number.isFinite(value) ? String(value) : "—", masked: false, numeric: true };
  }
  const str = String(value);
  if (str === "[REDACTED]") {
    return { text: str, masked: true, numeric: false };
  }
  return { text: str, masked: false, numeric: false };
}

/**
 * Compact 1-row Source Chips Strip + floating Popover for multi-file Data Package collections.
 * Keeps 100% of horizontal table width free (zero extra sidebars) while surfacing joined tables,
 * join keys, match rates, and read-only preview access for unjoined files.
 */
export function DswCollectionBuiltFromStrip({
  provenance,
  totalRows,
  totalColumns,
  datasetHref,
  highlightedSource = null,
  previewingPart = null,
  onToggleSource,
  onPreviewPart,
}: {
  provenance: DswCollectionProvenance;
  totalRows: number;
  totalColumns: number;
  datasetHref?: string | null;
  highlightedSource?: string | null;
  previewingPart?: DswCollectionPart | null;
  onToggleSource?: (resourceName: string | null) => void;
  onPreviewPart?: (part: DswCollectionPart | null) => void;
}) {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [search, setSearch] = useState("");

  const rows = totalRows > 0 ? totalRows : (provenance.totalRows ?? 0);
  const columns = totalColumns > 0 ? totalColumns : (provenance.totalColumns ?? 0);
  const main = provenance.parts.find((part) => part.role === "primary") ?? null;
  const stacks = provenance.parts.filter((part) => part.role === "stack");
  const lookups = provenance.parts.filter((part) => part.role === "lookup");
  const unused = provenance.parts.filter((part) => part.role === "aside");
  const entity = main ? inferRowEntity(main.columnNames, main.label) : null;
  const mainName = main ? shortPartName(main.label) : "Main table";
  const accentMap = useMemo(() => buildSourceAccentMap(provenance), [provenance]);

  const mainColumns = useMemo(
    () => new Set((main?.columnNames ?? []).map((name) => name.toLowerCase())),
    [main?.columnNames],
  );
  const linkOf = (part: DswCollectionPart) => part.columnNames.find((name) => mainColumns.has(name.toLowerCase()));

  const query = search.trim().toLowerCase();
  const filteredUnused = useMemo(
    () =>
      unused.filter((part) => {
        if (!query) return true;
        return (
          shortPartName(part.label).toLowerCase().includes(query) ||
          part.resourceName.toLowerCase().includes(query) ||
          part.columnNames.some((col) => col.toLowerCase().includes(query))
        );
      }),
    [query, unused],
  );
  const linkedUnused = filteredUnused.filter((part) => part.isTabular && linkOf(part));
  const unlinkedUnused = filteredUnused.filter((part) => !(part.isTabular && linkOf(part)));
  const canInlinePreview = Boolean(onPreviewPart && provenance.datasetId && provenance.versionId);

  const primaryColCount = main ? (main.columnCount ?? main.columnNames.length) : null;

  return (
    <section
      aria-label="Table sources"
      data-slot="dsw-built-from-strip"
      className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-b bg-card px-3 py-2 text-xs"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        {main && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-pressed={highlightedSource === main.resourceName}
                onClick={() => {
                  onPreviewPart?.(null);
                  onToggleSource?.(highlightedSource === main.resourceName ? null : main.resourceName);
                }}
                className={cn(
                  "inline-flex h-6.5 max-w-48 cursor-pointer items-center gap-1.5 rounded-full border px-2 font-medium text-[11.5px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  highlightedSource === main.resourceName
                    ? SOURCE_ACCENTS[0].chipActive
                    : "border-border/80 bg-background text-foreground hover:bg-muted/60",
                )}
              >
                <span className={cn("size-1.5 shrink-0 rounded-full", SOURCE_ACCENTS[0].dot)} aria-hidden="true" />
                <span className="truncate">{mainName}</span>
                {primaryColCount !== null && primaryColCount > 0 && (
                  <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                    {primaryColCount}
                  </span>
                )}
              </button>
            </TooltipTrigger>
            <TooltipContent className="text-xs">
              Main table ({primaryColCount ?? 0} columns). Click to highlight its columns.
            </TooltipContent>
          </Tooltip>
        )}

        {stacks.length > 0 && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex h-6 items-center gap-1 rounded-full border border-border/70 bg-muted/40 px-2 text-[11px] text-muted-foreground">
                <Layers className="size-3 shrink-0" aria-hidden="true" />+{stacks.length} stacked
              </span>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs text-xs">
              Additional rows stacked from {stacks.map((s) => shortPartName(s.label)).join(", ")}.
            </TooltipContent>
          </Tooltip>
        )}

        {lookups.map((part) => {
          const accent = accentMap.get(part.resourceName) ?? SOURCE_ACCENTS[1];
          const isSelected = highlightedSource === part.resourceName;
          const partName = shortPartName(part.label);
          const matchLabel =
            part.matchRatePct === 100
              ? `Matched every ${entity?.singular ?? "row"}`
              : part.matchRatePct !== null
                ? `Matched ${part.matchRatePct}% of ${entity?.plural ?? "rows"}`
                : "Joined lookup table";
          return (
            <span key={part.id} className="inline-flex items-center gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 px-0.5 font-mono text-[10px] text-muted-foreground",
                      part.lowMatchRate && "font-medium text-amber-700 dark:text-amber-300",
                    )}
                  >
                    <span className="h-px w-1.5 bg-border" aria-hidden="true" />
                    <span>{part.key || "joined"}</span>
                    <span className="h-px w-1.5 bg-border" aria-hidden="true" />
                  </span>
                </TooltipTrigger>
                <TooltipContent className="text-xs">
                  {part.key ? `Joined on ${part.key} · ` : ""}
                  {matchLabel}
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      onPreviewPart?.(null);
                      onToggleSource?.(isSelected ? null : part.resourceName);
                    }}
                    className={cn(
                      "inline-flex h-6.5 max-w-48 cursor-pointer items-center gap-1.5 rounded-full border px-2 font-medium text-[11.5px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isSelected
                        ? accent.chipActive
                        : "border-border/80 bg-background text-foreground hover:bg-muted/60",
                    )}
                  >
                    <span className={cn("size-1.5 shrink-0 rounded-full", accent.dot)} aria-hidden="true" />
                    <span className="truncate">{partName}</span>
                    {part.columnsAdded.length > 0 && (
                      <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                        {part.columnsAdded.length}
                      </span>
                    )}
                  </button>
                </TooltipTrigger>
                <TooltipContent className="text-xs">
                  {part.columnsAdded.length} columns added from {partName} ({matchLabel.toLowerCase()}). Click to
                  highlight.
                </TooltipContent>
              </Tooltip>
            </span>
          );
        })}

        {unused.length > 0 && (
          <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className={cn(
                  "inline-flex h-6.5 cursor-pointer items-center gap-1 rounded-full border border-dashed px-2 font-medium text-[11px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  previewingPart || popoverOpen
                    ? "border-sky-600/45 border-solid bg-sky-500/10 text-sky-800 dark:border-sky-400/45 dark:text-sky-300"
                    : "border-border bg-muted/45 text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                )}
              >
                <span>
                  +{unused.length} other {unused.length === 1 ? "file" : "files"}
                </span>
                <ChevronDown className="size-3 shrink-0 opacity-75" aria-hidden="true" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-[340px] max-w-[calc(100vw-2rem)] p-0">
              <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
                <span className="font-semibold text-foreground text-xs">Other files in dataset ({unused.length})</span>
                {previewingPart && (
                  <button
                    type="button"
                    onClick={() => {
                      onPreviewPart?.(null);
                      setPopoverOpen(false);
                    }}
                    className="cursor-pointer font-medium text-[11px] text-teal-700 hover:underline dark:text-teal-300"
                  >
                    Back to joined
                  </button>
                )}
              </div>

              {unused.length > 4 && (
                <div className="border-b px-2.5 py-2">
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Filter files or columns…"
                      aria-label="Filter unjoined files"
                      className="h-7.5 pl-8 text-xs"
                    />
                  </div>
                </div>
              )}

              <div className="max-h-72 overflow-y-auto p-1.5">
                {filteredUnused.length === 0 ? (
                  <p className="px-2.5 py-4 text-center text-muted-foreground text-xs">No matching files.</p>
                ) : (
                  <>
                    {linkedUnused.length > 0 && (
                      <div className="mb-1.5">
                        <div className="px-2 py-1 font-mono text-[10px] text-muted-foreground uppercase tracking-wider">
                          Shares key · not joined ({linkedUnused.length})
                        </div>
                        {linkedUnused.map((part) => {
                          const sharedKey = linkOf(part);
                          const isPreviewing = previewingPart?.resourceName === part.resourceName;
                          const rowCount = formatCompactCount(part.rows);
                          return (
                            <button
                              key={part.id}
                              type="button"
                              disabled={!canInlinePreview}
                              onClick={() => {
                                if (!canInlinePreview) return;
                                onToggleSource?.(null);
                                onPreviewPart?.(isPreviewing ? null : part);
                                setPopoverOpen(false);
                              }}
                              className={cn(
                                "flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors",
                                canInlinePreview && "cursor-pointer hover:bg-muted/70",
                                isPreviewing && "bg-sky-500/10 ring-1 ring-sky-500/30",
                              )}
                            >
                              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
                              <span className="min-w-0 flex-1">
                                <span className="flex items-center gap-1.5">
                                  <span className="truncate font-medium text-foreground text-xs">
                                    {shortPartName(part.label)}
                                  </span>
                                  {isPreviewing && (
                                    <Badge
                                      variant="outline"
                                      className="h-4 border-sky-500/35 px-1 text-[9.5px] text-sky-700 dark:text-sky-300"
                                    >
                                      Viewing
                                    </Badge>
                                  )}
                                </span>
                                <span className="block text-[11px] text-muted-foreground leading-snug">
                                  Shares <code className="font-mono text-[10.5px]">{sharedKey}</code> with {mainName}
                                </span>
                              </span>
                              <span className="flex shrink-0 flex-col items-end gap-0.5 pt-0.5">
                                {rowCount && (
                                  <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                                    {rowCount}
                                  </span>
                                )}
                                {canInlinePreview && (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] text-sky-700 dark:text-sky-300">
                                    <Eye className="size-2.5" aria-hidden="true" />
                                    Preview
                                  </span>
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {unlinkedUnused.length > 0 && (
                      <div>
                        <div className="px-2 py-1 font-mono text-[10px] text-muted-foreground uppercase tracking-wider">
                          No direct link ({unlinkedUnused.length})
                        </div>
                        {unlinkedUnused.map((part) => {
                          const isPreviewing = previewingPart?.resourceName === part.resourceName;
                          const canPreviewThis = canInlinePreview && part.isTabular;
                          const rowCount = formatCompactCount(part.rows);
                          return (
                            <button
                              key={part.id}
                              type="button"
                              disabled={!canPreviewThis}
                              onClick={() => {
                                if (!canPreviewThis) return;
                                onToggleSource?.(null);
                                onPreviewPart?.(isPreviewing ? null : part);
                                setPopoverOpen(false);
                              }}
                              className={cn(
                                "flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors",
                                canPreviewThis ? "cursor-pointer hover:bg-muted/70" : "cursor-default opacity-80",
                                isPreviewing && "bg-sky-500/10 ring-1 ring-sky-500/30",
                              )}
                            >
                              {part.isTabular ? (
                                <Table2
                                  className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/75"
                                  aria-hidden="true"
                                />
                              ) : (
                                <FileText
                                  className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/75"
                                  aria-hidden="true"
                                />
                              )}
                              <span className="min-w-0 flex-1">
                                <span className="flex items-center gap-1.5">
                                  <span className="truncate font-medium text-foreground text-xs">
                                    {shortPartName(part.label)}
                                  </span>
                                  {isPreviewing && (
                                    <Badge
                                      variant="outline"
                                      className="h-4 border-sky-500/35 px-1 text-[9.5px] text-sky-700 dark:text-sky-300"
                                    >
                                      Viewing
                                    </Badge>
                                  )}
                                </span>
                                <span className="block text-[11px] text-muted-foreground leading-snug">
                                  {part.isTabular
                                    ? `No direct key link to ${mainName}`
                                    : (part.referenceNote ?? "Reference file")}
                                </span>
                              </span>
                              <span className="flex shrink-0 flex-col items-end gap-0.5 pt-0.5">
                                {rowCount && (
                                  <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                                    {rowCount}
                                  </span>
                                )}
                                {canPreviewThis && (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] text-sky-700 dark:text-sky-300">
                                    <Eye className="size-2.5" aria-hidden="true" />
                                    Preview
                                  </span>
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>

              {datasetHref && (
                <div className="flex items-center justify-between border-t bg-muted/25 px-3 py-2">
                  <span className="text-[11px] text-muted-foreground">Manage joins &amp; files</span>
                  <Link
                    href={datasetHref}
                    className="inline-flex items-center gap-1 font-medium text-[11px] text-foreground hover:underline"
                  >
                    See all files
                    <ExternalLink className="size-3" aria-hidden="true" />
                  </Link>
                </div>
              )}
            </PopoverContent>
          </Popover>
        )}

        {highlightedSource && !previewingPart && (
          <button
            type="button"
            onClick={() => onToggleSource?.(null)}
            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full bg-muted px-2 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
          >
            <span>Clear</span>
            <X className="size-3" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 text-[11px] text-muted-foreground">
        <span className="hidden whitespace-nowrap sm:inline">
          1 row = 1 {entity?.singular ?? "record"}
          {rows > 0 && (
            <span className="font-mono tabular-nums">
              {" "}
              · {numFmt.format(rows)} × {numFmt.format(columns)}
            </span>
          )}
        </span>
      </div>
    </section>
  );
}

/** Inline read-only preview of an unjoined tabular resource inside the Data Package. */
export function DswRawResourcePreview({
  projectId,
  datasetId,
  versionId,
  part,
  mainLabel,
  datasetHref,
  onBack,
}: {
  projectId: string;
  datasetId: string;
  versionId: string;
  part: DswCollectionPart;
  mainLabel: string;
  datasetHref?: string | null;
  onBack: () => void;
}) {
  const previewQuery = useQuery({
    queryKey: ["dsw-resource-preview", projectId, datasetId, versionId, part.resourceName],
    queryFn: ({ signal }) =>
      fetchDatasets.previewResource(projectId, datasetId, versionId, part.resourceName, signal, false, 40),
    retry: false,
  });

  useEffect(() => {
    if (previewQuery.isError) {
      toast.error(
        previewQuery.error instanceof Error
          ? previewQuery.error.message
          : `Could not load preview for ${shortPartName(part.label)}.`,
        { id: `dsw-resource-preview-${part.resourceName}` },
      );
    }
  }, [part.label, part.resourceName, previewQuery.error, previewQuery.isError]);

  const data = previewQuery.data?.data ?? null;
  const partName = shortPartName(part.label);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-sky-500/25 border-b bg-sky-500/[0.08] px-3.5 py-2 text-xs">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Badge
            variant="outline"
            className="h-5 border-sky-600/30 bg-sky-500/15 px-1.5 font-medium text-[10.5px] text-sky-800 dark:border-sky-400/35 dark:text-sky-200"
          >
            Read-only file preview
          </Badge>
          <span className="truncate font-semibold text-foreground">{partName}</span>
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {part.rows !== null ? `${numFmt.format(part.rows)} rows` : ""}
            {data ? ` · ${data.columns.length} columns` : ""}
            {data?.masking_applied ? " · masked" : ""}
          </span>
          <span className="hidden text-muted-foreground lg:inline">· Not joined into {mainLabel}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {datasetHref && (
            <Button asChild size="xs" variant="ghost" className="h-6.5 gap-1 text-muted-foreground">
              <Link href={datasetHref}>
                Open dataset
                <ExternalLink className="size-3" aria-hidden="true" />
              </Link>
            </Button>
          )}
          <Button type="button" size="xs" variant="outline" className="h-6.5 gap-1 bg-background" onClick={onBack}>
            <ArrowLeft className="size-3" aria-hidden="true" />
            Back to joined table
          </Button>
        </div>
      </div>

      {previewQuery.isPending ? (
        <div className="flex flex-col gap-2 p-4" role="status" aria-label={`Loading ${partName}`}>
          <Skeleton className="h-7 w-full rounded-md" />
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <Skeleton key={idx} className="h-6 w-full rounded-md" />
          ))}
        </div>
      ) : data && data.columns.length > 0 ? (
        <div className="[&_[data-slot=table-container]]:overflow-visible min-h-0 flex-1 overflow-auto overscroll-contain">
          <Table className="w-full border-separate border-spacing-0 text-[12.5px] tabular-nums">
            <TableHeader>
              <TableRow>
                <TableHead
                  scope="col"
                  className="sticky top-0 left-0 z-30 w-11 border-b bg-muted px-2 py-2 text-right font-mono font-medium text-[11px] text-muted-foreground"
                >
                  #
                </TableHead>
                {data.columns.map((col) => (
                  <TableHead
                    key={col}
                    scope="col"
                    className="sticky top-0 z-20 min-w-32 border-b bg-muted px-3 py-2 text-left font-semibold text-foreground"
                  >
                    <span className="block truncate font-mono text-[12px]">{col}</span>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.map((row, rowIdx) => (
                <TableRow key={rowIdx} className="hover:bg-muted/30">
                  <TableCell className="sticky left-0 z-10 border-b bg-background px-2 py-1.5 text-right font-mono text-[11px] text-muted-foreground">
                    {rowIdx + 1}
                  </TableCell>
                  {data.columns.map((col, colIdx) => {
                    const cell = formatCellValue(row[colIdx]);
                    return (
                      <TableCell
                        key={col}
                        title={cell.text}
                        className={cn(
                          "max-w-52 truncate whitespace-nowrap border-b px-3 py-1.5",
                          cell.masked && "font-mono text-muted-foreground italic",
                          cell.numeric && "text-right font-mono",
                        )}
                      >
                        {cell.text}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-2.5 p-8 text-center">
          <p className="text-muted-foreground text-xs">
            Preview rows are unavailable for <strong className="font-medium text-foreground">{partName}</strong>.
          </p>
          <Button type="button" size="xs" variant="outline" onClick={onBack}>
            <ArrowLeft className="size-3" aria-hidden="true" />
            Back to joined table
          </Button>
        </div>
      )}
    </div>
  );
}
