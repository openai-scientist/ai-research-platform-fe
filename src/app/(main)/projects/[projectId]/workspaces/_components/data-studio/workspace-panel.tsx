"use client";

import Link from "next/link";

import { cn } from "cn";
import {
  CheckCircle2,
  ChevronRight,
  CircleDashed,
  Compass,
  Database,
  Lock,
  LockOpen,
  Settings2,
  Table2,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { WorkspaceDatasetInfo } from "@/hooks/use-data-studio";
import type { DataWorkspaceState, SealStatus } from "@/lib/api/services/fetch-data-ask";

import { datasetDetailHref } from "./data-studio-errors";

const count = new Intl.NumberFormat("en-US");

function CheckBadge({ checked }: { checked: boolean }) {
  if (checked) {
    return (
      <Badge
        variant="outline"
        className="border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-400/15 dark:text-emerald-300"
      >
        <CheckCircle2 data-icon="inline-start" />
        Checked
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-muted-foreground">
      <CircleDashed data-icon="inline-start" />
      Not checked
    </Badge>
  );
}

function SealBadge({ status }: { status: SealStatus }) {
  if (status === "sealed") {
    return (
      <Badge
        variant="outline"
        className="border-sky-500/30 bg-sky-500/10 text-sky-800 dark:border-sky-400/30 dark:bg-sky-400/15 dark:text-sky-300"
      >
        <Lock data-icon="inline-start" />
        Sealed
      </Badge>
    );
  }
  if (status === "exploratory") {
    return (
      <Badge
        variant="outline"
        className="border-amber-500/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/30 dark:bg-amber-400/15 dark:text-amber-300"
      >
        <Compass data-icon="inline-start" />
        Exploratory
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-muted-foreground">
      <LockOpen data-icon="inline-start" />
      Not sealed
    </Badge>
  );
}

/**
 * The WORKSPACE section: a compact summary card of the dataset version, outcome, and status badges,
 * followed by the selectable tree-style data-source row ("Workspace table").
 */
export function WorkspacePanel({
  projectId,
  state,
  datasetInfo,
  datasetLoading,
  columnCount,
  loading,
  canWrite,
  selected,
  onSelect,
  onPrepareData,
  onPrepareSeal,
}: {
  projectId: string;
  state: DataWorkspaceState | undefined;
  datasetInfo?: WorkspaceDatasetInfo;
  datasetLoading?: boolean;
  columnCount?: number;
  loading: boolean;
  canWrite: boolean;
  /** The workspace table is the selected node: the next question is asked of it. */
  selected: boolean;
  onSelect: () => void;
  onPrepareData: () => void;
  onPrepareSeal: () => void;
}) {
  const datasetTitle =
    datasetInfo?.datasetName ?? datasetInfo?.filename ?? (state?.checked ? "Checked dataset" : "No dataset selected");
  const totalCols = columnCount ?? datasetInfo?.columns ?? null;

  return (
    <section className="flex flex-col gap-2" aria-label="Workspace">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold text-muted-foreground text-xs tracking-wide">Workspace</h2>
        {canWrite && state && (
          <TooltipProvider>
            <div className="flex items-center gap-1">
              {state.checked && state.sealStatus === "not_sealed" && (
                <Button size="xs" variant="outline" onClick={onPrepareSeal}>
                  Seal…
                </Button>
              )}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button size="icon-xs" variant="ghost" aria-label="Change workspace data" onClick={onPrepareData}>
                    <Settings2 />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Change dataset or re-run checks</TooltipContent>
              </Tooltip>
            </div>
          </TooltipProvider>
        )}
      </div>

      {loading || !state ? (
        <Skeleton className="h-20 w-full rounded-lg" aria-label="Loading workspace status" />
      ) : (
        <div className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-2.5">
          <div className="flex min-w-0 items-center gap-1.5 text-xs">
            <Database className="size-3.5 shrink-0 text-muted-foreground" />
            {datasetLoading && <Skeleton className="h-3.5 w-32" />}
            {!datasetLoading && datasetInfo?.datasetId && (
              <Link
                href={datasetDetailHref(projectId, datasetInfo.datasetId)}
                className="min-w-0 truncate font-medium text-foreground underline-offset-4 hover:underline"
                title={datasetTitle}
              >
                {datasetTitle}
              </Link>
            )}
            {!datasetLoading && !datasetInfo?.datasetId && (
              <span
                className={cn(
                  "min-w-0 truncate font-medium",
                  state.checked ? "text-foreground" : "text-muted-foreground",
                )}
                title={datasetTitle}
              >
                {datasetTitle}
              </span>
            )}
            {datasetInfo?.versionNumber !== null && datasetInfo?.versionNumber !== undefined && (
              <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                {`v${datasetInfo.versionNumber}`}
              </Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <span className="text-muted-foreground">Outcome</span>
            {state.outcome ? (
              <code className="rounded bg-muted px-1.5 py-0.5 font-medium font-mono text-[11px] text-foreground">
                {state.outcome}
                {datasetInfo?.positiveClass ? ` = ${datasetInfo.positiveClass}` : ""}
              </code>
            ) : (
              <span className="text-muted-foreground">None</span>
            )}
            {datasetInfo?.rows !== null && datasetInfo?.rows !== undefined && (
              <span className="text-muted-foreground tabular-nums">· {count.format(datasetInfo.rows)} rows</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <CheckBadge checked={state.checked} />
            <SealBadge status={state.sealStatus} />
          </div>
        </div>
      )}

      <div role="tree" aria-label="Data sources" className="flex flex-col">
        <button
          type="button"
          role="treeitem"
          aria-selected={selected}
          onClick={onSelect}
          className={cn(
            "flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-start text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
            selected
              ? "bg-primary/10 font-medium text-foreground ring-1 ring-primary/30"
              : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
          )}
        >
          <ChevronRight className="size-3 shrink-0 rotate-90 text-muted-foreground/70" aria-hidden />
          <Table2 className={cn("size-3.5 shrink-0", selected ? "text-primary" : "text-muted-foreground")} />
          <span className="min-w-0 flex-1 truncate">Workspace table</span>
          {totalCols !== null && (
            <span className="shrink-0 font-normal text-[11px] text-muted-foreground tabular-nums">
              {totalCols} cols
            </span>
          )}
        </button>
      </div>
    </section>
  );
}
