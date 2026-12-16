"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Check,
  ChevronDown,
  Eye,
  FastForward,
  GitBranch,
  GitCompareArrows,
  Lock,
  Play,
  Search,
  ShieldCheck,
} from "lucide-react";
import { motion } from "motion/react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useApiQuery } from "@/hooks/use-api";
import { dswCritiqueKey } from "@/hooks/use-dsw-workflow";
import { dswFindingsCoverageCardsCritique, type EdaItem } from "@/lib/api/services/dsw";

import type { ReadinessStatus } from "../readiness-model";
import { dswTone } from "../studio-tone";
import { CoveragePanel } from "../workflow/phase-4-diagnose/coverage-panel";
import { CritiquePanel } from "../workflow/phase-4-diagnose/critique-panel";
import {
  buildVersionTree,
  countSteps,
  currentVersionId,
  STEP_CLASS_LABELS,
  shortHash,
  stepKindLabel,
  stepStateMeta,
  summarizeLocality,
  versionLabel,
} from "../workflow/phase-5-treat/treat-model";
import { EdaChartRenderer } from "../workflow/phase-6-eda/eda-chart-renderer";
import { FeaturesPatternsPanel } from "../workflow/phase-6-eda/features-patterns-panel";
import { DataCardDocument } from "./data-card-document";
import { DswEdaBlueprint } from "./dsw-live-blueprints";
import {
  CategoricalCountChart,
  CorrelationHeatmap,
  computeCategoricalStats,
  computeDateStats,
  computeNumericStats,
  DateRangeChart,
  inferColumnKind,
  isEmptyCell,
  NumericDistributionChart,
  TypeCompositionBar,
} from "./eda-visuals";
import { AgentSpotlightBadge, type LiveAgentChoreography, useChangedKeys } from "./live-agent-choreography";
import { isExploratoryLook } from "./outcome-intent";
import {
  buildSurveyHealthSummary,
  deriveVerifySceneState,
  type EvaluatedFinding,
  type FindingDispositionKind,
  openIssues,
  stripAgentPrefix,
  type VerifyCheckTileState,
} from "./phase-scene-model";
import type { DataSheetWorkspaceController } from "./use-data-sheet-workspace";

/** Remembers which workspace scenes already played their progressive reveal in this tab (matches Research Run). */
const completedReveals = new Set<string>();
const intFmt = new Intl.NumberFormat("en-US");

