"use client";

import Link from "next/link";

import { cn } from "cn";
import { Database } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { WorkspaceDatasetInfo } from "@/hooks/use-data-studio";
import type { ColumnProfile, DataWorkspaceState } from "@/lib/api/services/fetch-data-ask";

import { datasetDetailHref, datasetsListHref } from "./data-studio-errors";
import { formatColumnTypeMark, type NowCardCopy, type StudioActivityItem, type StudioPhase } from "./studio-model";

const count = new Intl.NumberFormat("en-US");

function sourceOriginText(sourceType: WorkspaceDatasetInfo["sourceType"] | undefined): string {
  if (sourceType === "connection") return "from a connection";
  if (sourceType === "public") return "from a public repository";
  return "from project datasets";
}

/**
 * Right aside panel modeled on the Research run workspace's `RunAside`:
 * line-variant `Data` and `Activity` tabs; Data shows Now card, SOURCE card, and COLUMNS list.
 */
export function StudioAside({
  projectId,
  phase,
  broken,
  state,
  datasetInfo,
  datasetLoading,
  columns,
  columnsLoading,
  checkProgressLabel,
  nowCard,
  activity,
  canWrite,
  onOpenAddData,
  onOpenSeal,
}: {
  projectId: string;
  phase: StudioPhase;
  broken: boolean;
  state: DataWorkspaceState | undefined;
  datasetInfo: WorkspaceDatasetInfo | undefined;
  datasetLoading: boolean;
  columns: readonly ColumnProfile[];
  columnsLoading: boolean;
  checkProgressLabel: string;
  nowCard: NowCardCopy;
  activity: readonly StudioActivityItem[];
  canWrite: boolean;
  onOpenAddData: () => void;
  onOpenSeal: () => void;
}) {
  const hasData = phase !== "empty";
  const sealed = state?.sealed ?? false;
  const sealStatus = state?.sealStatus ?? "not_sealed";
  const outcome = state?.outcome ?? null;
  const datasetName = datasetInfo?.datasetName ?? datasetInfo?.filename ?? "Workspace dataset";
  const versionTag =
    datasetInfo?.versionNumber !== null && datasetInfo?.versionNumber !== undefined
      ? `v${datasetInfo.versionNumber}`
      : null;
  const sourceColCount = datasetInfo?.columns ?? (columns.length || null);
  const colCount = columns.length || datasetInfo?.columns || null;
  const uploadHref = datasetInfo?.datasetId
    ? datasetDetailHref(projectId, datasetInfo.datasetId)
    : datasetsListHref(projectId);

  const metaParts: string[] = [];
  if (datasetInfo?.rows !== null && datasetInfo?.rows !== undefined) {
    metaParts.push(`${count.format(datasetInfo.rows)} rows`);
  }
  if (sourceColCount !== null) {
    metaParts.push(`${count.format(sourceColCount)} columns`);
  }
  metaParts.push(sourceOriginText(datasetInfo?.sourceType));

  const sealClickable = canWrite && phase === "ready" && !broken && !sealed;
  let sealLabel = canWrite ? "Not sealed · Seal…" : "Not sealed";
  if (sealStatus === "sealed") sealLabel = "Sealed";
  else if (sealStatus === "exploratory") sealLabel = "Exploratory";

  let checkBadgeTone = "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300";
  let checkBadgeText = "Checks passed";
  if (broken) {
    checkBadgeTone = "bg-destructive/15 text-destructive";
    checkBadgeText = "File missing";
  } else if (phase === "checking") {
    checkBadgeTone = "bg-sky-500/12 text-sky-700 dark:text-sky-300";
    checkBadgeText = checkProgressLabel;
  }

  let sealBadgeTone = "bg-muted text-foreground/80";
  if (sealStatus === "sealed") {
    sealBadgeTone = "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300";
  } else if (sealStatus === "exploratory") {
    sealBadgeTone = "bg-amber-500/15 text-amber-800 dark:text-amber-300";
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-sidebar">
      <Tabs defaultValue="data" className="min-h-0 flex-1 gap-0">
        <TabsList variant="line" className="h-10 w-full justify-start border-b px-3">
          <TabsTrigger value="data" className="flex-none px-2.5 text-xs">
            Data
          </TabsTrigger>
          <TabsTrigger value="activity" className="flex-none px-2.5 text-xs">
            Activity
            <span className="rounded-full bg-muted px-1.5 font-mono font-semibold text-[10.5px] text-muted-foreground">
              {activity.length}
            </span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="data" className="min-h-0 overflow-y-auto">
          <div className="flex flex-col gap-3.5 p-3.5">
            {/* Now card */}
            <div className="flex flex-col gap-1 rounded-xl bg-card p-3.5 shadow-2xs ring-1 ring-foreground/10">
              <span className="font-medium text-muted-foreground text-xs">Now</span>
              <h3 className="font-semibold text-foreground text-sm tracking-tight">{nowCard.title}</h3>
              <p className="text-muted-foreground text-xs leading-relaxed">{nowCard.text}</p>
            </div>

            {/* SOURCE */}
            <div className="flex flex-col gap-2">
              <p className="font-semibold text-[11px] text-muted-foreground uppercase tracking-wider">Source</p>

              {!hasData ? (
                <div className="flex flex-col gap-2.5 rounded-xl border border-border border-dashed p-3 text-muted-foreground text-xs">
                  <span>No data yet.</span>
                  {canWrite && (
                    <Button type="button" size="sm" onClick={onOpenAddData} className="w-fit">
                      Add data
                    </Button>
                  )}
                </div>
              ) : (
                <div
                  className={cn(
                    "flex flex-col gap-2 rounded-xl p-3 shadow-2xs ring-1",
                    broken ? "bg-destructive/10 ring-destructive/40" : "bg-card ring-foreground/10",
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
                    {versionTag && (
                      <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{versionTag}</span>
                    )}
                  </div>

                  <span className="text-muted-foreground text-xs">{metaParts.join(" · ")}</span>

                  <div className="flex flex-wrap gap-1.5">
                    <span
                      className={cn(
                        "inline-flex h-5.5 items-center rounded-full px-2 font-medium text-[11px]",
                        checkBadgeTone,
                      )}
                    >
                      {checkBadgeText}
                    </span>

                    <button
                      type="button"
                      disabled={!sealClickable}
                      onClick={() => sealClickable && onOpenSeal()}
                      className={cn(
                        "inline-flex h-5.5 items-center rounded-full px-2 font-medium text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                        sealBadgeTone,
                        sealClickable && "cursor-pointer hover:bg-muted/80 hover:text-foreground",
                        !sealClickable && "cursor-default",
                      )}
                    >
                      {sealLabel}
                    </button>
                  </div>

                  {broken && (
                    <div className="flex flex-col gap-2 pt-0.5">
                      <span className="text-destructive text-xs leading-relaxed">
                        The file of this version is no longer in storage.
                      </span>
                      <Button asChild size="xs" variant="destructive" className="w-fit">
                        <Link href={uploadHref}>Upload again</Link>
                      </Button>
                    </div>
                  )}

                  {canWrite && (
                    <button
                      type="button"
                      onClick={onOpenAddData}
                      className="w-fit text-sky-700 text-xs underline underline-offset-2 transition-colors hover:text-sky-900 dark:text-sky-400 dark:hover:text-sky-300"
                    >
                      Change data
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* COLUMNS */}
            {hasData && (
              <div className="flex flex-col gap-1.5">
                <p className="flex items-center justify-between font-semibold text-[11px] text-muted-foreground uppercase tracking-wider">
                  <span>Columns</span>
                  <span className="font-medium font-mono normal-case tracking-normal">
                    {colCount !== null ? count.format(colCount) : "—"}
                  </span>
                </p>

                {columnsLoading && (
                  <div className="flex flex-col gap-1.5" role="status" aria-label="Loading columns">
                    <Skeleton className="h-5 w-full" />
                    <Skeleton className="h-5 w-5/6" />
                    <Skeleton className="h-5 w-4/5" />
                  </div>
                )}
                {!columnsLoading && columns.length === 0 && (
                  <p className="text-muted-foreground text-xs">
                    {phase === "checking" ? "Profiling columns…" : "Column metadata will appear after checks finish."}
                  </p>
                )}
                {!columnsLoading && columns.length > 0 && (
                  <ul className="flex flex-col">
                    {columns.map((column) => {
                      const isOutcome =
                        (outcome !== null && column.name === outcome) ||
                        column.role?.trim().toLowerCase() === "outcome";
                      return (
                        <li
                          key={column.name}
                          className="flex min-w-0 items-center gap-2 py-1 text-xs"
                          title={column.meaning ?? column.name}
                        >
                          <span className="w-7 shrink-0 font-mono text-[10px] text-muted-foreground">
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
            )}
          </div>
        </TabsContent>

        <TabsContent value="activity" className="min-h-0 overflow-y-auto p-3.5">
          {activity.length === 0 ? (
            <p className="text-muted-foreground text-xs">Nothing yet.</p>
          ) : (
            <ol className="flex flex-col gap-3">
              {activity.map((item) => (
                <li key={item.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2.5 text-xs">
                  <span className="grid size-5 shrink-0 place-items-center rounded-md bg-muted font-mono text-[9px] text-muted-foreground">
                    {item.tag}
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <b className="font-medium text-foreground">{item.title}</b>
                    <span className="wrap-break-word text-muted-foreground">{item.detail}</span>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
