"use client";

import { useMemo, useState } from "react";

import { cn } from "cn";
import { Check, Eye, EyeOff, Target } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";

import { useDatasetVersionPreview } from "../../../_components/dataset-sheet-utils";
import type { LoadWorkspaceSelection } from "./add-data-dialog";
import { dswTone } from "./studio-tone";
import { formatCount } from "./workspace-model";

function isNumericColumn(rows: readonly (readonly string[])[], colIndex: number): boolean {
  let seen = 0;
  for (const row of rows) {
    const raw = row[colIndex]?.trim();
    if (!raw) continue;
    seen += 1;
    if (!/^-?\d+(\.\d+)?$/.test(raw)) return false;
  }
  return seen > 0;
}

export function DatasetPreview({
  projectId,
  selection,
  sample,
  highlightColumn,
  excludedColumns = [],
  canWrite = false,
  onSetTarget,
  onToggleExclude,
  edgeToEdge = false,
}: {
  projectId: string;
  selection: LoadWorkspaceSelection;
  sample: boolean;
  highlightColumn?: string | null;
  excludedColumns?: readonly string[];
  canWrite?: boolean;
  onSetTarget?: (column: string) => void;
  onToggleExclude?: (column: string) => void;
  edgeToEdge?: boolean;
}) {
  const { datasetId, datasetName, versionId } = selection;
  const preview = useDatasetVersionPreview(projectId, datasetId, versionId, !sample);
  const data = !sample && preview.data?.version_id === versionId ? preview.data : null;
  const rows = data?.rows.slice(0, 30) ?? [];
  const columns = data?.columns.length ? data.columns : (selection.columnNames ?? []);
  const [openCol, setOpenCol] = useState<string | null>(null);

  const excludedSet = useMemo(() => new Set(excludedColumns), [excludedColumns]);
  const numericCols = useMemo(
    () => new Set(columns.map((_, index) => (isNumericColumn(rows, index) ? index : -1)).filter((i) => i >= 0)),
    [columns, rows],
  );
  const interactive = canWrite && Boolean(onSetTarget ?? onToggleExclude);

  const frameClass = edgeToEdge
    ? "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-card"
    : "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl bg-card ring-1 ring-border";

  return (
    <section
      aria-label={`Preview of ${datasetName}`}
      className="@container/preview flex min-h-0 min-w-0 flex-1 flex-col"
    >
      {preview.loading ? (
        <div className={cn("flex flex-col gap-2 p-4", !edgeToEdge && "rounded-xl bg-card ring-1 ring-border")}>
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
        </div>
      ) : rows.length && columns.length ? (
        <div className={frameClass}>
          <div className="min-h-0 flex-1 overflow-auto">
            <table
              aria-label={`Preview of ${datasetName}`}
              className="w-auto min-w-full border-separate border-spacing-0 text-xs"
            >
              <thead className="sticky top-0 z-10 bg-muted/60 backdrop-blur-xs">
                <tr>
                  <th
                    scope="col"
                    className="sticky left-0 z-20 h-9 w-10 border-r border-b bg-muted/80 px-2.5 text-center font-mono font-normal text-[11px] text-muted-foreground"
                  >
                    #
                  </th>
                  {columns.map((column, colIndex) => {
                    const right = numericCols.has(colIndex);
                    const isTarget = highlightColumn === column;
                    const isExcluded = excludedSet.has(column);
                    const headerContent = (
                      <span className="inline-flex max-w-44 items-center gap-1.5">
                        <span className={cn("truncate", isExcluded && "line-through opacity-60")}>{column}</span>
                        {isTarget && (
                          <Badge variant="secondary" className={`h-4 shrink-0 px-1 text-[9.5px] ${dswTone.analysis}`}>
                            Target
                          </Badge>
                        )}
                        {isExcluded && !isTarget && (
                          <Badge variant="secondary" className={`h-4 shrink-0 px-1 text-[9.5px] ${dswTone.attention}`}>
                            Excl
                          </Badge>
                        )}
                      </span>
                    );

                    return (
                      <th
                        key={column}
                        scope="col"
                        title={column}
                        className={cn(
                          "h-9 whitespace-nowrap border-r border-b p-0 font-medium text-foreground last:border-r-0",
                          right ? "text-right" : "text-left",
                          isTarget && "bg-sky-500/12 text-sky-900 dark:text-sky-100",
                          isExcluded && !isTarget && "bg-amber-500/8 text-muted-foreground",
                        )}
                      >
                        {interactive ? (
                          <Popover open={openCol === column} onOpenChange={(next) => setOpenCol(next ? column : null)}>
                            <PopoverTrigger asChild>
                              <button
                                type="button"
                                className={cn(
                                  "flex h-9 w-full cursor-pointer items-center px-3 transition-colors hover:bg-muted/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                                  right ? "justify-end" : "justify-start",
                                )}
                              >
                                {headerContent}
                              </button>
                            </PopoverTrigger>
                            <PopoverContent align="start" className="w-52 p-1.5">
                              <div className="flex flex-col gap-0.5">
                                <p className="truncate px-2 py-1 font-mono font-medium text-[11px] text-muted-foreground">
                                  {column}
                                </p>
                                {onSetTarget && (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="xs"
                                    onClick={() => {
                                      onSetTarget(column);
                                      setOpenCol(null);
                                    }}
                                    className="justify-start gap-2 text-xs"
                                  >
                                    {isTarget ? (
                                      <Check className={dswTone.analysisIcon} />
                                    ) : (
                                      <Target className={dswTone.analysisIcon} />
                                    )}
                                    {isTarget ? "Selected target" : "Set as prediction target"}
                                  </Button>
                                )}
                                {onToggleExclude && !isTarget && (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="xs"
                                    onClick={() => {
                                      onToggleExclude(column);
                                      setOpenCol(null);
                                    }}
                                    className="justify-start gap-2 text-xs"
                                  >
                                    {isExcluded ? (
                                      <>
                                        <Eye className={dswTone.dataIcon} />
                                        Include column
                                      </>
                                    ) : (
                                      <>
                                        <EyeOff className={dswTone.attentionIcon} />
                                        Exclude from analysis
                                      </>
                                    )}
                                  </Button>
                                )}
                              </div>
                            </PopoverContent>
                          </Popover>
                        ) : (
                          <div className={cn("flex h-9 items-center px-3", right ? "justify-end" : "justify-start")}>
                            {headerContent}
                          </div>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, rowIndex) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: Preview rows have fixed positions and no record IDs.
                  <tr key={rowIndex} className="group transition-colors hover:bg-muted/35">
                    <td className="sticky left-0 h-8 border-r border-b bg-card px-2.5 text-center font-mono text-[11px] text-muted-foreground tabular-nums group-hover:bg-muted/35">
                      {rowIndex + 1}
                    </td>
                    {columns.map((column, colIndex) => {
                      const right = numericCols.has(colIndex);
                      const isTarget = highlightColumn === column;
                      const isExcluded = excludedSet.has(column);
                      const value = row[colIndex];
                      return (
                        <td
                          key={column}
                          title={value}
                          className={cn(
                            "h-8 max-w-48 truncate whitespace-nowrap border-r border-b px-3 text-foreground/90 last:border-r-0",
                            right ? "text-right font-mono tabular-nums" : "text-left",
                            isTarget && "bg-sky-500/6 font-medium text-foreground",
                            isExcluded && !isTarget && "bg-amber-500/4 text-muted-foreground/60",
                          )}
                        >
                          {value || <span className="text-muted-foreground">—</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t bg-muted/25 px-3.5 py-2 text-[11px] text-muted-foreground">
            <span className="tabular-nums">
              Showing first {rows.length} of {formatCount(selection.rowCount)} rows · {columns.length}{" "}
              {columns.length === 1 ? "column" : "columns"}
            </span>
            <div className="flex items-center gap-3">
              {interactive && (
                <span className="hidden sm:inline">Click any column header to set target or exclude</span>
              )}
              {data?.masking_applied && (
                <span className={`inline-flex items-center gap-1 font-medium ${dswTone.attentionIcon}`}>
                  <EyeOff className="size-3 shrink-0" aria-hidden />
                  Sensitive fields masked
                </span>
              )}
            </div>
          </div>
        </div>
      ) : columns.length ? (
        <div className="flex flex-wrap gap-1.5 p-4">
          {columns.map((column) => (
            <span
              key={column}
              title={column}
              className="inline-flex max-w-full items-center truncate rounded-md bg-muted/40 px-2 py-1 font-mono text-foreground text-xs ring-1 ring-border"
            >
              {column}
            </span>
          ))}
        </div>
      ) : (
        <p className="p-4 text-muted-foreground text-sm">No columns to preview.</p>
      )}
    </section>
  );
}
