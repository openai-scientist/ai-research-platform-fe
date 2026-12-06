"use client";

import { useCallback, useState } from "react";

import { cn } from "cn";
import { FileSpreadsheet } from "lucide-react";
import { motion } from "motion/react";

import { useIsLg } from "@/hooks/use-lg";
import {
  type DatasetActivity,
  type DatasetState,
  number,
  record,
  records,
  string,
  words,
} from "@/lib/run-stream/dataset-model";

import { BoneRows } from "../scenes/scene-ui";
import { IntakeSummary } from "./intake-summary";
import { LiveProfileTable, type TableProgress } from "./live-data-table";
import { type ScreeningProgress, ScreeningScene } from "./screening-scene";
import type { DatasetArtifacts } from "./use-artifacts";
import type { DatasetTablePreview } from "./use-dataset-preview";

const formatNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });

export function DatasetIntake({
  state,
  artifacts,
  events,
  preview,
  active,
  paused = false,
  reducedMotion,
  follow,
}: {
  state: DatasetState;
  artifacts: DatasetArtifacts;
  events: DatasetActivity[];
  preview?: DatasetTablePreview;
  active: boolean;
  paused?: boolean;
  reducedMotion: boolean;
  follow: boolean;
}) {
  const [tableDone, setTableDone] = useState(() => !active || reducedMotion);
  const [screeningDone, setScreeningDone] = useState(() => !active || reducedMotion);
  const [replayEpoch, setReplayEpoch] = useState(0);
  const [selectedColumn, setSelectedColumn] = useState<{ name: string; at: number } | null>(null);
  const [tableProgress, setTableProgress] = useState<TableProgress | null>(null);
  const [screeningProgress, setScreeningProgress] = useState<ScreeningProgress | null>(null);
  const [risksOpen, setRisksOpen] = useState(false);
  const toggleRisks = useCallback(() => setRisksOpen((open) => !open), []);
  const isLg = useIsLg();

  const handleInspectionStart = useCallback(() => {
    setTableDone(false);
    setScreeningDone(false);
    setReplayEpoch((n) => n + 1);
  }, []);

  const handleInspectionComplete = useCallback(() => {
    setTableDone(true);
  }, []);

  const handleScreeningComplete = useCallback(() => {
    setScreeningDone(true);
  }, []);

  const handleSelectColumnFromScreening = useCallback((name: string) => {
    setSelectedColumn({ name, at: Date.now() });
  }, []);

  const hasPreview = Boolean(preview?.data && preview.data.columns.length > 0);
  const hasScreeningData =
    records(record(artifacts.snapshot.ida_summary).checks).length > 0 ||
    records(artifacts.snapshot.data_checks).length > 0 ||
    records(artifacts.snapshot.findings).length > 0;
  const intakeBusy =
    !reducedMotion && active && (!tableDone || (hasScreeningData && !screeningDone) || Boolean(preview?.loading));

  if (hasPreview && preview?.data) {
    return (
      <div className="flex min-w-0 flex-col gap-4" data-intake-animating={intakeBusy ? "true" : undefined}>
        <IntakeSummary
          artifacts={artifacts}
          events={events}
          table={tableProgress}
          screening={screeningProgress}
          tableDone={tableDone}
          screeningDone={screeningDone}
          onOpenRisks={() => setRisksOpen(true)}
        />
        <div className="flex min-w-0 max-lg:flex-col">
          <div data-intake-table className="min-w-0 flex-1 scroll-mt-4 max-lg:w-full">
            <LiveProfileTable
              preview={preview.data}
              versionNumber={preview.versionNumber}
              artifacts={artifacts}
              active={active}
              paused={paused}
              reducedMotion={reducedMotion}
              stageId={state.stageId}
              externalSelectColumn={selectedColumn}
              onInspectionStart={handleInspectionStart}
              onInspectionComplete={handleInspectionComplete}
              onProgress={setTableProgress}
              onOpenRisks={toggleRisks}
              risksOpen={risksOpen}
            />
          </div>
          {/* The risks open beside the table like a drawer; the list stays mounted so its checks keep streaming */}
          <motion.div
            data-intake-screening
            aria-hidden={!risksOpen}
            initial={false}
            animate={
              isLg
                ? {
                    width: risksOpen ? 380 : 0,
                    height: "auto",
                    marginLeft: risksOpen ? 16 : 0,
                    marginTop: 0,
                    opacity: risksOpen ? 1 : 0,
                  }
                : {
                    width: "100%",
                    height: risksOpen ? "auto" : 0,
                    marginLeft: 0,
                    marginTop: risksOpen ? 16 : 0,
                    opacity: risksOpen ? 1 : 0,
                  }
            }
            transition={{ duration: reducedMotion ? 0 : 0.3, ease: [0.16, 1, 0.3, 1] }}
            className={cn(
              "relative shrink-0 scroll-mt-4 overflow-hidden",
              !isLg && "w-full",
              !risksOpen && "pointer-events-none",
            )}
          >
            {/* On wide screens the drawer takes the table's height and scrolls inside, so both columns end together */}
            <div className={cn("p-px", isLg && "absolute inset-y-0 left-0 w-[380px] overflow-y-auto")}>
              <ScreeningScene
                artifacts={artifacts}
                events={events}
                active={active}
                paused={paused}
                reducedMotion={reducedMotion}
                stageId={state.stageId}
                readyToRun={tableDone}
                replayEpoch={replayEpoch}
                follow={follow && risksOpen}
                onSelectColumn={handleSelectColumnFromScreening}
                onScreeningComplete={handleScreeningComplete}
                onProgress={setScreeningProgress}
                onClose={() => setRisksOpen(false)}
              />
            </div>
          </motion.div>
        </div>
      </div>
    );
  }

  const cardSource = record(artifacts.card.source);
  const sourceRecords = records(artifacts.snapshot.sources);
  const primary = sourceRecords.find((source) => source.role === "primary") ?? sourceRecords[0];
  const filename = string(primary?.filename) ?? string(cardSource.filename) ?? "Dataset table";
  const rowCount = number(primary?.rows) ?? number(artifacts.card.n_rows);
  const variables = records(artifacts.card.variables);
  const dictionary = records(artifacts.snapshot.dictionary);
  const dictByName = new Map(
    dictionary.flatMap((entry) => {
      const name = string(entry.column);
      return name ? [[name, entry] as const] : [];
    }),
  );

  const fallbackColumns =
    variables.length > 0
      ? variables.map((entry) => {
          const name = string(entry.name) ?? "";
          const dict = dictByName.get(name) ?? {};
          return {
            name,
            type: string(dict.type) ?? string(entry.type),
            meaning: string(dict.meaning) ?? string(entry.description),
          };
        })
      : dictionary.map((entry) => ({
          name: string(entry.column) ?? "",
          type: string(entry.type),
          meaning: string(entry.meaning),
        }));

  return (
    <section className="min-w-0 overflow-hidden rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-teal-500/12 text-teal-700 dark:text-teal-300">
              <FileSpreadsheet className="size-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="truncate font-mono font-semibold text-sm">{filename}</p>
              <p className="text-muted-foreground text-xs">
                {preview?.loading
                  ? "Loading CSV table preview…"
                  : "Raw CSV rows are not exposed for preview; showing recorded column metadata."}
              </p>
            </div>
          </div>
          {rowCount !== undefined && (
            <span className="font-mono text-muted-foreground text-xs tabular-nums">
              {formatNumber.format(rowCount)} rows · {fallbackColumns.length} columns
            </span>
          )}
        </div>

        {preview?.loading ? (
          <div className="overflow-hidden rounded-lg border bg-background">
            <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)] gap-3 border-b bg-muted/35 px-3 py-2 font-medium text-[11px] text-muted-foreground">
              <span>Column</span>
              <span>Type</span>
              <span>Meaning</span>
            </div>
            <BoneRows rows={5} columns={3} active className="px-3" />
          </div>
        ) : (
          fallbackColumns.length > 0 && (
            <div className="overflow-x-auto rounded-lg border bg-background">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b bg-muted/35 text-[11px] text-muted-foreground">
                    <th className="px-3 py-2 font-medium">Column</th>
                    <th className="px-3 py-2 font-medium">Type</th>
                    <th className="px-3 py-2 font-medium">Meaning</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {fallbackColumns
                    .filter((col) => col.name)
                    .map((col) => (
                      <tr key={col.name}>
                        <td className="px-3 py-2 font-mono font-medium">{col.name}</td>
                        <td className="px-3 py-2 text-muted-foreground">{col.type ? words(col.type) : "–"}</td>
                        <td className="px-3 py-2 text-foreground/90">{col.meaning ?? "–"}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </div>

      <ScreeningScene
        artifacts={artifacts}
        events={events}
        active={active}
        paused={paused}
        reducedMotion={reducedMotion}
        stageId={state.stageId}
        embedded
        readyToRun={!preview?.loading}
        replayEpoch={replayEpoch}
        follow={follow}
        onScreeningComplete={handleScreeningComplete}
      />
    </section>
  );
}