function useProgressiveReveal(
  key: string,
  totalStages: number,
  reducedMotion: boolean,
  stepMs = 480,
  live = false,
): number {
  const alreadyDone = reducedMotion || !live || completedReveals.has(key);
  const [stage, setStage] = useState(alreadyDone ? totalStages : 1);

  useEffect(() => {
    if (reducedMotion || !live || completedReveals.has(key)) {
      setStage(totalStages);
      return;
    }
    setStage(1);
    let current = 1;
    const timer = window.setInterval(() => {
      current += 1;
      setStage(current);
      if (current >= totalStages) {
        completedReveals.add(key);
        window.clearInterval(timer);
      }
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [key, totalStages, reducedMotion, stepMs, live]);

  return stage;
}

function dispositionToneClass(kind: FindingDispositionKind): string {
  switch (kind) {
    case "open":
      return dswTone.attention;
    case "error_unfixed":
      return dswTone.rejected;
    case "treated_by":
    case "signal":
      return dswTone.complete;
    case "undecidable":
      return dswTone.analysis;
    case "rejected":
      return "border-border bg-muted text-muted-foreground";
  }
}

function readinessToneClass(status: ReadinessStatus): string {
  switch (status) {
    case "confirmation":
      return dswTone.complete;
    case "analysis":
      return dswTone.analysis;
    case "exploration":
      return dswTone.attention;
    case "preparing":
    case "not_assessed":
      return "border-border bg-muted text-muted-foreground";
  }
}

/**
 * Purpose-built visual scenes for Phases 4–9 (Survey, Diagnose, Treat, Explore, Validate, Handoff).
 * Each phase renders its own focused workspace while preserving cross-phase access to findings and recipe.
 */
export function PhaseSceneView({
  controller,
  liveAgent,
  onInspectColumnInTable,
}: {
  controller: DataSheetWorkspaceController;
  liveAgent?: LiveAgentChoreography;
  onInspectColumnInTable: (column: string) => void;
}) {
  const { activePhase } = controller;

  if (activePhase === "survey") {
    return (
      <SurveyScene controller={controller} liveAgent={liveAgent} onInspectColumnInTable={onInspectColumnInTable} />
    );
  }
  if (activePhase === "diagnose") {
    return (
      <DiagnoseScene controller={controller} liveAgent={liveAgent} onInspectColumnInTable={onInspectColumnInTable} />
    );
  }
  if (activePhase === "treat") {
    return <TreatScene controller={controller} liveAgent={liveAgent} onInspectColumnInTable={onInspectColumnInTable} />;
  }
  if (activePhase === "explore") {
    return <ExploreScene controller={controller} liveAgent={liveAgent} />;
  }
  if (activePhase === "verify") {
    return (
      <ValidateScene controller={controller} liveAgent={liveAgent} onInspectColumnInTable={onInspectColumnInTable} />
    );
  }
  if (activePhase === "handoff") {
    return (
      <HandoffScene controller={controller} liveAgent={liveAgent} onInspectColumnInTable={onInspectColumnInTable} />
    );
  }
  return null;
}

/* ============================================================================
 * 4 · SURVEY — Data Health Dashboard (Dataset vs Sample) + Column Drilldown
 * ========================================================================== */
function SurveyScene({
  controller,
  liveAgent,
  onInspectColumnInTable,
}: {
  controller: DataSheetWorkspaceController;
  liveAgent?: LiveAgentChoreography;
  onInspectColumnInTable: (column: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [issueFilter, setIssueFilter] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "open" | "missing" | "clean">("all");
  const [expandedCols, setExpandedCols] = useState<Set<string>>(() => new Set());
  const [showCoverage, setShowCoverage] = useState(false);
  const [liveSweepTick, setLiveSweepTick] = useState(0);

  const {
    projectId,
    workspaceId,
    datasetInfo,
    sheetData,
    allFindings,
    sortedSteps,
    progress,
    headVersion,
    coverage,
    dictionary,
    forbiddenColumns,
    previewRows,
    previewMaskingApplied,
    totalRows,
    columns,
    sealed,
    exploratoryOnly,
    reducedMotion,
    onSelectPhase,
  } = controller;
  const revealStage = useProgressiveReveal(`${workspaceId}:survey`, 3, reducedMotion, 420, Boolean(liveAgent?.working));

  const totalCols = Math.max(1, sheetData.headers.length);
  const evaluatedFindings = controller.evaluatedFindings;

  const { colFindings, issueBreakdown } = useMemo(() => {
    const perCol = new Map<string, EvaluatedFinding[]>();
    const byIssue = new Map<string, { cols: Set<string>; count: number; openCount: number; tableWide: boolean }>();

    for (const item of evaluatedFindings) {
      if (item.disposition.kind === "rejected") continue;
      const label = item.kindLabel;
      const isTableWide =
        item.finding.columns.length === 0 || item.finding.columns.length > Math.max(4, totalCols * 0.5);
      const bucket = byIssue.get(label) ?? { cols: new Set<string>(), count: 0, openCount: 0, tableWide: false };
      bucket.count += 1;
      if (item.disposition.isOpenIssue) bucket.openCount += 1;
      if (isTableWide) bucket.tableWide = true;

      for (const col of item.finding.columns) {
        bucket.cols.add(col);
        if (!isTableWide) {
          const list = perCol.get(col) ?? [];
          if (!list.some((existing) => existing.identityKey === item.identityKey)) {
            list.push(item);
          }
          perCol.set(col, list);
        }
      }
      if (item.finding.columns.length === 0) bucket.cols.add("__table__");
      byIssue.set(label, bucket);
    }

    const breakdown = Array.from(byIssue.entries())
      .map(([label, meta]) => ({
        label,
        count: meta.cols.has("__table__") && meta.cols.size === 1 ? meta.count : meta.cols.size,
        openCount: meta.openCount,
        tableWide: meta.tableWide,
        cols: meta.cols,
      }))
      .sort((a, b) => b.openCount - a.openCount || b.count - a.count)
      .slice(0, 6);

    return { colFindings: perCol, issueBreakdown: breakdown };
  }, [evaluatedFindings, totalCols]);

  const profiles = useMemo(() => {
    return sheetData.headers.map((h, fallbackIdx) => {
      const colIdx = columns.indexOf(h.name) >= 0 ? columns.indexOf(h.name) : fallbackIdx;
      const kind = inferColumnKind(h.name, h.numeric ? "number" : null, previewRows, colIdx);
      const numStats = kind === "numeric" ? computeNumericStats(previewRows, colIdx, 12) : null;
      const dateStats = kind === "date" ? computeDateStats(previewRows, colIdx) : null;
      const catStats = !numStats && !dateStats ? computeCategoricalStats(previewRows, colIdx, 6) : null;
      const values = previewRows.map((row) => row[colIdx]);
      const masked = values.filter((value) => value === "[REDACTED]").length;
      const visible = values.filter((value) => !isEmptyCell(value));
      const unique = new Set(visible).size;
      const missingCount = Math.max(0, values.length - visible.length - masked);
      const missingPct = previewRows.length > 0 ? Math.round((missingCount / previewRows.length) * 100) : 0;
      const findings = colFindings.get(h.name) ?? [];
      const openCount = findings.filter((f) => f.disposition.isOpenIssue).length;
      const staleCount = findings.filter((f) => f.stale).length;
      return {
        header: h,
        kind,
        numStats,
        dateStats,
        catStats,
        missingCount,
        missingPct,
        findings,
        openCount,
        staleCount,
        unique,
        masked,
      };
    });
  }, [sheetData.headers, columns, previewRows, colFindings]);

  const profileChangeEntries = useMemo(
    () =>
      profiles.map((p) => ({
        key: p.header.name,
        sig: `${p.openCount}:${p.findings.length}:${p.header.meaning?.role ?? ""}`,
      })),
    [profiles],
  );
  const justChangedCols = useChangedKeys(profileChangeEntries, 1800);

  const health = useMemo(
    () =>
      buildSurveyHealthSummary({
        totalRows,
        totalColumns: sheetData.headers.length,
        previewRowCount: previewRows.length,
        previewMaskingApplied,
        maskedColumnsCount: profiles.filter((p) => p.masked > 0).length,
        columnsWithPreviewBlanks: profiles.filter((p) => p.missingCount > 0).length,
        numericColumnsWithPreviewOutliers: profiles.filter((p) => (p.numStats?.outliers.length ?? 0) > 0).length,
        allFindings,
        evaluatedFindings,
        coverage,
        dictionary,
        forbiddenColumnsCount: forbiddenColumns.length,
        headVersion,
        sealed,
        exploratoryOnly: Boolean(exploratoryOnly),
      }),
    [
      totalRows,
      sheetData.headers.length,
      previewRows.length,
      previewMaskingApplied,
      profiles,
      allFindings,
      evaluatedFindings,
      coverage,
      dictionary,
      forbiddenColumns.length,
      headVersion,
      sealed,
      exploratoryOnly,
    ],
  );

  const treatPhaseMeta = progress.phases?.find((p) => p.key === "treat");
  const treatStepsCount =
    sortedSteps.length > 0 ? sortedSteps.length : typeof treatPhaseMeta?.steps === "number" ? treatPhaseMeta.steps : 0;

  const statusCounts = useMemo(
    () => ({
      all: profiles.length,
      open: profiles.filter((p) => p.openCount > 0).length,
      missing: profiles.filter((p) => p.missingPct > 0).length,
      clean: profiles.filter((p) => p.findings.length === 0 && p.missingPct === 0).length,
    }),
    [profiles],
  );

  const filteredProfiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    const issueCols = issueFilter ? issueBreakdown.find((i) => i.label === issueFilter)?.cols : null;
    return profiles.filter((p) => {
      if (issueCols && !issueCols.has(p.header.name) && !issueCols.has("__table__")) return false;
      if (statusFilter === "open" && p.openCount === 0) return false;
      if (statusFilter === "missing" && p.missingPct === 0) return false;
      if (statusFilter === "clean" && (p.findings.length > 0 || p.missingPct > 0)) return false;
      if (!q) return true;
      return (
        p.header.name.toLowerCase().includes(q) ||
        p.kind.includes(q) ||
        (p.header.meaning?.meaning ?? "").toLowerCase().includes(q) ||
        p.findings.some((f) => f.kindLabel.toLowerCase().includes(q))
      );
    });
  }, [profiles, search, issueFilter, issueBreakdown, statusFilter]);

  const toggleColFindings = (name: string) => {
    setExpandedCols((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const maxIssueCount = Math.max(1, ...issueBreakdown.map((i) => i.count));
  const { datasetScope, sampleScope } = health;

  const surveyLiveWorking = Boolean(liveAgent?.working);
  useEffect(() => {
    if (!surveyLiveWorking || reducedMotion) {
      setLiveSweepTick(0);
      return;
    }
    const id = window.setInterval(() => setLiveSweepTick((t) => t + 1), 1300);
    return () => window.clearInterval(id);
  }, [surveyLiveWorking, reducedMotion]);

  const surveyStage = surveyLiveWorking ? (liveAgent?.activeStageId ?? "scan") : null;
  const isCriticLive = liveAgent?.actor === "critic";
  const liveCardRing = isCriticLive
    ? "border-violet-500/50 bg-violet-500/[0.04] ring-1 ring-violet-500/30"
    : "border-sky-500/50 bg-sky-500/[0.04] ring-1 ring-sky-500/30";
  const surveyProbe = `${liveAgent?.action ?? ""} ${liveAgent?.detail ?? ""}`;
  const isCheckingCoverageLive = surveyStage === "checks";
  const isMarkingFindingsLive = surveyStage === "findings";
  const isStructureProfileLive =
    surveyStage === "summary" ||
    (surveyStage === "scan" && /\b(eda|structure|profile|complete|missing|dup)\b/i.test(surveyProbe));
  const isSemanticsSummaryLive = surveyStage === "summary";
  const sweptColName =
    surveyLiveWorking &&
    (surveyStage === "scan" || surveyStage === "checks") &&
    (liveAgent?.focusedColumns.length ?? 0) === 0 &&
    filteredProfiles.length > 0
      ? (filteredProfiles[liveSweepTick % filteredProfiles.length]?.header.name ?? null)
      : null;
  const sweptIssueLabel =
    surveyLiveWorking && issueBreakdown.length > 0
      ? liveAgent?.focusedIssueHint
        ? (issueBreakdown.find((item) => item.label.toLowerCase().includes(liveAgent.focusedIssueHint as string))
            ?.label ?? null)
        : surveyStage === "findings" || surveyStage === "checks"
          ? (issueBreakdown[liveSweepTick % issueBreakdown.length]?.label ?? null)
          : null
      : null;

  const sampleScopeLabel =
    sampleScope.previewRowCount === 0
      ? "Preview unavailable"
      : sampleScope.isFullTableInPreview
        ? `Preview covers all ${intFmt.format(sampleScope.previewRowCount)} rows${sampleScope.maskingApplied ? " · Masked" : ""}`
        : `Preview sample: ${intFmt.format(sampleScope.previewRowCount)} of ${intFmt.format(sampleScope.totalRows)} rows${sampleScope.sampleCoveragePct !== null ? ` (${sampleScope.sampleCoveragePct}%)` : ""}${sampleScope.maskingApplied ? " · Masked" : ""}`;

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {/* 1. Data Health Overview: Flat 4-tile KPI strip with semantic color (no nested outer card) */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-foreground">Data health overview</span>
            <Badge variant="secondary" className={cn("font-mono text-[10.5px]", dswTone.data)}>
              {datasetScope.checkScopeLabel} · {intFmt.format(datasetScope.totalRows)} ×{" "}
              {intFmt.format(datasetScope.totalColumns)}
            </Badge>
            {datasetScope.suiteVersion && (
              <span className="font-mono text-[11px] text-muted-foreground">Suite v{datasetScope.suiteVersion}</span>
            )}
            {datasetScope.cleanVersionLabel && (
              <span className="font-mono text-[11px] text-muted-foreground">· {datasetScope.cleanVersionLabel}</span>
            )}
          </div>
          <span className="font-mono text-[11px] text-muted-foreground">{sampleScopeLabel}</span>
        </div>

        {/* 4 Calm Scientific Health KPI Tiles */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 @4xl:grid-cols-4">
          {/* KPI 1: Check Suite Coverage */}
          <div
            className={cn(
              "relative flex flex-col justify-between gap-2 overflow-hidden rounded-xl border border-border/80 bg-card p-3.5 transition-colors",
              isCheckingCoverageLive && liveCardRing,
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-[11px] text-muted-foreground">Check coverage</span>
              {isCheckingCoverageLive && liveAgent && <AgentSpotlightBadge actor={liveAgent.actor} compact />}
            </div>
            {datasetScope.coverageAvailable ? (
              <>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-mono font-semibold text-foreground text-lg tabular-nums">
                    {datasetScope.coverageChecked}/{datasetScope.coverageTotal}
                  </span>
                  <span className="font-mono font-medium text-[11px] text-teal-800 tabular-nums dark:text-teal-300">
                    {datasetScope.coverageCheckedPct}% checked
                  </span>
                </div>
                <div
                  className="relative h-1.5 w-full overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-label="Automated check coverage"
                  aria-valuenow={datasetScope.coverageCheckedPct ?? 0}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className={cn(
                      "h-full rounded-full transition-[width]",
                      isCheckingCoverageLive
                        ? isCriticLive
                          ? "bg-violet-500"
                          : "bg-sky-500"
                        : "bg-teal-700/75 dark:bg-teal-400/75",
                    )}
                    style={{ width: `${datasetScope.coverageCheckedPct ?? 0}%` }}
                  />
                  {isCheckingCoverageLive && !reducedMotion && (
                    <motion.span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-white/70 to-transparent"
                      animate={{ x: ["-100%", "360%"] }}
                      transition={{ duration: 1.4, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
                    />
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-muted-foreground">
                  <span>
                    {datasetScope.coverageUnchecked} unchecked · {datasetScope.coverageNotApplicable} N/A
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowCoverage((v) => !v)}
                    className="cursor-pointer font-medium text-foreground underline-offset-2 hover:underline"
                  >
                    {showCoverage ? "Hide" : "Inspect"}
                  </button>
                </div>
              </>
            ) : (
              <p className="text-muted-foreground text-xs">Coverage card not loaded yet.</p>
            )}
          </div>

          {/* KPI 2: Quality Findings & Dispositions */}
          <div
            className={cn(
              "relative flex flex-col justify-between gap-2 overflow-hidden rounded-xl border bg-card p-3.5 transition-colors",
              datasetScope.openIssuesCount > 0 ? "border-amber-600/35 dark:border-amber-400/30" : "border-border/80",
              isMarkingFindingsLive && liveCardRing,
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-[11px] text-muted-foreground">Quality findings</span>
              {isMarkingFindingsLive && liveAgent && <AgentSpotlightBadge actor={liveAgent.actor} compact />}
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span
                className={cn(
                  "font-mono font-semibold text-lg tabular-nums",
                  datasetScope.openIssuesCount > 0
                    ? "text-amber-800 dark:text-amber-300"
                    : "text-teal-800 dark:text-teal-300",
                )}
              >
                {datasetScope.openIssuesCount} open
              </span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {datasetScope.activeFindings} active
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground leading-snug">
              {datasetScope.flaggedColumns} of {datasetScope.totalColumns} columns flagged
              {datasetScope.tableWideFindings > 0 ? ` · ${datasetScope.tableWideFindings} table-wide` : ""}
              {datasetScope.staleFindingsCount > 0 ? ` · ${datasetScope.staleFindingsCount} stale` : ""}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="text-muted-foreground">
                {datasetScope.treatedCount} treated · {datasetScope.resolvedNonErrorCount} signal/kept
              </span>
              <button
                type="button"
                onClick={() => onSelectPhase("diagnose")}
                className="inline-flex cursor-pointer items-center gap-1 font-medium text-foreground underline-offset-2 hover:underline"
              >
                Diagnose
                <ArrowRight className="size-3" aria-hidden />
              </button>
            </div>
          </div>

          {/* KPI 3: Completeness & Duplicates */}
          <div
            className={cn(
              "relative flex flex-col justify-between gap-2 overflow-hidden rounded-xl border border-border/80 bg-card p-3.5 transition-colors",
              isStructureProfileLive && liveCardRing,
            )}
          >
            {isStructureProfileLive && !reducedMotion && (
              <motion.span
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-transparent to-transparent",
                  isCriticLive ? "via-violet-500/80" : "via-sky-500/80",
                )}
                animate={{ x: ["-100%", "100%"] }}
                transition={{ duration: 1.6, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
              />
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-[11px] text-muted-foreground">Completeness &amp; structure</span>
              {isStructureProfileLive && liveAgent && <AgentSpotlightBadge actor={liveAgent.actor} compact />}
            </div>
            <div className="flex flex-col gap-1 text-xs">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-muted-foreground">Missing / sentinel</span>
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {datasetScope.missingnessFindingsCount} checks
                </span>
              </div>
              {datasetScope.duplicateMetric && (
                <div className="flex items-baseline justify-between gap-2 text-[11px]">
                  <span className="text-muted-foreground">Duplicates</span>
                  <span className="font-mono font-medium text-rose-800 tabular-nums dark:text-rose-300">
                    {datasetScope.duplicateMetric}
                  </span>
                </div>
              )}
            </div>
            <p className="border-border/60 border-t pt-1.5 text-[11px] text-muted-foreground leading-snug">
              <strong className="font-medium text-foreground">Sample:</strong> {sampleScope.columnsWithPreviewBlanks}{" "}
              blanks · {sampleScope.numericColumnsWithPreviewOutliers} IQR outliers
            </p>
          </div>

          {/* KPI 4: Semantics & Guardrails */}
          <div
            className={cn(
              "relative flex flex-col justify-between gap-2 overflow-hidden rounded-xl border border-border/80 bg-card p-3.5 transition-colors",
              isSemanticsSummaryLive && liveCardRing,
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-[11px] text-muted-foreground">Semantics &amp; guardrails</span>
              {isSemanticsSummaryLive && liveAgent && <AgentSpotlightBadge actor={liveAgent.actor} compact />}
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-mono font-semibold text-foreground text-lg tabular-nums">
                {datasetScope.describedColumns}/{datasetScope.totalColumns}
              </span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {datasetScope.confirmedRoles} confirmed
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground leading-snug">
              {datasetScope.forbiddenColumnsCount} forbidden · {sampleScope.maskedColumnsCount} masked
              {datasetScope.outcomeWithheldCount > 0 ? ` · ${datasetScope.outcomeWithheldCount} withheld` : ""}
            </p>
            {treatStepsCount > 0 && (
              <div className="flex items-center justify-end text-[11px]">
                <button
                  type="button"
                  onClick={() => onSelectPhase("treat")}
                  className="inline-flex cursor-pointer items-center gap-1 font-medium text-foreground underline-offset-2 hover:underline"
                >
                  Treat recipe ({treatStepsCount})
                  <ArrowRight className="size-3" aria-hidden />
                </button>
              </div>
            )}
          </div>
        </div>

        {showCoverage && (
          <div className="rounded-xl border bg-card p-3.5">
            <CoveragePanel
              coverage={coverage}
              isLoading={false}
              isError={false}
              error={null}
              projectId={projectId}
              datasetId={datasetInfo?.datasetId}
              onErrorAction={() => undefined}
            />
          </div>
        )}
      </section>

      {/* 2. Analytical Overview: Open 2-column band (no nested card border) */}
      <div className="grid grid-cols-1 gap-6 border-t pt-4 @3xl:grid-cols-2">
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: 6 }}
          animate={revealStage >= 1 ? { opacity: 1, y: 0 } : { opacity: 0, y: 6 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          className="flex flex-col justify-between gap-3"
        >
          <TypeCompositionBar columns={sheetData.headers} rows={previewRows} />
          {datasetScope.structuralSignals.length > 0 && (
            <div className="flex flex-col gap-1.5 pt-1">
              <span className="font-medium text-[11px] text-muted-foreground">Key full-dataset check signals</span>
              <div className="flex flex-wrap gap-1.5">
                {datasetScope.structuralSignals.map((sig) => (
                  <button
                    key={sig.id}
                    type="button"
                    onClick={() => setIssueFilter(issueFilter === sig.kindLabel ? null : sig.kindLabel)}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-secondary/70 px-2.5 py-1 text-[11px] text-foreground transition-colors hover:bg-secondary",
                      issueFilter === sig.kindLabel && "border-foreground bg-foreground font-medium text-background",
                    )}
                  >
                    <span
                      className={cn(
                        "size-1.5 shrink-0 rounded-full",
                        issueFilter === sig.kindLabel ? "bg-amber-400" : "bg-amber-600/80 dark:bg-amber-400/80",
                      )}
                      aria-hidden
                    />
                    <span>{sig.kindLabel}</span>
                    {sig.metric && <span className="font-mono text-[10px] opacity-75">{sig.metric}</span>}
                  </button>
                ))}
              </div>
            </div>
          )}
        </motion.div>

        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: 6 }}
          animate={revealStage >= 2 ? { opacity: 1, y: 0 } : { opacity: 0, y: 6 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          className="flex flex-col gap-2"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-foreground">Findings breakdown (full dataset)</span>
            {issueFilter ? (
              <button
                type="button"
                onClick={() => setIssueFilter(null)}
                className="cursor-pointer font-medium text-[11px] text-sky-700 hover:underline dark:text-sky-300"
              >
                Clear filter ({issueFilter})
              </button>
            ) : (
              <span className="text-[11px] text-muted-foreground">Click a bar to filter columns</span>
            )}
          </div>
          {issueBreakdown.length === 0 ? (
            <p className="text-muted-foreground text-xs">No active quality findings detected across the dataset.</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {issueBreakdown.map((issue) => {
                const active = issueFilter === issue.label;
                const isIssueSpotlit = Boolean(sweptIssueLabel && sweptIssueLabel === issue.label);
                return (
                  <button
                    key={issue.label}
                    type="button"
                    onClick={() => setIssueFilter(active ? null : issue.label)}
                    className={cn(
                      "grid cursor-pointer grid-cols-[10.5rem_minmax(0,1fr)_3rem] items-center gap-2 rounded-md px-1.5 py-0.5 text-left text-[11px] transition-colors hover:bg-muted/60",
                      active && "bg-amber-500/12 font-medium",
                      isIssueSpotlit &&
                        !active &&
                        (isCriticLive
                          ? "bg-violet-500/10 ring-1 ring-violet-500/30"
                          : "bg-sky-500/10 ring-1 ring-sky-500/30"),
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-1.5 text-foreground/90" title={issue.label}>
                      <span className="truncate">{issue.label}</span>
                      {isIssueSpotlit && liveAgent && <AgentSpotlightBadge actor={liveAgent.actor} compact />}
                    </span>
                    <span className="h-2 w-full overflow-hidden rounded-full bg-muted/80" aria-hidden>
                      <span
                        className={cn(
                          "block h-full rounded-full transition-all",
                          active
                            ? "bg-foreground"
                            : isIssueSpotlit
                              ? isCriticLive
                                ? "bg-violet-500"
                                : "bg-sky-500"
                              : issue.openCount > 0
                                ? "bg-amber-600/75 dark:bg-amber-400/75"
                                : "bg-slate-500/55 dark:bg-slate-400/55",
                        )}
                        style={{ width: `${Math.max(6, Math.round((issue.count / maxIssueCount) * 100))}%` }}
                      />
                    </span>
                    <span className="text-right font-mono text-[10.5px] text-muted-foreground tabular-nums">
                      {issue.tableWide && issue.cols.has("__table__") ? `${issue.count} tbl` : issue.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </motion.div>
      </div>

      {/* 3. Column Profile Grid (2–3 columns, Kaggle / HuggingFace style) */}
      <motion.section
        aria-label="Column profiles"
        initial={reducedMotion ? false : { opacity: 0, y: 8 }}
        animate={revealStage >= 3 ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className="flex flex-col gap-3 border-t pt-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="flex items-center gap-2 font-semibold text-foreground text-xs">
              <span>
                Column profiles{" "}
                <span className="font-mono font-normal text-muted-foreground tabular-nums">
                  ({filteredProfiles.length}/{profiles.length})
                </span>
              </span>
              {surveyLiveWorking && (liveAgent?.focusedColumns[0] ?? sweptColName) && (
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-medium text-[10.5px]",
                    isCriticLive
                      ? "bg-violet-500/12 text-violet-800 dark:text-violet-200"
                      : "bg-sky-500/12 text-sky-800 dark:text-sky-200",
                  )}
                >
                  <span
                    className={cn(
                      "size-1.5 rounded-full motion-safe:animate-pulse",
                      isCriticLive ? "bg-violet-500" : "bg-sky-500",
                    )}
                    aria-hidden="true"
                  />
                  <span>Scanning</span>
                  <span className="font-mono">{liveAgent?.focusedColumns[0] ?? sweptColName}</span>
                </span>
              )}
            </h3>
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { key: "all", label: "All", count: statusCounts.all },
                  { key: "open", label: "Open issues", count: statusCounts.open },
                  { key: "missing", label: "Missing", count: statusCounts.missing },
                  { key: "clean", label: "Clean", count: statusCounts.clean },
                ] as const
              )
                .filter((f) => f.key === "all" || f.count > 0)
                .map((f) => {
                  const active = statusFilter === f.key;
                  return (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setStatusFilter(f.key)}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] transition-colors",
                        active
                          ? "border-foreground bg-foreground font-medium text-background"
                          : "border-border bg-secondary/70 text-foreground/80 hover:bg-secondary hover:text-foreground",
                      )}
                    >
                      <span>{f.label}</span>
                      <span className="font-mono text-[10px] tabular-nums opacity-80">{f.count}</span>
                    </button>
                  );
                })}
            </div>
          </div>

          <div className="relative w-full sm:w-56">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-muted-foreground"
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${profiles.length} columns…`}
              aria-label="Search surveyed columns"
              className="h-7 bg-background pl-8 text-xs"
            />
          </div>
        </div>

        {filteredProfiles.length === 0 ? (
          <div className="rounded-xl border border-dashed py-8 text-center text-muted-foreground text-xs">
            No columns match the current filter.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 @xl:grid-cols-2 @5xl:grid-cols-3">
            {filteredProfiles.map((p, idx) => {
              const isExpanded = expandedCols.has(p.header.name);
              const isOutcome = p.header.meaning?.role === "outcome";
              const isSpotlit = Boolean(
                liveAgent?.working &&
                  (liveAgent.focusedColumns.includes(p.header.name) || sweptColName === p.header.name),
              );
              const isJustUpdated = justChangedCols.has(p.header.name);
              const typeMeta =
                p.kind === "numeric"
                  ? { label: "Numeric", dot: "bg-slate-700/85 dark:bg-slate-300/85" }
                  : p.kind === "date"
                    ? { label: "Date", dot: "bg-teal-700/70 dark:bg-teal-300/70" }
                    : p.kind === "boolean"
                      ? { label: "Boolean", dot: "bg-emerald-700/65 dark:bg-emerald-300/65" }
                      : p.kind === "id"
                        ? { label: "Identifier", dot: "bg-stone-400 dark:bg-stone-500" }
                        : { label: "Categorical", dot: "bg-indigo-700/65 dark:bg-indigo-300/65" };

              return (
                <motion.article
                  key={p.header.name}
                  initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                  animate={
                    isJustUpdated && !reducedMotion
                      ? { opacity: 1, y: 0, scale: [1.02, 1] }
                      : { opacity: 1, y: 0, scale: 1 }
                  }
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { duration: 0.24, delay: Math.min(idx, 12) * 0.025, ease: [0.16, 1, 0.3, 1] }
                  }
                  className={cn(
                    "relative flex flex-col justify-between gap-2.5 overflow-hidden rounded-xl border border-border/80 bg-card p-3.5 transition-colors hover:border-foreground/25",
                    p.openCount > 0 && !isSpotlit && "border-amber-600/35 dark:border-amber-400/30",
                    isSpotlit && liveCardRing,
                    isJustUpdated && !isSpotlit && "border-emerald-500/50 bg-emerald-500/[0.05]",
                  )}
                >
                  {isSpotlit && !reducedMotion && (
                    <motion.span
                      aria-hidden="true"
                      className={cn(
                        "pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-transparent to-transparent",
                        isCriticLive ? "via-violet-500/85" : "via-sky-500/85",
                      )}
                      animate={{ x: ["-100%", "100%"] }}
                      transition={{ duration: 1.3, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
                    />
                  )}
                  {/* Card Header: Column name, Type & Health status */}
                  <div className="flex flex-col gap-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className={cn("size-2 shrink-0 rounded-full", typeMeta.dot)} aria-hidden />
                        <h4 className="truncate font-mono font-semibold text-foreground text-xs" title={p.header.name}>
                          {p.header.name}
                        </h4>
                        {isSpotlit && liveAgent && <AgentSpotlightBadge actor={liveAgent.actor} compact />}
                        {isJustUpdated && !isSpotlit && (
                          <Badge variant="outline" className={cn("h-4 px-1 text-[9px]", dswTone.complete)}>
                            Updated
                          </Badge>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {p.openCount > 0 ? (
                          <span className="rounded-full bg-amber-600/12 px-2 py-0.5 font-medium text-[10px] text-amber-900 dark:bg-amber-400/15 dark:text-amber-300">
                            {p.openCount} open
                          </span>
                        ) : p.findings.length > 0 ? (
                          <span className="rounded-full border border-border bg-secondary/80 px-2 py-0.5 font-medium text-[10px] text-foreground/80">
                            {p.findings.length} reviewed
                          </span>
                        ) : p.missingPct === 0 ? (
                          <span className="rounded-full border border-teal-700/20 bg-teal-700/10 px-2 py-0.5 font-medium text-[10px] text-teal-800 dark:border-teal-400/25 dark:bg-teal-400/12 dark:text-teal-300">
                            Clean
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                      <span className="rounded-md border border-border/80 bg-secondary/80 px-1.5 py-0.5 font-medium text-foreground/80">
                        {typeMeta.label}
                      </span>
                      {isOutcome && (
                        <span className="rounded-md bg-foreground px-1.5 py-0.5 font-medium text-background">
                          Target
                        </span>
                      )}
                      {p.header.meaning?.role &&
                        !isOutcome &&
                        p.header.meaning.role.toLowerCase() !== typeMeta.label.toLowerCase() && (
                          <span className="text-muted-foreground capitalize">{p.header.meaning.role}</span>
                        )}
                      {p.staleCount > 0 && (
                        <span className="font-medium text-amber-800 dark:text-amber-400">· Stale</span>
                      )}
                    </div>

                    {p.header.meaning?.meaning && (
                      <p
                        className="line-clamp-1 text-[11px] text-muted-foreground leading-snug"
                        title={p.header.meaning.meaning}
                      >
                        {p.header.meaning.meaning}
                      </p>
                    )}
                  </div>

                  {/* Card Visual: Smart distribution chart by column type */}
                  <div className="min-h-16">
                    {p.numStats ? (
                      <NumericDistributionChart stats={p.numStats} flagged={p.openCount > 0} />
                    ) : p.dateStats ? (
                      <DateRangeChart stats={p.dateStats} flagged={p.openCount > 0} />
                    ) : p.catStats ? (
                      <CategoricalCountChart
                        stats={p.catStats}
                        flagged={p.openCount > 0}
                        tone={p.kind === "boolean" ? "boolean" : p.kind === "id" ? "id" : "categorical"}
                        maxItems={4}
                      />
                    ) : (
                      <p className="py-3 text-muted-foreground text-xs">No visible sample values.</p>
                    )}
                  </div>

                  {/* Card Footer: Sample blank/distinct + Findings toggle + Jump to Table */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-border/60 border-t pt-2 text-[11px]">
                    <div className="flex items-center gap-2 font-mono tabular-nums">
                      <span
                        className={
                          p.missingPct > 0 ? "font-medium text-rose-600 dark:text-rose-400" : "text-muted-foreground"
                        }
                      >
                        {p.missingPct}% blank
                      </span>
                      {p.masked > 0 && <span className="text-muted-foreground">· {p.masked} masked</span>}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {p.findings.length > 0 && (
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() => toggleColFindings(p.header.name)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-amber-800 transition-colors hover:bg-amber-500/12 dark:text-amber-300"
                        >
                          <span>
                            {p.findings.length} {p.findings.length === 1 ? "finding" : "findings"}
                          </span>
                          <ChevronDown
                            className={cn("size-3 transition-transform", isExpanded && "rotate-180")}
                            aria-hidden
                          />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onInspectColumnInTable(p.header.name)}
                        className="inline-flex cursor-pointer items-center gap-0.5 rounded-md px-1.5 py-0.5 font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        <span>Table</span>
                        <ArrowRight className="size-3" aria-hidden />
                      </button>
                    </div>
                  </div>

                  {/* Inline expandable findings for this column */}
                  {isExpanded && p.findings.length > 0 && (
                    <ul className="flex flex-col gap-1.5 border-border/60 border-t pt-2 text-[11px]">
                      {p.findings.map((item) => {
                        const cleanReason = item.disposition.reason ?? stripAgentPrefix(item.finding.reason);
                        return (
                          <li
                            key={item.finding.id}
                            className="flex flex-col gap-0.5 border-amber-500/60 border-l-2 pl-2.5 leading-snug"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <strong className="font-medium text-foreground">{item.kindLabel}</strong>
                              <Badge
                                variant="outline"
                                className={cn("h-4 px-1.5 text-[9.5px]", dispositionToneClass(item.disposition.kind))}
                              >
                                {item.disposition.label}
                              </Badge>
                            </div>
                            {cleanReason && <p className="text-muted-foreground">{cleanReason}</p>}
                          </li>
                        );
                      })}
                      <li className="pt-0.5">
                        <button
                          type="button"
                          onClick={() => onSelectPhase("diagnose")}
                          className="inline-flex cursor-pointer items-center gap-1 font-medium text-foreground hover:underline"
                        >
                          Review in Diagnose
                          <ArrowRight className="size-3" aria-hidden />
                        </button>
                      </li>
                    </ul>
                  )}
                </motion.article>
              );
            })}
          </div>
        )}

        {!sampleScope.isFullTableInPreview && sampleScope.previewRowCount > 0 && (
          <p className="text-[11px] text-muted-foreground">
            Mini distributions above reflect the {intFmt.format(sampleScope.previewRowCount)}-row masked preview sample;
            finding badges reflect full-dataset checks ({intFmt.format(sampleScope.totalRows)} rows).
          </p>
        )}
      </motion.section>
    </div>
  );
}

/* ============================================================================
 * 5 · DIAGNOSE — Interactive Column × Issue Matrix + Click-to-Inspect Panel
 * ========================================================================== */
type DiagnoseFilterMode =
  | "all"
  | "needs_review"
  | "needs_cleaning"
  | "treated"
  | "limitations"
  | "signals"
  | "rejected";

type MatrixSelection =
  | { kind: "cell"; rowKey: string; issueKey: string }
  | { kind: "row"; rowKey: string }
  | { kind: "issue"; issueKey: string };

const TABLE_WIDE_ROW_KEY = "__table_wide__";

const DISPOSITION_PRIORITY: Record<FindingDispositionKind, number> = {
  open: 0,
  error_unfixed: 1,
  treated_by: 2,
  signal: 3,
  undecidable: 4,
  rejected: 5,
};

function diagnoseBadgeClass(kind: FindingDispositionKind): string {
  switch (kind) {
    case "open":
      return "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/30 dark:text-amber-300";
    case "error_unfixed":
      return "border-rose-700/25 bg-rose-500/8 text-rose-800 dark:border-rose-400/30 dark:text-rose-300";
    case "treated_by":
      return "border-emerald-700/25 bg-emerald-500/8 text-emerald-800 dark:border-emerald-400/30 dark:text-emerald-300";
    case "signal":
      return "border-teal-700/25 bg-teal-500/8 text-teal-800 dark:border-teal-400/30 dark:text-teal-300";
    case "undecidable":
      return "border-border bg-secondary/75 text-foreground/80";
    case "rejected":
      return "border-border bg-secondary/60 text-muted-foreground line-through";
  }
}

function diagnoseMatrixCellClass(kind: FindingDispositionKind, count: number): string {
  const deep = count >= 2;
  switch (kind) {
    case "open":
      return deep
        ? "border border-amber-500/45 bg-amber-500/18 text-amber-950 hover:bg-amber-500/25 dark:border-amber-400/40 dark:bg-amber-400/20 dark:text-amber-100"
        : "border border-amber-500/30 bg-amber-500/10 text-amber-900 hover:bg-amber-500/18 dark:border-amber-400/30 dark:bg-amber-400/12 dark:text-amber-200";
    case "error_unfixed":
      return deep
        ? "border border-rose-500/50 bg-rose-500/20 text-rose-950 hover:bg-rose-500/28 dark:border-rose-400/45 dark:bg-rose-400/22 dark:text-rose-100"
        : "border border-rose-500/35 bg-rose-500/12 text-rose-900 hover:bg-rose-500/20 dark:border-rose-400/35 dark:bg-rose-400/15 dark:text-rose-200";
    case "treated_by":
      return "border border-emerald-500/40 bg-emerald-500/14 text-emerald-900 hover:bg-emerald-500/22 dark:border-emerald-400/35 dark:bg-emerald-400/16 dark:text-emerald-200";
    case "signal":
      return "border border-teal-500/35 bg-teal-500/12 text-teal-900 hover:bg-teal-500/20 dark:border-teal-400/30 dark:bg-teal-400/14 dark:text-teal-200";
    case "undecidable":
      return "border border-slate-500/30 bg-slate-500/10 text-slate-800 hover:bg-slate-500/18 dark:border-slate-400/30 dark:bg-slate-400/12 dark:text-slate-200";
    case "rejected":
      return "border border-border bg-muted/70 text-muted-foreground line-through hover:bg-muted";
  }
}

function diagnoseCellLabel(kind: FindingDispositionKind, count: number): string {
  const base =
    kind === "open"
      ? "Review"
      : kind === "error_unfixed"
        ? "✕ Clean"
        : kind === "treated_by"
          ? "✓ Fixed"
          : kind === "signal"
            ? "✓ Signal"
            : kind === "undecidable"
              ? "! Limit"
              : "Dismissed";
  return count > 1 ? `${base} · ${count}` : base;
}

const SHORT_ISSUE_LABELS: Record<string, string> = {
  "Label variant": "Label var.",
  "Sparse categories": "Sparse cat.",
  "Disguised missing text": "Disguised Ø",
  "Exact duplicate rows": "Duplicates",
  "Near-duplicate rows": "Near-dup.",
  "Label issues": "Label",
  "Structured text": "Struct. text",
  "Digit rounding": "Rounding",
  "Extreme values": "Extremes",
  "Multivariate outlier": "MV outlier",
  "Zero inflation": "Zero infl.",
  "Scale spread": "Scale",
  "Missing values": "Missing",
  "Constant column": "Constant",
};

function shortIssueLabel(label: string): string {
  return SHORT_ISSUE_LABELS[label] ?? label;
}

function diagnoseShortLabel(kind: FindingDispositionKind): string {
  switch (kind) {
    case "open":
      return "Needs review";
    case "error_unfixed":
      return "Needs cleaning";
    case "treated_by":
      return "Treated";
    case "undecidable":
      return "Limitation";
    case "signal":
      return "Valid signal";
    case "rejected":
      return "Rejected";
  }
}

function highestPriorityDisposition(items: EvaluatedFinding[]): FindingDispositionKind {
  let best: FindingDispositionKind = items[0]?.disposition.kind ?? "undecidable";
  for (const item of items) {
    if (DISPOSITION_PRIORITY[item.disposition.kind] < DISPOSITION_PRIORITY[best]) {
      best = item.disposition.kind;
    }
  }
  return best;
}

function DiagnoseScene({
  controller,
  liveAgent,
  onInspectColumnInTable,
}: {
  controller: DataSheetWorkspaceController;
  liveAgent?: LiveAgentChoreography;
  onInspectColumnInTable: (column: string) => void;
}) {
  const {
    sortedSteps,
    progress,
    headVersion,
    coverage,
    projectId,
    datasetInfo,
    sheetData,
    reducedMotion,
    onSelectPhase,
  } = controller;
  const evaluated = controller.evaluatedFindings;
  const totalColumns = sheetData.headers.length;

  const findingChangeEntries = useMemo(
    () =>
      evaluated.map((item) => ({ key: item.identityKey, sig: `${item.disposition.kind}:${item.stale ? "1" : "0"}` })),
    [evaluated],
  );
  const justChangedFindings = useChangedKeys(findingChangeEntries, 3500);
  const justChangedItems = useMemo(
    () => evaluated.filter((item) => justChangedFindings.has(item.identityKey)),
    [evaluated, justChangedFindings],
  );

  const activeEvaluated = useMemo(() => evaluated.filter((item) => item.disposition.kind !== "rejected"), [evaluated]);
  const rejectedEvaluated = useMemo(
    () => evaluated.filter((item) => item.disposition.kind === "rejected"),
    [evaluated],
  );
  const staleEvaluated = useMemo(() => activeEvaluated.filter((item) => item.stale), [activeEvaluated]);

  const counts = useMemo(() => {
    let needsReview = 0;
    let needsCleaning = 0;
    let treated = 0;
    let limitations = 0;
    let signals = 0;
    for (const item of activeEvaluated) {
      switch (item.disposition.kind) {
        case "open":
          needsReview += 1;
          break;
        case "error_unfixed":
          needsCleaning += 1;
          break;
        case "treated_by":
          treated += 1;
          break;
        case "undecidable":
          limitations += 1;
          break;
        case "signal":
          signals += 1;
          break;
      }
    }
    return {
      needsReview,
      needsCleaning,
      treated,
      limitations,
      signals,
      totalActive: activeEvaluated.length,
    };
  }, [activeEvaluated]);

  // Default to "all" so rows & columns never vanish or jump mid-turn as the agent classifies them.
  const [filterMode, setFilterMode] = useState<DiagnoseFilterMode>("all");
  const effectiveFilterMode: DiagnoseFilterMode =
    (filterMode === "needs_review" && counts.needsReview === 0) ||
    (filterMode === "rejected" && rejectedEvaluated.length === 0)
      ? "all"
      : filterMode;
  const [showCoverage, setShowCoverage] = useState(false);
  const [showRecipePreview, setShowRecipePreview] = useState(false);
  const [selection, setSelection] = useState<MatrixSelection | null>(null);
  const [hoveredCoord, setHoveredCoord] = useState<{ rowKey: string; issueKey: string } | null>(null);

  const stepIndexById = useMemo(() => {
    const map = new Map<string, string>();
    sortedSteps.forEach((step, idx) => {
      map.set(step.id, `S${idx + 1} · ${stepKindLabel(step.kind)}`);
    });
    return map;
  }, [sortedSteps]);

  const treatPhaseMeta = progress.phases?.find((p) => p.key === "treat");
  const recipeStepCount =
    sortedSteps.length > 0 ? sortedSteps.length : typeof treatPhaseMeta?.steps === "number" ? treatPhaseMeta.steps : 0;

  const filteredItems = useMemo(() => {
    const source = effectiveFilterMode === "rejected" ? rejectedEvaluated : activeEvaluated;
    return source.filter((item) => {
      const kind = item.disposition.kind;
      if (effectiveFilterMode === "needs_review") return kind === "open";
      if (effectiveFilterMode === "needs_cleaning") return kind === "error_unfixed";
      if (effectiveFilterMode === "treated") return kind === "treated_by";
      if (effectiveFilterMode === "limitations") return kind === "undecidable";
      if (effectiveFilterMode === "signals") return kind === "signal";
      return true;
    });
  }, [activeEvaluated, rejectedEvaluated, effectiveFilterMode]);

  // Build Column × Issue Matrix
  const matrix = useMemo(() => {
    const tableWideThreshold = Math.max(8, totalColumns > 0 ? totalColumns - 1 : 8);
    const cells = new Map<string, EvaluatedFinding[]>();
    const rowMap = new Map<
      string,
      {
        key: string;
        label: string;
        isTableWide: boolean;
        items: EvaluatedFinding[];
        bestPriority: number;
      }
    >();
    const issueMap = new Map<
      string,
      {
        key: string;
        label: string;
        items: EvaluatedFinding[];
        bestPriority: number;
      }
    >();

    for (const item of filteredItems) {
      const issueKey = item.kindLabel;
      const prio = DISPOSITION_PRIORITY[item.disposition.kind];
      const cols = item.finding.columns;
      const isTableWide = cols.length === 0 || (totalColumns > 0 && cols.length >= tableWideThreshold);
      const targetRowKeys = isTableWide ? [TABLE_WIDE_ROW_KEY] : cols;

      const issueBucket = issueMap.get(issueKey);
      if (issueBucket) {
        issueBucket.items.push(item);
        issueBucket.bestPriority = Math.min(issueBucket.bestPriority, prio);
      } else {
        issueMap.set(issueKey, { key: issueKey, label: issueKey, items: [item], bestPriority: prio });
      }

      for (const rowKey of targetRowKeys) {
        const rowBucket = rowMap.get(rowKey);
        if (rowBucket) {
          rowBucket.items.push(item);
          rowBucket.bestPriority = Math.min(rowBucket.bestPriority, prio);
        } else {
          rowMap.set(rowKey, {
            key: rowKey,
            label: rowKey === TABLE_WIDE_ROW_KEY ? "Table-wide" : rowKey,
            isTableWide: rowKey === TABLE_WIDE_ROW_KEY,
            items: [item],
            bestPriority: prio,
          });
        }

        const cellKey = `${rowKey}::${issueKey}`;
        const cellList = cells.get(cellKey);
        if (cellList) {
          if (!cellList.includes(item)) cellList.push(item);
        } else {
          cells.set(cellKey, [item]);
        }
      }
    }

    // Keep column and row order stable (by count & name, never reshuffling by disposition)
    // so users can watch cells flip in-place from Review -> Clean / Signal / Limit.
    const issues = Array.from(issueMap.values()).sort(
      (a, b) => b.items.length - a.items.length || a.label.localeCompare(b.label),
    );
    const issueOrder = new Map(issues.map((issue, idx) => [issue.key, idx]));

    const rowBarycenter = (rowKey: string): number => {
      let sum = 0;
      let hitCount = 0;
      for (const issue of issues) {
        if (cells.has(`${rowKey}::${issue.key}`)) {
          sum += issueOrder.get(issue.key) ?? 0;
          hitCount += 1;
        }
      }
      return hitCount > 0 ? sum / hitCount : Number.POSITIVE_INFINITY;
    };

    const rows = Array.from(rowMap.values()).sort(
      (a, b) =>
        rowBarycenter(a.key) - rowBarycenter(b.key) ||
        b.items.length - a.items.length ||
        a.label.localeCompare(b.label),
    );

    const splitAfterActionableIdx = -1;

    let defaultCell: MatrixSelection | null = null;
    for (const row of rows) {
      for (const issue of issues) {
        const cellItems = cells.get(`${row.key}::${issue.key}`);
        if (cellItems && cellItems.length > 0) {
          defaultCell = { kind: "cell", rowKey: row.key, issueKey: issue.key };
          break;
        }
      }
      if (defaultCell) break;
    }

    return { rows, issues, cells, defaultCell, splitAfterActionableIdx };
  }, [filteredItems, totalColumns]);

  const activeSelection = useMemo<MatrixSelection | null>(() => {
    if (!selection) return matrix.defaultCell;
    if (selection.kind === "cell") {
      const hit = matrix.cells.get(`${selection.rowKey}::${selection.issueKey}`);
      return hit && hit.length > 0 ? selection : matrix.defaultCell;
    }
    if (selection.kind === "row") {
      return matrix.rows.some((r) => r.key === selection.rowKey) ? selection : matrix.defaultCell;
    }
    return matrix.issues.some((i) => i.key === selection.issueKey) ? selection : matrix.defaultCell;
  }, [selection, matrix]);

  const inspected = useMemo(() => {
    if (!activeSelection) return null;
    if (activeSelection.kind === "cell") {
      const items = matrix.cells.get(`${activeSelection.rowKey}::${activeSelection.issueKey}`) ?? [];
      const rowLabel = activeSelection.rowKey === TABLE_WIDE_ROW_KEY ? "Table-wide" : activeSelection.rowKey;
      return {
        title: activeSelection.issueKey,
        subtitle: rowLabel,
        columnToInspect: activeSelection.rowKey === TABLE_WIDE_ROW_KEY ? null : activeSelection.rowKey,
        items,
      };
    }
    if (activeSelection.kind === "row") {
      const row = matrix.rows.find((r) => r.key === activeSelection.rowKey);
      return row
        ? {
            title: row.label,
            subtitle: `${row.items.length} ${row.items.length === 1 ? "finding" : "findings"}`,
            columnToInspect: row.isTableWide ? null : row.key,
            items: row.items,
          }
        : null;
    }
    const issue = matrix.issues.find((i) => i.key === activeSelection.issueKey);
    return issue
      ? {
          title: issue.label,
          subtitle: `${issue.items.length} ${issue.items.length === 1 ? "finding" : "findings"}`,
          columnToInspect: null,
          items: issue.items,
        }
      : null;
  }, [activeSelection, matrix]);

  const filterPills = useMemo(() => {
    const pills: {
      key: DiagnoseFilterMode;
      label: string;
      count: number;
      dotClass?: string;
    }[] = [{ key: "all", label: "All", count: counts.totalActive }];

    if (counts.needsReview > 0) {
      pills.push({
        key: "needs_review",
        label: "Needs review",
        count: counts.needsReview,
        dotClass: "bg-amber-600/85 dark:bg-amber-400/85",
      });
    }

    pills.push({
      key: "needs_cleaning",
      label: "Needs cleaning",
      count: counts.needsCleaning,
      dotClass: "bg-rose-700/75 dark:bg-rose-400/80",
    });

    if (counts.treated > 0) {
      pills.push({
        key: "treated",
        label: "Treated",
        count: counts.treated,
        dotClass: "bg-emerald-700/75 dark:bg-emerald-400/80",
      });
    }

    pills.push({
      key: "limitations",
      label: "Limitations",
      count: counts.limitations,
      dotClass: "bg-slate-600/75 dark:bg-slate-400/80",
    });

    pills.push({
      key: "signals",
      label: "Valid signals",
      count: counts.signals,
      dotClass: "bg-teal-700/75 dark:bg-teal-400/80",
    });

    if (rejectedEvaluated.length > 0) {
      pills.push({
        key: "rejected",
        label: "Rejected",
        count: rejectedEvaluated.length,
        dotClass: "bg-stone-400 dark:bg-stone-500",
      });
    }

    return pills;
  }, [counts, rejectedEvaluated.length]);

  const filterCountEntries = useMemo(
    () => filterPills.map((pill) => ({ key: pill.key, sig: String(pill.count) })),
    [filterPills],
  );
  const justBumpedFilters = useChangedKeys(filterCountEntries, 900);

  // Determine which exact cell (rowKey + issueKey) the live agent or Critic is currently inspecting
  const liveCursorCoord = useMemo<{ rowKey: string; issueKey: string } | null>(() => {
    if (!liveAgent?.working || matrix.rows.length === 0 || matrix.issues.length === 0) return null;
    const focusedCols = liveAgent.focusedColumns;
    const issueHint = liveAgent.focusedIssueHint;

    const findMatchingIssueInRow = (rowKey: string): string | null => {
      if (issueHint) {
        for (const issue of matrix.issues) {
          if (issue.label.toLowerCase().includes(issueHint) && matrix.cells.has(`${rowKey}::${issue.key}`)) {
            return issue.key;
          }
        }
      }
      for (const issue of matrix.issues) {
        const list = matrix.cells.get(`${rowKey}::${issue.key}`);
        if (list?.some((item) => item.disposition.kind === "open")) return issue.key;
      }
      for (const issue of matrix.issues) {
        if (matrix.cells.has(`${rowKey}::${issue.key}`)) return issue.key;
      }
      return null;
    };

    for (const col of focusedCols) {
      if (matrix.rows.some((r) => r.key === col)) {
        const issueKey = findMatchingIssueInRow(col);
        if (issueKey) return { rowKey: col, issueKey };
      }
    }
    if (issueHint) {
      const matchedIssue = matrix.issues.find((i) => i.label.toLowerCase().includes(issueHint));
      if (matchedIssue) {
        for (const row of matrix.rows) {
          const list = matrix.cells.get(`${row.key}::${matchedIssue.key}`);
          if (list?.some((item) => item.disposition.kind === "open")) {
            return { rowKey: row.key, issueKey: matchedIssue.key };
          }
        }
        for (const row of matrix.rows) {
          if (matrix.cells.has(`${row.key}::${matchedIssue.key}`)) {
            return { rowKey: row.key, issueKey: matchedIssue.key };
          }
        }
      }
    }
    for (const row of matrix.rows) {
      for (const issue of matrix.issues) {
        const list = matrix.cells.get(`${row.key}::${issue.key}`);
        if (list?.some((item) => item.disposition.kind === "open")) {
          return { rowKey: row.key, issueKey: issue.key };
        }
      }
    }
    return matrix.defaultCell?.kind === "cell"
      ? { rowKey: matrix.defaultCell.rowKey, issueKey: matrix.defaultCell.issueKey }
      : null;
  }, [liveAgent, matrix]);

  return (
    <div className="flex min-w-0 flex-col gap-3.5">
      {/* Stale dependency warning (Spec §10.2) */}
      {staleEvaluated.length > 0 && (
        <Alert className="border-amber-500/35 bg-amber-500/10">
          <AlertTriangle className="text-amber-700 dark:text-amber-300" />
          <AlertTitle className="text-amber-950 dark:text-amber-100">
            {staleEvaluated.length} stale {staleEvaluated.length === 1 ? "finding" : "findings"} after data changes
          </AlertTitle>
          <AlertDescription className="text-amber-900/90 text-xs dark:text-amber-200/90">
            Approved cleaning steps modified columns referenced by{" "}
            {staleEvaluated.length === 1 ? "this finding" : "these findings"}. Unaffected findings remain valid.
          </AlertDescription>
        </Alert>
      )}

      {/* Compact Legend Filter Bar + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {filterPills.map((pill) => {
            const active = !showCoverage && effectiveFilterMode === pill.key;
            const bumped = justBumpedFilters.has(pill.key);
            return (
              <motion.button
                key={pill.key}
                type="button"
                aria-pressed={active}
                animate={bumped && !reducedMotion ? { scale: [1, 1.09, 1] } : { scale: 1 }}
                transition={{ duration: 0.3 }}
                onClick={() => {
                  setShowCoverage(false);
                  setFilterMode(pill.key);
                }}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors",
                  active
                    ? "border-foreground/35 bg-secondary font-medium text-foreground"
                    : "border-border/80 bg-background text-muted-foreground hover:border-foreground/25 hover:text-foreground",
                  bumped && "border-emerald-500/45 bg-emerald-500/10 text-foreground",
                )}
              >
                {pill.dotClass && <span className={cn("size-1.5 shrink-0 rounded-full", pill.dotClass)} aria-hidden />}
                <span>{pill.label}</span>
                <span className="font-mono text-[11px] tabular-nums opacity-80">{pill.count}</span>
              </motion.button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {sortedSteps.length > 0 && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              aria-expanded={showRecipePreview}
              onClick={() => setShowRecipePreview((v) => !v)}
            >
              {showRecipePreview ? "Hide recipe" : `Recipe (${sortedSteps.length})`}
            </Button>
          )}
          <Button
            type="button"
            size="xs"
            variant={showCoverage ? "secondary" : "ghost"}
            onClick={() => setShowCoverage((v) => !v)}
          >
            {showCoverage ? "Back to matrix" : "Check coverage"}
          </Button>
          <Button type="button" size="xs" variant="outline" onClick={() => onSelectPhase("treat")}>
            Open Treat recipe
            <ArrowRight data-icon="inline-end" />
          </Button>
        </div>
      </div>

      {showRecipePreview && sortedSteps.length > 0 && (
        <div className="flex flex-col gap-1.5 rounded-xl border border-border/80 bg-card px-3.5 py-2.5 text-xs">
          <span className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
            Current recipe snapshot (read-only · {recipeStepCount} {recipeStepCount === 1 ? "step" : "steps"})
          </span>
          <ul className="divide-y divide-border/60">
            {sortedSteps.map((step, idx) => {
              const meta = stepStateMeta(step.state);
              return (
                <li key={step.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="font-mono text-[11px] text-muted-foreground">S{idx + 1}</span>
                    <span className="font-medium text-foreground">{stepKindLabel(step.kind)}</span>
                    <span className="truncate font-mono text-[11px] text-muted-foreground">
                      {step.columns.length > 0 ? step.columns.join(", ") : "Whole table"}
                    </span>
                  </span>
                  <Badge
                    variant="outline"
                    className="h-4.5 border-border bg-secondary/75 px-1.5 text-[10px] text-foreground/80"
                  >
                    {meta.label}
                  </Badge>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Main View: CoveragePanel or Column × Issue Matrix + Inspector */}
      {showCoverage ? (
        <CoveragePanel
          coverage={coverage}
          isLoading={false}
          isError={false}
          error={null}
          projectId={projectId}
          datasetId={datasetInfo?.datasetId}
          onErrorAction={() => undefined}
        />
      ) : matrix.rows.length === 0 || matrix.issues.length === 0 ? (
        <p className="rounded-xl border border-dashed py-8 text-center text-muted-foreground text-xs">
          No findings match this filter.
        </p>
      ) : (
        <section
          aria-label="Column by issue diagnosis matrix"
          className="overflow-hidden rounded-xl border border-border/80 bg-card"
        >
          {/* Matrix Header Caption + Live Classification Progress */}
          <div className="flex flex-col gap-2 border-b border-border/60 px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-foreground">Diagnosis board</span>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {counts.totalActive - counts.needsReview}/{counts.totalActive} classified
                </span>
                <span className="hidden text-[11px] text-muted-foreground sm:inline">
                  · Click any cell to inspect evidence below
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground tabular-nums">
                <span>
                  {matrix.rows.length} {matrix.rows.length === 1 ? "scope" : "scopes"} × {matrix.issues.length}{" "}
                  {matrix.issues.length === 1 ? "issue" : "issues"}
                </span>
                {headVersion && (
                  <span className="rounded border border-border bg-secondary/75 px-1.5 py-px font-mono text-[10px] text-foreground/80">
                    {versionLabel(headVersion)}
                  </span>
                )}
              </div>
            </div>

            {counts.totalActive > 0 && (
              <div className="flex flex-col gap-1.5">
                <div
                  className="flex h-1.5 w-full overflow-hidden rounded-full bg-amber-500/20"
                  role="progressbar"
                  aria-label="Diagnosis progress"
                  aria-valuenow={counts.totalActive - counts.needsReview}
                  aria-valuemin={0}
                  aria-valuemax={counts.totalActive}
                >
                  {counts.needsCleaning > 0 && (
                    <div
                      className="h-full bg-rose-500 transition-[width] duration-300"
                      style={{ width: `${(counts.needsCleaning / counts.totalActive) * 100}%` }}
                      title={`${counts.needsCleaning} needs cleaning`}
                    />
                  )}
                  {counts.treated > 0 && (
                    <div
                      className="h-full bg-emerald-500 transition-[width] duration-300"
                      style={{ width: `${(counts.treated / counts.totalActive) * 100}%` }}
                      title={`${counts.treated} treated`}
                    />
                  )}
                  {counts.signals > 0 && (
                    <div
                      className="h-full bg-teal-500 transition-[width] duration-300"
                      style={{ width: `${(counts.signals / counts.totalActive) * 100}%` }}
                      title={`${counts.signals} valid signals`}
                    />
                  )}
                  {counts.limitations > 0 && (
                    <div
                      className="h-full bg-slate-500 transition-[width] duration-300"
                      style={{ width: `${(counts.limitations / counts.totalActive) * 100}%` }}
                      title={`${counts.limitations} limitations`}
                    />
                  )}
                </div>

                {justChangedItems.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="font-medium text-[10.5px] text-emerald-700 dark:text-emerald-300">
                      Just classified:
                    </span>
                    {justChangedItems.slice(0, 3).map((item) => {
                      const col = item.finding.columns[0] ?? "Table-wide";
                      return (
                        <span
                          key={item.identityKey}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full px-2 py-px text-[10.5px] font-medium",
                            diagnoseMatrixCellClass(item.disposition.kind, 1),
                          )}
                        >
                          <span className="max-w-28 truncate font-mono">{col}</span>
                          <span className="opacity-70">→</span>
                          <span>{diagnoseShortLabel(item.disposition.kind)}</span>
                        </span>
                      );
                    })}
                    {justChangedItems.length > 3 && (
                      <span className="font-mono text-[10.5px] text-muted-foreground">
                        +{justChangedItems.length - 3} more
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Scrollable Scientific Heatmap */}
          <div className="overflow-x-auto px-3 py-2.5">
            <table className="w-full border-separate border-spacing-1 text-xs">
              <thead>
                <tr>
                  <th
                    scope="col"
                    className="sticky left-0 z-10 w-44 min-w-36 bg-card pr-2 pb-1.5 text-left align-bottom font-medium text-[11px] text-muted-foreground"
                  >
                    Column / Scope
                  </th>
                  {matrix.issues.map((issue, idx) => {
                    const isSelectedCol = activeSelection?.kind === "issue" && activeSelection.issueKey === issue.key;
                    const isHoveredCol = hoveredCoord?.issueKey === issue.key;
                    const bestKind = highestPriorityDisposition(issue.items);
                    const isSplitBoundary = idx === matrix.splitAfterActionableIdx;
                    return (
                      <th
                        key={issue.key}
                        scope="col"
                        className={cn(
                          "min-w-[4.25rem] pb-1.5 text-center align-bottom",
                          isSplitBoundary && "border-l border-border/80 pl-2",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => setSelection({ kind: "issue", issueKey: issue.key })}
                          title={`${issue.label} (${issue.items.length}) — click to inspect all`}
                          className={cn(
                            "mx-auto flex w-full cursor-pointer flex-col items-center gap-0.5 rounded-md px-1 py-1 text-center transition-colors",
                            isSelectedCol
                              ? "bg-secondary font-semibold text-foreground"
                              : isHoveredCol
                                ? "bg-secondary/60 font-medium text-foreground"
                                : "font-medium text-muted-foreground hover:bg-secondary/50 hover:text-foreground",
                          )}
                        >
                          <span className="whitespace-nowrap text-[10.5px] leading-tight">
                            {shortIssueLabel(issue.label)}
                          </span>
                          <span
                            className={cn(
                              "font-mono text-[9.5px] tabular-nums",
                              bestKind === "error_unfixed"
                                ? "text-rose-700 dark:text-rose-400"
                                : bestKind === "open"
                                  ? "text-amber-700 dark:text-amber-400"
                                  : bestKind === "signal"
                                    ? "text-teal-700 dark:text-teal-400"
                                    : "text-muted-foreground/75",
                            )}
                          >
                            {issue.items.length}
                          </span>
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody>
                {matrix.rows.map((row, rowIdx) => {
                  const isSelectedRow = activeSelection?.kind === "row" && activeSelection.rowKey === row.key;
                  const rowHasSelectedCell = activeSelection?.kind === "cell" && activeSelection.rowKey === row.key;
                  const isHoveredRow = hoveredCoord?.rowKey === row.key;
                  const isAgentRow = liveCursorCoord?.rowKey === row.key;
                  const isCriticRow = isAgentRow && liveAgent?.actor === "critic";
                  return (
                    <motion.tr
                      key={row.key}
                      initial={reducedMotion ? false : { opacity: 0, y: 5 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { duration: 0.22, delay: Math.min(rowIdx, 14) * 0.025, ease: [0.16, 1, 0.3, 1] }
                      }
                    >
                      <th scope="row" className="sticky left-0 z-10 bg-card pr-2 text-left font-normal">
                        <button
                          type="button"
                          onClick={() => setSelection({ kind: "row", rowKey: row.key })}
                          title={`Inspect all ${row.items.length} findings for ${row.label}`}
                          className={cn(
                            "flex h-7 w-full cursor-pointer items-center justify-between gap-2 rounded-md px-1.5 text-left transition-colors",
                            isAgentRow
                              ? isCriticRow
                                ? "bg-violet-500/12 font-semibold text-violet-900 dark:text-violet-200"
                                : "bg-sky-500/12 font-semibold text-sky-900 dark:text-sky-200"
                              : isSelectedRow
                                ? "bg-secondary font-semibold text-foreground"
                                : rowHasSelectedCell || isHoveredRow
                                  ? "bg-secondary/55 font-medium text-foreground"
                                  : "text-foreground/85 hover:bg-secondary/45",
                          )}
                        >
                          <span
                            className={cn(
                              "truncate text-[11px]",
                              row.isTableWide ? "italic text-muted-foreground" : "font-mono",
                            )}
                          >
                            {row.label}
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                            {row.items.length}
                          </span>
                        </button>
                      </th>

                      {matrix.issues.map((issue, idx) => {
                        const cellItems = matrix.cells.get(`${row.key}::${issue.key}`);
                        const isSelectedCell =
                          activeSelection?.kind === "cell" &&
                          activeSelection.rowKey === row.key &&
                          activeSelection.issueKey === issue.key;
                        const isColHighlighted =
                          (activeSelection?.kind === "issue" && activeSelection.issueKey === issue.key) ||
                          hoveredCoord?.issueKey === issue.key;
                        const isRowHighlighted = isSelectedRow || rowHasSelectedCell || isHoveredRow || isAgentRow;
                        const isSplitBoundary = idx === matrix.splitAfterActionableIdx;

                        if (!cellItems || cellItems.length === 0) {
                          return (
                            <td
                              key={issue.key}
                              className={cn("p-0", isSplitBoundary && "border-l border-border/80 pl-2")}
                            >
                              <div
                                className={cn(
                                  "h-7 w-full rounded-md transition-colors",
                                  isColHighlighted || isRowHighlighted
                                    ? "bg-secondary/80 dark:bg-secondary/45"
                                    : "bg-secondary/40 dark:bg-secondary/20",
                                )}
                              />
                            </td>
                          );
                        }

                        const cellKind = highestPriorityDisposition(cellItems);
                        const hasStale = cellItems.some((item) => item.stale);
                        const isAgentCell =
                          liveCursorCoord?.rowKey === row.key && liveCursorCoord?.issueKey === issue.key;
                        const isJustChanged = cellItems.some((item) => justChangedFindings.has(item.identityKey));

                        return (
                          <td
                            key={issue.key}
                            className={cn("p-0", isSplitBoundary && "border-l border-border/80 pl-2")}
                          >
                            <motion.button
                              type="button"
                              aria-pressed={isSelectedCell}
                              aria-label={`${issue.label} on ${row.label}: ${diagnoseShortLabel(cellKind)} (${cellItems.length})`}
                              title={`${issue.label} · ${row.label} — ${diagnoseShortLabel(cellKind)} (${cellItems.length})`}
                              animate={
                                isJustChanged && !reducedMotion
                                  ? { scale: [1.16, 1] }
                                  : isAgentCell && !reducedMotion
                                    ? { scale: 1.05 }
                                    : { scale: 1 }
                              }
                              transition={{ type: "spring", stiffness: 380, damping: 24 }}
                              onMouseEnter={() => setHoveredCoord({ rowKey: row.key, issueKey: issue.key })}
                              onMouseLeave={() => setHoveredCoord(null)}
                              onClick={() => setSelection({ kind: "cell", rowKey: row.key, issueKey: issue.key })}
                              className={cn(
                                "relative flex h-7 w-full cursor-pointer items-center justify-center rounded-md px-1.5 font-medium text-[10.5px] whitespace-nowrap tabular-nums transition-colors duration-300",
                                diagnoseMatrixCellClass(cellKind, cellItems.length),
                                isSelectedCell &&
                                  !isAgentCell &&
                                  "z-10 ring-2 ring-foreground ring-offset-1 ring-offset-card",
                                isAgentCell &&
                                  (liveAgent?.actor === "critic"
                                    ? "z-20 ring-2 ring-violet-500 ring-offset-1 ring-offset-card"
                                    : "z-20 ring-2 ring-sky-500 ring-offset-1 ring-offset-card"),
                                isJustChanged &&
                                  !isAgentCell &&
                                  "z-10 ring-2 ring-emerald-500 ring-offset-1 ring-offset-card",
                              )}
                            >
                              <span>{diagnoseCellLabel(cellKind, cellItems.length)}</span>
                              {isAgentCell && liveAgent && (
                                <AgentSpotlightBadge
                                  actor={liveAgent.actor}
                                  compact
                                  className="absolute -top-2.5 -right-1 z-30"
                                />
                              )}
                              {hasStale && !isAgentCell && (
                                <span
                                  className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-amber-300 ring-1 ring-card"
                                  aria-hidden
                                />
                              )}
                            </motion.button>
                          </td>
                        );
                      })}
                    </motion.tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Click-to-Inspect Evidence Panel */}
          {inspected && inspected.items.length > 0 && (
            <div className="border-t border-border/75 bg-secondary/20 px-4 py-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-[13px] text-foreground">{inspected.title}</span>
                  <span className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[11px] text-foreground/85">
                    {inspected.subtitle}
                  </span>
                  <Badge
                    variant="outline"
                    className={cn(
                      "h-5 px-2 text-[10.5px] font-medium",
                      diagnoseBadgeClass(highestPriorityDisposition(inspected.items)),
                    )}
                  >
                    {diagnoseShortLabel(highestPriorityDisposition(inspected.items))}
                  </Badge>
                </div>

                {inspected.columnToInspect && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => onInspectColumnInTable(inspected.columnToInspect as string)}
                  >
                    Inspect in Data table
                    <ArrowRight data-icon="inline-end" />
                  </Button>
                )}
              </div>

              <ul className="divide-y divide-border/60">
                {inspected.items.map((item) => {
                  const linkedStepLabel = item.disposition.stepId
                    ? (stepIndexById.get(item.disposition.stepId) ?? item.disposition.stepId)
                    : item.disposition.proposedStepId
                      ? (stepIndexById.get(item.disposition.proposedStepId) ?? item.disposition.proposedStepId)
                      : null;
                  const reason = item.disposition.reason ?? stripAgentPrefix(item.finding.reason);

                  return (
                    <li
                      key={`${item.finding.id}:${item.identityKey}`}
                      className="flex flex-col gap-1.5 py-2.5 first:pt-1 last:pb-0"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        {activeSelection?.kind === "row" && (
                          <span className="font-medium text-foreground">{item.kindLabel}</span>
                        )}
                        <span className="font-mono text-[11px] text-muted-foreground">{item.finding.check}</span>
                        {item.keyMetric && (
                          <Badge
                            variant="outline"
                            className="h-4.5 border-border bg-card px-1.5 font-mono text-[10px] text-foreground/85"
                          >
                            {item.keyMetric}
                          </Badge>
                        )}
                        <Badge
                          variant="outline"
                          className="h-4.5 border-border/80 bg-background px-1.5 font-mono text-[10px] text-muted-foreground"
                        >
                          {item.finding.part === "exploration" ? "exploration split" : "full table"}
                        </Badge>
                        {activeSelection?.kind !== "cell" && (
                          <Badge
                            variant="outline"
                            className={cn("h-4.5 px-1.5 text-[10px]", diagnoseBadgeClass(item.disposition.kind))}
                          >
                            {diagnoseShortLabel(item.disposition.kind)}
                          </Badge>
                        )}
                        {linkedStepLabel && (
                          <Badge variant="outline" className={cn("h-4.5 px-1.5 text-[10px]", dswTone.data)}>
                            {item.disposition.kind === "treated_by"
                              ? `Treated by ${linkedStepLabel}`
                              : `Proposed: ${linkedStepLabel}`}
                          </Badge>
                        )}
                        {item.stale && (
                          <Badge variant="outline" className={cn("h-4.5 px-1.5 text-[10px]", dswTone.attention)}>
                            Stale
                          </Badge>
                        )}
                      </div>

                      {reason ? (
                        <p className="text-foreground/85 leading-relaxed">{reason}</p>
                      ) : (
                        <p className="text-muted-foreground">
                          {item.disposition.kind === "undecidable"
                            ? "Recorded as a dataset limitation — no cleaning alteration required."
                            : item.disposition.kind === "signal"
                              ? "Preserved as a genuine domain signal."
                              : "No additional rationale recorded for this check."}
                        </p>
                      )}

                      {item.stale && item.staleReason && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-400">{item.staleReason}</p>
                      )}

                      {item.finding.columns.length > 0 && !inspected.columnToInspect && (
                        <div className="flex flex-wrap items-center gap-1 pt-0.5">
                          <span className="mr-0.5 text-[11px] text-muted-foreground">
                            {item.finding.columns.length === 1 ? "Column:" : "Columns:"}
                          </span>
                          {item.finding.columns.map((col) => (
                            <button
                              key={col}
                              type="button"
                              onClick={() => onInspectColumnInTable(col)}
                              className="cursor-pointer rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10.5px] text-foreground/85 transition-colors hover:border-foreground/30 hover:bg-secondary"
                            >
                              {col}
                            </button>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/* ============================================================================
 * 6 · TREAT — Data Preprocessing Protocol + Findings Access + Stale Versions
 * ========================================================================== */
function TreatScene({
  controller,
  liveAgent,
  onInspectColumnInTable,
}: {
  controller: DataSheetWorkspaceController;
  liveAgent?: LiveAgentChoreography;
  onInspectColumnInTable: (column: string) => void;
}) {
  const {
    sortedSteps,
    activeTreatStep,
    setSelectedStepId,
    headVersion,
    versionsList,
    progress,
    reducedMotion,
    onSelectPhase,
    canWrite,
    treatBusy,
    handleApproveStepsBatch,
  } = controller;

  const stepChangeEntries = useMemo(
    () => sortedSteps.map((step) => ({ key: step.id, sig: `${step.state}:${step.reviewer ?? ""}` })),
    [sortedSteps],
  );
  const justChangedSteps = useChangedKeys(stepChangeEntries, 1800);

  const [showLinkedFindings, setShowLinkedFindings] = useState(false);

  const stepCounts = useMemo(() => countSteps(sortedSteps), [sortedSteps]);
  const proposedSteps = useMemo(() => sortedSteps.filter((step) => step.state === "proposed"), [sortedSteps]);
  const batchEligibleSteps = useMemo(
    () => proposedSteps.filter((step) => step.step_class === "format" || step.step_class === "value"),
    [proposedSteps],
  );
  const highRiskProposedCount = proposedSteps.length - batchEligibleSteps.length;
  const activeVersionId = currentVersionId(versionsList, progress.clean_version);
  const versionTree = useMemo(
    () => buildVersionTree(versionsList, sortedSteps, activeVersionId),
    [versionsList, sortedSteps, activeVersionId],
  );
  const staleVersions = useMemo(() => versionTree.filter((node) => node.stale), [versionTree]);

  const evaluatedFindings = controller.evaluatedFindings;

  const findingById = useMemo(
    () => new Map(evaluatedFindings.map((item) => [item.finding.id, item])),
    [evaluatedFindings],
  );

  const diagnosePhaseMeta = progress.phases?.find((p) => p.key === "diagnose");
  const totalProblemsCount =
    evaluatedFindings.length > 0
      ? evaluatedFindings.filter((f) => f.disposition.kind !== "rejected").length
      : typeof diagnosePhaseMeta?.problems === "number"
        ? diagnosePhaseMeta.problems
        : 0;
  const openFindingsCount =
    evaluatedFindings.length > 0
      ? openIssues(evaluatedFindings).length
      : typeof diagnosePhaseMeta?.unclassified === "number"
        ? diagnosePhaseMeta.unclassified
        : 0;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {/* Cross-phase Findings Access Bar (Treat stays focused, findings stay one click away) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/20 px-3.5 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
          <span className="font-medium text-foreground">Diagnose findings</span>
          <span>
            {totalProblemsCount > 0
              ? `${totalProblemsCount} active · ${openFindingsCount} open`
              : "No active problem findings recorded"}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {evaluatedFindings.length > 0 && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              aria-expanded={showLinkedFindings}
              onClick={() => setShowLinkedFindings((v) => !v)}
            >
              {showLinkedFindings ? "Hide findings preview" : `Preview findings (${totalProblemsCount})`}
            </Button>
          )}
          <Button type="button" size="xs" variant="outline" onClick={() => onSelectPhase("diagnose")}>
            Open Diagnose findings
            <ArrowRight data-icon="inline-end" />
          </Button>
          {stepCounts.approved > 0 && (
            <Button type="button" size="xs" variant="ghost" onClick={() => onSelectPhase("verify")}>
              Verify table
              <ArrowRight data-icon="inline-end" />
            </Button>
          )}
        </div>
      </div>

      {showLinkedFindings && evaluatedFindings.length > 0 && (
        <div className="flex flex-col gap-1.5 rounded-xl border bg-card p-3 text-xs">
          <span className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
            Findings status snapshot (read-only)
          </span>
          <ul className="divide-y">
            {evaluatedFindings
              .filter((item) => item.disposition.kind !== "rejected")
              .slice(0, 8)
              .map((item) => (
                <li key={item.finding.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="font-medium text-foreground">{item.kindLabel}</span>
                    <span className="truncate font-mono text-[11px] text-muted-foreground">
                      {item.finding.columns.length > 0 ? item.finding.columns.join(", ") : "table"}
                    </span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    {item.stale && (
                      <Badge variant="outline" className={cn("h-4.5 px-1.5 text-[10px]", dswTone.attention)}>
                        Stale
                      </Badge>
                    )}
                    <Badge
                      variant="outline"
                      className={cn("h-4.5 px-1.5 text-[10px]", dispositionToneClass(item.disposition.kind))}
                    >
                      {item.disposition.label}
                    </Badge>
                  </div>
                </li>
              ))}
          </ul>
        </div>
      )}

      {/* Stale Clean Version Warning (Spec §10.2) */}
      {staleVersions.length > 0 && (
        <Alert className="border-amber-500/35 bg-amber-500/10">
          <AlertTriangle className="text-amber-700 dark:text-amber-300" />
          <AlertTitle className="text-amber-950 dark:text-amber-100">
            {staleVersions.length} stale clean {staleVersions.length === 1 ? "version" : "versions"}
          </AlertTitle>
          <AlertDescription className="text-amber-900/90 text-xs dark:text-amber-200/90">
            {staleVersions.map((node) => versionLabel(node.version)).join(", ")}{" "}
            {staleVersions.length === 1 ? "references" : "reference"} steps no longer approved in the Working Revision.
            Rebuild and re-verify before handoff.
          </AlertDescription>
        </Alert>
      )}

      {/* Batch Approval Bar for Guided review (Spec §2.1 & §9.3–9.4: safe format/value batch; rows/outcome kept individual) */}
      {canWrite && batchEligibleSteps.length >= 2 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] px-4 py-2.5 text-xs dark:border-amber-400/30 dark:bg-amber-400/[0.08]">
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="font-medium text-foreground">
              Batch approve {batchEligibleSteps.length} proposed format &amp; value steps
            </span>
            <span className="text-[11px] text-muted-foreground">
              {highRiskProposedCount > 0
                ? `${highRiskProposedCount} row or outcome ${highRiskProposedCount === 1 ? "step stays" : "steps stay"} separate for individual confirmation.`
                : "Applies all pending format and value steps in order and rebuilds the Working Revision."}
            </span>
          </div>
          <Button
            type="button"
            size="xs"
            disabled={treatBusy}
            onClick={() => void handleApproveStepsBatch(batchEligibleSteps.map((s) => s.id))}
            className="shrink-0 whitespace-nowrap"
          >
            {treatBusy ? <Spinner data-icon="inline-start" /> : <Check data-icon="inline-start" />}
            Approve {batchEligibleSteps.length} steps
          </Button>
        </div>
      )}

      {/* Live Visual Cleaning Recipe Chain */}
      {sortedSteps.length > 0 && (
        <div className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card px-3.5 py-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-foreground">Transformation pipeline</span>
            <span className="text-[11px] text-muted-foreground">Click any step node to inspect its column diff</span>
          </div>
          <ol className="flex flex-wrap items-center gap-1.5">
            <li className="inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-muted/40 px-2.5 py-1 font-mono text-[11px] text-muted-foreground">
              Raw v0
            </li>
            {sortedSteps.map((step, idx) => {
              const isSelected = activeTreatStep?.id === step.id;
              const isApproved = step.state === "approved";
              const isRejected = step.state === "rejected";
              const isInFold = step.state === "in_fold";
              const isSpotlit = Boolean(
                liveAgent?.working &&
                  (step.columns.some((col) => liveAgent.focusedColumns.includes(col)) ||
                    (liveAgent.focusedColumns.length === 0 &&
                      step.state === "proposed" &&
                      idx === sortedSteps.findIndex((s) => s.state === "proposed"))),
              );
              const isJustUpdated = justChangedSteps.has(step.id);
              return (
                <motion.li
                  key={step.id}
                  initial={reducedMotion ? false : { opacity: 0, scale: 0.92 }}
                  animate={
                    isJustUpdated && !reducedMotion ? { opacity: 1, scale: [1.08, 1] } : { opacity: 1, scale: 1 }
                  }
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { duration: 0.24, delay: Math.min(idx, 10) * 0.04, ease: [0.16, 1, 0.3, 1] }
                  }
                  className="inline-flex items-center gap-1.5"
                >
                  <span aria-hidden="true" className="text-muted-foreground/60">
                    →
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedStepId(step.id)}
                    className={cn(
                      "relative inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] transition-colors",
                      isSpotlit
                        ? liveAgent?.actor === "critic"
                          ? "border-violet-500/50 bg-violet-500/12 font-medium text-violet-950 ring-1 ring-violet-500/35 dark:text-violet-100"
                          : "border-sky-500/50 bg-sky-500/12 font-medium text-sky-950 ring-1 ring-sky-500/35 dark:text-sky-100"
                        : isJustUpdated
                          ? "border-emerald-500/50 bg-emerald-500/12 font-medium text-emerald-950 dark:text-emerald-100"
                          : isApproved
                            ? "border-teal-600/30 bg-teal-500/8 text-teal-900 dark:text-teal-200"
                            : isRejected
                              ? "border-border/70 bg-muted/40 text-muted-foreground line-through"
                              : isInFold
                                ? "border-sky-500/30 bg-sky-500/8 text-sky-900 dark:text-sky-200"
                                : "border-amber-500/35 bg-amber-500/8 text-amber-950 dark:text-amber-200",
                      isSelected && "ring-2 ring-foreground ring-offset-1 ring-offset-card",
                    )}
                  >
                    <span className="font-mono text-[10px] opacity-75">S{idx + 1}</span>
                    <span className="max-w-36 truncate font-medium">{stepKindLabel(step.kind)}</span>
                    {isApproved && <Check className="size-3 shrink-0" aria-hidden="true" />}
                    {isSpotlit && liveAgent && <AgentSpotlightBadge actor={liveAgent.actor} compact />}
                  </button>
                </motion.li>
              );
            })}
            {headVersion && (
              <li className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="text-muted-foreground/60">
                  →
                </span>
                <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 font-mono font-medium text-[11px] text-emerald-800 dark:text-emerald-300">
                  <GitBranch className="size-3" aria-hidden="true" />
                  {versionLabel(headVersion)}
                </span>
              </li>
            )}
          </ol>
        </div>
      )}

      {/* Main Preprocessing Protocol Table */}
      <div className="flex w-full flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="font-serif font-medium text-base text-foreground">Table · Data preprocessing protocol</h3>
            <p className="mt-0.5 text-muted-foreground text-xs">
              Reproducible cleaning recipe linking findings, decision rationale, approval record, and row-locality
              checks.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-muted-foreground text-xs">
            <span>
              {stepCounts.approved} approved · {stepCounts.proposed} proposed
              {stepCounts.inFold > 0 ? ` · ${stepCounts.inFold} in-fold` : ""}
              {stepCounts.rejected > 0 ? ` · ${stepCounts.rejected} rejected` : ""}
            </span>
            {headVersion && (
              <span className="inline-flex items-center gap-1.5">
                <GitBranch className="size-3.5" aria-hidden />
                <strong className="font-medium text-foreground">{versionLabel(headVersion)}</strong>
              </span>
            )}
          </div>
        </div>

        {sortedSteps.length === 0 ? (
          <p className="border-y py-4 text-muted-foreground text-xs leading-relaxed">
            No preprocessing transformations recorded yet. When findings are classified as errors in Diagnose, proposed
            cleaning steps appear here with cell-level diff previews.
          </p>
        ) : (
          <div className="overflow-x-auto border-y border-foreground/20">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-foreground/15 font-mono text-[10.5px] text-muted-foreground uppercase tracking-wider">
                  <th className="py-2 pr-3 font-medium">#</th>
                  <th className="py-2 pr-4 font-medium">Operation &amp; tier</th>
                  <th className="py-2 pr-4 font-medium">Target &amp; findings</th>
                  <th className="py-2 pr-4 font-medium">Decision &amp; approval</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 text-right font-medium">Diff</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {sortedSteps.map((step, idx) => {
                  const isSelected = activeTreatStep?.id === step.id;
                  const isApproved = step.state === "approved";
                  const isRejected = step.state === "rejected";
                  const isInFold = step.state === "in_fold";
                  const isSpotlit = Boolean(
                    liveAgent?.working && step.columns.some((col) => liveAgent.focusedColumns.includes(col)),
                  );
                  const isJustUpdated = justChangedSteps.has(step.id);
                  const locality = summarizeLocality(step.locality, step.step_class);
                  const tierLabel = STEP_CLASS_LABELS[step.step_class] ?? step.step_class;

                  return (
                    <motion.tr
                      key={step.id}
                      initial={reducedMotion ? false : { opacity: 0, y: 5 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { duration: 0.22, delay: Math.min(idx, 12) * 0.03, ease: [0.16, 1, 0.3, 1] }
                      }
                      onClick={() => setSelectedStepId(step.id)}
                      className={cn(
                        "cursor-pointer transition-colors hover:bg-muted/35",
                        isSpotlit && (liveAgent?.actor === "critic" ? "bg-violet-500/[0.08]" : "bg-sky-500/[0.08]"),
                        isJustUpdated && !isSpotlit && "bg-emerald-500/[0.08]",
                        isSelected && !isSpotlit && !isJustUpdated && "bg-muted/50",
                      )}
                    >
                      <td className="py-2.5 pr-3 align-top font-mono text-muted-foreground tabular-nums">S{idx + 1}</td>
                      <td className="py-2.5 pr-4 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-foreground whitespace-nowrap">
                            {stepKindLabel(step.kind)}
                          </span>
                          <Badge variant="outline" className="h-4.5 px-1.5 font-mono text-[10px] text-muted-foreground">
                            {tierLabel}
                          </Badge>
                          {isSpotlit && liveAgent && <AgentSpotlightBadge actor={liveAgent.actor} compact />}
                          {isJustUpdated && !isSpotlit && (
                            <Badge variant="outline" className={cn("h-4 px-1.5 text-[9.5px]", dswTone.complete)}>
                              Updated
                            </Badge>
                          )}
                        </div>
                        <span className="mt-0.5 block font-normal text-[10.5px] text-muted-foreground">
                          by {step.proposed_by} · {locality.title}
                        </span>
                      </td>
                      <td className="max-w-52 py-2.5 pr-4 align-top">
                        <div className="font-mono text-[11px] text-foreground/90">
                          {step.columns.length > 0 ? step.columns.join(", ") : "Whole table"}
                        </div>
                        {step.findings.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {step.findings.slice(0, 3).map((fid) => {
                              const resolved = findingById.get(fid);
                              return (
                                <Badge
                                  key={fid}
                                  variant="secondary"
                                  className="h-4.5 px-1.5 font-mono text-[10px]"
                                  title={fid}
                                >
                                  {resolved ? resolved.kindLabel : fid.slice(0, 10)}
                                </Badge>
                              );
                            })}
                            {step.findings.length > 3 && (
                              <span className="font-mono text-[10px] text-muted-foreground">
                                +{step.findings.length - 3}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="max-w-xs py-2.5 pr-4 align-top leading-relaxed">
                        <p className="text-foreground/90">{step.reason || "—"}</p>
                        {step.reviewer && (
                          <p className="mt-1 text-[10.5px] text-muted-foreground">
                            {isRejected ? "Rejected" : "Approved"} by <span className="font-mono">{step.reviewer}</span>
                            {step.review_reason ? ` — ${step.review_reason}` : ""}
                          </p>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 align-top whitespace-nowrap font-mono text-[11px]">
                        <span
                          className={cn(
                            isApproved
                              ? "text-teal-700 dark:text-teal-400"
                              : isRejected
                                ? "text-rose-700 line-through dark:text-rose-400"
                                : isInFold
                                  ? "text-sky-700 dark:text-sky-400"
                                  : "text-amber-700 dark:text-amber-400",
                          )}
                        >
                          {isApproved ? "Applied" : isRejected ? "Rejected" : isInFold ? "In fold" : "Proposed"}
                        </span>
                      </td>
                      <td className="py-2.5 text-right align-top whitespace-nowrap">
                        {step.columns[0] ? (
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedStepId(step.id);
                              onInspectColumnInTable(step.columns[0]);
                            }}
                            className="h-6 px-2 font-mono text-[11px]"
                          >
                            Inspect
                          </Button>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                    </motion.tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Compact Clean Version Lineage Strip */}
        {versionTree.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-muted-foreground">
            <span className="font-medium text-foreground">Recorded versions:</span>
            {versionTree.map((node) => (
              <span
                key={node.version.id}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono",
                  node.isCurrent && "border-foreground/30 bg-muted/50 text-foreground",
                  node.stale && "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300",
                )}
              >
                <span>{versionLabel(node.version)}</span>
                <span className="text-muted-foreground">
                  {intFmt.format(node.version.rows)}×{node.version.columns}
                </span>
                <span className="text-muted-foreground">{shortHash(node.version.recipe_sha256, 7)}</span>
                {node.isCurrent && <span className="text-[10px] font-sans font-medium">current</span>}
                {node.stale && <span className="text-[10px] font-sans font-medium">stale</span>}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
 * 7 · EXPLORE — Live EDA Charts Grid + Features & Patterns
 * ========================================================================== */
function ExploreScene({
  controller,
  liveAgent,
}: {
  controller: DataSheetWorkspaceController;
  liveAgent?: LiveAgentChoreography;
}) {
  const {
    projectId,
    workspaceId,
    datasetInfo,
    checked,
    edaStory,
    edaRunning,
    canWrite,
    handleRunEda,
    outcomeView,
    outcomeUnlocked,
    declaredOutcome,
    previewRows,
  } = controller;

  const chartColumns = useMemo(() => {
    const types = new Map(controller.schema?.columns.map((column) => [column.name, column.type]));
    return controller.columns.map((name) => ({ name, type: types.get(name) }));
  }, [controller.columns, controller.schema?.columns]);

  const charts: EdaItem[] = useMemo(
    () => (edaStory ? [...edaStory.items, ...edaStory.more].filter((item) => !item.gated && item.spec) : []),
    [edaStory],
  );
  const visibleCharts = useMemo(() => charts.slice(0, 8), [charts]);
  const chartChangeEntries = useMemo(
    () =>
      visibleCharts.map((item) => ({
        key: `${item.layer}:${item.kind}:${item.title}`,
        sig: item.explanation.see,
      })),
    [visibleCharts],
  );
  const justAddedCharts = useChangedKeys(chartChangeEntries, 1800);

  // Build ordered guided walkthrough steps for Run EDA (scrolls smoothly through each discovery)
  const tourSteps = useMemo(() => {
    if (!edaStory) return [] as { id: string; label: string; delayMs: number }[];
    const list: { id: string; label: string; delayMs: number }[] = [
      { id: "corr", label: "Pairwise correlations", delayMs: 1150 },
    ];
    if (outcomeView) {
      list.push({ id: "outcome", label: outcomeView.item.title, delayMs: 1300 });
    }
    visibleCharts.forEach((item, idx) => {
      list.push({ id: `chart:${idx}`, label: item.title, delayMs: 950 });
    });
    list.push({ id: "patterns", label: "Features & patterns", delayMs: 1200 });
    return list;
  }, [edaStory, outcomeView, visibleCharts]);

  const [tourStep, setTourStep] = useState<number | null>(null);
  const userScrolledRef = useRef(false);
  const pendingTourRef = useRef(false);
  const prevHasStoryRef = useRef(Boolean(edaStory));
  const prevEdaRunningRef = useRef(edaRunning);

  const corrRef = useRef<HTMLDivElement>(null);
  const outcomeRef = useRef<HTMLElement>(null);
  const chartRefs = useRef<Record<number, HTMLElement | null>>({});
  const patternsRef = useRef<HTMLDivElement>(null);

  const startTour = useCallback(() => {
    if (controller.reducedMotion || tourSteps.length === 0) return;
    userScrolledRef.current = false;
    setTourStep(0);
  }, [controller.reducedMotion, tourSteps.length]);

  const skipTour = useCallback(() => {
    setTourStep(null);
  }, []);

  // Auto-trigger guided walkthrough ONLY when Run EDA finishes live in this session or while the agent
  // is actively running Explore — never on F5 / reopening an already-completed EDA page.
  useEffect(() => {
    const hasStory = Boolean(edaStory);
    const justFinishedRun = prevEdaRunningRef.current && !edaRunning && hasStory;
    const arrivedWhileWorking = !prevHasStoryRef.current && hasStory && Boolean(liveAgent?.working);
    prevHasStoryRef.current = hasStory;
    prevEdaRunningRef.current = edaRunning;

    if (
      (justFinishedRun || arrivedWhileWorking || (pendingTourRef.current && !edaRunning && hasStory)) &&
      !controller.reducedMotion
    ) {
      pendingTourRef.current = false;
      userScrolledRef.current = false;
      setTourStep(0);
    }
  }, [edaStory, edaRunning, controller.reducedMotion, liveAgent?.working]);

  // Pause auto-scroll if the user manually scrolls with wheel/touch, while continuing reveal
  useEffect(() => {
    if (tourStep === null) return;
    const onUserScroll = () => {
      userScrolledRef.current = true;
    };
    window.addEventListener("wheel", onUserScroll, { passive: true });
    window.addEventListener("touchstart", onUserScroll, { passive: true });
    return () => {
      window.removeEventListener("wheel", onUserScroll);
      window.removeEventListener("touchstart", onUserScroll);
    };
  }, [tourStep]);

  // Advance walkthrough step by step and smoothly scroll the newly spotlighted section into view
  useEffect(() => {
    if (tourStep === null) return;
    const current = tourSteps[tourStep];
    if (!current) {
      setTourStep(null);
      return;
    }

    const frame = requestAnimationFrame(() => {
      if (userScrolledRef.current) return;
      let target: HTMLElement | null = null;
      if (current.id === "corr") target = corrRef.current;
      else if (current.id === "outcome") target = outcomeRef.current;
      else if (current.id === "patterns") target = patternsRef.current;
      else if (current.id.startsWith("chart:")) {
        const idx = Number(current.id.slice(6));
        target = chartRefs.current[idx] ?? null;
      }
      target?.scrollIntoView({ behavior: "smooth", block: "center" });
    });

    const timer = window.setTimeout(() => {
      setTourStep((prev) => {
        if (prev === null) return null;
        return prev + 1 < tourSteps.length ? prev + 1 : null;
      });
    }, current.delayMs);

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [tourStep, tourSteps]);

  const activeTourEntry = tourStep !== null ? (tourSteps[tourStep] ?? null) : null;
  const activeTourId = activeTourEntry?.id ?? null;
  const stepIndexOf = (id: string) => tourSteps.findIndex((s) => s.id === id);
  const isRevealed = (id: string) => {
    if (tourStep === null) return true;
    const idx = stepIndexOf(id);
    return idx === -1 || tourStep >= idx;
  };

  const handleRunEdaWithTour = () => {
    if (!controller.reducedMotion) {
      pendingTourRef.current = true;
    }
    void handleRunEda();
  };

  return (
    <div className="min-w-0">
      <div className="flex w-full flex-col gap-5">
        {/* Look Ledger, Holdout Guardrail & Primary Run EDA Action */}
        <section
          aria-label="Look ledger and exploration status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-card px-4 py-2.5 text-xs"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Badge
              variant="secondary"
              className={cn("h-5 gap-1 text-[10.5px]", controller.sealed ? dswTone.complete : dswTone.attention)}
            >
              {controller.sealed ? (
                <ShieldCheck className="size-3" aria-hidden />
              ) : (
                <Lock className="size-3" aria-hidden />
              )}
              {controller.sealed
                ? controller.exploratoryOnly
                  ? "Explore only (no holdout)"
                  : "Holdout sealed"
                : "Not sealed yet"}
            </Badge>

            <Badge
              variant="outline"
              className={cn(
                "h-5 gap-1 font-mono text-[10.5px]",
                outcomeUnlocked
                  ? "border-sky-600/35 bg-sky-500/8 text-sky-800 dark:text-sky-300"
                  : "border-border bg-secondary/75 text-foreground/80",
              )}
            >
              <Eye className="size-3" aria-hidden />
              {controller.recordedLooksCount > 0
                ? `${controller.recordedLooksCount} ${controller.recordedLooksCount === 1 ? "look" : "looks"} logged`
                : "0 outcome looks"}
            </Badge>

            {activeTourEntry && tourStep !== null ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-800 dark:text-sky-200">
                <span className="size-1.5 animate-pulse rounded-full bg-sky-500" aria-hidden />
                <span className="font-mono tabular-nums">
                  {tourStep + 1}/{tourSteps.length}
                </span>
                <span className="max-w-52 truncate">{activeTourEntry.label}</span>
              </span>
            ) : outcomeUnlocked && outcomeView ? (
              <span className="text-muted-foreground">
                {isExploratoryLook(outcomeView.prediction) ? (
                  <>
                    <strong className="font-medium text-foreground">Exploratory</strong> — no prior prediction recorded
                  </>
                ) : (
                  <>
                    <strong className="font-medium text-foreground">Prediction logged</strong>
                    {outcomeView.prediction?.expected?.length ? ` (${outcomeView.prediction.expected.join(", ")})` : ""}
                  </>
                )}
              </span>
            ) : !outcomeUnlocked && declaredOutcome ? (
              <span className="text-muted-foreground">
                Outcome <strong className="font-mono text-foreground">{declaredOutcome}</strong> stays gated until you
                open it (prediction optional).
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {declaredOutcome && (
              <span className="rounded border border-border bg-secondary/75 px-1.5 py-0.5 font-mono text-[10.5px] text-foreground/85">
                Target: {declaredOutcome}
              </span>
            )}
            {activeTourEntry ? (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={skipTour}
                className="h-7 shrink-0 whitespace-nowrap gap-1 text-xs"
              >
                <FastForward className="size-3" aria-hidden />
                Skip
              </Button>
            ) : edaStory && !edaRunning && !controller.reducedMotion && tourSteps.length > 1 ? (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={startTour}
                className="h-7 shrink-0 whitespace-nowrap gap-1 text-muted-foreground text-xs hover:text-foreground"
              >
                <Play className="size-3" aria-hidden />
                Replay tour
              </Button>
            ) : null}
            {canWrite && (
              <Button
                type="button"
                size="xs"
                variant={edaStory ? "outline" : "default"}
                disabled={edaRunning}
                onClick={handleRunEdaWithTour}
                className="h-7 shrink-0 whitespace-nowrap text-xs"
              >
                {edaRunning ? (
                  <Spinner data-icon="inline-start" className="size-3" />
                ) : (
                  <BarChart3 data-icon="inline-start" className="size-3" />
                )}
                {edaRunning ? "Running EDA…" : edaStory ? "Re-run EDA" : "Run EDA"}
              </Button>
            )}
          </div>
        </section>

        <div
          ref={corrRef}
          className={cn(
            "rounded-xl transition-all duration-300",
            activeTourId === "corr" && "ring-2 ring-sky-500/40 ring-offset-2 ring-offset-background",
          )}
        >
          <CorrelationHeatmap
            key={datasetInfo?.versionId ?? workspaceId}
            columns={chartColumns}
            rows={previewRows}
            forbiddenColumns={controller.forbiddenColumns}
          />
        </div>

        {!edaStory ? (
          edaRunning ? (
            <DswEdaBlueprint
              columnCount={chartColumns.length}
              declaredOutcome={declaredOutcome}
              reducedMotion={controller.reducedMotion}
            />
          ) : (
            <p className="flex items-center gap-2 text-muted-foreground text-xs">
              <BarChart3 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span>
                Run EDA above to compute full exploration-split distributions, feature patterns, and outcome relations
                without peeking at your sealed holdout.
              </span>
            </p>
          )
        ) : (
          <>
            {outcomeView && isRevealed("outcome") && (
              <motion.figure
                ref={outcomeRef}
                initial={controller.reducedMotion ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                className={cn(
                  "flex flex-col gap-2.5 border-b pb-5 transition-all duration-300",
                  activeTourId === "outcome" && "rounded-xl border border-sky-500/45 bg-sky-500/[0.04] p-4",
                )}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <figcaption className="flex flex-wrap items-center gap-2 font-serif font-medium text-base text-foreground">
                    <span>Figure 2 · {outcomeView.item.title}</span>
                    {activeTourId === "outcome" && (
                      <Badge variant="outline" className={cn("h-4.5 px-1.5 font-sans text-[10px]", dswTone.analysis)}>
                        Inspecting
                      </Badge>
                    )}
                  </figcaption>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    Recorded look #{Math.max(1, controller.recordedLooksCount)}
                  </span>
                </div>
                <EdaChartRenderer spec={outcomeView.item.spec} />
              </motion.figure>
            )}

            {!outcomeUnlocked && declaredOutcome && (
              <motion.div
                initial={controller.reducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                className="flex items-center gap-2 border-b pb-3 text-muted-foreground text-xs"
              >
                <Lock className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span>
                  Outcome relations for <strong className="font-mono text-foreground">{declaredOutcome}</strong> stay
                  locked until you record an expectation or note.
                </span>
              </motion.div>
            )}

            {visibleCharts.length > 0 && isRevealed("chart:0") && (
              <div className="grid grid-cols-1 gap-x-8 gap-y-6 xl:grid-cols-2">
                {visibleCharts.map((item, idx) => {
                  const stepId = `chart:${idx}`;
                  if (!isRevealed(stepId)) return null;
                  const chartKey = `${item.layer}:${item.kind}:${item.title}`;
                  const haystack = `${item.title} ${item.explanation.see}`.toLowerCase();
                  const isTourActive = activeTourId === stepId;
                  const isSpotlit =
                    isTourActive ||
                    Boolean(
                      liveAgent?.working &&
                        (liveAgent.focusedColumns.some((col) => haystack.includes(col.toLowerCase())) ||
                          (liveAgent.focusedColumns.length === 0 && idx === 0)),
                    );
                  const isNew = !isTourActive && justAddedCharts.has(chartKey);
                  return (
                    <motion.figure
                      key={chartKey}
                      ref={(el) => {
                        chartRefs.current[idx] = el;
                      }}
                      initial={controller.reducedMotion ? false : { opacity: 0, y: 14, scale: 0.99 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                      className={cn(
                        "flex flex-col gap-2 border-t pt-4 transition-all duration-300",
                        isSpotlit && "rounded-xl border border-sky-500/45 bg-sky-500/[0.04] p-3.5",
                        isNew && !isSpotlit && "rounded-xl border border-emerald-500/40 bg-emerald-500/[0.04] p-3.5",
                      )}
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <figcaption className="flex flex-wrap items-center gap-1.5 font-serif font-medium text-sm text-foreground">
                          <span>
                            Figure {idx + (outcomeView ? 3 : 2)} · {item.title}
                          </span>
                          {isTourActive ? (
                            <Badge
                              variant="outline"
                              className={cn("h-4 px-1.5 font-sans text-[9.5px]", dswTone.analysis)}
                            >
                              Inspecting
                            </Badge>
                          ) : isSpotlit && liveAgent ? (
                            <AgentSpotlightBadge actor={liveAgent.actor} compact />
                          ) : isNew ? (
                            <Badge variant="outline" className={cn("h-4 px-1.5 text-[9.5px]", dswTone.complete)}>
                              New
                            </Badge>
                          ) : null}
                        </figcaption>
                        <span className="font-mono text-[10.5px] text-muted-foreground uppercase">{item.kind}</span>
                      </div>
                      <p className="text-muted-foreground text-xs leading-relaxed">{item.explanation.see}</p>
                      {item.spec && <EdaChartRenderer spec={item.spec} />}
                      {item.explanation.why && (
                        <p className="text-[11px] text-muted-foreground italic">{item.explanation.why}</p>
                      )}
                    </motion.figure>
                  );
                })}
              </div>
            )}
          </>
        )}

        {Boolean(edaStory) && isRevealed("patterns") && (
          <motion.div
            ref={patternsRef}
            initial={controller.reducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            className={cn(
              "rounded-xl transition-all duration-300",
              activeTourId === "patterns" && "ring-2 ring-sky-500/40 ring-offset-2 ring-offset-background",
            )}
          >
            <FeaturesPatternsPanel
              projectId={projectId}
              workspaceId={workspaceId}
              datasetId={datasetInfo?.datasetId}
              checked={checked}
            />
          </motion.div>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
 * 8 · VALIDATE — Audit Matrix Heatmap + Limitations Bar Chart + Inspector
 * ========================================================================== */
const READINESS_CONDITION_LABELS: Record<string, string> = {
  data_version: "Raw version verified",
  outcome_named: "Outcome column declared",
  verified_clean: "Clean check summary recorded",
  outcome_checked: "Outcome checked after seal",
  outcome_declared_first: "Outcome declared before code",
  leakage_checked: "Leakage check completed",
  phase_exits_met: "Phase exit gates satisfied",
  timing_answered: "Timing rules resolved",
  confirmatory_seal: "Confirmatory holdout sealed",
  seal_before_looks: "Sealed before any looks",
  unit_known: "Observation unit settled",
  seal_fits_time_order: "Time-ordered split respected",
  units_kept_together: "Groups kept intact across split",
};

function humanizeReadinessCondition(name: string): string {
  const mapped = READINESS_CONDITION_LABELS[name];
  if (mapped) return mapped;
  const cleaned = name.replaceAll("_", " ").trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : name;
}

type VerifyMatrixTileTone = "passed" | "failed" | "stale" | "idle";

interface VerifyMatrixItem {
  id: string;
  group: string;
  title: string;
  rawKey?: string;
  tone: VerifyMatrixTileTone;
  statusLabel: string;
  description: string;
  facts?: { label: string; value: string; mono?: boolean }[];
  problem?: string;
  isCodeGate?: boolean;
}

type VerifyInspectorTarget = { kind: "check"; id: string } | { kind: "limitation"; title: string };

function verifyMatrixCellClass(tone: VerifyMatrixTileTone): string {
  switch (tone) {
    case "passed":
      return "bg-teal-700/80 text-white hover:bg-teal-700 dark:bg-teal-400/80 dark:text-teal-950";
    case "failed":
      return "bg-rose-700/85 text-white hover:bg-rose-700 dark:bg-rose-400/85 dark:text-rose-950";
    case "stale":
      return "bg-amber-500/80 text-white hover:bg-amber-500 dark:bg-amber-400/80 dark:text-amber-950";
    case "idle":
      return "bg-slate-300/75 text-slate-700 hover:bg-slate-300 dark:bg-slate-700/80 dark:text-slate-200";
  }
}

function verifyStatusBadgeClass(tone: VerifyMatrixTileTone): string {
  switch (tone) {
    case "passed":
      return "border-teal-700/25 bg-teal-500/8 text-teal-800 dark:border-teal-400/30 dark:text-teal-300";
    case "failed":
      return "border-rose-700/25 bg-rose-500/8 text-rose-800 dark:border-rose-400/30 dark:text-rose-300";
    case "stale":
      return "border-amber-600/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/30 dark:text-amber-300";
    case "idle":
      return "border-border bg-secondary/75 text-foreground/75";
  }
}

function tileToneFromCheckState(state: VerifyCheckTileState): { tone: VerifyMatrixTileTone; label: string } {
  switch (state) {
    case "passed":
      return { tone: "passed", label: "Passed" };
    case "failed":
      return { tone: "failed", label: "Needs action" };
    case "stale_passed":
      return { tone: "stale", label: "Stale · re-run" };
    case "unverified_detail":
      return { tone: "idle", label: "Not loaded" };
    case "not_run":
      return { tone: "idle", label: "Not run" };
  }
}

function ValidateScene({
  controller,
  liveAgent,
  onInspectColumnInTable,
}: {
  controller: DataSheetWorkspaceController;
  liveAgent?: LiveAgentChoreography;
  onInspectColumnInTable: (column: string) => void;
}) {
  const {
    projectId,
    workspaceId,
    datasetInfo,
    checked,
    canWrite,
    progress,
    handoff,
    versionsList,
    sortedSteps,
    headVersion,
    verifyView,
    verifyResult,
    verifyEarlier,
    verifyRunning,
    handleRunVerify,
    setInspector,
    onSelectPhase,
  } = controller;

  const [showAllLimitations, setShowAllLimitations] = useState(false);
  const [selected, setSelected] = useState<VerifyInspectorTarget | null>(null);
  const revealStage = useProgressiveReveal(
    `${workspaceId}:verify`,
    2,
    controller.reducedMotion,
    480,
    Boolean(liveAgent?.working),
  );

  const critiqueQuery = useApiQuery(
    dswCritiqueKey(projectId, workspaceId),
    async (signal) => (await dswFindingsCoverageCardsCritique.getCritique(projectId, workspaceId, signal)).data,
    {
      enabled: checked,
      silentErrorCodes: ["DATA_REFUSED", "NOT_SEALED", "DATASET_FILE_MISSING", "NOT_FOUND"],
      refetchOnWindowFocus: false,
      refetchInterval: (query) => (query.state.data?.state === "running" ? 4000 : false),
    },
  );

  const liveCritiqueState = critiqueQuery.data?.state ?? progress.critique ?? null;

  const verifyState = useMemo(
    () =>
      deriveVerifySceneState({
        verifyView,
        verifyResult,
        verifyEarlier,
        readiness:
          progress.readiness ?? (handoff?.clean_version?.id === progress.clean_version ? handoff?.readiness : null),
        critiqueState: liveCritiqueState,
        progressCleanVersion: progress.clean_version,
        versionsList,
        sortedSteps,
      }),
    [
      verifyView,
      verifyResult,
      verifyEarlier,
      handoff?.readiness,
      handoff?.clean_version?.id,
      progress.readiness,
      progress.clean_version,
      liveCritiqueState,
      versionsList,
      sortedSteps,
    ],
  );

  const evaluatedFindings = controller.evaluatedFindings;
  const remainingOpenIssues = useMemo(() => openIssues(evaluatedFindings), [evaluatedFindings]);

  const { checks, readiness, limitations } = verifyState;
  const hasAnyVerification = checks.status !== "not_run";

  // Build unified Audit Matrix rows (Code Gates + Exploration + Analysis + Confirmation)
  const matrixRows = useMemo(() => {
    const rows: {
      key: string;
      label: string;
      passed: number;
      total: number;
      items: VerifyMatrixItem[];
    }[] = [];

    const codeItems: VerifyMatrixItem[] = checks.tiles.map((tile) => {
      const meta = tileToneFromCheckState(tile.state);
      return {
        id: `gate:${tile.name}`,
        group: "Code gates",
        title: tile.label,
        tone: meta.tone,
        statusLabel: meta.label,
        description: tile.hint,
        facts: tile.facts,
        problem: tile.problems[0],
        isCodeGate: true,
      };
    });
    rows.push({
      key: "code_gates",
      label: "Code gates",
      passed: codeItems.filter((i) => i.tone === "passed").length,
      total: codeItems.length,
      items: codeItems,
    });

    if (readiness.status !== "not_assessed") {
      for (const lvl of readiness.levels) {
        const items: VerifyMatrixItem[] = lvl.conditions.map((cond) => ({
          id: `readiness:${lvl.level}:${cond.name}`,
          group: lvl.label,
          title: humanizeReadinessCondition(cond.name),
          rawKey: cond.name,
          tone: cond.holds ? "passed" : "failed",
          statusLabel: cond.holds ? "Passed" : "Not met",
          description: cond.why || (cond.holds ? "Condition satisfied." : "Condition not yet satisfied."),
        }));
        rows.push({
          key: `tier:${lvl.level}`,
          label: lvl.label,
          passed: items.filter((i) => i.tone === "passed").length,
          total: items.length,
          items,
        });
      }
    }

    return rows;
  }, [checks.tiles, readiness.levels, readiness.status]);

  const allMatrixItems = useMemo(() => matrixRows.flatMap((r) => r.items), [matrixRows]);
  const checkChangeEntries = useMemo(
    () => allMatrixItems.map((item) => ({ key: item.id, sig: item.tone })),
    [allMatrixItems],
  );
  const justChangedChecks = useChangedKeys(checkChangeEntries, 1800);
  const liveVerifyCheckId = useMemo(() => {
    if (!liveAgent?.working) return null;
    const active = allMatrixItems.find((i) => i.tone === "idle" || i.tone === "stale" || i.tone === "failed");
    return active?.id ?? allMatrixItems[0]?.id ?? null;
  }, [allMatrixItems, liveAgent?.working]);

  const matrixTotals = useMemo(() => {
    let passed = 0;
    let failed = 0;
    let stale = 0;
    let idle = 0;
    for (const item of allMatrixItems) {
      if (item.tone === "passed") passed += 1;
      else if (item.tone === "failed") failed += 1;
      else if (item.tone === "stale") stale += 1;
      else idle += 1;
    }
    return { passed, failed, stale, idle, total: allMatrixItems.length };
  }, [allMatrixItems]);

  const groupedLimitations = useMemo(() => {
    const map = new Map<string, { title: string; kind: string; count: number; columns: string[] }>();
    for (const item of limitations) {
      const rawTitle = (item.title || "Limitation").replaceAll("_", " ");
      const title = rawTitle.charAt(0).toUpperCase() + rawTitle.slice(1);
      const detail = item.detail ?? "";
      const colMatch = detail.match(/columns?\s+(.+?)(?:\s*·|$)/i);
      const cols = colMatch
        ? colMatch[1]
            .split(",")
            .map((c) => c.trim())
            .filter(Boolean)
        : [];
      const existing = map.get(title);
      if (existing) {
        existing.count += 1;
        for (const col of cols) {
          if (!existing.columns.includes(col)) existing.columns.push(col);
        }
      } else {
        map.set(title, {
          title,
          kind: item.kind.replaceAll("_", " "),
          count: 1,
          columns: cols,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [limitations]);

  const maxLimCount = useMemo(() => Math.max(1, ...groupedLimitations.map((g) => g.count)), [groupedLimitations]);
  const visibleLimitations = showAllLimitations ? groupedLimitations : groupedLimitations.slice(0, 6);
  const hiddenLimitationsCount = groupedLimitations.length - visibleLimitations.length;

  // Auto-select the most actionable item by default (failed -> stale -> first confirmation/readiness -> first gate)
  const defaultSelection = useMemo<VerifyInspectorTarget | null>(() => {
    const priorityItem =
      allMatrixItems.find((i) => i.tone === "failed") ??
      allMatrixItems.find((i) => i.tone === "stale") ??
      allMatrixItems.find((i) => !i.isCodeGate && i.tone === "passed") ??
      allMatrixItems[0];
    if (priorityItem) return { kind: "check", id: priorityItem.id };
    if (groupedLimitations[0]) return { kind: "limitation", title: groupedLimitations[0].title };
    return null;
  }, [allMatrixItems, groupedLimitations]);

  const activeSelection = useMemo<VerifyInspectorTarget | null>(() => {
    if (!selected) return defaultSelection;
    if (selected.kind === "check") {
      return allMatrixItems.some((i) => i.id === selected.id) ? selected : defaultSelection;
    }
    return groupedLimitations.some((g) => g.title === selected.title) ? selected : defaultSelection;
  }, [selected, allMatrixItems, groupedLimitations, defaultSelection]);

  const inspectedCheck =
    activeSelection?.kind === "check" ? (allMatrixItems.find((i) => i.id === activeSelection.id) ?? null) : null;
  const inspectedLimitation =
    activeSelection?.kind === "limitation"
      ? (groupedLimitations.find((g) => g.title === activeSelection.title) ?? null)
      : null;

  const untreatedErrorCount = remainingOpenIssues.filter((i) => i.disposition.kind === "error_unfixed").length;
  const needsReviewCount = remainingOpenIssues.filter((i) => i.disposition.needsReview).length;

  return (
    <div className="min-w-0">
      <div className="flex w-full flex-col gap-4">
        {/* Stale verification alert (Spec §10.2) */}
        {checks.staleReasons.length > 0 && (
          <Alert className="border-amber-500/35 bg-amber-500/10">
            <AlertTriangle className="text-amber-700 dark:text-amber-300" />
            <AlertTitle className="text-amber-950 dark:text-amber-100">Verification is stale</AlertTitle>
            <AlertDescription className="text-amber-900/90 text-xs dark:text-amber-200/90">
              {checks.staleReasons.join(" ")} Re-run validation before relying on these checks.
            </AlertDescription>
          </Alert>
        )}

        {/* Independent Critique Alert (if applicable) */}
        {readiness.critiqueNote && (
          <Alert className="border-amber-500/35 bg-amber-500/10">
            <AlertTriangle className="text-amber-700 dark:text-amber-300" />
            <AlertTitle className="text-amber-950 dark:text-amber-100">Independent critique status</AlertTitle>
            <AlertDescription className="text-amber-900/90 text-xs dark:text-amber-200/90">
              {readiness.critiqueNote}
            </AlertDescription>
          </Alert>
        )}

        {/* Top Compact Status & Action Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              variant="outline"
              className={cn("h-6 px-2.5 text-xs font-medium", readinessToneClass(readiness.status))}
            >
              {readiness.label}
            </Badge>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/75 px-2.5 py-0.5 font-mono text-[11px] text-foreground/85 tabular-nums">
              <span className="size-1.5 rounded-full bg-teal-700 dark:bg-teal-400" aria-hidden />
              {matrixTotals.passed}/{matrixTotals.total} passed
            </span>
            {headVersion && (
              <span className="inline-flex items-center rounded-full border border-border bg-background px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                {versionLabel(headVersion)}
              </span>
            )}
            {checks.summaryText && (
              <span className="hidden text-xs text-muted-foreground xl:inline">{checks.summaryText}</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {versionsList.length >= 2 && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => setInspector({ kind: "compare_versions" })}
              >
                <GitCompareArrows data-icon="inline-start" />
                Compare versions
              </Button>
            )}
            {canWrite && (
              <Button
                type="button"
                variant={checks.status === "summary_only" || checks.status === "not_run" ? "default" : "outline"}
                size="xs"
                disabled={verifyRunning}
                onClick={() => void handleRunVerify()}
              >
                {verifyRunning ? <Spinner data-icon="inline-start" /> : <ShieldCheck data-icon="inline-start" />}
                {verifyRunning
                  ? "Validating…"
                  : checks.status === "summary_only"
                    ? "Load full checks"
                    : hasAnyVerification
                      ? "Re-run checks"
                      : "Run validation"}
              </Button>
            )}
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={controller.advancingPhase}
              onClick={() => {
                const verifyClean = Boolean(
                  verifyResult?.clean ?? verifyEarlier?.clean ?? handoff?.verification?.clean,
                );
                if (verifyClean && controller.onAdvancePhase) {
                  void controller.onAdvancePhase("handoff");
                } else {
                  onSelectPhase("handoff");
                }
              }}
            >
              Open Handoff
              <ArrowRight data-icon="inline-end" />
            </Button>
          </div>
        </div>

        {/* Open Issues Banner (only when untreated errors or open decisions exist) */}
        {remainingOpenIssues.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-600/30 bg-amber-500/[0.06] px-3.5 py-2 text-xs">
            <span className="flex flex-wrap items-center gap-1.5 text-foreground">
              <span className="size-1.5 shrink-0 rounded-full bg-rose-700 dark:bg-rose-400" aria-hidden />
              <strong className="font-mono tabular-nums">{remainingOpenIssues.length}</strong> open{" "}
              {remainingOpenIssues.length === 1 ? "issue" : "issues"} remaining
              <span className="text-muted-foreground">
                ({needsReviewCount} needs review · {untreatedErrorCount} untreated errors)
              </span>
            </span>
            <div className="flex items-center gap-1.5">
              <Button type="button" size="xs" variant="outline" onClick={() => onSelectPhase("diagnose")}>
                Diagnose
              </Button>
              <Button type="button" size="xs" variant="outline" onClick={() => onSelectPhase("treat")}>
                Treat
              </Button>
            </div>
          </div>
        )}

        {/* Main V3 Visual Unit: Audit Matrix (Left) + Limitations Bar Chart (Right) + Unified Inspector (Bottom) */}
        <section
          aria-label="Verification audit matrix and limitations distribution"
          className="overflow-hidden rounded-xl border border-border/80 bg-card"
        >
          {/* Visual Header + Color Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-foreground">Audit matrix &amp; limitations</span>
              <span className="text-[11px] text-muted-foreground">Click any tile or bar to inspect below</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-[3px] bg-teal-700/80 dark:bg-teal-400/80" aria-hidden />
                Passed ({matrixTotals.passed})
              </span>
              {matrixTotals.failed > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-[3px] bg-rose-700/85 dark:bg-rose-400/85" aria-hidden />
                  Blocked ({matrixTotals.failed})
                </span>
              )}
              {matrixTotals.stale > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-[3px] bg-amber-500/80 dark:bg-amber-400/80" aria-hidden />
                  Stale ({matrixTotals.stale})
                </span>
              )}
              {matrixTotals.idle > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-[3px] bg-slate-300/80 dark:bg-slate-700" aria-hidden />
                  Not loaded ({matrixTotals.idle})
                </span>
              )}
            </div>
          </div>

          {/* 2-Column Visual Canvas */}
          <div className="grid grid-cols-1 divide-y divide-border/60 lg:grid-cols-2 lg:divide-x lg:divide-y-0">
            {/* LEFT: Verification & Readiness Check Matrix */}
            <div className="flex min-w-0 flex-col gap-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-xs text-foreground">
                  Check &amp; readiness matrix ({matrixTotals.total})
                </span>
                <span className="text-[11px] text-muted-foreground">Code gates · Readiness tiers</span>
              </div>

              <div className="flex flex-col gap-2.5">
                {matrixRows.map((row, rowIdx) => {
                  const allPassed = row.total > 0 && row.passed === row.total;
                  return (
                    <div key={row.key} className="grid grid-cols-[6.75rem_minmax(0,1fr)] items-center gap-3">
                      <div className="flex items-center justify-between gap-1.5 text-xs">
                        <span className="truncate font-medium text-foreground/90">{row.label}</span>
                        <span
                          className={cn(
                            "shrink-0 font-mono text-[10.5px] tabular-nums",
                            allPassed ? "text-teal-700 dark:text-teal-400" : "text-muted-foreground",
                          )}
                        >
                          {row.passed}/{row.total}
                        </span>
                      </div>

                      {row.items.length === 0 ? (
                        <span className="text-[11px] text-muted-foreground">No criteria reported</span>
                      ) : (
                        <div className="grid grid-cols-7 gap-1.5">
                          {row.items.map((item, itemIdx) => {
                            const isSel = activeSelection?.kind === "check" && activeSelection.id === item.id;
                            const isAgentTile = liveVerifyCheckId === item.id;
                            const isJustFlipped = justChangedChecks.has(item.id);
                            return (
                              <motion.button
                                key={item.id}
                                type="button"
                                aria-pressed={isSel}
                                aria-label={`${row.label} — ${item.title}: ${item.statusLabel}`}
                                title={`${item.title} (${item.statusLabel})`}
                                initial={controller.reducedMotion ? false : { opacity: 0, scale: 0.86 }}
                                animate={
                                  isJustFlipped && !controller.reducedMotion
                                    ? { opacity: 1, scale: [1.18, 1] }
                                    : { opacity: 1, scale: 1 }
                                }
                                transition={
                                  controller.reducedMotion
                                    ? { duration: 0 }
                                    : {
                                        duration: 0.22,
                                        delay: isJustFlipped ? 0 : Math.min((rowIdx * 5 + itemIdx) * 0.02, 0.32),
                                        ease: [0.16, 1, 0.3, 1],
                                      }
                                }
                                onClick={() => setSelected({ kind: "check", id: item.id })}
                                className={cn(
                                  "relative flex h-7 w-full cursor-pointer items-center justify-center rounded-[5px] font-mono text-[11px] font-semibold transition-colors",
                                  verifyMatrixCellClass(item.tone),
                                  isSel && !isAgentTile && "z-10 ring-2 ring-foreground ring-offset-1 ring-offset-card",
                                  isAgentTile &&
                                    (liveAgent?.actor === "critic"
                                      ? "z-20 ring-2 ring-violet-500 ring-offset-1 ring-offset-card"
                                      : "z-20 ring-2 ring-sky-500 ring-offset-1 ring-offset-card"),
                                  isJustFlipped &&
                                    !isAgentTile &&
                                    "z-10 ring-2 ring-emerald-500 ring-offset-1 ring-offset-card",
                                )}
                              >
                                {item.tone === "passed" ? (
                                  <Check className="size-3.5" strokeWidth={2.5} aria-hidden />
                                ) : item.tone === "failed" || item.tone === "stale" ? (
                                  <span>!</span>
                                ) : (
                                  <span>—</span>
                                )}
                                {isAgentTile && liveAgent && (
                                  <AgentSpotlightBadge
                                    actor={liveAgent.actor}
                                    compact
                                    className="absolute -top-2.5 -right-1 z-30"
                                  />
                                )}
                              </motion.button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {readiness.status === "not_assessed" && (
                <p className="rounded-lg border border-dashed bg-secondary/20 px-3 py-2 text-[11px] text-muted-foreground">
                  Readiness criteria have not been evaluated for this workspace yet.
                </p>
              )}
            </div>

            {/* RIGHT: Limitations Distribution Horizontal Bar Chart */}
            <div className="flex min-w-0 flex-col gap-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-xs text-foreground">Recorded limitations ({limitations.length})</span>
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  {groupedLimitations.length} {groupedLimitations.length === 1 ? "area" : "areas"}
                </span>
              </div>

              {groupedLimitations.length === 0 ? (
                <p className="py-4 text-xs text-muted-foreground">No dataset limitations recorded for this version.</p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {visibleLimitations.map((lim) => {
                    const isSel = activeSelection?.kind === "limitation" && activeSelection.title === lim.title;
                    const pct = Math.max(8, Math.round((lim.count / maxLimCount) * 100));
                    const isCoverage = lim.kind.toLowerCase().includes("coverage");
                    return (
                      <button
                        key={lim.title}
                        type="button"
                        aria-pressed={isSel}
                        onClick={() => setSelected({ kind: "limitation", title: lim.title })}
                        className={cn(
                          "grid w-full cursor-pointer grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)_2rem] items-center gap-2.5 rounded-md px-1.5 py-1 text-left text-xs transition-colors",
                          isSel ? "bg-secondary/80 font-medium text-foreground" : "hover:bg-secondary/45",
                        )}
                      >
                        <span className="truncate text-[11.5px] text-foreground/90" title={lim.title}>
                          {lim.title}
                        </span>
                        <span className="block h-2.5 w-full overflow-hidden rounded-[4px] bg-secondary/80">
                          <span
                            className={cn(
                              "block h-full rounded-[4px] transition-all",
                              isCoverage
                                ? "bg-sky-700/70 dark:bg-sky-400/70"
                                : isSel
                                  ? "bg-slate-700 dark:bg-slate-300"
                                  : "bg-slate-500/75 dark:bg-slate-400/70",
                            )}
                            style={{ width: `${pct}%` }}
                          />
                        </span>
                        <span className="text-right font-mono text-[11px] text-muted-foreground tabular-nums">
                          {lim.count}
                        </span>
                      </button>
                    );
                  })}

                  {(hiddenLimitationsCount > 0 || showAllLimitations) && groupedLimitations.length > 6 && (
                    <button
                      type="button"
                      onClick={() => setShowAllLimitations((v) => !v)}
                      className="mt-1 w-fit cursor-pointer px-1.5 text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                    >
                      {showAllLimitations
                        ? "Show top 6 areas"
                        : `Show ${hiddenLimitationsCount} more ${hiddenLimitationsCount === 1 ? "area" : "areas"}`}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Unified Click-to-Inspect Evidence Panel */}
          {(inspectedCheck || inspectedLimitation) && (
            <div className="border-t border-border/75 bg-secondary/20 px-4 py-3 text-xs">
              {inspectedCheck ? (
                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[13px] text-foreground">{inspectedCheck.title}</span>
                      <span className="rounded border border-border bg-card px-1.5 py-0.5 text-[10.5px] text-foreground/80">
                        {inspectedCheck.group}
                      </span>
                      <Badge
                        variant="outline"
                        className={cn(
                          "h-5 px-2 text-[10.5px] font-medium",
                          verifyStatusBadgeClass(inspectedCheck.tone),
                        )}
                      >
                        {inspectedCheck.statusLabel}
                      </Badge>
                      {inspectedCheck.rawKey && (
                        <span className="font-mono text-[10.5px] text-muted-foreground">{inspectedCheck.rawKey}</span>
                      )}
                    </div>

                    {inspectedCheck.isCodeGate && inspectedCheck.tone === "idle" && canWrite && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={verifyRunning}
                        onClick={() => void handleRunVerify()}
                      >
                        Load full checks
                      </Button>
                    )}
                  </div>

                  <p className="text-foreground/85 leading-relaxed">{inspectedCheck.description}</p>

                  {inspectedCheck.problem && (
                    <p className="text-rose-800 dark:text-rose-300">{inspectedCheck.problem}</p>
                  )}

                  {inspectedCheck.facts && inspectedCheck.facts.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {inspectedCheck.facts.map((fact) => (
                        <span
                          key={fact.label}
                          className={cn(
                            "rounded border border-border bg-card px-1.5 py-0.5 text-[10.5px] text-foreground/85",
                            fact.mono && "font-mono",
                          )}
                        >
                          {fact.label}: {fact.value}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ) : inspectedLimitation ? (
                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[13px] text-foreground">{inspectedLimitation.title}</span>
                    <span className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10.5px] text-foreground/80 tabular-nums">
                      ×{inspectedLimitation.count}
                    </span>
                    <span className="rounded border border-border bg-secondary/75 px-1.5 py-0.5 text-[10.5px] text-foreground/80 capitalize">
                      {inspectedLimitation.kind}
                    </span>
                  </div>
                  {inspectedLimitation.columns.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      <span className="mr-0.5 text-[11px] text-muted-foreground">Affected columns:</span>
                      {inspectedLimitation.columns.map((col) => (
                        <button
                          key={col}
                          type="button"
                          onClick={() => onInspectColumnInTable(col)}
                          className="cursor-pointer rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10.5px] text-foreground/85 transition-colors hover:border-foreground/30 hover:bg-secondary"
                        >
                          {col}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-muted-foreground">
                      Documented dataset limitation ({inspectedLimitation.count}{" "}
                      {inspectedLimitation.count === 1 ? "note" : "notes"}).
                    </p>
                  )}
                </div>
              ) : null}
            </div>
          )}
        </section>

        {/* Scoped readiness limits (if any) */}
        {readiness.scoped.length > 0 && (
          <div className="flex flex-col gap-1 rounded-xl border border-amber-600/30 bg-amber-500/[0.06] p-3 text-xs">
            <span className="font-medium text-foreground">Scoped readiness limits ({readiness.scoped.length})</span>
            {readiness.scoped.map((item) => (
              <p key={item.limitation} className="text-muted-foreground">
                <code className="font-mono text-foreground">{item.columns.join(", ")}</code> held at{" "}
                <strong className="capitalize text-foreground">{item.level}</strong>: {item.why}
              </p>
            ))}
          </div>
        )}

        <motion.div
          initial={controller.reducedMotion ? false : { opacity: 0, y: 8 }}
          animate={revealStage >= 2 ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
          transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
          className="border-t border-border/70 pt-4"
        >
          <CritiquePanel
            critique={critiqueQuery.data}
            isLoading={critiqueQuery.isPending}
            isError={critiqueQuery.isError}
            error={critiqueQuery.error}
            projectId={projectId}
            workspaceId={workspaceId}
            datasetId={datasetInfo?.datasetId}
            canWrite={canWrite}
            onErrorAction={() => void critiqueQuery.refetch()}
          />
        </motion.div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 9 · HANDOFF — Unified Scientific Data Card Document
 * ========================================================================== */
function HandoffScene({
  controller,
  liveAgent,
  onInspectColumnInTable,
}: {
  controller: DataSheetWorkspaceController;
  liveAgent?: LiveAgentChoreography;
  onInspectColumnInTable: (column: string) => void;
}) {
  return (
    <motion.div
      data-live-actor={liveAgent?.working ? liveAgent.actor : undefined}
      initial={controller.reducedMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
    >
      <DataCardDocument controller={controller} onInspectColumnInTable={onInspectColumnInTable} />
    </motion.div>
  );
}
