"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "cn";
import {
  BarChart3,
  BookOpen,
  Check,
  Eye,
  FileSpreadsheet,
  GitCompareArrows,
  Layers,
  Lock,
  Play,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";

import { SegmentedControl } from "@/components/affectui/segmented-control-clean";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { scrollGridToColumn } from "../../../../_components/dataset-sheet-utils";
import { AnimatedNumber } from "../../../../_components/run-studio/animated-number";
import { LiveAgentStrip, SoftPill } from "../../../../_components/run-studio/scenes/stage-live-ui";
import { dswTone } from "../studio-tone";
import type { LiveThinkingStep, TimelineItem } from "../timeline-reducer";
import { versionLabel } from "../workflow/phase-5-treat/treat-model";
import { ColumnReview } from "./column-review";
import { PhaseSceneView } from "./phase-scene-view";
import { SheetInspectorDialog } from "./sheet-inspectors";
import type { ColumnSparkline, OutcomeRelationHeaderInfo } from "./sheet-model";
import type { DataSheetWorkspaceController } from "./use-data-sheet-workspace";

const numFmt = new Intl.NumberFormat("en-US");

const PHASE_META: Record<
  string,
  { num: string; label: string; purpose: string; reads: string; writes: string[]; orb: string }
> = {
  choose: {
    num: "01/09",
    label: "Choose",
    purpose: "Pick the project dataset version this workspace will analyze.",
    reads: "Project library",
    writes: ["Active dataset"],
    orb: "sources",
  },
  intake: {
    num: "02/09",
    label: "Intake & seal",
    purpose: "Run baseline quality checks and seal a holdout split before inspecting patterns.",
    reads: "Raw file",
    writes: ["Intake checks", "Sealed holdout"],
    orb: "split",
  },
  understand: {
    num: "03/09",
    label: "Understand",
    purpose:
      "Confirm what each column means, its unit, and which column is the outcome. Click any column header to edit.",
    reads: "Sealed dataset",
    writes: ["Column dictionary", "Outcome role"],
    orb: "roles",
  },
  survey: {
    num: "04/09",
    label: "Survey",
    purpose: "Inspect value distributions, missingness, and automated quality findings across every column.",
    reads: "Column dictionary",
    writes: ["Distributions", "Quality findings"],
    orb: "profile",
  },
  diagnose: {
    num: "05/09",
    label: "Diagnose",
    purpose: "Separate real domain signals from data errors that need cleaning.",
    reads: "Quality findings",
    writes: ["Classifications", "Coverage"],
    orb: "screening",
  },
  treat: {
    num: "06/09",
    label: "Treat",
    purpose: "Review proposed cleaning steps and preview cell diffs before creating a clean version.",
    reads: "Classifications",
    writes: ["Cleaning recipe", "Clean version"],
    orb: "repairs",
  },
  explore: {
    num: "07/09",
    label: "Explore",
    purpose: "Examine correlations, distributions, and predictors against the outcome.",
    reads: "Clean version",
    writes: ["EDA charts", "Correlations"],
    orb: "searching",
  },
  verify: {
    num: "08/09",
    label: "Validate",
    purpose: "Verify every condition holds, review recorded limitations, and resolve independent critique findings.",
    reads: "Clean version",
    writes: ["Scorecard", "Critique review"],
    orb: "check",
  },
  handoff: {
    num: "09/09",
    label: "Handoff",
    purpose: "Confirm leakage timing constraints and publish the validated dataset for downstream research.",
    reads: "Validated dataset",
    writes: ["Data card", "Handoff pack"],
    orb: "card",
  },
};

function MiniSparkline({ sparkline }: { sparkline: ColumnSparkline }) {
  if (sparkline.bars.length === 0) return null;
  return (
    <span aria-hidden="true" className="mt-1 inline-flex h-3.5 items-end gap-0.5">
      {sparkline.bars.map((h, i) => (
        <span
          key={i}
          className="w-1.5 rounded-t-[1px] bg-sky-500/65 dark:bg-sky-400/65"
          style={{ height: `${Math.round(h * 100)}%` }}
        />
      ))}
    </span>
  );
}

function OutcomeRelationBar({ relation, lookLabel }: { relation: OutcomeRelationHeaderInfo; lookLabel: string }) {
  const barColor = relation.aboveNoise
    ? relation.predicted
      ? "bg-emerald-500"
      : "bg-amber-500"
    : "bg-muted-foreground/40";
  return (
    <div
      className="mt-1 flex flex-col gap-0.5"
      title={`${lookLabel}${relation.pValueLabel ? ` · ${relation.pValueLabel}` : ""}`}
    >
      <div className="relative h-2 w-24 overflow-hidden rounded-full bg-muted">
        <span
          className={cn("block h-full rounded-full transition-all", barColor)}
          style={{ width: `${Math.round(relation.strength * 100)}%` }}
        />
        {/* Permutation noise bar marker at 35% */}
        <span aria-hidden="true" className="absolute inset-y-0 left-[35%] w-px bg-foreground/60" />
      </div>
      <span
        className={cn(
          "truncate font-mono text-[9.5px]",
          relation.aboveNoise
            ? relation.predicted
              ? "text-emerald-700 dark:text-emerald-300"
              : "text-amber-700 dark:text-amber-300"
            : "text-muted-foreground",
        )}
      >
        {relation.aboveNoise ? (relation.predicted ? "beat bar ✓" : "unexpected ↑") : "below noise"}
        {relation.pValueLabel ? ` · ${relation.pValueLabel}` : ""}
      </span>
    </div>
  );
}

/**
 * Shared Data Sheet Canvas powering Phases 02–09 (Intake through Handoff) + Checking.
 * Renders the compact scene line and masked preview data sheet with live column focus
 * and hover-preview marks driven by the Decision Card docked in the right chat rail.
 */
export function DataSheetCanvas({
  onReviewDecision,
  controller,
  source,
  activeLiveStep = null,
}: {
  onReviewDecision: () => void;
  source?: TimelineItem;
  activeLiveStep?: LiveThinkingStep | null;
  controller: DataSheetWorkspaceController;
}) {
  const gridRef = useRef<HTMLDivElement>(null);
  const [showRows, setShowRows] = useState(
    controller.activePhase === "understand" || controller.activePhase === "treat",
  );
  const [sweepIdx, setSweepIdx] = useState<number | null>(null);

  const {
    projectId,
    workspaceId,
    canWrite,
    checked,
    sealed,
    exploratoryOnly,
    activePhase,
    isChecking,
    agentWorking,
    progress,
    handoff,
    handoffLoading,
    datasetInfo,
    schema,
    mode,
    title,
    stats,
    activeDatasetName,
    columns,
    previewRows,
    previewLoading,
    previewMaskingApplied,
    totalRows,
    recordedLooksCount,
    outcomeUnlocked,
    outcomeView,
    edaStory,
    edaRunning,
    verifyRunning,
    verifyVersionMode,
    setVerifyVersionMode,
    verifyView,
    verifyEarlier,
    verifyResult,
    versionsList,
    headVersion,
    sortedSteps,
    activeTreatStep,
    setSelectedStepId,
    allFindings,
    activeProblemFindings,
    unclassifiedFindings,
    constraints,
    forbiddenColumns,
    dictionary,
    context,
    coverage,
    sheetData,
    focusedColumn,
    scanningColumnIndex,
    isScanningAnim,
    reducedMotion,
    replayScan,
    hoverPreview,
    dockedDecision,
    inspector,
    setInspector,
    actionError,
    setActionError,
    actionNotice,
    setActionNotice,
    handleHeaderClick,
    handleRunEda,
    handleRunVerify,
    onSelectPhase,
    onOpenAddData,
    onOpenSeal,
  } = controller;

  const reference =
    source?.kind === "tool_card"
      ? source.subtitle
      : source?.kind === "ask_question"
        ? source.question
        : source && "text" in source
          ? source.text
          : "";
  const words = new Set(reference.split(/[^\p{L}\p{N}_]+/u));
  const [inspectedColumn, setInspectedColumn] = useState<string | null>(null);
  const target = inspectedColumn ?? columns.find((name) => words.has(name)) ?? focusedColumn;
  const decisionText = [dockedDecision?.question, dockedDecision?.context].join(" ");
  const affected = dockedDecision
    ? columns.filter((name) => name === focusedColumn || (name.length > 2 && decisionText.includes(name)))
    : [];
  const inspectColumn = (name: string) => {
    setInspectedColumn(name);
    setShowRows(true);
    requestAnimationFrame(() => scrollGridToColumn(gridRef.current, name));
  };

  useEffect(() => {
    if (!actionError) return;
    const action = actionError.actions.find((entry) => entry.kind === "choose_data" || entry.kind === "open_seal");
    toast.error(actionError.message || actionError.title, {
      action: action && {
        label: action.label,
        onClick: () => (action.kind === "choose_data" ? onOpenAddData("library") : onOpenSeal()),
      },
    });
    setActionError(null);
  }, [actionError, setActionError, onOpenAddData, onOpenSeal]);
  // Smoothly scroll focused or scanning column into view
  useEffect(() => {
    if (target) {
      scrollGridToColumn(gridRef.current, target);
    }
  }, [target]);

  useEffect(() => {
    if (scanningColumnIndex !== null && columns[scanningColumnIndex]) {
      scrollGridToColumn(gridRef.current, columns[scanningColumnIndex]);
    }
  }, [columns, scanningColumnIndex]);

  // Seal counts bar (backend never exposes per-row seal mask, so show honest counts + split bar)
  const sealPreview = hoverPreview?.kind === "seal" ? hoverPreview : null;
  const sealedConstraint = constraints.find((c) => c.kind === "sealed_part");
  const showSealStrip = Boolean(sealPreview ?? (activePhase === "intake" && sealed));

  const hasDecision = dockedDecision !== null;
  const liveWorking = isChecking || isScanningAnim || agentWorking || verifyRunning || edaRunning;
  const hasPhaseScene = activePhase !== "intake" && activePhase !== "choose" && checked && !isChecking;
  const reviewing = activePhase === "understand" && !showRows && checked && !isChecking;
  const showingScene = hasPhaseScene && !showRows;
  const liveStepCol = activeLiveStep
    ? (columns.find(
        (name) => activeLiveStep.label.includes(name) || (activeLiveStep.detail?.includes(name) ?? false),
      ) ?? null)
    : null;

  const sweepDoneRef = useRef<string | null>(null);
  // Single-pass column highlight sweep while the agent works on the CSV table (runs ONCE per phase, never loops)
  const sweepKey = `${workspaceId}:${activePhase}`;
  const shouldSweep =
    liveWorking &&
    !showingScene &&
    !reducedMotion &&
    !isScanningAnim &&
    !liveStepCol &&
    columns.length > 0 &&
    sweepDoneRef.current !== sweepKey;
  useEffect(() => {
    if (!shouldSweep) {
      setSweepIdx(null);
      return;
    }
    let idx = 0;
    setSweepIdx(0);
    const timer = window.setInterval(() => {
      idx += 1;
      if (idx >= columns.length) {
        sweepDoneRef.current = sweepKey;
        setSweepIdx(null);
        window.clearInterval(timer);
        return;
      }
      setSweepIdx(idx);
    }, 650);
    return () => window.clearInterval(timer);
  }, [shouldSweep, columns.length, sweepKey]);

  const activeScanCol =
    !showingScene && !reducedMotion
      ? isScanningAnim && scanningColumnIndex !== null
        ? (columns[scanningColumnIndex] ?? null)
        : liveWorking
          ? (liveStepCol ?? (sweepIdx !== null ? (columns[sweepIdx] ?? null) : null))
          : null
      : null;
  // Smoothly keep the actively scanned column in horizontal view
  useEffect(() => {
    if (activeScanCol && !showingScene) {
      scrollGridToColumn(gridRef.current, activeScanCol);
    }
  }, [activeScanCol, showingScene]);

  const phaseMeta = PHASE_META[activePhase] ?? PHASE_META.understand;
  const phaseState = hasDecision
    ? { tone: "warn" as const, label: "Needs you", pulse: true }
    : liveWorking
      ? { tone: "live" as const, label: "In progress", pulse: true }
      : activePhase === "verify" && (verifyView?.clean ?? verifyEarlier?.clean)
        ? { tone: "ok" as const, label: "Verified", pulse: false }
        : { tone: "ok" as const, label: "Ready", pulse: false };

  useEffect(() => {
    setInspectedColumn(null);
    setShowRows(activePhase === "understand" || activePhase === "treat");
  }, [activePhase]);

  return (
    <div className="@container relative flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-background">
        {/* ===== Scientific Editorial Header ===== */}
        <header className="shrink-0 border-b px-5 pt-5 pb-4 sm:px-8">
          <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-6 gap-y-3 @3xl:grid-cols-[minmax(0,1fr)_auto]">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                <span>{phaseMeta.num}</span>
                <span aria-hidden="true">·</span>
                <span>{phaseMeta.label}</span>
                <span aria-hidden="true">·</span>
                <span className="max-w-56 truncate text-foreground/80">{activeDatasetName}</span>
              </div>
              <h1 className="mt-1 font-serif font-medium text-xl text-foreground tracking-tight sm:text-[22px]">
                {title}
              </h1>
              <p className="mt-1 max-w-[68ch] text-muted-foreground text-xs leading-relaxed sm:text-[13px]">
                {phaseMeta.purpose}
              </p>
            </div>

            {/* Right column: quiet controls + restrained tabular stats */}
            <div className="flex min-w-0 flex-col gap-3 @3xl:items-end">
              <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                {activePhase === "understand" && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => setInspector({ kind: "documents_context" })}
                    className="h-6.5 whitespace-nowrap px-2 text-muted-foreground text-xs hover:text-foreground"
                  >
                    <BookOpen data-icon="inline-start" className="size-3" />
                    Codebook
                  </Button>
                )}
                {activePhase === "explore" && showingScene && canWrite && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={edaRunning}
                    onClick={() => void handleRunEda()}
                    className="h-6.5 whitespace-nowrap px-2 text-muted-foreground text-xs hover:text-foreground"
                  >
                    {edaRunning ? (
                      <Spinner data-icon="inline-start" className="size-3" />
                    ) : (
                      <BarChart3 data-icon="inline-start" className="size-3" />
                    )}
                    {edaRunning ? "Running EDA…" : edaStory ? "Re-run EDA" : "Run EDA"}
                  </Button>
                )}
                {hasPhaseScene && (
                  <SegmentedControl<"scene" | "table">
                    aria-label="Center workspace view"
                    size="sm"
                    value={showRows ? "table" : "scene"}
                    onChange={(next) => setShowRows(next === "table")}
                    options={
                      activePhase === "understand"
                        ? [
                            { value: "table", label: "Data table" },
                            { value: "scene", label: "Dictionary" },
                          ]
                        : activePhase === "treat"
                          ? [
                              { value: "table", label: "Data table" },
                              { value: "scene", label: "Recipe" },
                            ]
                          : activePhase === "handoff"
                            ? [
                                { value: "scene", label: "Datasheet" },
                                { value: "table", label: "Data table" },
                              ]
                            : [
                                { value: "scene", label: "Phase view" },
                                { value: "table", label: "Data table" },
                              ]
                    }
                  />
                )}
                {hasDecision ? (
                  <Button variant="outline" size="xs" onClick={onReviewDecision}>
                    Review decision
                  </Button>
                ) : (
                  <SoftPill tone={phaseState.tone} pulse={phaseState.pulse}>
                    {phaseState.label}
                  </SoftPill>
                )}
              </div>

              {stats.length > 0 &&
                !(showingScene && activePhase === "handoff") &&
                (showingScene || (activePhase !== "intake" && activePhase !== "understand")) && (
                  <dl className="flex flex-wrap items-baseline gap-x-5 gap-y-1 sm:justify-end">
                    {stats.map((s) => {
                      const numeric = /^\d[\d,]*$/.test(s.value.trim()) ? Number(s.value.replaceAll(",", "")) : null;
                      return (
                        <div key={s.label} className="flex flex-col sm:items-end">
                          <dd className="font-mono font-semibold text-base text-foreground tabular-nums leading-tight">
                            {numeric !== null ? <AnimatedNumber value={numeric} duration={550} /> : s.value}
                          </dd>
                          <dt className="text-[11px] text-muted-foreground">{s.label}</dt>
                        </div>
                      );
                    })}
                  </dl>
                )}
            </div>
          </div>

          <AnimatePresence initial={false}>
            {liveWorking && (
              <motion.div
                key="live-activity-bar"
                initial={reducedMotion ? false : { opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className="mt-3 overflow-hidden"
              >
                <LiveAgentStrip
                  actorLabel="Data agent"
                  action={
                    activeLiveStep?.label ??
                    (isChecking
                      ? "Running dataset checks"
                      : edaRunning
                        ? "Computing exploratory analysis"
                        : verifyRunning
                          ? "Verifying clean dataset version"
                          : "Working on this phase")
                  }
                  detail={activeLiveStep?.detail ?? undefined}
                  working
                  orbStep={phaseMeta.orb}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </header>

        {affected.length > 0 && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-5 py-2 text-xs">
            <span className="text-muted-foreground">Inspect related columns</span>
            {affected.map((name) => (
              <Button
                key={name}
                size="xs"
                variant={target === name && showRows ? "secondary" : "outline"}
                className="max-w-full"
                onClick={() => inspectColumn(name)}
              >
                <span className="truncate">{name}</span>
              </Button>
            ))}
          </div>
        )}
        {actionNotice && (
          <div className="mx-4 mb-2 shrink-0 sm:mx-6">
            {actionNotice && !actionError && (
              <div
                role="status"
                className="flex items-center justify-between gap-2 rounded-lg bg-emerald-500/10 px-3 py-1.5 text-emerald-800 text-xs ring-1 ring-emerald-500/25 dark:text-emerald-200"
              >
                <span className="flex items-center gap-1.5">
                  <Check className="size-3.5 shrink-0" aria-hidden="true" />
                  {actionNotice}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  aria-label="Dismiss notice"
                  onClick={() => setActionNotice(null)}
                  className="h-auto justify-start whitespace-normal cursor-pointer rounded p-0.5 hover:bg-emerald-500/15"
                >
                  <X className="size-3" />
                </Button>
              </div>
            )}
          </div>
        )}

        {/* Compact single-line Intake & Provenance bar */}
        {(activePhase === "intake" || activePhase === "understand") && !showingScene && checked && (
          <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-1.5 border-b bg-muted/20 px-5 py-2 text-[11.5px] sm:px-8">
            {[
              { label: `${numFmt.format(totalRows)} rows read`, done: totalRows > 0 },
              { label: `${columns.length} columns profiled`, done: columns.length > 0 },
              {
                label: sealed ? (exploratoryOnly ? "Explore only" : "Holdout sealed") : "Not sealed",
                done: sealed,
              },
              {
                label: `${activeProblemFindings.length} ${activeProblemFindings.length === 1 ? "finding" : "findings"} screened`,
                done: checked,
              },
              {
                label: `${dictionary?.columns.length ?? 0}/${columns.length} described`,
                done: (dictionary?.columns.length ?? 0) > 0,
              },
            ].map((item) => (
              <span
                key={item.label}
                className="inline-flex items-center gap-1.5 font-mono text-muted-foreground tabular-nums"
              >
                {item.done ? (
                  <Check className="size-3 text-teal-700 dark:text-teal-400" aria-hidden="true" />
                ) : (
                  <span className="size-1.5 rounded-full bg-muted-foreground/40" aria-hidden="true" />
                )}
                <span className={item.done ? "text-foreground/85" : undefined}>{item.label}</span>
              </span>
            ))}
          </div>
        )}

        {/* ===== MAIN CONTENT (clean paper surface, hairline rules instead of nested cards) ===== */}
        <motion.div
          key={`${activePhase}-${showingScene ? "scene" : "grid"}`}
          initial={reducedMotion ? false : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className={cn(
            showingScene
              ? "relative flex flex-col"
              : "relative flex min-h-0 flex-1 flex-col overflow-hidden bg-background",
          )}
        >
          {/* Slim toolbar (only shown when viewing raw Data table or Intake/Choose) */}
          {!showingScene && (
            <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-3.5 py-2 text-xs text-muted-foreground">
              <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-foreground">
                <FileSpreadsheet className="size-3.5 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                <span className="truncate">{activeDatasetName}</span>
              </span>

              <span className="truncate font-mono text-[11px] tabular-nums">
                {previewRows.length} of {numFmt.format(totalRows)} rows
                {previewMaskingApplied ? " · masked" : ""}
              </span>

              <span className="flex-1" />

              {/* Phase-specific toolbar controls */}
              {activePhase === "intake" && !reducedMotion && previewRows.length > 0 && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={isScanningAnim}
                  onClick={replayScan}
                  className="h-6.5 whitespace-nowrap px-2 text-xs"
                >
                  <Play data-icon="inline-start" className="size-3" />
                  Replay scan
                </Button>
              )}

              {(activePhase === "survey" || activePhase === "diagnose") && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => setInspector({ kind: "coverage_sorted" })}
                  className="h-6.5 whitespace-nowrap px-2.5 text-xs"
                >
                  <Layers data-icon="inline-start" className="size-3" />
                  Sorted ({activeProblemFindings.length - unclassifiedFindings.length}) &amp; coverage
                </Button>
              )}

              {activePhase === "treat" && sortedSteps.length > 1 && (
                <div className="inline-flex items-center gap-1">
                  {sortedSteps.slice(0, 4).map((step, i) => (
                    <Button
                      variant="ghost"
                      size="sm"
                      key={step.id}
                      type="button"
                      onClick={() => setSelectedStepId(step.id)}
                      className={cn(
                        "h-auto justify-start whitespace-normal h-6 cursor-pointer whitespace-nowrap rounded-md px-2 font-mono text-[11px] transition-colors",
                        activeTreatStep?.id === step.id
                          ? dswTone.selected
                          : "bg-muted text-muted-foreground hover:text-foreground",
                      )}
                    >
                      Step {i + 1}
                    </Button>
                  ))}
                </div>
              )}

              {!showingScene && activePhase === "explore" && (
                <div className="flex items-center gap-1.5">
                  {canWrite && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={edaRunning}
                      onClick={() => void handleRunEda()}
                      className="h-6.5 whitespace-nowrap px-2.5 text-xs"
                    >
                      {edaRunning ? <Spinner data-icon="inline-start" /> : <BarChart3 data-icon="inline-start" />}
                      {edaStory ? "Re-run EDA" : "Run EDA"}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => setInspector({ kind: "eda_features" })}
                    className="h-6.5 whitespace-nowrap px-2 text-xs"
                  >
                    <Sparkles data-icon="inline-start" />
                    Features &amp; patterns
                  </Button>
                </div>
              )}

              {!showingScene && activePhase === "verify" && (
                <div className="flex items-center gap-1.5">
                  <fieldset aria-label="Sheet version" className="inline-flex rounded-md border-0 bg-muted p-0.5">
                    {(["v1", "v2"] as const).map((ver) => (
                      <Button
                        variant="ghost"
                        size="sm"
                        key={ver}
                        type="button"
                        aria-pressed={verifyVersionMode === ver}
                        onClick={() => setVerifyVersionMode(ver)}
                        className={cn(
                          "h-auto justify-start whitespace-normal h-5.5 cursor-pointer whitespace-nowrap rounded px-2 font-mono text-[11px] transition-colors",
                          verifyVersionMode === ver ? dswTone.selected : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {ver === "v2" && headVersion ? versionLabel(headVersion) : ver}
                      </Button>
                    ))}
                  </fieldset>
                  {canWrite && (
                    <Button
                      type="button"
                      size="xs"
                      disabled={verifyRunning}
                      onClick={() => void handleRunVerify()}
                      className="h-6.5 whitespace-nowrap px-2.5 text-xs"
                    >
                      {verifyRunning ? <Spinner data-icon="inline-start" /> : <ShieldCheck data-icon="inline-start" />}
                      {verifyResult ? "Verify again" : "Verify"}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => setInspector({ kind: "verify_details" })}
                    className="h-6.5 whitespace-nowrap px-2 text-xs"
                  >
                    <GitCompareArrows data-icon="inline-start" />
                    Critique &amp; compare
                  </Button>
                </div>
              )}

              {!showingScene && activePhase === "handoff" && (
                <Button
                  type="button"
                  size="xs"
                  onClick={() => setInspector({ kind: "handoff_publish" })}
                  className="h-6.5 whitespace-nowrap px-2.5 text-xs"
                >
                  <Send data-icon="inline-start" />
                  Publish &amp; export
                </Button>
              )}

              {/* Compact legend (only when viewing the raw Data table) */}
              {!showingScene && (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <span className="size-2.5 rounded-[2px] bg-rose-500/25" aria-hidden="true" />
                    missing
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="size-2.5 rounded-[2px] bg-amber-500/30" aria-hidden="true" />
                    odd value
                  </span>
                  {previewMaskingApplied && <span>[REDACTED] · masked</span>}
                  {activePhase === "treat" || (activePhase === "verify" && verifyVersionMode === "v2") ? (
                    <span className="inline-flex items-center gap-1">
                      <span className="size-2.5 rounded-[2px] bg-emerald-500/25" aria-hidden="true" />
                      changed
                    </span>
                  ) : activePhase === "handoff" ? (
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="ds-stripes-forbidden size-2.5 rounded-[2px] ring-1 ring-destructive/30"
                        aria-hidden="true"
                      />
                      forbidden
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <Lock className="size-2.5 text-muted-foreground" aria-hidden="true" />
                      locked
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Seal counts strip (honest split counts — backend does not expose per-row seal mask) */}
          {showSealStrip && (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b bg-sky-500/[0.04] px-3.5 py-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Lock className="size-3.5 text-sky-700 dark:text-sky-400" aria-hidden="true" />
                {sealPreview ? (
                  <span className="font-medium text-foreground">
                    {sealPreview.method === "none"
                      ? `Preview: Explore only · all ${sealPreview.explorationRows !== null ? numFmt.format(sealPreview.explorationRows) : numFmt.format(totalRows)} rows readable`
                      : `Preview (${sealPreview.method}): ${sealPreview.explorationRows !== null ? numFmt.format(sealPreview.explorationRows) : "—"} exploration · ${sealPreview.confirmationRows !== null ? numFmt.format(sealPreview.confirmationRows) : "—"} sealed (${Math.round(sealPreview.fraction * 100)}%)`}
                  </span>
                ) : (
                  <span className="font-medium text-foreground">
                    {exploratoryOnly
                      ? `Exploratory only · all ${numFmt.format(totalRows)} rows readable (no confirmation holdout)`
                      : sealedConstraint?.rule ||
                        "Confirmation rows sealed by the platform (counts & hash stored; per-row mask stays hidden)"}
                  </span>
                )}
              </div>
              {sealPreview && (
                <span aria-hidden="true" className="flex h-2 w-28 overflow-hidden rounded-full bg-muted">
                  <span
                    className="bg-teal-500/80 transition-all"
                    style={{ width: `${Math.round((1 - sealPreview.fraction) * 100)}%` }}
                  />
                  <span
                    className="ds-stripes bg-amber-500/45 transition-all"
                    style={{ width: `${Math.round(sealPreview.fraction * 100)}%` }}
                  />
                </span>
              )}
            </div>
          )}

          {/* Explore unlocked banner (table mode only) */}
          {!showingScene && activePhase === "explore" && outcomeUnlocked && (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-sky-500/[0.05] px-3.5 py-1.5 text-xs">
              <span className="inline-flex items-center gap-1.5 text-sky-800 dark:text-sky-300">
                <Eye className="size-3.5" aria-hidden="true" />
                <b className="font-medium">hypothesis · recorded look #{Math.max(1, recordedLooksCount)}</b>
                <span className="text-muted-foreground">· click any column header to open its EDA chart</span>
              </span>
              {outcomeView && (
                <span className="font-mono text-[11px] text-muted-foreground">
                  {outcomeView.against_prediction.beat_the_bar.length} expected &amp; beat bar ·{" "}
                  {outcomeView.against_prediction.not_expected.length} unexpected
                </span>
              )}
            </div>
          )}

          {/* Scrollable Phase Scene OR Sheet Grid */}
          <div
            ref={gridRef}
            className={cn(
              showingScene
                ? "flex flex-col"
                : "[&>[data-slot=table-container]]:overflow-visible min-h-0 flex-1 overflow-auto overscroll-contain",
            )}
          >
            {reviewing ? (
              <ColumnReview controller={controller} />
            ) : showingScene ? (
              <PhaseSceneView controller={controller} onInspectColumnInTable={inspectColumn} />
            ) : previewLoading && previewRows.length === 0 ? (
              <div className="flex flex-col gap-2.5 p-4" role="status" aria-label="Loading dataset preview">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-7 w-full" />
                <Skeleton className="h-7 w-full" />
                <Skeleton className="h-7 w-5/6" />
                <Skeleton className="h-7 w-4/5" />
              </div>
            ) : columns.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
                <p className="font-medium text-foreground text-sm">Schema preview unavailable</p>
                <p className="max-w-sm text-muted-foreground text-xs">
                  {isChecking
                    ? "Reading columns and running deterministic intake checks…"
                    : "Run checks on a platform dataset version to inspect the masked sheet."}
                </p>
                {!isChecking && canWrite && (
                  <Button type="button" size="xs" variant="outline" onClick={() => onOpenAddData("library")}>
                    <RefreshCw data-icon="inline-start" />
                    Choose dataset
                  </Button>
                )}
              </div>
            ) : (
              <>
                <Table className="w-full border-separate border-spacing-0 text-[12.5px] tabular-nums">
                  <TableHeader>
                    <TableRow>
                      <TableHead
                        scope="col"
                        className="sticky top-0 left-0 z-20 w-11 border-b bg-muted px-2 py-2 text-right align-top font-mono font-medium text-[11px] text-muted-foreground"
                      >
                        #
                      </TableHead>
                      {sheetData.headers.map((h) => {
                        const step = controller.sortedSteps.find(
                          (s) => s.columns.includes(h.name) && s.state !== "rejected",
                        );
                        const clickable = mode.columnClickAction !== "none";
                        return (
                          <TableHead
                            key={h.name}
                            scope="col"
                            data-cursor={`col:${h.name}`}
                            tabIndex={clickable ? 0 : undefined}
                            onKeyDown={(event) => {
                              if (
                                clickable &&
                                event.target === event.currentTarget &&
                                (event.key === "Enter" || event.key === " ")
                              ) {
                                event.preventDefault();
                                setInspectedColumn(h.name);
                                handleHeaderClick(h.name);
                              }
                            }}
                            onClick={
                              clickable
                                ? () => {
                                    setInspectedColumn(h.name);
                                    handleHeaderClick(h.name);
                                  }
                                : undefined
                            }
                            title={
                              h.meaning?.meaning
                                ? `${h.name}${h.meaning.unit ? ` (${h.meaning.unit})` : ""}: ${h.meaning.meaning}`
                                : h.name
                            }
                            className={cn(
                              "sticky top-0 z-10 min-w-32 border-b bg-muted px-3 py-2 text-left align-top font-semibold transition-colors",
                              clickable && "cursor-pointer hover:bg-teal-100 dark:hover:bg-teal-950",
                              h.name === target && "ring-2 ring-inset ring-amber-500",
                              h.highlight === "focus" &&
                                "bg-amber-50 shadow-[inset_0_-2px_0_var(--color-amber-500)] dark:bg-amber-950",
                              (h.highlight === "scanning" || h.name === activeScanCol) &&
                                "bg-sky-50 shadow-[inset_0_-2px_0_var(--color-sky-500)] dark:bg-sky-950",
                              h.highlight === "added" &&
                                "bg-emerald-50 shadow-[inset_0_-2px_0_var(--color-emerald-500)] dark:bg-emerald-950",
                              h.highlight === "removed" &&
                                "bg-rose-50 text-muted-foreground line-through dark:bg-rose-950",
                              h.highlight === "forbidden" &&
                                "ds-stripes-forbidden bg-muted shadow-[inset_0_-2px_0_var(--color-rose-500)]",
                              h.highlight === "predicted" &&
                                "bg-sky-50 shadow-[inset_0_-2px_0_var(--color-sky-500)] dark:bg-sky-950",
                            )}
                          >
                            <div className="flex items-center gap-1.5 whitespace-nowrap">
                              <span className="font-mono font-normal text-[10px] text-muted-foreground">
                                {h.typeTag}
                              </span>
                              <span className="truncate text-foreground">{h.name}</span>
                              {(h.highlight === "added" || step?.state === "proposed") && (
                                <Badge
                                  variant="outline"
                                  className={step?.state === "proposed" ? dswTone.attention : dswTone.complete}
                                >
                                  {step?.state === "proposed" ? "Proposed" : "+ "} {step?.proposed_by ?? "Agent"}
                                </Badge>
                              )}
                              {h.highlight === "forbidden" && (
                                <Badge variant="outline" className={dswTone.rejected}>
                                  Locked
                                </Badge>
                              )}
                              {h.locked && (
                                <Lock
                                  className="size-3 shrink-0 text-muted-foreground"
                                  aria-label="Locked until the outcome gate"
                                />
                              )}
                            </div>

                            {mode.headerBand === "dictionary" || mode.headerBand === "handoff_roles" ? (
                              <div className="mt-1 flex items-center gap-1 font-normal">
                                {h.meaning ? (
                                  <span
                                    className={cn(
                                      "inline-flex items-center gap-1 font-mono text-[10.5px] lowercase",
                                      h.meaning.role === "outcome"
                                        ? "font-semibold text-slate-900 underline decoration-slate-400 underline-offset-2 dark:text-slate-100"
                                        : "text-muted-foreground",
                                    )}
                                  >
                                    {h.meaning.confirmed_by && (
                                      <Check className="size-2.5 text-teal-700 dark:text-teal-400" aria-hidden="true" />
                                    )}
                                    {h.meaning.role}
                                  </span>
                                ) : (
                                  <span className="font-mono text-[10.5px] text-muted-foreground/70">unassigned</span>
                                )}
                              </div>
                            ) : (
                              <span
                                className={cn(
                                  "mt-0.5 block truncate font-normal text-[11px]",
                                  h.subTone === "amber" && "text-amber-700 dark:text-amber-400",
                                  h.subTone === "sky" && "text-sky-700 dark:text-sky-400",
                                  h.subTone === "rose" && "text-rose-700 dark:text-rose-400",
                                  h.subTone === "emerald" && "text-emerald-700 dark:text-emerald-400",
                                  h.subTone === "muted" && "text-muted-foreground",
                                )}
                              >
                                {h.subtext}
                              </span>
                            )}

                            {/* 04 Survey: Tiny distribution sparkline bars */}
                            {mode.headerBand === "sparkline" && h.sparkline && (
                              <MiniSparkline sparkline={h.sparkline} />
                            )}

                            {/* 07 Explore: Relation bar against permutation noise line once unlocked */}
                            {mode.headerBand === "outcome_gate" && h.outcomeRelation && (
                              <OutcomeRelationBar
                                relation={h.outcomeRelation}
                                lookLabel={`hypothesis · recorded look #${Math.max(1, recordedLooksCount)}`}
                              />
                            )}

                            {/* Live column scan underline sweep */}
                            {(h.highlight === "scanning" || h.name === activeScanCol) && (
                              <span
                                aria-hidden="true"
                                className="ds-scan-bar pointer-events-none absolute inset-x-0 bottom-0 h-0.5"
                              />
                            )}
                          </TableHead>
                        );
                      })}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sheetData.rows.map((row) => (
                      <TableRow
                        key={row.rowIndex}
                        className={cn(
                          "ds-land transition-colors hover:bg-muted/30",
                          row.dropped && "bg-rose-500/8 line-through opacity-55",
                        )}
                      >
                        <TableCell
                          className={cn(
                            "sticky left-0 z-10 border-b bg-background px-2 py-1.5 text-right font-mono text-[11px] text-muted-foreground",
                            sealed && exploratoryOnly && "shadow-[inset_2px_0_0_var(--color-slate-400)]",
                          )}
                        >
                          {row.rowNumber}
                        </TableCell>
                        {row.cells.map((cell) => {
                          const isColScanning = cell.column === activeScanCol;
                          return (
                            <TableCell
                              key={cell.column}
                              title={cell.title}
                              style={
                                isColScanning ? { transitionDelay: `${Math.min(row.rowIndex, 16) * 28}ms` } : undefined
                              }
                              className={cn(
                                "max-w-52 truncate whitespace-nowrap border-b px-3 py-1.5 transition-colors duration-300",
                                cell.displayValue === "[REDACTED]" && "font-mono text-muted-foreground italic",
                                cell.column === target && "bg-muted/50",
                                isColScanning && "border-x border-slate-500/20 bg-slate-500/[0.06] text-foreground",
                                cell.numeric ? "text-right font-mono" : "text-left",
                                cell.tone === "empty" && "bg-rose-500/8 text-rose-700 dark:text-rose-300",
                                cell.tone === "focus_empty" &&
                                  "bg-rose-500/15 font-medium text-rose-900 dark:text-rose-200",
                                cell.tone === "odd" &&
                                  "underline decoration-amber-600/60 decoration-dotted underline-offset-2",
                                cell.tone === "focus" && "bg-muted/35 text-foreground",
                                cell.tone === "scanning" && "bg-slate-500/8 text-foreground",
                                cell.tone === "locked" && "text-muted-foreground/70",
                                cell.tone === "diff_changed" && "bg-teal-500/10 text-foreground",
                                cell.tone === "added" && "bg-teal-500/10 font-mono text-teal-800 dark:text-teal-300",
                                cell.tone === "forbidden" && "ds-stripes-forbidden text-muted-foreground",
                                cell.outlined && "shadow-[inset_0_0_0_1.5px_var(--color-slate-600)]",
                              )}
                            >
                              {cell.tone === "diff_changed" && cell.oldValue !== undefined ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <del className="text-muted-foreground">{cell.oldValue}</del>
                                  <span aria-hidden="true" className="text-muted-foreground">
                                    →
                                  </span>
                                  <span className="font-medium text-emerald-700 dark:text-emerald-300">
                                    {cell.displayValue}
                                  </span>
                                </span>
                              ) : (
                                cell.displayValue
                              )}
                            </TableCell>
                          );
                        })}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>

                {previewRows.length === 0 && (
                  <p className="px-4 py-6 text-center text-muted-foreground text-xs">
                    Preview rows are unavailable for this version; column metadata is shown in the headers above.
                  </p>
                )}
              </>
            )}
          </div>
        </motion.div>

        {/* Secondary Inspector Dialog (per-column EDA chart, codebook/context, coverage, critique/compare, publish) */}
        <SheetInspectorDialog
          inspector={inspector}
          onClose={() => setInspector(null)}
          projectId={projectId}
          workspaceId={workspaceId}
          datasetId={datasetInfo?.datasetId}
          versionId={datasetInfo?.versionId}
          canWrite={canWrite}
          checked={checked}
          progress={progress}
          handoff={handoff}
          handoffLoading={handoffLoading}
          dictionary={dictionary}
          context={context}
          findings={allFindings}
          coverage={coverage}
          versions={versionsList}
          schemaColumns={schema?.columns ?? []}
          forbiddenColumns={forbiddenColumns}
          edaStory={edaStory}
          outcomeView={outcomeView}
          onSelectPhase={onSelectPhase}
          onRunEda={() => void handleRunEda()}
          edaRunning={edaRunning}
        />
      </div>
    </div>
  );
}
