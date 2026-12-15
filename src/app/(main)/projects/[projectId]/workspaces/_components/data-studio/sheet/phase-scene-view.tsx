"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import {
  BarChart3,
  Check,
  ChevronDown,
  ChevronRight,
  GitBranch,
  Lock,
  Play,
  Search,
  ShieldCheck,
  Square,
  XCircle,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useApiQuery } from "@/hooks/use-api";
import { dswCritiqueKey } from "@/hooks/use-dsw-workflow";
import { dswFindingsCoverageCardsCritique, type EdaItem } from "@/lib/api/services/dsw";

import { AnimatedNumber } from "../../../../_components/run-studio/animated-number";
import { dswTone } from "../studio-tone";
import { CoveragePanel } from "../workflow/phase-4-diagnose/coverage-panel";
import { CritiquePanel } from "../workflow/phase-4-diagnose/critique-panel";
import { formatFindingKind } from "../workflow/phase-4-diagnose/diagnose-model";
import { stepKindLabel, versionLabel } from "../workflow/phase-5-treat/treat-model";
import { EdaChartRenderer } from "../workflow/phase-6-eda/eda-chart-renderer";
import { FeaturesPatternsPanel } from "../workflow/phase-6-eda/features-patterns-panel";
import { ComparePanel } from "../workflow/phase-7-verify/compare-panel";
import { DataCardDocument } from "./data-card-document";
import {
  CategoricalCountChart,
  CorrelationHeatmap,
  computeCategoricalStats,
  computeNumericStats,
  DiagnosisBreakdownChart,
  type DiagnosisFlowItem,
  type DiagnosisVerdictKey,
  inferColumnKind,
  isEmptyCell,
  NumericDistributionChart,
  TypeCompositionBar,
} from "./eda-visuals";
import type { DataSheetWorkspaceController } from "./use-data-sheet-workspace";

/** Remembers which workspace scenes already played their progressive reveal in this tab (matches Research Run). */
const completedReveals = new Set<string>();

