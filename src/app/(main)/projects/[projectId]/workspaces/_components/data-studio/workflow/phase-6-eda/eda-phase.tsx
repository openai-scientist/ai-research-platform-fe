"use client";

import { useEffect, useMemo, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Layers,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useDswJob } from "@/hooks/use-dsw-job";
import { invalidateDswWorkspace } from "@/hooks/use-dsw-workflow";
import {
  dswEdaFeaturesPatternsOutcome,
  type EdaItem,
  type EdaLayerStatus,
  type EdaStoryResult,
  type OutcomeViewResponse,
} from "@/lib/api/services/dsw";

import type { StudioInlineError } from "../../data-studio-errors";
import { StudioErrorAlert } from "../../studio-error-alert";
import type { WorkflowPhaseProps } from "../types";
import { EdaChartRenderer } from "./eda-chart-renderer";
import {
  describeEdaError,
  getLayerMeta,
  readCachedEdaStory,
  readCachedOutcomeView,
  sortLayerStatuses,
  splitMoreItems,
  writeCachedEdaStory,
} from "./eda-spec-parser";
import { FeaturesPatternsPanel } from "./features-patterns-panel";
import { OutcomeGateCard } from "./outcome-gate-card";

const numFmt = new Intl.NumberFormat("en-US");

function layerStateBadgeClass(state: EdaLayerStatus["state"]): string {
  switch (state) {
    case "shown":
      return "border-emerald-600/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300";
    case "gated":
      return "border-amber-600/35 bg-amber-500/15 text-amber-900 dark:text-amber-200";
    case "held_back":
      return "border-destructive/35 bg-destructive/10 text-destructive";
    default:
      return "text-muted-foreground";
  }
}

