"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { BarChart3, ChevronDown, Lock, Play } from "lucide-react";
import { motion } from "motion/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useDswOutcomeShapesQuery } from "@/hooks/use-dsw-workflow";

import { WorkspaceAskButton } from "../../../workspace-ask";
import { EdaChartRenderer } from "../../workflow/phase-6-eda/eda-chart-renderer";
import { FeaturesPatternsPanel } from "../../workflow/phase-6-eda/features-patterns-panel";
import { BlueprintTransition, DswEdaBlueprint, DswLiveActionStrip, DswLiveScanBeam } from "../dsw-live-blueprints";
import { CorrelationHeatmap, inferColumnKind, isEmptyCell } from "../eda-visuals";
import type { LiveAgentChoreography } from "../live-agent-choreography";
import { StoryNarratorBar, StoryReplayButton, useGuidedStory } from "../result-story";
import type { DataSheetWorkspaceController } from "../use-data-sheet-workspace";
import { OutcomeLinks } from "./outcome-links";
import { formatMaybeInt, SceneBarRow, SceneSectionBox } from "./scene-shared";

function pearsonCorrelation(xs: readonly number[], ys: readonly number[]): number | null {
  if (xs.length < 3 || xs.length !== ys.length) return null;
  const n = xs.length;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i += 1) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  if (denX === 0 || denY === 0) return null;
  return num / Math.sqrt(denX * denY);
}

// Keep chart data out of DOM attributes while detecting edits to an existing plot.
function chartSignature(spec: Record<string, unknown> | null) {
  const text = JSON.stringify(spec);
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (Math.imul(hash, 31) + text.charCodeAt(i)) | 0;
  return hash;
}

