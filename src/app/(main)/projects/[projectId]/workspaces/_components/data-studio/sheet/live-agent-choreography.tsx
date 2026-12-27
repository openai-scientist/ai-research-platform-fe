"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { ArrowRight, Check, ChevronDown } from "lucide-react";
import { motion } from "motion/react";
import { type OrbState, ThinkingOrb } from "thinking-orbs";

import type { LiveThinkingStep, PauseExplanation, TimelineActor } from "../timeline-reducer";
import type { WorkflowPhaseKey } from "../workflow/types";
import { pipelineStates } from "./pipeline-states";

export type LiveActorKind = "agent" | "critic";

export interface LivePipelineStage {
  id: string;
  label: string;
  state: "done" | "active" | "pending";
}

export interface LiveAgentChoreography {
  working: boolean;
  actor: LiveActorKind;
  actorCode: string;
  actorName: string;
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
  liveSteps,
  activeActor,
  fallbackAction,
  columns,
}: {
  activePhase: WorkflowPhaseKey;
  working: boolean;
  activeLiveStep: LiveThinkingStep | null | undefined;
  /** Everything the agent did in this turn, to tick only the small steps it finished. */
  liveSteps?: readonly LiveThinkingStep[];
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

  const stages = pipelineStates(blueprint, activeIndex, liveSteps);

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
    // Skip both initial mount and cold-load hydration (empty -> initial API payload) so F5 never flashes existing items.
    if (prev === null || prev.size === 0) return;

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
  code,
  compact = false,
  className,
}: {
  actor: LiveActorKind;
  code?: string;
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
      {code ?? (isCritic ? "CR" : "DA")}
    </span>
  );
}

function resolveOrbState(choreography: LiveAgentChoreography): OrbState {
  const combined =
    `${choreography.activeStageId ?? ""} ${choreography.action} ${choreography.detail ?? ""}`.toLowerCase();
  if (/search|citation|read|scan|audit|survey|literature|profile|inspect/.test(combined)) return "searching";
  if (/synth|gap|matrix|map|bind|link|weave|column|role/.test(combined)) return "weaving";
  if (/write|draft|claim|propose|handoff|brief|purpose|question|frame/.test(combined)) return "composing";
  if (/critic|score|objection|code|pilot|verify|clean|treat|solve|falsif/.test(combined)) return "solving";
  return "working";
}

/**
 * Clean 3D ThinkingOrb avatar whose motion follows what the agent or Critic is currently doing.
 */
function AgentWorkOrb({
  choreography,
  size = 32,
  reducedMotion = false,
}: {
  choreography: LiveAgentChoreography;
  size?: 20 | 32;
  reducedMotion?: boolean;
}) {
  const orbState = resolveOrbState(choreography);
  return (
    <ThinkingOrb
      state={orbState}
      size={size}
      paused={reducedMotion}
      aria-label={`${choreography.actorName} is working`}
      className="shrink-0"
    />
  );
}

