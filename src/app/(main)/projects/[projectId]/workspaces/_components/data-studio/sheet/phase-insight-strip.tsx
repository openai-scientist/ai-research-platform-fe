"use client";

import { cn } from "cn";
import {
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  Eye,
  GitBranch,
  Layers,
  Lock,
  Send,
  ShieldCheck,
  Sparkles,
  Wrench,
  XCircle,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import { AnimatedNumber } from "../../../../_components/run-studio/animated-number";
import { dswTone } from "../studio-tone";
import { stepKindLabel, versionLabel } from "../workflow/phase-5-treat/treat-model";
import type { DataSheetWorkspaceController } from "./use-data-sheet-workspace";

/**
 * Phase-specific visual insight strip rendered above the Data Sheet for Steps 2–7
 * (Survey, Diagnose, Treat, Explore, Validate, Handoff).
 * Mirrors Research Run Studio's motion craft: AnimatedNumber counters, smooth AnimatePresence
 * transitions, and 100% real backend-driven metrics & clickable navigation cues.
 */
export function PhaseInsightStrip({
  controller,
  onScrollToColumn,
}: {
  controller: DataSheetWorkspaceController;
  onScrollToColumn: (column: string) => void;
}) {
  const {
    activePhase,
    checked,
    isChecking,
    reducedMotion,
    columns,
    allFindings,
    activeProblemFindings,
    unclassifiedFindings,
    sortedSteps,
    activeTreatStep,
    setSelectedStepId,
    headVersion,
    edaStory,
    outcomeUnlocked,
    recordedLooksCount,
    declaredOutcome,
    verifyConditions,
    verifyView,
    verifyEarlier,
    constraints,
    forbiddenColumns,
    handoff,
    sealed,
    setInspector,
  } = controller;

  if (!checked || isChecking) return null;

  const content = (() => {
    // 2 · SURVEY — Data health overview + clickable columns with findings
    if (activePhase === "survey") {
      const findingByCol = new Map<string, number>();
      for (const f of allFindings) {
        for (const col of f.columns) {
          findingByCol.set(col, (findingByCol.get(col) ?? 0) + 1);
        }
      }
      const flaggedCols = Array.from(findingByCol.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6);
      const cleanCols = Math.max(0, columns.length - findingByCol.size);

      return (
        <div className="flex flex-col gap-2.5 rounded-xl bg-card px-4 py-3 text-xs shadow-2xs ring-1 ring-border">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className={`size-3.5 ${dswTone.completeIcon}`} aria-hidden />
                <strong className="font-mono font-semibold tabular-nums">
                  <AnimatedNumber value={cleanCols} duration={500} />
                </strong>
                <span className="text-muted-foreground">clean cols</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <AlertTriangle className={`size-3.5 ${dswTone.attentionIcon}`} aria-hidden />
                <strong className="font-mono font-semibold tabular-nums">
                  <AnimatedNumber value={findingByCol.size} duration={500} />
                </strong>
                <span className="text-muted-foreground">cols with findings</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Layers className={`size-3.5 ${dswTone.analysisIcon}`} aria-hidden />
                <strong className="font-mono font-semibold tabular-nums">
                  <AnimatedNumber value={activeProblemFindings.length} duration={500} />
                </strong>
                <span className="text-muted-foreground">issues to diagnose</span>
              </span>
            </div>
            <span className="text-[11px] text-muted-foreground">Click any column below to inspect distribution</span>
          </div>

          {flaggedCols.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-t pt-2.5">
              <span className="mr-1 font-medium text-[11px] text-muted-foreground">Most flagged:</span>
              {flaggedCols.map(([col, count]) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => onScrollToColumn(col)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/[0.07] px-2 py-0.5 font-mono text-[11px] text-amber-900 transition-colors hover:bg-amber-500/15 dark:text-amber-200"
                >
                  <span>{col}</span>
                  <span className="opacity-70">({count})</span>
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }

    // 3 · DIAGNOSE — Classification progress bar + breakdown pills
    if (activePhase === "diagnose") {
      const total = activeProblemFindings.length;
      const classified = Math.max(0, total - unclassifiedFindings.length);
      const pct = total > 0 ? Math.round((classified / total) * 100) : 100;
      const errorCount = activeProblemFindings.filter((f) => f.status === "error").length;
      const signalCount = activeProblemFindings.filter((f) => f.status === "signal").length;

      return (
        <div className="flex flex-col gap-2.5 rounded-xl bg-card px-4 py-3 text-xs shadow-2xs ring-1 ring-border">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="font-semibold text-foreground">Diagnosis progress</span>
              <div className="h-2 w-28 overflow-hidden rounded-full bg-muted" aria-hidden>
                <motion.div
                  className="h-full bg-emerald-500"
                  initial={false}
                  animate={{ width: `${pct}%` }}
                  transition={{ duration: reducedMotion ? 0 : 0.4, ease: [0.16, 1, 0.3, 1] }}
                />
              </div>
              <span className="font-mono text-muted-foreground tabular-nums">
                <AnimatedNumber value={classified} duration={450} />/{total} classified
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary" className={`h-5 px-2 text-[10.5px] ${dswTone.attention}`}>
                {unclassifiedFindings.length} remaining
              </Badge>
              {errorCount > 0 && (
                <Badge variant="secondary" className={`h-5 px-2 text-[10.5px] ${dswTone.rejected}`}>
                  {errorCount} error
                </Badge>
              )}
              {signalCount > 0 && (
                <Badge variant="secondary" className={`h-5 px-2 text-[10.5px] ${dswTone.complete}`}>
                  {signalCount} signal
                </Badge>
              )}
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => setInspector({ kind: "coverage_sorted" })}
                className="h-6 px-2 text-[11px]"
              >
                Coverage
              </Button>
            </div>
          </div>
        </div>
      );
    }

    // 4 · TREAT — Interactive cleaning recipe step pills + clean version lineage
    if (activePhase === "treat") {
      const proposed = sortedSteps.filter((s) => s.state === "proposed").length;
      const approved = sortedSteps.filter((s) => s.state === "approved").length;
      const rejected = sortedSteps.filter((s) => s.state === "rejected").length;

      return (
        <div className="flex flex-col gap-2.5 rounded-xl bg-card px-4 py-3 text-xs shadow-2xs ring-1 ring-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                <Wrench className={`size-3.5 ${dswTone.analysisIcon}`} aria-hidden />
                Cleaning recipe
              </span>
              <span className="font-mono text-muted-foreground tabular-nums">
                <AnimatedNumber value={approved} duration={450} /> approved ·{" "}
                <AnimatedNumber value={proposed} duration={450} /> pending
                {rejected > 0 ? ` · ${rejected} rejected` : ""}
              </span>
            </div>
            {headVersion && (
              <Badge variant="secondary" className={`h-5 gap-1 font-mono text-[10.5px] ${dswTone.data}`}>
                <GitBranch className="size-3" aria-hidden />
                {versionLabel(headVersion)}
              </Badge>
            )}
          </div>

          {sortedSteps.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-t pt-2.5">
              {sortedSteps.map((step, i) => {
                const isSelected = activeTreatStep?.id === step.id;
                const Icon = step.state === "approved" ? CheckCircle2 : step.state === "rejected" ? XCircle : Clock;
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => {
                      setSelectedStepId(step.id);
                      if (step.columns[0]) onScrollToColumn(step.columns[0]);
                    }}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                      isSelected
                        ? dswTone.selected
                        : step.state === "approved"
                          ? "border-emerald-500/30 bg-emerald-500/[0.06] text-emerald-800 hover:bg-emerald-500/12 dark:text-emerald-200"
                          : step.state === "proposed"
                            ? "border-amber-500/35 bg-amber-500/[0.07] text-amber-900 hover:bg-amber-500/15 dark:text-amber-200"
                            : "border-border bg-muted/40 text-muted-foreground hover:bg-muted",
                    )}
                  >
                    <Icon className="size-3 shrink-0" aria-hidden />
                    <span>
                      {i + 1}. {stepKindLabel(step.kind)}
                    </span>
                    {step.columns[0] && <span className="font-mono opacity-75">({step.columns[0]})</span>}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    // 5 · EXPLORE — Outcome Gate status + EDA summary
    if (activePhase === "explore") {
      return (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card px-4 py-3 text-xs shadow-2xs ring-1 ring-border">
          <div className="flex flex-wrap items-center gap-2.5">
            <Badge
              variant="secondary"
              className={cn("h-5 gap-1 text-[10.5px]", outcomeUnlocked ? dswTone.complete : dswTone.attention)}
            >
              {outcomeUnlocked ? <Eye className="size-3" aria-hidden /> : <Lock className="size-3" aria-hidden />}
              {outcomeUnlocked
                ? `Outcome unlocked · Look #${Math.max(1, recordedLooksCount)}`
                : declaredOutcome
                  ? `Outcome (${declaredOutcome}) gated — predict first`
                  : "Exploratory analysis"}
            </Badge>
            {edaStory && (
              <span className="inline-flex items-center gap-1 text-muted-foreground">
                <BarChart3 className={`size-3.5 ${dswTone.dataIcon}`} aria-hidden />
                EDA summary ready
              </span>
            )}
          </div>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => setInspector({ kind: "eda_features" })}
            className="h-6.5 text-xs"
          >
            <Sparkles data-icon="inline-start" className={dswTone.analysisIcon} />
            Features &amp; patterns
          </Button>
        </div>
      );
    }

    // 6 · VALIDATE — 4-condition verification scorecard
    if (activePhase === "verify") {
      const passed = verifyConditions.filter((c) => c.holds).length;
      const verdictClean = verifyView?.clean ?? verifyEarlier?.clean;

      return (
        <div className="flex flex-col gap-2.5 rounded-xl bg-card px-4 py-3 text-xs shadow-2xs ring-1 ring-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck
                className={cn("size-4", verdictClean ? dswTone.completeIcon : dswTone.analysisIcon)}
                aria-hidden
              />
              <span className="font-semibold text-foreground">Verification scorecard</span>
              <span className="font-mono text-muted-foreground tabular-nums">
                {verifyConditions.length ? (
                  <>
                    <AnimatedNumber value={passed} duration={450} />/{verifyConditions.length} checks passing
                  </>
                ) : (
                  "Check details unavailable"
                )}
              </span>
            </div>
            {verdictClean !== undefined && (
              <Badge variant="secondary" className={verdictClean ? dswTone.complete : dswTone.attention}>
                {verdictClean ? "Verified clean" : "Needs attention"}
              </Badge>
            )}
          </div>

          {verifyConditions.length > 0 && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {verifyConditions.map((cond) => (
                <div
                  key={cond.name}
                  className={cn(
                    "flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[11px]",
                    cond.holds
                      ? "border-emerald-500/30 bg-emerald-500/[0.06] text-emerald-800 dark:text-emerald-200"
                      : "border-border bg-muted/35 text-muted-foreground",
                  )}
                >
                  {cond.holds ? (
                    <Check className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                  ) : (
                    <Circle className="size-3 shrink-0" aria-hidden />
                  )}
                  <span className="truncate">{cond.name}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      );
    }

    // 7 · HANDOFF — Readiness checklist + constraints + candidate questions
    if (activePhase === "handoff") {
      const candidateQuestions = handoff?.candidate_questions ?? [];
      return (
        <div className="flex flex-col gap-2.5 rounded-xl bg-card px-4 py-3 text-xs shadow-2xs ring-1 ring-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary" className={sealed ? dswTone.complete : dswTone.attention}>
                <Lock data-icon="inline-start" className="size-3" />
                {sealed ? "Holdout sealed" : "Unsealed"}
              </Badge>
              {declaredOutcome && (
                <Badge variant="secondary" className={`font-mono ${dswTone.analysis}`}>
                  Outcome: {declaredOutcome}
                </Badge>
              )}
              {forbiddenColumns.length > 0 && (
                <Badge variant="secondary" className={dswTone.rejected}>
                  {forbiddenColumns.length} forbidden
                </Badge>
              )}
            </div>
            <Button
              type="button"
              size="xs"
              onClick={() => setInspector({ kind: "handoff_publish" })}
              className="h-6.5 text-xs"
            >
              <Send data-icon="inline-start" className="size-3" />
              Publish &amp; export
            </Button>
          </div>

          {(constraints.length > 0 || candidateQuestions.length > 0) && (
            <div className="flex flex-wrap items-start gap-3 border-t pt-2.5">
              {constraints.length > 0 && (
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                  <span className="font-medium text-muted-foreground">Constraints:</span>
                  {constraints.slice(0, 5).map((c) => (
                    <Badge
                      key={`${c.kind}:${c.columns.join(",")}`}
                      variant="outline"
                      className="font-mono text-[10.5px]"
                    >
                      {c.kind.replaceAll("_", " ")}
                      {c.columns.length > 0 ? ` (${c.columns.join(", ")})` : ""}
                    </Badge>
                  ))}
                  {constraints.length > 5 && (
                    <span className="text-muted-foreground">+{constraints.length - 5} more</span>
                  )}
                </div>
              )}
              {candidateQuestions.length > 0 && (
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="font-medium text-muted-foreground">Candidate questions:</span>
                  <ul className="flex flex-col gap-0.5 text-foreground/90">
                    {candidateQuestions.slice(0, 3).map((q) => (
                      <li key={q.text} className="truncate">
                        · {q.text}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      );
    }

    return null;
  })();

  return (
    <AnimatePresence mode="wait" initial={false}>
      {content && (
        <motion.div
          key={`insight-${activePhase}`}
          initial={reducedMotion ? false : { opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="mx-4 mb-2.5 shrink-0 sm:mx-6"
        >
          {content}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
