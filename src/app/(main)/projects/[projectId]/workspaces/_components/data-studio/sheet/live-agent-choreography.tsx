"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { ArrowRight, Check } from "lucide-react";
import { motion } from "motion/react";

import type { LiveThinkingStep, TimelineActor } from "../timeline-reducer";
import type { WorkflowPhaseKey } from "../workflow/types";

export type LiveActorKind = "agent" | "critic";

export interface LivePipelineStage {
  id: string;
  label: string;
  state: "done" | "active" | "pending";
}

export interface LiveAgentChoreography {
  working: boolean;
  actor: LiveActorKind;
  actorCode: "DA" | "CR";
  actorName: "Data agent" | "Critic";
  action: string;
  detail: string | null;
  stages: readonly LivePipelineStage[];
  activeStageId: string | null;
  focusedColumns: readonly string[];
  focusedIssueHint: string | null;
}

interface StageBlueprint {
  id: string;
  label: string;
  match: RegExp;
}

const PHASE_PIPELINES: Record<WorkflowPhaseKey, readonly StageBlueprint[]> = {
  choose: [
    { id: "search", label: "Search catalogues", match: /search|openml|uci|catalogue/i },
    { id: "score", label: "Score fit", match: /score|choose|candidate|rank/i },
    { id: "intake", label: "Load version", match: /intake|download|load|check/i },
  ],
  intake: [
    { id: "read", label: "Read table", match: /read|load|intake|schema/i },
    { id: "check", label: "Baseline checks", match: /check|survey|profile|finding/i },
    { id: "seal", label: "Seal holdout", match: /seal|split|holdout|exploratory/i },
  ],
  understand: [
    { id: "schema", label: "Read schema", match: /schema|table|column|dictionary/i },
    { id: "docs", label: "Inspect docs", match: /doc|source|extract|guide|context/i },
    { id: "roles", label: "Stamp roles", match: /role|meaning|unit|describe|settle/i },
    { id: "outcome", label: "Confirm outcome", match: /outcome|target|confirm|critic|check of an answer/i },
  ],
  survey: [
    { id: "scan", label: "Scan columns", match: /scan|read|schema|profile|eda|column|struct/i },
    { id: "checks", label: "Run checks", match: /check|survey|missing|outlier|duplicate/i },
    { id: "findings", label: "Mark findings", match: /finding|card|coverage|anomal/i },
    { id: "summary", label: "Health summary", match: /summary|move|complete|done/i },
  ],
  diagnose: [
    { id: "read", label: "Read evidence", match: /read|guide|doc|card|coverage|extract/i },
    { id: "inspect", label: "Inspect finding", match: /finding|inspect|column|check/i },
    { id: "classify", label: "Classify issue", match: /classif|diagnos|error|signal|limit|decid/i },
    { id: "critic", label: "Critic audit", match: /critic|skeptic|conclude the check|verify|answer/i },
  ],
  treat: [
    { id: "plan", label: "Plan recipe", match: /plan|propos|step|diagnos|guide/i },
    { id: "preview", label: "Preview diff", match: /preview|diff|simulate|impact/i },
    { id: "apply", label: "Apply steps", match: /approv|apply|treat|clean|imput|drop|transform/i },
    { id: "rebuild", label: "Build clean v2", match: /version|rebuild|build|verify|materialize/i },
  ],
  explore: [
    { id: "predict", label: "State prediction", match: /predict|expect|hypothesis|gate/i },
    { id: "unlock", label: "Open outcome", match: /unlock|outcome|look/i },
    { id: "patterns", label: "Find patterns", match: /eda|pattern|correl|plot|chart|explor/i },
    { id: "features", label: "Rank features", match: /feature|signal|noise|permut|rank/i },
  ],
  verify: [
    { id: "rebuild", label: "Rebuild clean", match: /rebuild|clean|version/i },
    { id: "checks", label: "Run checks", match: /verify|check|condition|invar|leak/i },
    { id: "compare", label: "Compare v1 vs v2", match: /compar|diff|shift|distrib/i },
    { id: "critique", label: "Independent critique", match: /critic|critique|skeptic|audit|review/i },
  ],
  handoff: [
    { id: "timing", label: "Timing answers", match: /timing|question|leakage|pre-decision/i },
    { id: "locks", label: "Lock constraints", match: /constraint|lock|forbid|view/i },
    { id: "ready", label: "Check readiness", match: /readi|exit|gate|critic/i },
    { id: "publish", label: "Publish card", match: /publish|handoff|export|card/i },
  ],
};