function EdaFindingCard({ item }: { item: EdaItem }) {
  const [detailOpen, setDetailOpen] = useState(false);
  const meta = getLayerMeta(item.layer);

  return (
    <Card className="overflow-hidden">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="outline" className="font-mono text-[10px]">
                {meta.shortLabel}
              </Badge>
              <Badge variant="secondary" className="font-mono text-[10px]">
                {item.kind}
              </Badge>
              {item.gated && (
                <Badge
                  variant="outline"
                  className="border-amber-600/35 bg-amber-500/15 text-[10px] text-amber-900 dark:text-amber-200"
                >
                  <Lock className="mr-1 size-3" aria-hidden="true" />
                  Behind outcome gate
                </Badge>
              )}
              {item.held_back.length > 0 && (
                <Badge
                  variant="outline"
                  className="border-destructive/40 bg-destructive/10 text-[10px] text-destructive"
                >
                  <ShieldAlert className="mr-1 size-3" aria-hidden="true" />
                  Held back ({item.held_back.length})
                </Badge>
              )}
            </div>
            <CardTitle className="text-sm leading-snug">{item.title}</CardTitle>
          </div>
          {item.n > 0 && (
            <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
              n = {numFmt.format(item.n)} · {item.part} rows
            </span>
          )}
        </div>
        {item.columns.length > 0 && (
          <div className="flex flex-wrap gap-1 pt-1">
            {item.columns.slice(0, 8).map((col) => (
              <Badge key={col} variant="outline" className="font-mono text-[10px]">
                {col}
              </Badge>
            ))}
            {item.columns.length > 8 && (
              <Badge variant="outline" className="text-[10px] text-muted-foreground">
                +{item.columns.length - 8} more
              </Badge>
            )}
          </div>
        )}
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        {/* Level 1: See */}
        <p className="text-foreground text-xs leading-relaxed">{item.explanation.see}</p>

        {/* Chart spec */}
        {item.spec && <EdaChartRenderer spec={item.spec} />}

        {item.held_back.length > 0 && (
          <div className="flex flex-col gap-1 rounded-lg border border-destructive/35 bg-destructive/5 p-3 text-xs">
            <span className="flex items-center gap-1.5 font-medium text-destructive">
              <AlertTriangle className="size-3.5" aria-hidden="true" />
              Chart withheld by honesty rules
            </span>
            <ul className="list-disc pl-4 text-foreground/90">
              {item.held_back.map((rule) => (
                <li key={rule} className="font-mono text-[11px]">
                  {rule}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Level 2: Why */}
        <p className="text-muted-foreground text-xs leading-relaxed">{item.explanation.why}</p>

        {/* Level 3: Technical detail & finding provenance */}
        <Collapsible open={detailOpen} onOpenChange={setDetailOpen}>
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" size="xs" className="px-0 text-muted-foreground">
              {detailOpen ? <ChevronUp data-icon="inline-start" /> : <ChevronDown data-icon="inline-start" />}
              {detailOpen ? "Hide technical detail" : "Technical detail & provenance"}
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="mt-1.5 flex flex-col gap-1.5 rounded-md border bg-muted/30 p-2.5 text-[11px]">
              <p className="text-foreground/90 leading-relaxed">{item.explanation.detail}</p>
              {item.based_on.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 text-muted-foreground">
                  <span>Based on findings:</span>
                  {item.based_on.map((fid) => (
                    <code
                      key={fid}
                      className="rounded bg-background px-1.5 py-0.5 font-mono text-[10px] text-foreground"
                    >
                      {fid}
                    </code>
                  ))}
                </div>
              )}
            </div>
          </CollapsibleContent>
        </Collapsible>
      </CardContent>
    </Card>
  );
}

export function EdaPhase({
  project,
  workspace,
  canWrite,
  progress,
  phaseItem,
  datasetInfo,
  schema,
  onSelectPhase,
  onOpenAddData,
  onOpenSeal,
}: WorkflowPhaseProps) {
  const projectId = project.id;
  const queryClient = useQueryClient();

  const checked = Boolean(progress.clean_version);
  const intakeItem = progress.phases.find((p) => p.key === "intake");
  const understandItem = progress.phases.find((p) => p.key === "understand");
  const sealed =
    intakeItem?.sealed === true || (intakeItem?.exit?.some((e) => e.key === "seal_decided" && e.met) ?? false);
  const exploratoryOnly = progress.constraints.some((c) => c.kind === "exploratory_only");
  const declaredOutcome =
    typeof understandItem?.outcome === "string" && understandItem.outcome ? understandItem.outcome : null;

  const recordedPredictionsCount = typeof phaseItem?.predictions === "number" ? phaseItem.predictions : 0;
  const recordedLooksCount = typeof phaseItem?.outcome_looks === "number" ? phaseItem.outcome_looks : 0;

  const edaJob = useDswJob<EdaStoryResult>(projectId, workspace.id, { label: "EDA" });
  const [story, setStory] = useState<EdaStoryResult | null>(() =>
    readCachedEdaStory(workspace.id, progress.clean_version),
  );
  const [outcomeView, setOutcomeView] = useState<OutcomeViewResponse | null>(() =>
    readCachedOutcomeView(workspace.id, progress.clean_version),
  );
  const [edaError, setEdaError] = useState<StudioInlineError | null>(null);
  const [selectedLayer, setSelectedLayer] = useState<string>("all");
  const [moreOpen, setMoreOpen] = useState(false);

  // Refresh cached story / outcome view if workspace or clean version switches
  useEffect(() => {
    setStory(readCachedEdaStory(workspace.id, progress.clean_version));
    setOutcomeView(readCachedOutcomeView(workspace.id, progress.clean_version));
  }, [workspace.id, progress.clean_version]);

  const candidateColumns = useMemo(() => {
    const names = (schema?.columns ?? []).map((c) => c.name);
    return names.filter((c) => c !== declaredOutcome);
  }, [schema?.columns, declaredOutcome]);

  const sortedLayers = useMemo(() => sortLayerStatuses(story?.layers ?? []), [story?.layers]);

  const nonOutcomeItems = useMemo(() => {
    if (!story) return [];
    const visible = story.items.filter((item) => !item.gated);
    if (selectedLayer === "all") return visible;
    return visible.filter((item) => item.layer === selectedLayer);
  }, [story, selectedLayer]);

  const { extraCharts, heldBack } = useMemo(() => splitMoreItems(story?.more ?? []), [story?.more]);

  const handleRunEda = async () => {
    if (!canWrite || !checked || edaJob.isRunning) return;
    setEdaError(null);
    try {
      const result = await edaJob.start(() => dswEdaFeaturesPatternsOutcome.runEda(projectId, workspace.id));
      setStory(result);
      writeCachedEdaStory(workspace.id, progress.clean_version, result);
      await invalidateDswWorkspace(queryClient, projectId, workspace.id);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setEdaError(describeEdaError(error, { area: "eda", projectId, datasetId: datasetInfo?.datasetId }));
    }
  };

  const handleEdaErrorAction = (action: { kind: string }) => {
    if (action.kind === "choose_data") onOpenAddData("library");
    else if (action.kind === "open_seal") onOpenSeal();
    else if (action.kind === "retry") void handleRunEda();
  };

  return (
    <div className="flex flex-col gap-4">
      {/* 1. Deterministic 7-Layer EDA Engine (POST /eda) */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-1">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Layers className="size-4 text-muted-foreground" aria-hidden="true" />
              Deterministic EDA picture story (L0–L3 & L5)
            </CardTitle>
            <CardDescription>
              Runs the deterministic column-role EDA engine over all non-outcome columns and emits honest Vega-Lite 5
              summary charts with three-level explanations. Never exposes raw source rows.
            </CardDescription>
          </div>

          {canWrite ? (
            <Button
              type="button"
              size="sm"
              variant={story ? "outline" : "default"}
              disabled={!checked || edaJob.isRunning}
              onClick={() => void handleRunEda()}
            >
              {edaJob.isRunning ? (
                <Spinner data-icon="inline-start" />
              ) : story ? (
                <RefreshCw data-icon="inline-start" />
              ) : (
                <Play data-icon="inline-start" />
              )}
              {edaJob.isRunning ? "Running EDA…" : story ? "Re-run EDA story" : "Run EDA engine"}
            </Button>
          ) : (
            <Badge variant="outline" className="text-muted-foreground text-xs">
              Read-only · writers run EDA
            </Badge>
          )}
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {edaJob.isRunning && (
            <div className="flex flex-col gap-3" role="status" aria-label="Running deterministic EDA">
              <div className="flex items-center gap-2 rounded-lg border bg-sky-500/10 px-3 py-2 text-xs">
                <Spinner />
                <span className="text-sky-900 dark:text-sky-200">
                  Deterministic EDA job {edaJob.state.job?.id ? `(${edaJob.state.job.id.slice(0, 8)}…)` : ""} is{" "}
                  {edaJob.state.phase === "submitting" ? "starting" : "running"} across L0–L5…
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <Skeleton className="h-56 w-full rounded-xl" />
                <Skeleton className="h-56 w-full rounded-xl" />
              </div>
            </div>
          )}

          {edaError && <StudioErrorAlert error={edaError} onAction={handleEdaErrorAction} />}

          {!edaJob.isRunning && !checked && (
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>No dataset checked yet</EmptyTitle>
                <EmptyDescription>
                  Load and check a dataset version in Phase 1 before running the EDA engine.
                </EmptyDescription>
              </EmptyHeader>
              <Button type="button" size="sm" variant="outline" onClick={() => onSelectPhase(1)}>
                Go to Phase 1 (Intake)
              </Button>
            </Empty>
          )}

          {!edaJob.isRunning && checked && !story && (
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>EDA story not generated yet</EmptyTitle>
                <EmptyDescription>
                  Run the deterministic engine to build L0 structure, L1 column distributions, data quality, L2
                  non-outcome pairs, L3 PCA & clustering, and L5 time/group drift charts.
                </EmptyDescription>
              </EmptyHeader>
              {canWrite && (
                <Button type="button" size="sm" onClick={() => void handleRunEda()}>
                  <BarChart3 data-icon="inline-start" />
                  Run EDA engine
                </Button>
              )}
            </Empty>
          )}

          {!edaJob.isRunning && story && (
            <>
              {/* Layer coverage overview & filter bar */}
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant={selectedLayer === "all" ? "default" : "outline"}
                    onClick={() => setSelectedLayer("all")}
                  >
                    All layers ({story.items.filter((i) => !i.gated).length})
                  </Button>
                  {sortedLayers
                    .filter((l) => l.layer !== "outcome")
                    .map((layerStatus) => {
                      const meta = getLayerMeta(layerStatus.layer);
                      const active = selectedLayer === layerStatus.layer;
                      return (
                        <Button
                          key={layerStatus.layer}
                          type="button"
                          size="xs"
                          variant={active ? "default" : "outline"}
                          disabled={layerStatus.state === "not_applicable"}
                          onClick={() => setSelectedLayer(layerStatus.layer)}
                          title={`${meta.description} — ${layerStatus.reason}`}
                        >
                          <span>{meta.shortLabel}</span>
                          <span className="ml-1 font-mono text-[10px] opacity-80">
                            {layerStatus.state === "shown" ? layerStatus.reason : layerStatus.state}
                          </span>
                        </Button>
                      );
                    })}
                </div>

                {/* Compact layer status ledger */}
                <div className="grid grid-cols-1 gap-1.5 rounded-lg border bg-muted/20 p-2.5 text-[11px] sm:grid-cols-2 lg:grid-cols-3">
                  {sortedLayers.map((layerStatus) => {
                    const meta = getLayerMeta(layerStatus.layer);
                    return (
                      <div key={layerStatus.layer} className="flex min-w-0 items-center justify-between gap-2">
                        <span className="truncate font-medium text-foreground">{meta.shortLabel}</span>
                        <Badge
                          variant="outline"
                          className={`shrink-0 text-[10px] ${layerStateBadgeClass(layerStatus.state)}`}
                          title={layerStatus.reason}
                        >
                          {layerStatus.state === "shown"
                            ? layerStatus.reason
                            : `${layerStatus.state}: ${layerStatus.reason}`}
                        </Badge>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Finding / Chart cards */}
              {nonOutcomeItems.length === 0 ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyTitle>No charts in this layer</EmptyTitle>
                    <EmptyDescription>
                      Select another layer or view all layers to inspect the EDA findings.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
                  {nonOutcomeItems.map((item) => (
                    <EdaFindingCard key={`${item.layer}:${item.kind}:${item.title}`} item={item} />
                  ))}
                </div>
              )}

              {/* Additional column charts & held-back items (story.more) */}
              {(extraCharts.length > 0 || heldBack.length > 0) && (
                <Collapsible open={moreOpen} onOpenChange={setMoreOpen}>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/25 px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-medium text-foreground">Additional columns & honesty checks</span>
                      {extraCharts.length > 0 && (
                        <Badge variant="secondary" className="font-mono text-[10px]">
                          +{extraCharts.length} more column chart{extraCharts.length === 1 ? "" : "s"}
                        </Badge>
                      )}
                      {heldBack.length > 0 && (
                        <Badge
                          variant="outline"
                          className="border-destructive/35 bg-destructive/10 text-[10px] text-destructive"
                        >
                          {heldBack.length} held back
                        </Badge>
                      )}
                    </div>
                    <CollapsibleTrigger asChild>
                      <Button type="button" size="xs" variant="outline">
                        {moreOpen ? "Hide extra charts" : "Show all"}
                      </Button>
                    </CollapsibleTrigger>
                  </div>
                  <CollapsibleContent>
                    <div className="mt-3 grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
                      {[...heldBack, ...extraCharts].map((item) => (
                        <EdaFindingCard key={`more:${item.layer}:${item.kind}:${item.title}`} item={item} />
                      ))}
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* 2. L4 Outcome Gate (POST /eda/outcome) */}
      <OutcomeGateCard
        projectId={projectId}
        workspaceId={workspace.id}
        datasetId={datasetInfo?.datasetId}
        cleanVersion={progress.clean_version}
        canWrite={canWrite}
        checked={checked}
        sealed={sealed}
        exploratoryOnly={exploratoryOnly}
        declaredOutcome={declaredOutcome}
        candidateColumns={candidateColumns}
        recordedPredictionsCount={recordedPredictionsCount}
        recordedLooksCount={recordedLooksCount}
        outcomeView={outcomeView}
        onOutcomeView={setOutcomeView}
        onOpenSeal={onOpenSeal}
        onOpenAddData={() => onOpenAddData("library")}
        onSelectPhase={onSelectPhase}
      />

      {/* 3. Engineered Features & Discovered Patterns (GET /features, GET /patterns) */}
      <FeaturesPatternsPanel
        projectId={projectId}
        workspaceId={workspace.id}
        datasetId={datasetInfo?.datasetId}
        checked={checked}
      />
    </div>
  );
}