/**
 * Live Agent Workstream Strip rendered at the top of DSW & HSW phase screens while the agent or Critic works.
 * Sticky while scrolling, with a 3D ThinkingOrb avatar, mini-pipeline, and clickable focused-column chips.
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
        "sticky top-2.5 z-30 flex flex-col gap-2.5 overflow-hidden rounded-xl border bg-background/92 px-3.5 py-2.5 shadow-sm backdrop-blur-md transition-colors",
        isCritic ? "border-violet-500/30 dark:border-violet-400/30" : "border-sky-500/30 dark:border-sky-400/30",
      )}
    >
      {/* Subtle actor tint layered over opaque frosted glass so scrolled content stays legible */}
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-0 rounded-xl",
          isCritic ? "bg-violet-500/[0.06] dark:bg-violet-400/[0.08]" : "bg-sky-500/[0.06] dark:bg-sky-400/[0.08]",
        )}
      />
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          {/* Clean 3D ThinkingOrb avatar matching the active task */}
          <AgentWorkOrb choreography={choreography} size={32} reducedMotion={reducedMotion} />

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
        "sticky top-2.5 z-30 flex flex-wrap items-center justify-between gap-2.5 overflow-hidden rounded-xl border bg-background/92 px-3.5 py-2 text-xs shadow-sm backdrop-blur-md transition-colors",
        isCritic ? "border-violet-500/25 dark:border-violet-400/25" : "border-sky-500/25 dark:border-sky-400/25",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-0 rounded-xl",
          isCritic ? "bg-violet-500/[0.06] dark:bg-violet-400/[0.08]" : "bg-sky-500/[0.06] dark:bg-sky-400/[0.08]",
        )}
      />
      <div className="relative z-10 flex min-w-0 items-center gap-2.5">
        <AgentWorkOrb choreography={choreography} size={20} reducedMotion={reducedMotion} />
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
          "relative z-10 inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 font-medium text-white text-xs shadow-2xs transition-opacity hover:opacity-90",
          isCritic ? "bg-violet-600 dark:bg-violet-500" : "bg-sky-600 dark:bg-sky-500",
        )}
      >
        <span>Follow {choreography.actorName}</span>
        <ArrowRight className="size-3" aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * Shared pause explanation banner for DSW & HSW studios.
 * Always explains *why* the agent stopped (Data Workspace wait, budget, failure, manual stop, or closing note)
 * instead of showing a vague generic "Paused" notice.
 */
export function PausedRunBanner({
  explanation,
  workingPhaseLabel,
  actionLabel,
  disabled = false,
  onContinue,
}: {
  explanation: PauseExplanation;
  workingPhaseLabel: string;
  actionLabel?: string;
  disabled?: boolean;
  onContinue?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);

  const shellClass =
    explanation.tone === "error"
      ? "border-rose-500/35 bg-background/95 dark:border-rose-400/35"
      : explanation.tone === "warning"
        ? "border-amber-500/35 bg-background/95 dark:border-amber-400/35"
        : "border-border bg-card/95";

  const tintClass =
    explanation.tone === "error"
      ? "bg-rose-500/[0.06] dark:bg-rose-400/[0.08]"
      : explanation.tone === "warning"
        ? "bg-amber-500/[0.06] dark:bg-amber-400/[0.08]"
        : "";

  const dotClass =
    explanation.tone === "error"
      ? "bg-rose-500"
      : explanation.tone === "warning"
        ? "bg-amber-500"
        : "bg-muted-foreground/65";

  const titleClass =
    explanation.tone === "error"
      ? "text-rose-950 dark:text-rose-100"
      : explanation.tone === "warning"
        ? "text-amber-950 dark:text-amber-100"
        : "text-foreground";

  const detailText = expanded && explanation.fullDetail ? explanation.fullDetail : explanation.reason;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "sticky top-2.5 z-30 flex flex-col gap-1.5 overflow-hidden rounded-xl border px-3.5 py-2.5 text-xs shadow-sm backdrop-blur-md",
        shellClass,
      )}
    >
      {tintClass && <span aria-hidden="true" className={cn("pointer-events-none absolute inset-0", tintClass)} />}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn("size-2 shrink-0 rounded-full", dotClass)} aria-hidden="true" />
          <span className={cn("truncate", titleClass)}>
            <strong className="font-semibold">{explanation.title}</strong>{" "}
            <span className="text-muted-foreground">on</span>{" "}
            <strong className="font-medium text-foreground">{workingPhaseLabel}</strong>
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {explanation.fullDetail && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
            >
              <span>{expanded ? "Less" : "More"}</span>
              <ChevronDown className={cn("size-3 transition-transform", expanded && "rotate-180")} aria-hidden="true" />
            </button>
          )}
          {onContinue && actionLabel && (
            <button
              type="button"
              disabled={disabled}
              onClick={onContinue}
              className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-foreground px-3 font-medium text-background text-xs shadow-2xs transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span>{actionLabel}</span>
              <ArrowRight className="size-3" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      <p className="relative z-10 pl-4 text-muted-foreground text-xs leading-relaxed">{detailText}</p>
    </div>
  );
}
