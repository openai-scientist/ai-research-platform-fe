"use client";

import { useState } from "react";

import Link from "next/link";

import { cn } from "cn";
import { Database, Info } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import type { WorkspaceDatasetInfo } from "@/hooks/use-data-studio";
import type { SchemaColumn } from "@/lib/api/services/fetch-data-ask";

import { datasetDetailHref, datasetsListHref } from "./data-studio-errors";
import { formatColumnTypeMark, type StudioPhase } from "./studio-model";

export interface SourcePopoverInfo {
  projectId: string;
  datasetInfo: WorkspaceDatasetInfo | undefined;
  datasetLoading: boolean;
  columns: readonly SchemaColumn[];
  columnsLoading: boolean;
  outcome: string | null;
  broken: boolean;
}

const count = new Intl.NumberFormat("en-US");

export function SourceInfoPopover({
  phase,
  checkProgressLabel,
  info,
  canWrite,
  onOpenAddData,
}: {
  phase: StudioPhase;
  checkProgressLabel: string;
  info: SourcePopoverInfo;
  canWrite: boolean;
  onOpenAddData: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { projectId, datasetInfo, datasetLoading, columns, columnsLoading, outcome, broken } = info;
  const datasetName = datasetInfo?.datasetName ?? datasetInfo?.filename ?? "Workspace dataset";
  const versionTag =
    datasetInfo?.versionNumber !== null && datasetInfo?.versionNumber !== undefined
      ? `v${datasetInfo.versionNumber}`
      : null;
  const colCount = columns.length || datasetInfo?.columns || null;
  const uploadHref = datasetInfo?.datasetId
    ? datasetDetailHref(projectId, datasetInfo.datasetId)
    : datasetsListHref(projectId);

  const metaParts: string[] = [];
  if (datasetInfo?.rows !== null && datasetInfo?.rows !== undefined) {
    metaParts.push(`${count.format(datasetInfo.rows)} rows`);
  }
  if (colCount !== null) {
    metaParts.push(`${count.format(colCount)} columns`);
  }

  let checkBadgeTone = "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300";
  let checkBadgeText = "Checks passed";
  if (broken) {
    checkBadgeTone = "bg-destructive/15 text-destructive";
    checkBadgeText = "File missing";
  } else if (phase === "checking") {
    checkBadgeTone = "bg-sky-500/12 text-sky-700 dark:text-sky-300";
    checkBadgeText = checkProgressLabel;
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Dataset details and columns"
          title="Dataset details and columns"
          className="size-7.5 shrink-0 text-muted-foreground hover:text-foreground"
        >
          <Info className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 gap-3 p-3.5 sm:w-96">
        <div
          className={cn(
            "flex flex-col gap-2 rounded-lg p-2.5 ring-1",
            broken ? "bg-destructive/10 ring-destructive/40" : "bg-muted/35 ring-border",
          )}
        >
          <div className="flex min-w-0 items-center gap-2">
            <Database className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            {datasetLoading ? (
              <Skeleton className="h-4 w-32" />
            ) : (
              <b className="min-w-0 flex-1 truncate font-semibold text-foreground text-xs" title={datasetName}>
                {datasetName}
              </b>
            )}
            {versionTag && <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{versionTag}</span>}
          </div>

          {metaParts.length > 0 && <span className="text-muted-foreground text-xs">{metaParts.join(" · ")}</span>}

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn("inline-flex h-5.5 items-center rounded-full px-2 font-medium text-[11px]", checkBadgeTone)}
            >
              {checkBadgeText}
            </span>

            {canWrite && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenAddData();
                }}
                className="text-sky-700 text-xs underline underline-offset-2 transition-colors hover:text-sky-900 dark:text-sky-400 dark:hover:text-sky-300"
              >
                Change data
              </button>
            )}
          </div>

          {broken && (
            <div className="flex flex-col gap-2 pt-0.5">
              <span className="text-destructive text-xs leading-relaxed">
                The file of this version is no longer in storage.
              </span>
              <Button asChild size="xs" variant="destructive" className="w-fit">
                <Link href={uploadHref} onClick={() => setOpen(false)}>
                  Upload again
                </Link>
              </Button>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <p className="flex items-center justify-between font-semibold text-[11px] text-muted-foreground uppercase tracking-wider">
            <span>Columns</span>
            <span className="font-medium font-mono normal-case tracking-normal">
              {colCount !== null ? count.format(colCount) : "—"}
            </span>
          </p>

          {columnsLoading && (
            <div className="flex flex-col gap-1.5" role="status" aria-label="Loading columns">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
              <Skeleton className="h-4 w-4/5" />
            </div>
          )}

          {!columnsLoading && columns.length === 0 && (
            <p className="text-muted-foreground text-xs">
              {phase === "checking" ? "Checking columns…" : "No column schema available for this version."}
            </p>
          )}

          {!columnsLoading && columns.length > 0 && (
            <ul className="flex max-h-56 flex-col overflow-y-auto pr-1">
              {columns.map((column) => {
                const isOutcome = outcome !== null && column.name === outcome;
                return (
                  <li key={column.name} className="flex min-w-0 items-center gap-2 py-1 text-xs" title={column.name}>
                    <span className="w-8 shrink-0 font-mono text-[10px] text-muted-foreground">
                      {formatColumnTypeMark(column.type)}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-mono text-foreground">{column.name}</span>
                    {isOutcome && (
                      <span className="inline-flex h-4.5 shrink-0 items-center rounded-full bg-amber-500/15 px-1.5 font-medium text-[10px] text-amber-800 dark:text-amber-300">
                        outcome
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          <p className="pt-1 text-[11px] text-muted-foreground leading-relaxed">
            Raw rows are never shown in this studio.
          </p>
        </div>
      </PopoverContent>
    </Popover>
  );
}
