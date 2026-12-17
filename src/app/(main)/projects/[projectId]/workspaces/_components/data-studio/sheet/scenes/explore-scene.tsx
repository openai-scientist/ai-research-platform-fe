"use client";

import { useMemo, useState } from "react";

import { cn } from "cn";
import { BarChart3, ChevronDown, Lock, Play } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";

import { EdaChartRenderer } from "../../workflow/phase-6-eda/eda-chart-renderer";
import { FeaturesPatternsPanel } from "../../workflow/phase-6-eda/features-patterns-panel";
import { DswEdaBlueprint, DswLiveActionStrip, DswLiveScanBeam } from "../dsw-live-blueprints";
import { CorrelationHeatmap, inferColumnKind, isEmptyCell } from "../eda-visuals";
import type { LiveAgentChoreography } from "../live-agent-choreography";
import type { DataSheetWorkspaceController } from "../use-data-sheet-workspace";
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

export function ExploreScene({
  controller,
  liveAgent,
}: {
  controller: DataSheetWorkspaceController;
  liveAgent?: LiveAgentChoreography;
}) {
  const [chartsOpen, setChartsOpen] = useState(false);
  const [featuresOpen, setFeaturesOpen] = useState(false);

  const {
    projectId,
    workspaceId,
    datasetInfo,
    checked,
    canWrite,
    columns,
    previewRows,
    schema,
    declaredOutcome,
    sealed,
    exploratoryOnly,
    forbiddenColumns,
    edaStory,
    edaRunning,
    handleRunEda,
    studioSummary,
    previewMaskingApplied,
    totalRows,
    reducedMotion,
  } = controller;

  const observations = studioSummary?.eda.observations ?? [];
  const savedCharts = useMemo(
    () => (edaStory?.items ?? []).filter((item) => !item.gated && item.spec && Object.keys(item.spec).length > 0),
    [edaStory?.items],
  );

  const forbiddenSet = useMemo(() => new Set(forbiddenColumns), [forbiddenColumns]);
  const schemaMap = useMemo(() => new Map((schema?.columns ?? []).map((c) => [c.name, c])), [schema]);
  const typedColumnSpecs = useMemo(
    () => columns.map((name) => ({ name, type: schemaMap.get(name)?.type ?? null })),
    [columns, schemaMap],
  );

  // Compute top numeric predictor correlations against declaredOutcome from preview rows (only when not blocked).
  const outcomeRelationships = useMemo(() => {
    if (!declaredOutcome || previewRows.length < 3) return [];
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
  }, [columns, declaredOutcome, forbiddenSet, previewRows, schemaMap]);

  if ((edaRunning || liveAgent?.working) && !edaStory && observations.length === 0) {
    return (
      <DswEdaBlueprint columnCount={columns.length} declaredOutcome={declaredOutcome} reducedMotion={reducedMotion} />
    );
  }

  const sampleScopeText = `${previewRows.length} ${previewMaskingApplied ? "masked preview" : "preview"} rows${
    totalRows ? ` (of ${formatMaybeInt(totalRows)} total)` : ""
  }`;

  const correlationDescription = `${sampleScopeText} · Missing pairs excluded · Select a cell to see the scatter plot.`;

  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      {liveAgent?.working && <DswLiveActionStrip choreography={liveAgent} reducedMotion={reducedMotion} />}

      {/* 1. Correlation Heatmap */}
      <SceneSectionBox
        ariaLabel="Pearson correlation"
        title="Pearson correlation"
        subtitle={correlationDescription}
        className={cn(liveAgent?.working && "border-sky-500/40 ring-1 ring-sky-500/15")}
        action={
          <>
            {sealed && (
              <Badge
                variant="outline"
                className="h-6 gap-1 border-teal-600/30 bg-teal-500/10 px-2 text-[11px] text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
              >
                <Lock className="size-3" aria-hidden />
                {exploratoryOnly ? "Exploratory only" : "Holdout sealed"}
              </Badge>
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
          columns={typedColumnSpecs}
          rows={previewRows}
          forbiddenColumns={forbiddenColumns}
          description={correlationDescription}
        />
      </SceneSectionBox>

      {/* 2. Two-column Relationships + Saved Observations */}
      <SceneSectionBox ariaLabel="Relationships and saved observations">
        <div className="grid grid-cols-1 gap-6 @2xl:grid-cols-2">
          {/* Left: Outcome relationships */}
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-heading font-semibold text-foreground text-sm">
                {declaredOutcome ? `${declaredOutcome} relationships` : "Outcome relationships"}
              </h3>
              <span className="font-mono text-[10.5px] text-muted-foreground">Preview r</span>
            </div>
            {outcomeRelationships.length > 0 ? (
              <div className="flex flex-col gap-2">
                {outcomeRelationships.map((pair) => (
                  <SceneBarRow
                    key={pair.column}
                    label={pair.column}
                    value={pair.r}
                    max={1}
                    signed
                    formattedValue={`${pair.r > 0 ? "+" : ""}${pair.r.toFixed(2)}`}
                  />
                ))}
                <p className="pt-1 text-[11px] text-muted-foreground">
                  Linear correlation on eligible preview rows only. Correlation does not establish causation.
                </p>
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-border/80 bg-muted/20 px-3 py-4 text-muted-foreground text-xs">
                {declaredOutcome
                  ? "No numeric predictor correlations available for this outcome in the current preview."
                  : "Declare a numeric outcome column in Step 3 to view top outcome correlations."}
              </p>
            )}
          </div>

          {/* Right: Saved EDA observations (max 3 valid items from studio-summary, never inferred from gated cells) */}
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-heading font-semibold text-foreground text-sm">Saved observations</h3>
              {observations.length > 0 && (
                <Badge variant="outline" className="h-5 px-1.5 font-mono text-[10px]">
                  {observations.length} saved
                </Badge>
              )}
            </div>
            {observations.length > 0 ? (
              <ul className="flex flex-col gap-2.5">
                {observations.slice(0, 3).map((obs, idx) => (
                  <li
                    key={`${obs.title ?? obs.text.slice(0, 24)}-${idx}`}
                    className="flex flex-col gap-1.5 rounded-lg border border-border/75 bg-muted/20 p-3 text-xs"
                  >
                    {obs.title && <span className="font-semibold text-foreground">{obs.title}</span>}
                    <p className="text-foreground/90 leading-relaxed">{obs.text}</p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5 font-mono text-[10.5px] text-muted-foreground">
                      {obs.columns.slice(0, 4).map((col) => (
                        <span key={col} className="rounded border border-border/70 bg-background px-1.5 py-px">
                          {col}
                        </span>
                      ))}
                      {typeof obs.n === "number" && <span className="tabular-nums">n = {formatMaybeInt(obs.n)}</span>}
                      {obs.part && <span className="capitalize">· {obs.part}</span>}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-lg border border-dashed border-border/80 bg-muted/20 px-3 py-4 text-muted-foreground text-xs leading-relaxed">
                No saved EDA observations yet. Run EDA to record exploratory findings on the exploration split without
                exposing sealed rows.
              </p>
            )}
          </div>
        </div>
      </SceneSectionBox>

      {/* 3. Expandable Saved EDA Charts */}
      {savedCharts.length > 0 && (
        <Collapsible
          open={chartsOpen}
          onOpenChange={setChartsOpen}
          className="overflow-hidden rounded-xl border border-border/80 bg-card"
        >
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-muted/25"
            >
              <span className="inline-flex items-center gap-2 font-heading font-semibold text-foreground text-xs">
                <BarChart3 className="size-3.5 text-muted-foreground" aria-hidden />
                Saved EDA charts ({savedCharts.length})
              </span>
              <ChevronDown
                className={cn("size-4 text-muted-foreground transition-transform", chartsOpen && "rotate-180")}
                aria-hidden
              />
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent className="border-border/70 border-t p-4">
            <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2">
              {savedCharts.map((item, idx) => (
                <div
                  key={`${item.title ?? "chart"}-${idx}`}
                  className="flex flex-col gap-2 rounded-lg border border-border/75 bg-background p-3"
                >
                  {item.title && <h4 className="font-medium text-foreground text-xs">{item.title}</h4>}
                  <EdaChartRenderer spec={item.spec ?? null} />
                </div>
              ))}
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}

      {/* 4. Expandable Features & Patterns Panel */}
      <Collapsible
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