function useProgressiveReveal(key: string, totalStages: number, reducedMotion: boolean, stepMs = 480): number {
  const alreadyDone = reducedMotion || completedReveals.has(key);
  const [stage, setStage] = useState(alreadyDone ? totalStages : 1);

  useEffect(() => {
    if (reducedMotion || completedReveals.has(key)) {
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
  }, [key, totalStages, reducedMotion, stepMs]);

  return stage;
}

/**
 * Purpose-built visual scenes for Phases 4–9 (Survey, Diagnose, Treat, Explore, Validate, Handoff)
 * so every step has a distinct, high-value workspace instead of repeating the same raw data table.
 */
export function PhaseSceneView({
  controller,
  onInspectColumnInTable,
}: {
  controller: DataSheetWorkspaceController;
  onInspectColumnInTable: (column: string) => void;
}) {
  const { activePhase } = controller;

  if (activePhase === "survey" || activePhase === "diagnose" || activePhase === "treat") {
    return (
      <div className="flex flex-col divide-y">
        {activePhase === "treat" ? (
          <>
            <TreatScene controller={controller} onInspectColumnInTable={onInspectColumnInTable} />
            <DiagnoseScene controller={controller} onInspectColumnInTable={onInspectColumnInTable} />
            <SurveyScene controller={controller} onInspectColumnInTable={onInspectColumnInTable} />
          </>
        ) : activePhase === "diagnose" ? (
          <>
            <DiagnoseScene controller={controller} onInspectColumnInTable={onInspectColumnInTable} />
            <TreatScene controller={controller} onInspectColumnInTable={onInspectColumnInTable} />
            <SurveyScene controller={controller} onInspectColumnInTable={onInspectColumnInTable} />
          </>
        ) : (
          <>
            <SurveyScene controller={controller} onInspectColumnInTable={onInspectColumnInTable} />
            <DiagnoseScene controller={controller} onInspectColumnInTable={onInspectColumnInTable} />
            <TreatScene controller={controller} onInspectColumnInTable={onInspectColumnInTable} />
          </>
        )}
      </div>
    );
  }
  if (activePhase === "explore") {
    return <ExploreScene controller={controller} />;
  }
  if (activePhase === "verify" || activePhase === "handoff") {
    return (
      <div className="flex flex-col divide-y">
        {activePhase === "verify" ? (
          <>
            <ValidateScene controller={controller} />
            <HandoffScene controller={controller} />
          </>
        ) : (
          <>
            <HandoffScene controller={controller} />
            <ValidateScene controller={controller} />
          </>
        )}
      </div>
    );
  }
  return null;
}

/* ============================================================================
 * 4 · SURVEY — Analytical Overview Charts + Interactive Master-Detail Inspector
 * ========================================================================== */
function SurveyScene({
  controller,
  onInspectColumnInTable,
}: {
  controller: DataSheetWorkspaceController;
  onInspectColumnInTable: (column: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [issueFilter, setIssueFilter] = useState<string | null>(null);
  const {
    workspaceId,
    sheetData,
    allFindings,
    previewRows,
    columns,
    agentWorking,
    activePhase,
    focusedColumn,
    reducedMotion,
  } = controller;
  const revealStage = useProgressiveReveal(`${workspaceId}:survey`, 3, reducedMotion, 460);

  const totalCols = Math.max(1, sheetData.headers.length);

  // Separate column-specific findings from table-wide findings (which touch >50% of columns)
  const { colFindings, issueBreakdown } = useMemo(() => {
    const perCol = new Map<string, { kind: string; reason: string | null }[]>();
    const byIssue = new Map<string, Set<string>>();
    for (const f of allFindings) {
      if (f.kind === "clear" || f.kind === "skipped") continue;
      const label = formatFindingKind(f.kind);
      const bucket = byIssue.get(label) ?? new Set<string>();
      const isTableWide = f.columns.length > Math.max(4, totalCols * 0.5);
      for (const col of f.columns) {
        bucket.add(col);
        if (!isTableWide) {
          const list = perCol.get(col) ?? [];
          if (!list.some((x) => x.kind === label)) list.push({ kind: label, reason: f.reason ?? null });
          perCol.set(col, list);
        }
      }
      if (f.columns.length === 0) bucket.add("__table__");
      byIssue.set(label, bucket);
    }
    const breakdown = Array.from(byIssue.entries())
      .map(([label, cols]) => ({ label, count: cols.size, cols }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
    return { colFindings: perCol, issueBreakdown: breakdown };
  }, [allFindings, totalCols]);

  const profiles = useMemo(() => {
    return sheetData.headers.map((h, fallbackIdx) => {
      const colIdx = columns.indexOf(h.name) >= 0 ? columns.indexOf(h.name) : fallbackIdx;
      const kind = inferColumnKind(h.name, h.numeric ? "number" : null, previewRows, colIdx);
      const numStats = kind === "numeric" ? computeNumericStats(previewRows, colIdx, 12) : null;
      const catStats = !numStats ? computeCategoricalStats(previewRows, colIdx, 6) : null;
      const values = previewRows.map((row) => row[colIdx]);
      const masked = values.filter((value) => value === "[REDACTED]").length;
      const visible = values.filter((value) => !isEmptyCell(value));
      const unique = new Set(visible).size;
      const missingCount = values.length - visible.length - masked;
      const missingPct = previewRows.length > 0 ? Math.round((missingCount / previewRows.length) * 100) : 0;
      const findings = colFindings.get(h.name) ?? [];
      return { header: h, kind, numStats, catStats, missingPct, findings, unique, masked };
    });
  }, [sheetData.headers, columns, previewRows, colFindings]);

  const filteredProfiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    const issueCols = issueFilter ? issueBreakdown.find((i) => i.label === issueFilter)?.cols : null;
    return profiles.filter((p) => {
      if (issueCols && !issueCols.has(p.header.name)) return false;
      if (!q) return true;
      return (
        p.header.name.toLowerCase().includes(q) ||
        p.kind.includes(q) ||
        p.findings.some((f) => f.kind.toLowerCase().includes(q))
      );
    });
  }, [profiles, search, issueFilter, issueBreakdown]);

  const [selectedCol, setSelectedCol] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [checkedCols, setCheckedCols] = useState<Set<string>>(() => new Set());
  const railRef = useRef<HTMLDivElement>(null);
  const introScannedRef = useRef(false);

  // First time entering Survey in this workspace, play a quick 3-column visual scan so charts step in live
  useEffect(() => {
    const introKey = `${workspaceId}:survey-intro`;
    if (
      introScannedRef.current ||
      reducedMotion ||
      completedReveals.has(introKey) ||
      revealStage < 3 ||
      filteredProfiles.length < 2
    ) {
      return;
    }
    introScannedRef.current = true;
    completedReveals.add(introKey);
    const targets = filteredProfiles.slice(0, Math.min(3, filteredProfiles.length));
    let idx = 0;
    setSelectedCol(targets[0].header.name);
    const timer = window.setInterval(() => {
      const doneName = targets[idx]?.header.name;
      if (doneName) {
        setCheckedCols((prev) => {
          const next = new Set(prev);
          next.add(doneName);
          return next;
        });
      }
      idx += 1;
      if (idx >= targets.length) {
        window.clearInterval(timer);
        return;
      }
      setSelectedCol(targets[idx].header.name);
    }, 680);
    return () => window.clearInterval(timer);
  }, [workspaceId, reducedMotion, revealStage, filteredProfiles]);

  const activeProfile =
    filteredProfiles.find((p) => p.header.name === selectedCol) ??
    filteredProfiles.find((p) => p.kind === "numeric") ??
    filteredProfiles[0] ??
    null;

  // Auto-follow live backend focus while the agent is actively surveying columns
  useEffect(() => {
    if (!agentWorking || activePhase !== "survey" || !focusedColumn) return;
    if (filteredProfiles.some((p) => p.header.name === focusedColumn)) {
      setSelectedCol(focusedColumn);
      setCheckedCols((prev) => {
        if (prev.has(focusedColumn)) return prev;
        const next = new Set(prev);
        next.add(focusedColumn);
        return next;
      });
    }
  }, [agentWorking, activePhase, focusedColumn, filteredProfiles]);

  const liveScanDoneRef = useRef(false);
  // Single-pass scan tour when Survey is running live or user clicks "Scan columns" (runs ONCE, never loops)
  const isLiveScanning =
    scanning || (agentWorking && activePhase === "survey" && !focusedColumn && !liveScanDoneRef.current);
  useEffect(() => {
    if (!isLiveScanning || filteredProfiles.length <= 1 || reducedMotion) return;
    const timer = window.setInterval(() => {
      setSelectedCol((current) => {
        const curIdx = filteredProfiles.findIndex((p) => p.header.name === current);
        const curName = curIdx >= 0 ? filteredProfiles[curIdx]?.header.name : null;
        if (curName) {
          setCheckedCols((prev) => {
            if (prev.has(curName)) return prev;
            const next = new Set(prev);
            next.add(curName);
            return next;
          });
        }
        const nextIdx = curIdx < 0 ? 0 : curIdx + 1;
        if (nextIdx >= filteredProfiles.length) {
          liveScanDoneRef.current = true;
          if (scanning) setScanning(false);
          window.clearInterval(timer);
          return curName ?? filteredProfiles[filteredProfiles.length - 1]?.header.name ?? null;
        }
        return filteredProfiles[nextIdx]?.header.name ?? null;
      });
    }, 900);
    return () => window.clearInterval(timer);
  }, [isLiveScanning, filteredProfiles, scanning, reducedMotion]);

  // Smoothly keep the active scanned column in view inside the left rail
  useEffect(() => {
    if (!isLiveScanning || !activeProfile || !railRef.current) return;
    const el = railRef.current.querySelector<HTMLElement>(
      `button[data-survey-col="${CSS.escape(activeProfile.header.name)}"]`,
    );
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [isLiveScanning, activeProfile]);

  const handleToggleScan = () => {
    if (scanning) {
      setScanning(false);
      return;
    }
    liveScanDoneRef.current = false;
    setCheckedCols(new Set());
    if (filteredProfiles[0]) setSelectedCol(filteredProfiles[0].header.name);
    setScanning(true);
  };

  const maxIssueCount = Math.max(1, ...issueBreakdown.map((i) => i.count));
  const numFmt = useMemo(() => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }), []);

  return (
    <div className="flex flex-col">
      {/* Top Analytical Overview: 2 real charts side by side (NO repetitive cards) */}
      <div className="grid grid-cols-1 gap-5 border-b bg-muted/10 px-5 py-4 sm:px-6 @3xl:grid-cols-2">
        {/* Left: Data Type Composition */}
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: 6 }}
          animate={revealStage >= 1 ? { opacity: 1, y: 0 } : { opacity: 0, y: 6 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          className="flex flex-col justify-between gap-3"
        >
          <TypeCompositionBar columns={sheetData.headers} rows={previewRows} />
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
            <span>
              <strong className="font-mono font-medium text-foreground">
                {profiles.filter((p) => p.missingPct > 0).length}
              </strong>{" "}
              columns with missing values in preview
            </span>
            <span>·</span>
            <span>
              <strong className="font-mono font-medium text-foreground">
                {profiles.filter((p) => (p.numStats?.outliers.length ?? 0) > 0).length}
              </strong>{" "}
              numeric columns with outliers
            </span>
          </div>
        </motion.div>

        {/* Right: Issues Breakdown Horizontal Bar Chart */}
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: 6 }}
          animate={revealStage >= 2 ? { opacity: 1, y: 0 } : { opacity: 0, y: 6 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          className="flex flex-col gap-2"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-foreground">Findings breakdown</span>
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
            <p className="text-muted-foreground text-xs">No quality issues detected across the dataset.</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {issueBreakdown.map((issue) => {
                const active = issueFilter === issue.label;
                return (
                  <button
                    key={issue.label}
                    type="button"
                    onClick={() => setIssueFilter(active ? null : issue.label)}
                    className={cn(
                      "grid cursor-pointer grid-cols-[10rem_minmax(0,1fr)_2.5rem] items-center gap-2 rounded-md px-1 py-0.5 text-left text-[11px] transition-colors hover:bg-muted/60",
                      active && "bg-amber-500/12 font-medium",
                    )}
                  >
                    <span className="truncate text-foreground/90" title={issue.label}>
                      {issue.label}
                    </span>
                    <span className="h-1.5 w-full overflow-hidden rounded-xs bg-muted/80" aria-hidden>
                      <span
                        className={cn(
                          "block h-full transition-all",
                          active ? "bg-foreground" : "bg-slate-600/80 dark:bg-slate-400/80",
                        )}
                        style={{ width: `${Math.max(6, Math.round((issue.count / maxIssueCount) * 100))}%` }}
                      />
                    </span>
                    <span className="text-right font-mono text-[10.5px] text-muted-foreground tabular-nums">
                      {issue.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </motion.div>
      </div>

      {/* Bottom Master-Detail Column Explorer: compact rail + single deep-dive chart */}
      <motion.div
        initial={reducedMotion ? false : { opacity: 0, y: 8 }}
        animate={revealStage >= 3 ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className="grid grid-cols-1 @3xl:grid-cols-[16rem_minmax(0,1fr)]"
      >
        {/* Left: Compact Column Rail */}
        <div className="flex flex-col border-b lg:border-r lg:border-b-0">
          <div className="flex items-center gap-1.5 border-b p-2.5">
            <div className="relative min-w-0 flex-1">
              <Search
                aria-hidden
                className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-muted-foreground"
              />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Columns (${filteredProfiles.length})…`}
                aria-label="Search surveyed columns"
                className="h-7 bg-background pl-8 text-xs"
              />
            </div>
            {filteredProfiles.length > 1 && !reducedMotion && (
              <Button
                type="button"
                size="icon-xs"
                variant={isLiveScanning ? "secondary" : "ghost"}
                onClick={handleToggleScan}
                title={isLiveScanning ? "Stop column scan" : "Scan columns one by one"}
                aria-label={isLiveScanning ? "Stop column scan" : "Scan columns one by one"}
                className={cn(
                  "size-7 shrink-0",
                  isLiveScanning ? "bg-sky-500/15 text-sky-700 dark:text-sky-300" : "text-muted-foreground",
                )}
              >
                {isLiveScanning ? <Square className="size-3 fill-current" /> : <Play className="size-3" />}
              </Button>
            )}
          </div>
          <div ref={railRef} className="max-h-60 divide-y overflow-y-auto lg:max-h-[34rem]">
            {filteredProfiles.map((p) => {
              const isSelected = activeProfile?.header.name === p.header.name;
              const isChecked = checkedCols.has(p.header.name);
              const isBeingScanned = isLiveScanning && isSelected;
              const dotColor =
                p.kind === "numeric"
                  ? "bg-sky-500"
                  : p.kind === "boolean"
                    ? "bg-violet-500"
                    : p.kind === "id"
                      ? "bg-amber-500"
                      : "bg-teal-500";
              return (
                <button
                  key={p.header.name}
                  type="button"
                  data-survey-col={p.header.name}
                  onClick={() => {
                    setScanning(false);
                    setSelectedCol(p.header.name);
                  }}
                  className={cn(
                    "flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-muted/40",
                    isSelected && "bg-sky-500/10 font-medium text-foreground",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {isBeingScanned ? (
                      <span className="relative flex size-2 shrink-0" aria-hidden>
                        <span className="absolute inline-flex size-full animate-ping rounded-full bg-sky-500 opacity-75" />
                        <span className="relative inline-flex size-2 rounded-full bg-sky-500" />
                      </span>
                    ) : isChecked ? (
                      <Check className="size-3 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                    ) : (
                      <span className={cn("size-1.5 shrink-0 rounded-full", dotColor)} aria-hidden />
                    )}
                    <span className="truncate font-mono text-[11.5px]">{p.header.name}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                    {p.missingPct > 0 && <span className="text-rose-600 dark:text-rose-400">{p.missingPct}%∅</span>}
                    {p.findings.length > 0 && (
                      <span className="text-amber-700 dark:text-amber-400">{p.findings.length}!</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Single-Column Deep-Dive Distribution & Stats */}
        <div className="p-5 sm:p-6">
          {!activeProfile ? (
            <p className="py-10 text-center text-muted-foreground text-xs">No column matches this filter.</p>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={activeProfile.header.name}
                initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="mx-auto flex w-full max-w-2xl flex-col gap-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-3.5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-mono font-semibold text-base text-foreground">{activeProfile.header.name}</h3>
                      <Badge
                        variant="secondary"
                        className={cn(
                          "h-5 px-2 text-[10.5px] capitalize",
                          activeProfile.kind === "numeric"
                            ? dswTone.analysis
                            : activeProfile.kind === "id"
                              ? dswTone.attention
                              : dswTone.data,
                        )}
                      >
                        {activeProfile.kind}
                      </Badge>
                      {isLiveScanning && (
                        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-sky-700 dark:text-sky-400">
                          <span className="size-1.5 animate-pulse rounded-full bg-sky-500" aria-hidden />
                          Checking…
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-muted-foreground text-xs">
                      {activeProfile.header.meaning?.role ?? "Role unassigned"} · {activeProfile.unique} distinct
                      visible values · {activeProfile.missingPct}% missing · {activeProfile.masked} masked
                    </p>
                    {activeProfile.header.meaning?.meaning && (
                      <p className="mt-1 text-muted-foreground text-xs leading-relaxed">
                        {activeProfile.header.meaning.meaning}
                      </p>
                    )}
                  </div>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => onInspectColumnInTable(activeProfile.header.name)}
                  >
                    View in Data table
                  </Button>
                </div>

                {/* Distribution Chart */}
                {activeProfile.numStats ? (
                  <>
                    <NumericDistributionChart
                      stats={activeProfile.numStats}
                      flagged={activeProfile.findings.length > 0}
                    />
                    {/* Descriptive Statistics Grid (Min, Q1, Median, Mean, Q3, Max, Outliers, Missing) */}
                    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-t pt-4 text-xs @xl:grid-cols-4">
                      {[
                        ["Min", numFmt.format(activeProfile.numStats.min)],
                        ["Q1 (25%)", numFmt.format(activeProfile.numStats.q1)],
                        ["Median", numFmt.format(activeProfile.numStats.median)],
                        ["Mean", numFmt.format(activeProfile.numStats.mean)],
                        ["Q3 (75%)", numFmt.format(activeProfile.numStats.q3)],
                        ["Max", numFmt.format(activeProfile.numStats.max)],
                        ["Outliers (IQR)", String(activeProfile.numStats.outliers.length)],
                        ["Missing", `${activeProfile.missingPct}%`],
                      ].map(([label, val]) => (
                        <div key={label} className="flex flex-col gap-0.5">
                          <dt className="text-[11px] text-muted-foreground">{label}</dt>
                          <dd className="font-mono font-semibold text-sm text-foreground tabular-nums">{val}</dd>
                        </div>
                      ))}
                    </dl>
                  </>
                ) : activeProfile.catStats ? (
                  <CategoricalCountChart stats={activeProfile.catStats} flagged={activeProfile.findings.length > 0} />
                ) : (
                  <p className="text-muted-foreground text-xs">No preview values available for this column.</p>
                )}

                {/* Column-specific findings (excluding noisy table-wide flags) */}
                {activeProfile.findings.length > 0 && (
                  <div className="flex flex-col gap-2 border-t pt-4">
                    <h4 className="font-medium text-xs text-muted-foreground uppercase tracking-wide">
                      Column findings ({activeProfile.findings.length})
                    </h4>
                    <ul className="flex flex-col gap-2 text-xs">
                      {activeProfile.findings.map((f) => {
                        const cleanReason = stripAgentPrefix(f.reason);
                        return (
                          <li
                            key={f.kind}
                            className="border-l-2 border-amber-500/60 pl-3 text-foreground/90 leading-relaxed"
                          >
                            <strong className="font-medium">{f.kind}</strong>
                            {cleanReason ? <span className="text-muted-foreground"> — {cleanReason}</span> : null}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      </motion.div>
    </div>
  );
}

/* ============================================================================
 * 5 · DIAGNOSE — Visual Classification Summary + Grouped Issue Rows (No Card Spam)
 * ========================================================================== */
function stripAgentPrefix(reason: string | null | undefined): string {
  if (!reason) return "";
  return reason
    .replace(/^(?:agent|user|system):[a-z_-]+:\s*/i, "")
    .replace(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:\s*/i, "")
    .replace(/^(?:measured|inferred|observed):\s*/i, "")
    .trim();
}

function DiagnoseScene({
  controller,
  onInspectColumnInTable,
}: {
  controller: DataSheetWorkspaceController;
  onInspectColumnInTable: (column: string) => void;
}) {
  const { activeProblemFindings, unclassifiedFindings, coverage, projectId, datasetInfo } = controller;
  const [selectedIssue, setSelectedIssue] = useState<string | null>(null);
  const [selectedVerdict, setSelectedVerdict] = useState<DiagnosisVerdictKey | null>(() =>
    unclassifiedFindings.length > 0 ? "remaining" : null,
  );
  const [showAllDetails, setShowAllDetails] = useState(true);
  const [resolvedOnly, setResolvedOnly] = useState(false);
  const [showCoverage, setShowCoverage] = useState(false);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  // Build Sankey flow items (Issue type -> Verdict) from real findings
  const flowItems = useMemo<DiagnosisFlowItem[]>(() => {
    const map = new Map<string, DiagnosisFlowItem>();
    for (const f of activeProblemFindings) {
      const issue = formatFindingKind(f.kind);
      const verdict: DiagnosisVerdictKey =
        f.status === "error" ? "error" : f.status === "signal" ? "signal" : "remaining";
      const key = `${issue}::${verdict}`;
      const existing = map.get(key);
      if (existing) existing.count += 1;
      else map.set(key, { issue, verdict, count: 1 });
    }
    return Array.from(map.values());
  }, [activeProblemFindings]);

  // Grouped ledger filtered by Sankey selection
  const groupedLedger = useMemo(() => {
    const map = new Map<
      string,
      { key: string; kind: string; status: DiagnosisVerdictKey; columns: string[]; count: number; sampleReason: string }
    >();
    for (const f of activeProblemFindings) {
      const status: DiagnosisVerdictKey =
        f.status === "error" ? "error" : f.status === "signal" ? "signal" : "remaining";
      const kind = formatFindingKind(f.kind);
      if (resolvedOnly && status === "remaining") continue;
      if (selectedIssue && kind !== selectedIssue) continue;
      if (selectedVerdict && status !== selectedVerdict) continue;

      const key = `${kind}::${status}`;
      const existing = map.get(key);
      const reason = stripAgentPrefix(f.reason);
      if (existing) {
        existing.count += 1;
        for (const col of f.columns) {
          if (!existing.columns.includes(col)) existing.columns.push(col);
        }
        if (!existing.sampleReason && reason) existing.sampleReason = reason;
      } else {
        map.set(key, {
          key,
          kind,
          status,
          columns: [...f.columns],
          count: 1,
          sampleReason: reason,
        });
      }
    }
    const order: Record<DiagnosisVerdictKey, number> = { remaining: 0, error: 1, limitation: 2, signal: 3 };
    return Array.from(map.values()).sort((a, b) => order[a.status] - order[b.status] || b.count - a.count);
  }, [activeProblemFindings, selectedIssue, selectedVerdict, resolvedOnly]);

  const hasFilter = selectedIssue !== null || selectedVerdict !== null || resolvedOnly;

  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-center gap-2 px-5 pt-4 sm:px-8">
        <h3 className="mr-auto font-medium text-sm">{activeProblemFindings.length} findings</h3>
        {(["Needs review", "All findings", "Classified"] as const).map((label) => (
          <Button
            key={label}
            size="xs"
            variant="outline"
            aria-pressed={
              !showCoverage &&
              !selectedIssue &&
              (label === "Classified"
                ? resolvedOnly
                : label === "Needs review"
                  ? selectedVerdict === "remaining"
                  : !hasFilter)
            }
            className="aria-pressed:bg-accent"
            onClick={() => {
              setSelectedIssue(null);
              setSelectedVerdict(label === "Needs review" ? "remaining" : null);
              setResolvedOnly(label === "Classified");
              setShowCoverage(false);
              setShowAllDetails(true);
            }}
          >
            {label}
            {label === "Needs review" && " (" + unclassifiedFindings.length + ")"}
          </Button>
        ))}
      </div>
      <details className="border-b px-5 py-3 sm:px-8">
        <summary className="cursor-pointer text-muted-foreground text-xs">
          View distribution by issue and decision
        </summary>
        <div className="mx-auto max-w-4xl">
          <DiagnosisBreakdownChart
            flows={flowItems}
            selectedIssue={selectedIssue}
            selectedVerdict={selectedVerdict}
            onSelectIssue={(issue) => {
              setShowCoverage(false);
              setSelectedIssue(issue);
            }}
            onSelectVerdict={(verdict) => {
              setShowCoverage(false);
              setResolvedOnly(false);
              setSelectedVerdict(verdict);
            }}
          />
        </div>
      </details>

      {/* Compact takeaway strip + on-demand details toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs sm:px-8">
        <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
          <span>
            {showCoverage
              ? "Automated check coverage"
              : hasFilter
                ? `Showing ${[selectedIssue, resolvedOnly ? "classified" : selectedVerdict === "remaining" ? "needs review" : selectedVerdict].filter(Boolean).join(" · ")} (${groupedLedger.reduce((s, g) => s + g.count, 0)} findings)`
                : unclassifiedFindings.length > 0
                  ? `${unclassifiedFindings.length} open findings waiting in Data agent`
                  : `${activeProblemFindings.filter((f) => f.status === "error").length} errors queued for Treat · ${activeProblemFindings.filter((f) => f.status === "signal").length} signals kept`}
          </span>
          {hasFilter && !showCoverage && (
            <button
              type="button"
              onClick={() => {
                setResolvedOnly(false);
                setSelectedIssue(null);
                setSelectedVerdict(null);
              }}
              className="cursor-pointer font-medium text-foreground underline-offset-2 hover:underline"
            >
              Clear filter
            </button>
          )}
        </div>

        <div className="flex items-center gap-4">
          {!showCoverage && !hasFilter && (
            <button
              type="button"
              onClick={() => setShowAllDetails((v) => !v)}
              className="cursor-pointer text-muted-foreground text-xs underline-offset-2 transition-colors hover:text-foreground hover:underline"
            >
              {showAllDetails ? "Hide details" : `View all details (${groupedLedger.length})`}
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowCoverage((v) => !v)}
            className={cn(
              "cursor-pointer text-xs underline-offset-2 transition-colors hover:underline",
              showCoverage ? "font-semibold text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {showCoverage ? "Back to summary" : "Check coverage"}
          </button>
        </div>
      </div>

      {/* Details only appear when user clicks a chart bar/segment, toggles View all details, or opens Check coverage */}
      {(showCoverage || hasFilter || showAllDetails) && (
        <div className="border-t px-5 py-4 sm:px-8">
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
          ) : groupedLedger.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground text-xs">No findings match this filter.</p>
          ) : (
            <div className="divide-y border-b text-xs">
              <div className="hidden grid-cols-[minmax(0,13.5rem)_5rem_7.5rem_minmax(0,1fr)] items-center gap-4 pb-2 font-medium text-[11px] text-muted-foreground sm:grid">
                <span className="pl-5">Issue</span>
                <span>Columns</span>
                <span>Decision</span>
                <span>Rationale</span>
              </div>

              {groupedLedger.map((group) => {
                const expanded = expandedKey === group.key;
                const verdictLabel =
                  group.status === "remaining"
                    ? "Needs decision"
                    : group.status === "error"
                      ? "Error -> Treat"
                      : group.status === "signal"
                        ? "Signal · Keep"
                        : "Limitation";
                const verdictTone =
                  group.status === "remaining"
                    ? "text-amber-700 dark:text-amber-400"
                    : group.status === "error"
                      ? "text-rose-700 dark:text-rose-400"
                      : group.status === "signal"
                        ? "text-emerald-700 dark:text-emerald-400"
                        : "text-muted-foreground";
                return (
                  <div key={group.key} className={cn(group.status === "remaining" && "border-l-2 border-amber-500")}>
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => setExpandedKey(expanded ? null : group.key)}
                      className="grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5 text-left transition-colors hover:bg-muted/35 sm:grid-cols-[minmax(0,13.5rem)_5rem_7.5rem_minmax(0,1fr)] sm:gap-4"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        {expanded ? (
                          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                        ) : (
                          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                        )}
                        <span className="truncate font-medium text-foreground">{group.kind}</span>
                        <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                          x{group.count}
                        </span>
                      </span>

                      <span className="hidden font-mono text-[11px] text-muted-foreground tabular-nums sm:inline">
                        {group.columns.length > 0 ? `${group.columns.length} cols` : "table"}
                      </span>

                      <span className={cn("shrink-0 font-medium text-xs", verdictTone)}>{verdictLabel}</span>

                      <span className="hidden truncate text-muted-foreground sm:inline">
                        {group.sampleReason || "-"}
                      </span>
                    </button>

                    {expanded && (
                      <div className="flex flex-col gap-2.5 bg-muted/20 py-3 pr-3 pl-6">
                        {group.sampleReason && (
                          <p className="max-w-3xl text-foreground/85 leading-relaxed">{group.sampleReason}</p>
                        )}
                        {group.columns.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] text-muted-foreground">Columns:</span>
                            {group.columns.map((col) => (
                              <button
                                key={col}
                                type="button"
                                onClick={() => onInspectColumnInTable(col)}
                                className="cursor-pointer rounded bg-background px-1.5 py-0.5 font-mono text-[10.5px] text-foreground/90 ring-1 ring-border transition-colors hover:bg-muted"
                              >
                                {col}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
/* ============================================================================
 * 6 · TREAT — Booktabs Data Preprocessing Protocol Table
 * ========================================================================== */
function TreatScene({
  controller,
  onInspectColumnInTable,
}: {
  controller: DataSheetWorkspaceController;
  onInspectColumnInTable: (column: string) => void;
}) {
  const { sortedSteps, activeTreatStep, setSelectedStepId, headVersion } = controller;

  return (
    <div className="px-5 py-6 sm:px-8">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="font-serif font-medium text-base text-foreground">Table · Data preprocessing protocol</h3>
            <p className="mt-0.5 text-muted-foreground text-xs">
              Approved transformations applied sequentially to construct the clean analysis table.
            </p>
          </div>
          {headVersion && (
            <span className="inline-flex items-center gap-1.5 font-mono text-muted-foreground text-xs">
              <GitBranch className="size-3.5" aria-hidden />
              Clean version: <strong className="font-medium text-foreground">{versionLabel(headVersion)}</strong>
            </span>
          )}
        </div>

        {sortedSteps.length === 0 ? (
          <p className="border-y py-4 text-muted-foreground text-xs leading-relaxed">
            No preprocessing transformations recorded yet. When findings are marked as errors in Diagnose, proposed
            cleaning steps appear here with cell-level diff previews.
          </p>
        ) : (
          <div className="overflow-x-auto border-y border-foreground/20">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-foreground/15 font-mono text-[10.5px] text-muted-foreground uppercase tracking-wider">
                  <th className="py-2 pr-3 font-medium">#</th>
                  <th className="py-2 pr-4 font-medium">Operation</th>
                  <th className="py-2 pr-4 font-medium">Target columns</th>
                  <th className="py-2 pr-4 font-medium">Rationale</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 text-right font-medium">Diff</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {sortedSteps.map((step, idx) => {
                  const isSelected = activeTreatStep?.id === step.id;
                  const isApproved = step.state === "approved";
                  const isRejected = step.state === "rejected";
                  return (
                    <tr
                      key={step.id}
                      onClick={() => setSelectedStepId(step.id)}
                      className={cn("cursor-pointer transition-colors hover:bg-muted/35", isSelected && "bg-muted/50")}
                    >
                      <td className="py-2.5 pr-3 align-top font-mono text-muted-foreground tabular-nums">S{idx + 1}</td>
                      <td className="py-2.5 pr-4 align-top font-medium text-foreground whitespace-nowrap">
                        {stepKindLabel(step.kind)}
                        <span className="block font-normal text-[10.5px] text-muted-foreground">
                          by {step.proposed_by}
                        </span>
                      </td>
                      <td className="max-w-44 py-2.5 pr-4 align-top font-mono text-[11px] text-foreground/90">
                        {step.columns.length > 0 ? step.columns.join(", ") : "Whole table"}
                      </td>
                      <td className="max-w-xs py-2.5 pr-4 align-top text-muted-foreground leading-relaxed">
                        {step.reason || "—"}
                      </td>
                      <td className="py-2.5 pr-3 align-top whitespace-nowrap font-mono text-[11px]">
                        <span
                          className={cn(
                            isApproved
                              ? "text-teal-700 dark:text-teal-400"
                              : isRejected
                                ? "text-rose-700 line-through dark:text-rose-400"
                                : "text-amber-700 dark:text-amber-400",
                          )}
                        >
                          {isApproved ? "Applied" : isRejected ? "Rejected" : "Proposed"}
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
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
 * 7 · EXPLORE — Live EDA Charts Grid + Features & Patterns
 * ========================================================================== */
function ExploreScene({ controller }: { controller: DataSheetWorkspaceController }) {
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

  const revealStage = useProgressiveReveal(`${workspaceId}:explore`, 3, controller.reducedMotion, 460);

  const charts: EdaItem[] = useMemo(
    () => (edaStory ? [...edaStory.items, ...edaStory.more].filter((item) => !item.gated && item.spec) : []),
    [edaStory],
  );

  return (
    <div className="px-5 py-5 sm:px-6">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
        <CorrelationHeatmap key={datasetInfo?.versionId ?? workspaceId} columns={chartColumns} rows={previewRows} />

        {revealStage >= 2 &&
          (!edaStory ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4 text-xs text-muted-foreground">
              <div className="flex items-center gap-2">
                {edaRunning ? (
                  <Spinner className="size-3.5" />
                ) : (
                  <BarChart3 className="size-3.5 text-muted-foreground" aria-hidden />
                )}
                <span>
                  {edaRunning
                    ? "Computing exploratory distributions and outcome relations on the exploration split…"
                    : "Additional exploratory figures (distributions, feature patterns, and outcome relations) are computed on the exploration split without peeking at your sealed holdout."}
                </span>
              </div>
              {canWrite && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={edaRunning}
                  onClick={() => void handleRunEda()}
                  className="h-7 shrink-0 whitespace-nowrap font-mono text-[11px]"
                >
                  {edaRunning ? "Running…" : "Run EDA"}
                </Button>
              )}
            </div>
          ) : (
            <>
              {outcomeView && (
                <motion.figure
                  initial={controller.reducedMotion ? false : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                  className="flex flex-col gap-2.5 border-b pb-5"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <figcaption className="font-serif font-medium text-base text-foreground">
                      Figure 2 · {outcomeView.item.title}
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
                    locked until you state your prediction.
                  </span>
                </motion.div>
              )}

              {revealStage >= 3 && charts.length > 0 && (
                <div className="grid grid-cols-1 gap-x-8 gap-y-6 xl:grid-cols-2">
                  {charts.slice(0, 8).map((item, idx) => (
                    <motion.figure
                      key={`${item.layer}:${item.kind}:${item.title}`}
                      initial={controller.reducedMotion ? false : { opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={
                        controller.reducedMotion
                          ? { duration: 0 }
                          : { duration: 0.3, delay: idx * 0.14, ease: [0.16, 1, 0.3, 1] }
                      }
                      className="flex flex-col gap-2 border-t pt-4"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <figcaption className="font-serif font-medium text-sm text-foreground">
                          Figure {idx + (outcomeView ? 3 : 2)} · {item.title}
                        </figcaption>
                        <span className="font-mono text-[10.5px] text-muted-foreground uppercase">{item.kind}</span>
                      </div>
                      <p className="text-muted-foreground text-xs leading-relaxed">{item.explanation.see}</p>
                      {item.spec && <EdaChartRenderer spec={item.spec} />}
                      {item.explanation.why && (
                        <p className="text-[11px] text-muted-foreground italic">{item.explanation.why}</p>
                      )}
                    </motion.figure>
                  ))}
                </div>
              )}
            </>
          ))}

        {revealStage >= 3 && Boolean(edaStory) && (
          <FeaturesPatternsPanel
            projectId={projectId}
            workspaceId={workspaceId}
            datasetId={datasetInfo?.datasetId}
            checked={checked}
          />
        )}
      </div>
    </div>
  );
}

/* ============================================================================
 * 8 · VALIDATE — Scorecard + Inline Compare & Independent Critique
 * ========================================================================== */
const VERIFY_CONDITION_COPY: Record<string, { label: string; hint: string }> = {
  findings: { label: "Findings handled", hint: "Every finding classified or treated" },
  steps: { label: "Recipe valid", hint: "Cleaning steps valid & approved" },
  rebuild: { label: "Reproducible", hint: "Rebuilds identically from raw data" },
  rerun: { label: "Re-check clean", hint: "No new issues after cleaning" },
};

function ValidateScene({ controller }: { controller: DataSheetWorkspaceController }) {
  const {
    projectId,
    workspaceId,
    datasetInfo,
    checked,
    canWrite,
    versionsList,
    verifyConditions,
    verifyView,
    verifyEarlier,
    verifyRunning,
    handleRunVerify,
  } = controller;

  const [limitationsOpen, setLimitationsOpen] = useState(false);
  const revealStage = useProgressiveReveal(`${workspaceId}:verify`, 2, controller.reducedMotion, 480);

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

  const hasVerified = Boolean(verifyView || verifyEarlier);
  const totalConds = Math.max(1, verifyConditions.length);
  const passed = verifyConditions.filter((c) => c.holds).length;
  const passRatio = passed / totalConds;
  const verdictClean = verifyView?.clean ?? verifyEarlier?.clean;
  const limitations = verifyView?.limitations ?? verifyEarlier?.limitations ?? [];

  const groupedLimitations = useMemo(() => {
    const map = new Map<string, { title: string; kind: string; count: number; columns: string[] }>();
    for (const item of limitations) {
      if (typeof item === "string") {
        const existing = map.get(item);
        if (existing) existing.count += 1;
        else map.set(item, { title: item, kind: "note", count: 1, columns: [] });
        continue;
      }
      const obj = item as { kind?: string; title?: string; detail?: string };
      const rawTitle = (obj.title ?? "Limitation").replaceAll("_", " ");
      const title = rawTitle.charAt(0).toUpperCase() + rawTitle.slice(1);
      const detail = obj.detail ?? "";
      const colMatch = detail.match(/columns?\s+(.+)$/i);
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
          kind: (obj.kind ?? "finding").replaceAll("_", " "),
          count: 1,
          columns: cols,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [limitations]);

  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - passRatio);

  return (
    <div className="px-5 py-6 sm:px-8">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
        {/* Hero Visual: Readiness Ring + Connected 4-Gate Pipeline */}
        <section className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-foreground text-xs">Validation gates</span>
            {canWrite && (
              <Button
                type="button"
                variant={hasVerified ? "ghost" : "outline"}
                size="xs"
                disabled={verifyRunning}
                onClick={() => void handleRunVerify()}
                className={hasVerified ? "text-muted-foreground hover:text-foreground" : undefined}
              >
                {verifyRunning ? <Spinner data-icon="inline-start" /> : <ShieldCheck data-icon="inline-start" />}
                {verifyRunning ? "Validating…" : hasVerified ? "Re-run" : "Run validation"}
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 items-center gap-8 md:grid-cols-[12rem_minmax(0,1fr)]">
            {/* Left: Animated Readiness Gauge Ring */}
            <div className="flex flex-col items-center gap-2">
              <div className="relative size-28">
                <svg
                  viewBox="0 0 100 100"
                  className="-rotate-90 size-full"
                  role="img"
                  aria-label={`${passed} of ${verifyConditions.length} gates passed`}
                >
                  <circle cx="50" cy="50" r={radius} fill="none" strokeWidth="9" className="stroke-muted/70" />
                  <motion.circle
                    cx="50"
                    cy="50"
                    r={radius}
                    fill="none"
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    initial={{ strokeDashoffset: circumference }}
                    animate={{ strokeDashoffset }}
                    transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                    className={verdictClean ? "stroke-emerald-500" : "stroke-amber-500"}
                  />
                </svg>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="font-mono font-semibold text-xl text-foreground tabular-nums leading-none">
                    <AnimatedNumber value={passed} duration={450} />/{verifyConditions.length}
                  </span>
                  <span
                    className={cn(
                      "mt-1 font-medium text-[10.5px]",
                      verdictClean ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400",
                    )}
                  >
                    {verdictClean ? "All passed" : `${verifyConditions.length - passed} blocked`}
                  </span>
                </div>
              </div>
            </div>

            {/* Right: Research-Run style high-contrast 4-gate status tiles (matches Execution Image #8) */}
            <div className="relative flex flex-col gap-3">
              <ol className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {verifyConditions.map((cond, idx) => {
                  const copy = VERIFY_CONDITION_COPY[cond.name.toLowerCase()] ?? {
                    label: cond.name,
                    hint: "",
                  };
                  return (
                    <motion.li
                      key={cond.name}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.25, delay: idx * 0.06, ease: [0.16, 1, 0.3, 1] }}
                      className={cn(
                        "flex flex-col justify-between gap-2.5 rounded-xl p-3 text-xs",
                        cond.holds
                          ? "bg-emerald-600 text-white dark:bg-emerald-700"
                          : "bg-rose-600 text-white dark:bg-rose-700",
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-semibold leading-tight">{copy.label}</span>
                        {cond.holds ? (
                          <Check className="size-3.5 shrink-0" strokeWidth={2.5} aria-hidden />
                        ) : (
                          <XCircle className="size-3.5 shrink-0" aria-hidden />
                        )}
                      </div>
                      <p className="text-[11px] leading-snug opacity-85">{copy.hint}</p>
                      <span className="font-semibold text-[11px] tracking-tight">
                        {cond.holds ? "Passed" : "Needs action"}
                      </span>
                    </motion.li>
                  );
                })}
              </ol>

              {/* Compact visual bar for Recorded limitations */}
              {groupedLimitations.length > 0 && (
                <div className="mt-2 flex flex-col gap-1.5 border-t pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-muted-foreground">
                      <strong className="font-medium text-foreground">Recorded limitations</strong> ·{" "}
                      {limitations.length} notes across {groupedLimitations.length} areas
                    </span>
                    <button
                      type="button"
                      aria-expanded={limitationsOpen}
                      onClick={() => setLimitationsOpen((v) => !v)}
                      className="inline-flex cursor-pointer items-center gap-1 text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline"
                    >
                      <span>{limitationsOpen ? "Hide details" : "Inspect"}</span>
                      {limitationsOpen ? (
                        <ChevronDown className="size-3.5" aria-hidden />
                      ) : (
                        <ChevronRight className="size-3.5" aria-hidden />
                      )}
                    </button>
                  </div>
                  <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted/60" aria-hidden>
                    {groupedLimitations.map((g, i) => {
                      const pct = Math.max(8, Math.round((g.count / Math.max(1, limitations.length)) * 100));
                      const barColor = g.kind.toLowerCase().includes("coverage") ? "bg-sky-500/70" : "bg-amber-500/70";
                      return (
                        <span
                          key={g.title}
                          title={`${g.title} (x${g.count})`}
                          className={cn(
                            "h-full border-r border-background last:border-r-0",
                            barColor,
                            i % 2 === 1 && "opacity-75",
                          )}
                          style={{ width: `${pct}%` }}
                        />
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {limitationsOpen && groupedLimitations.length > 0 && (
            <ul className="flex flex-col gap-3 text-xs">
              {groupedLimitations.map((g) => (
                <li key={g.title} className="flex flex-col gap-1.5 border-l-2 border-amber-500/80 py-0.5 pl-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-foreground">{g.title}</span>
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">x{g.count}</span>
                    </div>
                    <span className="font-mono text-[11px] text-muted-foreground capitalize">{g.kind}</span>
                  </div>
                  {g.columns.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {g.columns.map((col) => (
                        <code
                          key={col}
                          className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10.5px] text-foreground/85"
                        >
                          {col}
                        </code>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <motion.div
          initial={controller.reducedMotion ? false : { opacity: 0, y: 8 }}
          animate={revealStage >= 2 ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
          transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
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

        {versionsList.length >= 2 && (
          <ComparePanel
            projectId={projectId}
            workspaceId={workspaceId}
            datasetId={datasetInfo?.datasetId}
            versions={[...versionsList]}
            canWrite={canWrite}
          />
        )}
      </div>
    </div>
  );
}
/* ============================================================================
 * 9 · HANDOFF — Unified Scientific Data Card Document
 * ========================================================================== */
function HandoffScene({ controller }: { controller: DataSheetWorkspaceController }) {
  return <DataCardDocument controller={controller} />;
}