export function ExploreScene({
  controller,
  liveAgent,
}: {
  controller: DataSheetWorkspaceController;
  liveAgent?: LiveAgentChoreography;
}) {
  const [featuresOpen, setFeaturesOpen] = useState(false);
  const [matrixChoice, setMatrixChoice] = useState<boolean | null>(null);
  const [chartReplayTick, setChartReplayTick] = useState(0);
  const [edaTriggered, setEdaTriggered] = useState(false);
  const prevEdaRunningRef = useRef(false);

  const {
    projectId,
    workspaceId,
    datasetInfo,
    checked,
    canWrite,
    columns,
    previewRows,
    previewLoading,
    schema,
    declaredOutcome,
    outcomeUnlocked,
    sealed,
    exploratoryOnly,
    forbiddenColumns,
    edaStory,
    edaRunning,
    handleRunEda,
    studioSummary,
    recordedLinks,
    previewMaskingApplied,
    totalRows,
    reducedMotion,
  } = controller;

  const shapesQuery = useDswOutcomeShapesQuery(
    projectId,
    workspaceId,
    controller.activeRunId,
    Boolean(recordedLinks && outcomeUnlocked),
  );

  const lockedOutcome = declaredOutcome && !outcomeUnlocked ? declaredOutcome : null;
  const observations = studioSummary?.eda.observations ?? [];
  const savedCharts = useMemo(
    () =>
      (edaStory?.items ?? [])
        .filter((item) => !item.gated && item.spec && Object.keys(item.spec).length > 0)
        .map((item) => ({ ...item, signature: chartSignature(item.spec) })),
    [edaStory?.items],
  );

  const forbiddenSet = useMemo(() => new Set(forbiddenColumns), [forbiddenColumns]);
  const schemaMap = useMemo(() => new Map((schema?.columns ?? []).map((c) => [c.name, c])), [schema]);
  // A column with no readable number in the preview (the outcome kept hidden, an id) would only add empty cells.
  const heatmap = useMemo(() => {
    const kept = columns.flatMap((name, index) => {
      const shown =
        name === lockedOutcome ||
        previewRows.filter((row) => !isEmptyCell(row[index]) && Number.isFinite(Number(row[index]))).length > 2;
      return shown ? [{ name, index, type: schemaMap.get(name)?.type ?? null }] : [];
    });
    const rows = previewRows.map((row) => kept.map(({ index }) => row[index]));
    const numeric = kept.filter(({ name, type }, i) => inferColumnKind(name, type, rows, i) === "numeric").length;
    return { columns: kept.map(({ name, type }) => ({ name, type })), rows, numeric };
  }, [columns, schemaMap, previewRows, lockedOutcome]);

  // Compute top numeric predictor correlations against declaredOutcome from preview rows (only when not blocked).
  const outcomeRelationships = useMemo(() => {
    // The run's own reading on all exploration rows says more than a preview of a few rows.
    if (recordedLinks || !declaredOutcome || previewRows.length < 3) return [];
    const targetIdx = columns.indexOf(declaredOutcome);
    if (targetIdx < 0) return [];
    const targetVals = previewRows.map((row) => row[targetIdx]);
    const targetKind = inferColumnKind(declaredOutcome, schemaMap.get(declaredOutcome)?.type, previewRows, targetIdx);
    if (targetKind !== "numeric") return [];

    const pairs: Array<{ column: string; r: number }> = [];
    columns.forEach((col, idx) => {
      if (col === declaredOutcome || forbiddenSet.has(col)) return;
      const colVals = previewRows.map((row) => row[idx]);
      const kind = inferColumnKind(col, schemaMap.get(col)?.type, previewRows, idx);
      if (kind !== "numeric") return;
      const xs: number[] = [];
      const ys: number[] = [];
      for (let r = 0; r < previewRows.length; r += 1) {
        const xv = colVals[r];
        const yv = targetVals[r];
        if (isEmptyCell(xv) || isEmptyCell(yv)) continue;
        const xn = Number(xv);
        const yn = Number(yv);
        if (!Number.isFinite(xn) || !Number.isFinite(yn)) continue;
        xs.push(xn);
        ys.push(yn);
      }
      const rVal = pearsonCorrelation(xs, ys);
      if (rVal !== null && Number.isFinite(rVal)) {
        pairs.push({ column: col, r: rVal });
      }
    });

    return pairs.sort((a, b) => Math.abs(b.r) - Math.abs(a.r)).slice(0, 6);
  }, [columns, declaredOutcome, forbiddenSet, previewRows, recordedLinks, schemaMap]);

  useEffect(() => {
    if (edaRunning) {
      prevEdaRunningRef.current = true;
      setEdaTriggered(true);
    } else if (prevEdaRunningRef.current) {
      prevEdaRunningRef.current = false;
      const timer = window.setTimeout(() => setEdaTriggered(false), 6000);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [edaRunning]);

  // Agent activity can resume between tools while the preview is already interactive.
  const hasResults = previewRows.length > 0 || Boolean(edaStory) || observations.length > 0;
  const loading = !hasResults && previewLoading && (edaRunning || liveAgent?.working);
  const visibleObservations = observations.slice(0, 3);
  const totalExploreItems = outcomeRelationships.length + visibleObservations.length;
  const guided = useGuidedStory({
    scopeKey: `${controller.activeRunId ?? "run"}:explore`,
    total: totalExploreItems,
    beatsPerItem: 2,
    beatMs: 380,
    isLive: !loading && Boolean(controller.story.live || liveAgent?.working || edaTriggered) && totalExploreItems > 0,
    reducedMotion,
    signature: `rel:${outcomeRelationships.length}:obs:${visibleObservations.length}`,
  });

  const chartsSignature = useMemo(
    () => savedCharts.map((item) => `${item.title ?? ""}:${item.signature}`).join("|"),
    [savedCharts],
  );
  const chartStory = useGuidedStory({
    scopeKey: `${controller.activeRunId ?? "run"}:explore-charts`,
    total: savedCharts.length,
    beatsPerItem: 2,
    beatMs: 680,
    isLive:
      !loading &&
      !edaRunning &&
      Boolean(controller.story.live || liveAgent?.working || edaTriggered) &&
      savedCharts.length > 0,
    reducedMotion,
    signature: `charts:${savedCharts.length}:${chartsSignature}`,
    scrollBlock: "center",
  });
  const chartStoryControl = useMemo(
    () => ({
      ...chartStory,
      replay: () => {
        setChartReplayTick((n) => n + 1);
        chartStory.replay();
      },
    }),
    [chartStory],
  );
  const activeChart = chartStory.playing ? (savedCharts[chartStory.activeIndex] ?? null) : null;

  const blueprint = (
    <BlueprintTransition>
      {loading && (
        <DswEdaBlueprint columnCount={columns.length} declaredOutcome={declaredOutcome} reducedMotion={reducedMotion} />
      )}
    </BlueprintTransition>
  );
  if (loading) return <div className="relative">{blueprint}</div>;

  const sampleScopeText = `${previewRows.length} ${previewMaskingApplied ? "masked preview" : "preview"} rows${
    totalRows ? ` (of ${formatMaybeInt(totalRows)} total)` : ""
  }`;

  // Next to what was measured on every exploration row, a look at a few preview rows is only a first impression.
  const matrixOpen = matrixChoice ?? !recordedLinks;
  const correlationDescription = `A first look at ${sampleScopeText}, so a value here is rough. Select a cell to see the scatter plot.`;

  const activeRel =
    guided.playing && guided.activeIndex < outcomeRelationships.length
      ? outcomeRelationships[guided.activeIndex]
      : null;
  const activeObs =
    guided.playing && guided.activeIndex >= outcomeRelationships.length
      ? visibleObservations[guided.activeIndex - outcomeRelationships.length]
      : null;

  return (
    <div className="@container relative flex min-w-0 flex-col gap-4">
      {blueprint}
      {liveAgent?.working && <DswLiveActionStrip choreography={liveAgent} reducedMotion={reducedMotion} />}

      {recordedLinks && (
        <OutcomeLinks
          evidence={recordedLinks}
          confirmLater={sealed && !exploratoryOnly}
          shapes={shapesQuery.data ?? null}
          shapesLoading={shapesQuery.isLoading}
          reducedMotion={reducedMotion}
        />
      )}

      {/* 1. Correlation Heatmap */}
      {(heatmap.numeric > 1 || canWrite) && (
        <SceneSectionBox
          ariaLabel="How the columns relate to each other"
          title="How the columns relate to each other"
          subtitle={
            recordedLinks
              ? `A first look at ${sampleScopeText}. For links with ${recordedLinks.outcome}, trust the list above: it was read on ${recordedLinks.rows ? `${formatMaybeInt(recordedLinks.rows)} rows` : "all exploration rows"}.`
              : correlationDescription
          }
          bodyClassName={matrixOpen ? undefined : "hidden"}
          className={cn(liveAgent?.working && "border-sky-500/40 ring-1 ring-sky-500/15")}
          action={
            <>
              {sealed && (
                <Badge
                  variant="outline"
                  className="h-6 gap-1 border-teal-600/30 bg-teal-500/10 px-2 text-[11px] text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                >
                  <Lock className="size-3" aria-hidden />
                  {exploratoryOnly ? "Exploratory only" : "Final-test rows kept aside"}
                </Badge>
              )}
              {recordedLinks && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="h-7"
                  aria-expanded={matrixOpen}
                  onClick={() => setMatrixChoice(!matrixOpen)}
                >
                  {matrixOpen ? "Hide" : "Show"}
                </Button>
              )}
              {canWrite && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="h-7 gap-1"
                  disabled={edaRunning}
                  onClick={() => void handleRunEda()}
                >
                  {edaRunning ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <Play data-icon="inline-start" className="size-3" />
                  )}
                  {edaRunning ? "Running EDA…" : savedCharts.length > 0 ? "Re-run EDA" : "Run EDA"}
                </Button>
              )}
            </>
          }
        >
          {(Boolean(liveAgent?.working) || edaRunning) && (
            <DswLiveScanBeam actor={liveAgent?.actor ?? "agent"} reducedMotion={reducedMotion} />
          )}
          <CorrelationHeatmap
            columns={heatmap.columns}
            rows={heatmap.rows}
            forbiddenColumns={forbiddenColumns}
            lockedColumn={lockedOutcome}
            description={correlationDescription}
          />
        </SceneSectionBox>
      )}

      {/* 2. Exploratory Charts (drawn one-by-one with Recharts animation + progressive trailing ghost card) */}
      {savedCharts.length > 0 || edaRunning || liveAgent?.working ? (
        <SceneSectionBox
          ariaLabel="Exploratory charts"
          title={
            <span
              data-dsw-change="eda-chart-summary"
              data-dsw-value={savedCharts.map((item) => item.signature).join(",")}
              className="inline-flex items-center gap-2"
            >
              <BarChart3 className="size-4 text-teal-600 dark:text-teal-400" aria-hidden />
              <span>Exploratory charts</span>
              {savedCharts.length > 0 && (
                <span className="rounded-full bg-muted px-2 py-0.5 font-mono font-medium text-[11px] text-muted-foreground tabular-nums">
                  {savedCharts.length}
                </span>
              )}
            </span>
          }
          subtitle="Drawn from the exploration rows only. The rows kept aside for the final test are not read."
          bodyClassName="p-0"
          action={<StoryReplayButton story={chartStoryControl} label="Replay charts" />}
        >
          <StoryNarratorBar story={chartStoryControl}>
            {activeChart &&
              (chartStory.beat === 0 ? (
                <>
                  Drawing chart{" "}
                  <strong className="font-mono">
                    {chartStory.activeIndex + 1}/{savedCharts.length}
                  </strong>
                  {activeChart.title ? (
                    <>
                      {" "}
                      · <strong>{activeChart.title}</strong>
                    </>
                  ) : null}
                  …
                </>
              ) : (
                <>
                  Plotted <strong>{activeChart.title || `Chart ${chartStory.activeIndex + 1}`}</strong>
                </>
              ))}
          </StoryNarratorBar>

          <div
            data-dsw-reveal="saved-charts"
            data-dsw-value={savedCharts.length}
            className="grid grid-cols-1 gap-4 border-border/70 border-t p-4 @2xl:grid-cols-2"
          >
            {savedCharts.map((item, idx) => {
              const gState = chartStory.itemState(idx);
              const isWaiting = chartStory.playing && gState === "waiting";
              const isPreparing = chartStory.playing && gState === "active" && chartStory.beat === 0;
              const showChart =
                !chartStory.playing || gState === "done" || (gState === "active" && chartStory.beat >= 1);
              return (
                <div
                  key={`${item.title ?? "chart"}-${idx}`}
                  ref={chartStory.bindItem(idx)}
                  data-dsw-reveal={`eda-chart-${idx}`}
                  data-dsw-value={item.signature}
                  className={cn(
                    "flex flex-col gap-2.5 rounded-xl border border-border/75 bg-background p-3.5 transition-all duration-300",
                    isWaiting && "opacity-35",
                    chartStory.playing &&
                      gState === "active" &&
                      "border-teal-600/45 bg-teal-500/[0.025] ring-1 ring-teal-600/20 dark:border-teal-400/45",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <h4 className="truncate font-medium text-foreground text-xs">
                        {item.title || `Exploratory chart ${idx + 1}`}
                      </h4>
                    </div>
                    {showChart && (
                      <WorkspaceAskButton
                        focus={{
                          kind: "chart",
                          label: item.title || `Exploratory chart ${idx + 1}`,
                        }}
                      />
                    )}
                    {isPreparing && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-teal-600/30 bg-teal-500/10 px-2 py-0.5 font-mono text-[10px] text-teal-800 dark:border-teal-400/35 dark:text-teal-300">
                        <span
                          className="size-1.5 animate-pulse rounded-full bg-teal-600 dark:bg-teal-400"
                          aria-hidden
                        />
                        Drawing…
                      </span>
                    )}
                    {isWaiting && <span className="shrink-0 font-mono text-[10px] text-muted-foreground">Queued</span>}
                  </div>

                  {showChart ? (
                    <motion.div
                      key={`${item.signature}-${chartReplayTick}`}
                      initial={reducedMotion || !chartStory.playing ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: reducedMotion ? 0 : 0.28, ease: [0.16, 1, 0.3, 1] }}
                    >
                      <EdaChartRenderer spec={item.spec ?? null} />
                    </motion.div>
                  ) : (
                    <div
                      aria-hidden="true"
                      className="flex h-[210px] flex-col justify-end gap-2.5 rounded-lg border border-border/50 border-dashed bg-muted/15 p-4"
                    >
                      <div className="flex flex-1 items-end gap-2 pt-4">
                        {[36, 62, 84, 52, 74, 44, 58].map((h, bIdx) => (
                          <Skeleton
                            key={bIdx}
                            className={cn("flex-1 rounded-t-sm bg-muted/75", !isPreparing && "animate-none opacity-55")}
                            style={{ height: `${h}%` }}
                          />
                        ))}
                      </div>
                      <Skeleton className={cn("h-2 w-full rounded-full bg-muted/60", !isPreparing && "animate-none")} />
                    </div>
                  )}
                </div>
              );
            })}
            {(edaRunning || Boolean(liveAgent?.working)) && savedCharts.length < 8 && (
              <motion.div
                key={`ghost-chart-${savedCharts.length}`}
                initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.24, ease: "easeOut" }}
                className="flex flex-col gap-2.5 rounded-xl border border-sky-500/30 bg-background p-3.5 shadow-2xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0 font-mono text-[10.5px] text-sky-700 tabular-nums dark:text-sky-300">
                      {String(savedCharts.length + 1).padStart(2, "0")}
                    </span>
                    <Skeleton className="h-3.5 w-40 rounded" />
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-medium text-[10px] text-sky-800 dark:text-sky-300">
                    <span
                      className={cn("size-1.5 rounded-full bg-sky-500", !reducedMotion && "animate-pulse")}
                      aria-hidden
                    />
                    Plotting…
                  </span>
                </div>
                <div
                  aria-hidden="true"
                  className="flex h-[210px] flex-col justify-end gap-2.5 rounded-lg border border-border/50 border-dashed bg-muted/15 p-4"
                >
                  <div className="flex flex-1 items-end gap-2 pt-4">
                    {[38, 64, 82, 50, 72, 46, 60].map((h, bIdx) => (
                      <Skeleton key={bIdx} className="flex-1 rounded-t-sm bg-muted/75" style={{ height: `${h}%` }} />
                    ))}
                  </div>
                  <Skeleton className="h-2 w-full rounded-full bg-muted/60" />
                </div>
              </motion.div>
            )}
          </div>
        </SceneSectionBox>
      ) : null}

      {/* 3. Two-column Relationships + Saved Observations */}
      {(!recordedLinks || observations.length > 0 || canWrite) && (
        <SceneSectionBox
          ariaLabel="Relationships and saved observations"
          title={recordedLinks ? "Saved observations" : "Key associations & observations"}
          action={<StoryReplayButton story={guided} label="Replay findings" />}
        >
          <StoryNarratorBar story={guided} className="-mx-4 -mt-1 mb-4">
            {activeRel ? (
              guided.beat === 0 ? (
                <>
                  Measuring association between{" "}
                  <strong className="font-mono text-foreground">{activeRel.column}</strong> and{" "}
                  <strong className="font-mono text-foreground">{declaredOutcome ?? "target"}</strong>…
                </>
              ) : (
                <>
                  <strong className="font-mono text-foreground">{activeRel.column}</strong> →{" "}
                  <strong className="font-mono">
                    r = {activeRel.r > 0 ? "+" : ""}
                    {activeRel.r.toFixed(2)}
                  </strong>
                </>
              )
            ) : activeObs ? (
              <>
                Noted observation: <strong>{activeObs.title ?? (activeObs.columns.join(", ") || "EDA finding")}</strong>
              </>
            ) : null}
          </StoryNarratorBar>
          <div className={cn("grid grid-cols-1 gap-6", !recordedLinks && "@2xl:grid-cols-2")}>
            {/* Left: Outcome relationships, until the run has recorded them itself */}
            {!recordedLinks && (
              <div className="flex min-w-0 flex-col gap-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-heading font-semibold text-foreground text-sm">
                    {declaredOutcome ? `${declaredOutcome} relationships` : "Outcome relationships"}
                  </h3>
                  <span className="font-mono text-[10.5px] text-muted-foreground">Preview r</span>
                </div>
                {outcomeRelationships.length > 0 ? (
                  <div className="flex flex-col gap-2">
                    {outcomeRelationships.map((pair, idx) => {
                      const gState = guided.itemState(idx);
                      const isWaiting = guided.playing && gState === "waiting";
                      const isActive = guided.playing && gState === "active";
                      const showBar = !guided.playing || gState === "done" || (isActive && guided.beat >= 1);
                      return (
                        <div
                          key={pair.column}
                          ref={guided.bindItem(idx)}
                          className={cn(
                            "rounded-md px-1.5 py-1 transition-all duration-300",
                            isWaiting && "opacity-30",
                            isActive && "bg-sky-500/[0.06] ring-1 ring-sky-500/30",
                          )}
                        >
                          <SceneBarRow
                            label={pair.column}
                            value={showBar ? pair.r : 0}
                            max={1}
                            signed
                            formattedValue={showBar ? `${pair.r > 0 ? "+" : ""}${pair.r.toFixed(2)}` : "…"}
                          />
                        </div>
                      );
                    })}
                    <p className="pt-1 text-[11px] text-muted-foreground">
                      Linear correlation on eligible preview rows only. Correlation does not establish causation.
                    </p>
                  </div>
                ) : (
                  <p className="rounded-lg border border-dashed border-border/80 bg-muted/20 px-3 py-4 text-muted-foreground text-xs">
                    {lockedOutcome
                      ? `${lockedOutcome} is locked, so its relationships are not shown yet. When the run reaches this step, you are asked before it opens.`
                      : declaredOutcome
                        ? "No numeric predictor correlations available for this outcome in the current preview."
                        : "Declare a numeric outcome column in Step 3 to view top outcome correlations."}
                  </p>
                )}
              </div>
            )}

            {/* Right: Saved EDA observations (max 3 valid items from studio-summary, never inferred from gated cells) */}
            <div className="flex min-w-0 flex-col gap-3">
              <div className="flex items-baseline justify-between gap-2">
                {!recordedLinks && (
                  <h3 className="font-heading font-semibold text-foreground text-sm">Saved observations</h3>
                )}
                {observations.length > 0 && (
                  <Badge variant="outline" className="h-5 px-1.5 font-mono text-[10px]">
                    {observations.length} saved
                  </Badge>
                )}
              </div>
              {visibleObservations.length > 0 ? (
                <ul className="flex flex-col gap-2.5">
                  {visibleObservations.map((obs, idx) => {
                    const obsIdx = outcomeRelationships.length + idx;
                    const gState = guided.itemState(obsIdx);
                    const isWaiting = guided.playing && gState === "waiting";
                    const isActive = guided.playing && gState === "active";
                    return (
                      <li
                        ref={guided.bindItem(obsIdx)}
                        data-dsw-reveal={`observation-${idx}`}
                        data-dsw-value={JSON.stringify([obs.title, obs.text, obs.columns, obs.n, obs.part])}
                        key={`${obs.title ?? obs.text.slice(0, 24)}-${idx}`}
                        className={cn(
                          "flex flex-col gap-1.5 rounded-lg border border-border/75 bg-muted/20 p-3 text-xs transition-all duration-300",
                          isWaiting && "opacity-30",
                          isActive && "border-sky-500/45 bg-sky-500/[0.06] ring-1 ring-sky-500/20",
                        )}
                      >
                        {obs.title && <span className="font-semibold text-foreground">{obs.title}</span>}
                        <p className="text-foreground/90 leading-relaxed">{obs.text}</p>
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5 font-mono text-[10.5px] text-muted-foreground">
                          {obs.columns.slice(0, 4).map((col) => (
                            <span key={col} className="rounded border border-border/70 bg-background px-1.5 py-px">
                              {col}
                            </span>
                          ))}
                          {typeof obs.n === "number" && (
                            <span className="tabular-nums">n = {formatMaybeInt(obs.n)}</span>
                          )}
                          {obs.part && <span className="capitalize">· {obs.part}</span>}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="rounded-lg border border-dashed border-border/80 bg-muted/20 px-3 py-4 text-muted-foreground text-xs leading-relaxed">
                  {canWrite
                    ? "No observations yet. Run EDA to record what stands out in the exploration rows. The rows kept aside stay unread."
                    : "No observations were saved in this run."}
                </p>
              )}
            </div>
          </div>
        </SceneSectionBox>
      )}

      {/* 4. Expandable Features & Patterns Panel */}
      <Collapsible
        data-dsw-reveal="features"
        open={featuresOpen}
        onOpenChange={setFeaturesOpen}
        className="overflow-hidden rounded-xl border border-border/80 bg-card"
      >
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-muted/25"
          >
            <span className="font-heading font-semibold text-foreground text-xs">Features &amp; patterns</span>
            <ChevronDown
              className={cn("size-4 text-muted-foreground transition-transform", featuresOpen && "rotate-180")}
              aria-hidden
            />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className="border-border/70 border-t p-4">
          <FeaturesPatternsPanel
            projectId={projectId}
            workspaceId={workspaceId}
            datasetId={datasetInfo?.datasetId}
            checked={checked}
          />
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