const ISSUE_HINT_MATCHERS: readonly { hint: string; pattern: RegExp }[] = [
  { hint: "duplicate", pattern: /\bduplicat/i },
  { hint: "missing", pattern: /\b(co-?missing|missing|null|blank|na)\b/i },
  { hint: "outlier", pattern: /\b(mv\s*outlier|outlier|multivariate)\b/i },
  { hint: "extreme", pattern: /\b(extreme|skew|tail|bound)\b/i },
  { hint: "text", pattern: /\b(struct|text|pii|email|regex|string|format)\b/i },
  { hint: "scale", pattern: /\b(scale|unit|magnitude|range)\b/i },
  { hint: "sparse", pattern: /\b(sparse|rare|low[- ]freq|category|cat)\b/i },
  { hint: "label", pattern: /\b(label|casing|typo|variant|inconsisten)\b/i },
  { hint: "unit", pattern: /\b(repeated\s*unit|unit|cluster|group|id)\b/i },
  { hint: "leakage", pattern: /\b(leak|post[- ]decision|target|future)\b/i },
];

function extractFocusedColumns(haystack: string, columns: readonly string[]): string[] {
  if (!haystack || columns.length === 0) return [];
  const lower = haystack.toLowerCase();
  const hits: string[] = [];
  // Match longer column names first so "loan_amount" wins over short substrings.
  const ordered = [...columns].sort((a, b) => b.length - a.length);
  for (const col of ordered) {
    if (col.length < 2) continue;
    const escaped = col.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(^|[^a-z0-9_])${escaped}([^a-z0-9_]|$)`, "i").test(lower)) {
      hits.push(col);
      if (hits.length >= 3) break;
    }
  }
  return hits;
}

function extractIssueHint(haystack: string): string | null {
  if (!haystack) return null;
  for (const matcher of ISSUE_HINT_MATCHERS) {
    if (matcher.pattern.test(haystack)) return matcher.hint;
  }
  return null;
}

export function deriveLiveChoreography({
  activePhase,
  working,
  activeLiveStep,
  activeActor,
  fallbackAction,
  columns,
}: {
  activePhase: WorkflowPhaseKey;
  working: boolean;
  activeLiveStep: LiveThinkingStep | null | undefined;
  activeActor?: TimelineActor | null;
  fallbackAction: string;
  columns: readonly string[];
}): LiveAgentChoreography {
  const action = activeLiveStep?.label?.trim() || fallbackAction;
  const detail = activeLiveStep?.detail?.trim() || null;
  const combined = `${action} ${detail ?? ""}`.trim();

  const isCritic =
    activeActor === "critic" ||
    /\b(critic|skeptic|critique|conclude the check of an answer|independent review)\b/i.test(combined);
  const actor: LiveActorKind = isCritic ? "critic" : "agent";

  const blueprint = PHASE_PIPELINES[activePhase] ?? PHASE_PIPELINES.understand;
  let activeIndex = working ? 0 : -1;
  if (working) {
    for (let i = blueprint.length - 1; i >= 0; i -= 1) {
      if (blueprint[i].match.test(combined)) {
        activeIndex = i;
        break;
      }
    }
    if (isCritic && activeIndex < blueprint.length - 1) {
      activeIndex = blueprint.length - 1;
    }
  }

  const stages: LivePipelineStage[] = blueprint.map((step, index) => ({
    id: step.id,
    label: step.label,
    state: !working ? "pending" : index < activeIndex ? "done" : index === activeIndex ? "active" : "pending",
  }));

  return {
    working,
    actor,
    actorCode: isCritic ? "CR" : "DA",
    actorName: isCritic ? "Critic" : "Data agent",
    action,
    detail,
    stages,
    activeStageId: activeIndex >= 0 ? (blueprint[activeIndex]?.id ?? null) : null,
    focusedColumns: working ? extractFocusedColumns(combined, columns) : [],
    focusedIssueHint: working ? extractIssueHint(combined) : null,
  };
}

/**
 * Tracks real state transitions across renders and returns keys that were added or mutated
 * within the last `ttlMs` milliseconds (skips initial mount so the first load never flashes).
 */
export function useChangedKeys(entries: readonly { key: string; sig: string }[], ttlMs = 1700): ReadonlySet<string> {
  const prevRef = useRef<Map<string, string> | null>(null);
  const timersRef = useRef<Map<string, number>>(new Map());
  const [changed, setChanged] = useState<Set<string>>(() => new Set());

  const snapshot = useMemo(() => JSON.stringify(entries.map((e) => [e.key, e.sig])), [entries]);

  useEffect(() => {
    const parsed = JSON.parse(snapshot) as [string, string][];
    const next = new Map<string, string>(parsed);
    const prev = prevRef.current;
    prevRef.current = next;
    if (prev === null) return;

    const fresh: string[] = [];
    for (const [key, sig] of next.entries()) {
      const oldSig = prev.get(key);
      if (oldSig !== sig) fresh.push(key);
    }
    if (fresh.length === 0) return;

    setChanged((current) => {
      const copy = new Set(current);
      for (const k of fresh) copy.add(k);
      return copy;
    });

    for (const k of fresh) {
      const existing = timersRef.current.get(k);
      if (existing !== undefined) window.clearTimeout(existing);
      const id = window.setTimeout(() => {
        timersRef.current.delete(k);
        setChanged((current) => {
          if (!current.has(k)) return current;
          const copy = new Set(current);
          copy.delete(k);
          return copy;
        });
      }, ttlMs);
      timersRef.current.set(k, id);
    }
  }, [snapshot, ttlMs]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const id of timers.values()) window.clearTimeout(id);
      timers.clear();
    };
  }, []);

  return changed;
}

export function AgentSpotlightBadge({
  actor,
  compact = false,
  className,
}: {
  actor: LiveActorKind;
  compact?: boolean;
  className?: string;
}) {
  const isCritic = actor === "critic";
  return (
    <span
      className={cn(
        "pointer-events-none inline-flex items-center gap-1 rounded-full font-mono font-semibold text-white shadow-sm",
        compact ? "px-1.5 py-px text-[9px] leading-tight" : "px-2 py-0.5 text-[10px] leading-tight",
        isCritic ? "bg-violet-600 dark:bg-violet-500" : "bg-sky-600 dark:bg-sky-500",
        className,
      )}
    >
      <span className="size-1.5 animate-pulse rounded-full bg-white/90" aria-hidden="true" />
      {isCritic ? "CR" : "DA"}
    </span>
  );
}

/**
 * Live Agent Workstream Strip rendered at the top of DSW phase screens while the agent or Critic works.
 * Pairs a pulsing ripple avatar with the active step's mini-pipeline and clickable focused-column chips.
 */
export function LiveWorkstreamBanner({
  choreography,
  onSelectColumn,
  reducedMotion = false,
}: {
  choreography: LiveAgentChoreography;
  onSelectColumn?: (column: string) => void;
  reducedMotion?: boolean;
}) {
  const isCritic = choreography.actor === "critic";

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "relative flex flex-col gap-2.5 overflow-hidden rounded-xl border px-3.5 py-2.5 transition-colors",
        isCritic
          ? "border-violet-500/30 bg-violet-500/[0.06] dark:border-violet-400/30 dark:bg-violet-400/[0.08]"
          : "border-sky-500/30 bg-sky-500/[0.06] dark:border-sky-400/30 dark:bg-sky-400/[0.08]",
      )}
    >
      {!reducedMotion && (
        <motion.span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-x-0 top-0 h-[2px] w-1/3 bg-gradient-to-r from-transparent to-transparent",
            isCritic ? "via-violet-500/75" : "via-sky-500/75",
          )}
          animate={{ x: ["-100%", "360%"] }}
          transition={{ duration: 2.2, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          {/* Double pulsing ripple avatar */}
          <span className="relative grid size-7 shrink-0 place-items-center" aria-hidden="true">
            {!reducedMotion && (
              <>
                <motion.span
                  className={cn(
                    "pointer-events-none absolute inset-0 rounded-full ring-2",
                    isCritic ? "ring-violet-500/60" : "ring-sky-500/60",
                  )}
                  initial={{ scale: 1, opacity: 0.7 }}
                  animate={{ scale: 1.55, opacity: 0 }}
                  transition={{ duration: 1.4, repeat: Number.POSITIVE_INFINITY, ease: "easeOut" }}
                />
                <motion.span
                  className={cn(
                    "pointer-events-none absolute inset-0 rounded-full ring-2",
                    isCritic ? "ring-violet-500/40" : "ring-sky-500/40",
                  )}
                  initial={{ scale: 1, opacity: 0.5 }}
                  animate={{ scale: 1.55, opacity: 0 }}
                  transition={{ duration: 1.4, delay: 0.7, repeat: Number.POSITIVE_INFINITY, ease: "easeOut" }}
                />
              </>
            )}
            <span
              className={cn(
                "relative z-10 grid size-7 place-items-center rounded-full font-semibold text-[10px] ring-1 ring-inset",
                isCritic
                  ? "bg-violet-500/15 text-violet-800 ring-violet-500/35 dark:text-violet-200"
                  : "bg-sky-500/15 text-sky-800 ring-sky-500/35 dark:text-sky-200",
              )}
            >
              {choreography.actorCode}
            </span>
          </span>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span
                className={cn(
                  "font-semibold",
                  isCritic ? "text-violet-900 dark:text-violet-200" : "text-sky-900 dark:text-sky-200",
                )}
              >
                {choreography.actorName}
              </span>
              <span className="text-muted-foreground">·</span>
              <span className="truncate font-medium text-foreground">{choreography.action}</span>
              {choreography.focusedColumns.map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => onSelectColumn?.(col)}
                  className={cn(
                    "inline-flex h-5 cursor-pointer items-center rounded-md border px-1.5 font-mono text-[10.5px] transition-colors",
                    isCritic
                      ? "border-violet-500/35 bg-violet-500/12 text-violet-900 hover:bg-violet-500/20 dark:text-violet-200"
                      : "border-sky-500/35 bg-sky-500/12 text-sky-900 hover:bg-sky-500/20 dark:text-sky-200",
                  )}
                >
                  {col}
                </button>
              ))}
            </div>
            {choreography.detail && (
              <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground">{choreography.detail}</p>
            )}
          </div>
        </div>

        {/* Phase mini-pipeline showing live progression */}
        <ol aria-label="Active phase steps" className="flex flex-wrap items-center gap-1">
          {choreography.stages.map((stage, idx) => {
            const nextStage = choreography.stages[idx + 1];
            const isFlowingIntoActive = stage.state === "done" && nextStage?.state === "active";
            const isConnectorDone = stage.state === "done" && nextStage?.state === "done";
            return (
              <li key={stage.id} className="inline-flex items-center gap-1">
                <motion.span
                  key={`${stage.id}-${stage.state}`}
                  initial={
                    reducedMotion
                      ? false
                      : stage.state === "active"
                        ? { scale: 0.94, opacity: 0.7 }
                        : stage.state === "done"
                          ? { scale: 0.96, opacity: 0.85 }
                          : false
                  }
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: "spring", stiffness: 420, damping: 28 }}
                  className={cn(
                    "relative inline-flex items-center gap-1.5 overflow-hidden rounded-full border px-2.5 py-0.5 text-[10.5px] transition-colors",
                    stage.state === "done"
                      ? "border-emerald-500/35 bg-emerald-500/10 font-medium text-emerald-800 dark:text-emerald-300"
                      : stage.state === "active"
                        ? isCritic
                          ? "border-violet-500/50 bg-violet-500/15 font-semibold text-violet-900 shadow-2xs ring-2 ring-violet-500/15 dark:text-violet-200 dark:ring-violet-400/20"
                          : "border-sky-500/50 bg-sky-500/15 font-semibold text-sky-900 shadow-2xs ring-2 ring-sky-500/15 dark:text-sky-200 dark:ring-sky-400/20"
                        : "border-border/70 bg-background/70 text-muted-foreground",
                  )}
                >
                  {stage.state === "active" && !reducedMotion && (
                    <motion.span
                      aria-hidden="true"
                      className={cn(
                        "pointer-events-none absolute inset-y-0 w-1/2 -skew-x-12 bg-gradient-to-r from-transparent to-transparent",
                        isCritic ? "via-violet-400/30 dark:via-violet-300/25" : "via-sky-400/30 dark:via-sky-300/25",
                      )}
                      animate={{ x: ["-130%", "260%"] }}
                      transition={{
                        duration: 1.9,
                        repeat: Number.POSITIVE_INFINITY,
                        ease: "easeInOut",
                        repeatDelay: 0.4,
                      }}
                    />
                  )}
                  {stage.state === "done" ? (
                    <motion.span
                      initial={reducedMotion ? false : { scale: 0.4, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ type: "spring", stiffness: 500, damping: 24 }}
                      className="inline-flex shrink-0"
                    >
                      <Check className="size-2.5" aria-hidden="true" />
                    </motion.span>
                  ) : stage.state === "active" ? (
                    <span className="relative flex size-2 shrink-0 items-center justify-center" aria-hidden="true">
                      {!reducedMotion && (
                        <span
                          className={cn(
                            "absolute inline-flex size-full animate-ping rounded-full opacity-75",
                            isCritic ? "bg-violet-500" : "bg-sky-500",
                          )}
                        />
                      )}
                      <span
                        className={cn(
                          "relative inline-flex size-1.5 rounded-full",
                          isCritic ? "bg-violet-600 dark:bg-violet-400" : "bg-sky-600 dark:bg-sky-400",
                        )}
                      />
                    </span>
                  ) : (
                    <span className="font-mono text-[9.5px] opacity-70">{idx + 1}</span>
                  )}
                  <span className="relative z-10 whitespace-nowrap">{stage.label}</span>
                </motion.span>
                {idx < choreography.stages.length - 1 && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "relative inline-flex h-[2px] w-3.5 shrink-0 overflow-hidden rounded-full",
                      isConnectorDone
                        ? "bg-emerald-500/55"
                        : isFlowingIntoActive
                          ? isCritic
                            ? "bg-violet-500/25"
                            : "bg-sky-500/25"
                          : "bg-border",
                    )}
                  >
                    {isFlowingIntoActive && !reducedMotion && (
                      <motion.span
                        className={cn("absolute inset-y-0 w-2 rounded-full", isCritic ? "bg-violet-500" : "bg-sky-500")}
                        animate={{ x: ["-100%", "220%"] }}
                        transition={{ duration: 1.05, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
                      />
                    )}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

/**
 * Compact follow pill banner shown when the user is browsing a different step
 * while Data agent or Critic is actively working on another phase.
 */
export function FollowAgentBanner({
  choreography,
  workingPhaseLabel,
  onFollow,
  reducedMotion = false,
}: {
  choreography: LiveAgentChoreography;
  workingPhaseLabel: string;
  onFollow: () => void;
  reducedMotion?: boolean;
}) {
  const isCritic = choreography.actor === "critic";
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2 text-xs transition-colors",
        isCritic
          ? "border-violet-500/30 bg-violet-500/[0.06] dark:border-violet-400/30 dark:bg-violet-400/[0.08]"
          : "border-sky-500/30 bg-sky-500/[0.06] dark:border-sky-400/30 dark:bg-sky-400/[0.08]",
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="relative flex size-2 shrink-0" aria-hidden="true">
          {!reducedMotion && (
            <span
              className={cn(
                "absolute inline-flex size-full animate-ping rounded-full opacity-75",
                isCritic ? "bg-violet-500" : "bg-sky-500",
              )}
            />
          )}
          <span className={cn("relative inline-flex size-2 rounded-full", isCritic ? "bg-violet-600" : "bg-sky-600")} />
        </span>
        <span className="truncate text-foreground">
          <strong
            className={cn(
              "font-semibold",
              isCritic ? "text-violet-900 dark:text-violet-200" : "text-sky-900 dark:text-sky-200",
            )}
          >
            {choreography.actorName}
          </strong>{" "}
          <span className="text-muted-foreground">is working on</span>{" "}
          <strong className="font-semibold">{workingPhaseLabel}</strong>
          <span className="hidden text-muted-foreground sm:inline"> · {choreography.action}</span>
        </span>
      </div>
      <button
        type="button"
        onClick={onFollow}
        className={cn(
          "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 font-medium text-white text-xs shadow-2xs transition-opacity hover:opacity-90",
          isCritic ? "bg-violet-600 dark:bg-violet-500" : "bg-sky-600 dark:bg-sky-500",
        )}
      >
        <span>Follow {choreography.actorName}</span>
        <ArrowRight className="size-3" aria-hidden="true" />
      </button>
    </div>
  );
}
