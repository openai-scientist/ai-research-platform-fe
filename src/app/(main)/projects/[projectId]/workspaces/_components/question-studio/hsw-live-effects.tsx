"use client";

import { useCallback, useEffect, useState } from "react";

import { cn } from "cn";
import { Check, FastForward, Play } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import type { LiveActorKind, LiveAgentChoreography } from "../data-studio/sheet/live-agent-choreography";
import type { LiveThinkingStep, TimelineItem } from "../data-studio/timeline-reducer";
import { humanizeHswAction } from "./hsw-live-choreography";
import { HswVisualBlueprintStage, type VisualSceneKind } from "./hsw-live-scenes";

const completedHswReveals = new Set<string>();

/**
 * Progressively reveals items `1 -> 2 -> ... -> total` ONLY while `live` is true (agent actively
 * producing records) or when the user explicitly triggers `replay()`. When reopening or refreshing
 * (F5) an already-finished step (`live === false`), renders all items immediately without replaying.
 */
export function useProgressiveCount(
  key: string,
  total: number,
  {
    stepMs = 360,
    reducedMotion = false,
    initialCount = 1,
    live = false,
  }: {
    stepMs?: number;
    reducedMotion?: boolean;
    initialCount?: number;
    live?: boolean;
  } = {},
) {
  const showAllNow = Boolean(reducedMotion) || !live || completedHswReveals.has(key);
  const [count, setCount] = useState<number>(() => (showAllNow ? total : Math.min(total, initialCount)));
  const [replaying, setReplaying] = useState(false);

  useEffect(() => {
    if (total <= 0) {
      setCount(0);
      return;
    }
    if (reducedMotion || (!live && !replaying)) {
      completedHswReveals.add(key);
      setCount(total);
      setReplaying(false);
      return;
    }
    if (!replaying && completedHswReveals.has(key)) {
      setCount((prev) => (prev < total ? prev : total));
    }
    if (count >= total) {
      completedHswReveals.add(key);
      setReplaying(false);
      return;
    }
    const timer = window.setInterval(() => {
      setCount((prev) => {
        const next = Math.min(total, prev + 1);
        if (next >= total) {
          completedHswReveals.add(key);
          setReplaying(false);
          window.clearInterval(timer);
        }
        return next;
      });
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [key, total, stepMs, reducedMotion, live, count, replaying]);

  const replay = useCallback(() => {
    if (total <= 1 || reducedMotion) return;
    completedHswReveals.delete(key);
    setReplaying(true);
    setCount(1);
  }, [key, total, reducedMotion]);

  const skip = useCallback(() => {
    completedHswReveals.add(key);
    setReplaying(false);
    setCount(total);
  }, [key, total]);

  const instant = Boolean(reducedMotion) || (!live && !replaying);
  const visibleCount = instant ? total : Math.min(total, Math.max(total > 0 ? 1 : 0, count));
  const revealing = !instant && total > 1 && visibleCount < total;

  return { visibleCount, revealing, replaying, replay, skip };
}

/**
 * Flush 2px top-edge scanning shimmer beam (never overlaps card headers or badges).
 */
export function LiveScanBeam({
  actor = "agent",
  reducedMotion = false,
}: {
  actor?: LiveActorKind;
  reducedMotion?: boolean;
}) {
  if (reducedMotion) return null;
  const isCritic = actor === "critic";
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px overflow-hidden">
      <motion.span
        className={cn(
          "block h-full w-2/5 bg-gradient-to-r from-transparent to-transparent",
          isCritic ? "via-violet-500/65" : "via-teal-600/60 dark:via-teal-400/60",
        )}
        animate={{ x: ["-110%", "310%"] }}
        transition={{ duration: 2.1, repeat: Number.POSITIVE_INFINITY, ease: "easeInOut" }}
      />
    </span>
  );
}

/**
 * Compact Replay / Skip tour pill matching DSW Explore's Replay tour control.
 */
export function TourReplayPill({
  revealing,
  total,
  visibleCount,
  onReplay,
  onSkip,
  label = "Replay tour",
  className,
}: {
  revealing: boolean;
  total: number;
  visibleCount: number;
  onReplay: () => void;
  onSkip: () => void;
  label?: string;
  className?: string;
}) {
  if (total <= 1) return null;
  if (revealing) {
    return (
      <button
        type="button"
        onClick={onSkip}
        className={cn(
          "inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-full border border-sky-500/35 bg-sky-500/10 px-2.5 font-mono text-[11px] font-medium text-sky-900 transition-colors hover:bg-sky-500/15 dark:text-sky-200",
          className,
        )}
      >
        <span className="tabular-nums">
          {visibleCount}/{total}
        </span>
        <FastForward className="size-3" aria-hidden />
        <span>Show all</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onReplay}
      className={cn(
        "inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border border-border/80 bg-background px-2.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground",
        className,
      )}
    >
      <Play className="size-2.5" aria-hidden />
      <span>{label}</span>
    </button>
  );
}

export interface ConfirmedFact {
  id: string;
  question: string;
  answer: string;
}

export interface LiveOutputEntry {
  id: string;
  label: string;
  result: string | null;
  status: "running" | "done" | "error";
  durationMs?: number;
}

export interface HswLiveFeedData {
  confirmedFacts: ConfirmedFact[];
  outputs: LiveOutputEntry[];
  streamingText: string | null;
}

/**
 * Extracts real confirmed decisions (answered Ask cards) and real tool/step outputs (`1 + 1 = 2`)
 * from the workspace timeline so every phase canvas can show concrete results immediately as they happen.
 */
export function deriveHswLiveFeed(
  items: readonly TimelineItem[],
  liveSteps: readonly LiveThinkingStep[],
  streamingText?: string | null,
): HswLiveFeedData {
  const confirmedFacts: ConfirmedFact[] = [];
  const seenAnswers = new Set<string>();

  for (const item of items) {
    if (item.kind !== "ask_question" || item.state !== "answered") continue;
    const rawAnswer = (item.answerText ?? item.responses[0] ?? "").trim();
    if (!rawAnswer) continue;
    // Skip procedural handoff/confirmation prompts like "Link and pin the published Data Card"
    if (/^(link and pin|continue|proceed|ok|yes)$/i.test(rawAnswer) || /^link\s+and\s+pin\b/i.test(rawAnswer)) {
      continue;
    }
    const key = rawAnswer.toLowerCase();
    if (seenAnswers.has(key)) continue;
    seenAnswers.add(key);
    confirmedFacts.push({
      id: item.id,
      question: item.question.trim(),
      answer: rawAnswer,
    });
  }

  const outputs: LiveOutputEntry[] = [];
  const seenIds = new Set<string>();

  for (const step of liveSteps) {
    const label = humanizeHswAction(step.label);
    if (!label) continue;
    const rawResult = step.summary?.trim() || step.detail?.trim() || null;
    const cleanedResult = rawResult ? humanizeHswAction(rawResult) : null;
    const result = cleanedResult && cleanedResult.toLowerCase() !== label.toLowerCase() ? cleanedResult : null;
    seenIds.add(step.id);
    outputs.push({
      id: step.id,
      label,
      result,
      status: step.status,
      durationMs: step.durationMs,
    });
  }

  // If liveSteps has settled or is sparse, include the most recent completed tool cards so users still see real results.
  if (outputs.length < 3) {
    const recentTools = items
      .filter((item): item is Extract<TimelineItem, { kind: "tool_card" }> => item.kind === "tool_card")
      .slice(-4);
    for (const card of recentTools) {
      if (seenIds.has(card.id)) continue;
      const label = humanizeHswAction(card.title);
      if (!label) continue;
      const rawResult =
        card.summary?.trim() || (card.subtitle && card.subtitle !== "Running…" ? card.subtitle.trim() : "");
      const cleanedResult = rawResult ? humanizeHswAction(rawResult) : null;
      const result = cleanedResult && cleanedResult.toLowerCase() !== label.toLowerCase() ? cleanedResult : null;
      outputs.push({
        id: card.id,
        label,
        result,
        status: card.status === "running" ? "running" : card.status === "ran" ? "done" : "error",
        durationMs: card.durationMs,
      });
    }
  }

  const trimmedStream = streamingText?.trim() || null;

  return {
    confirmedFacts: confirmedFacts.slice(-6),
    outputs: outputs.slice(-5),
    streamingText: trimmedStream,
  };
}

export interface BlueprintSlot {
  id: string;
  label: string;
  hint: string;
  /** Optional pipeline stage IDs that highlight this specific slot while the agent is computing it. */
  stages?: readonly string[];
  /** When truthy, renders the actual computed value (`= 2`) right inside the slot with an emerald check. */
  value?: string | null;
}

/**
 * In-place Hybrid Live Surface (Direction 3):
 * Shows real-time computed outputs (`1 + 1 -> 2`) from the agent timeline right inside the active
 * panel alongside structured domain blueprint slots — then yields immediately once real backend
 * artifacts populate that section.
 */
export function LiveWorkingCanvas({
  title,
  scene = "auto",
  choreography,
  liveFeed,
  slots = [],
  reducedMotion = false,
  compact = false,
}: {
  title: string;
  scene?: VisualSceneKind;
  choreography: LiveAgentChoreography;
  liveFeed?: HswLiveFeedData | null;
  slots?: readonly BlueprintSlot[];
  reducedMotion?: boolean;
  compact?: boolean;
}) {
  const recentSteps: LiveOutputEntry[] = [];
  for (const entry of liveFeed?.outputs ?? []) {
    if (recentSteps.at(-1)?.label.toLowerCase() === entry.label.toLowerCase()) {
      recentSteps[recentSteps.length - 1] = entry;
    } else {
      recentSteps.push(entry);
    }
  }
  const visibleTrace = recentSteps.slice(-3);

  const isCritic = choreography.actor === "critic";

  return (
    <section
      role="status"
      aria-live="polite"
      className={cn(
        "@container relative flex flex-col overflow-hidden rounded-xl border border-border/80 bg-card transition-colors",
        compact && "text-xs",
      )}
    >
      <LiveScanBeam actor={choreography.actor} reducedMotion={reducedMotion} />

      <header className="flex flex-wrap items-center justify-between gap-2 border-border/70 border-b px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="relative flex size-2 shrink-0" aria-hidden>
            {!reducedMotion && (
              <span
                className={cn(
                  "absolute inline-flex size-full animate-ping rounded-full opacity-55",
                  isCritic ? "bg-violet-500" : "bg-teal-600 dark:bg-teal-400",
                )}
              />
            )}
            <span
              className={cn(
                "relative inline-flex size-2 rounded-full",
                isCritic ? "bg-violet-600 dark:bg-violet-400" : "bg-teal-600 dark:bg-teal-400",
              )}
            />
          </span>
          <span className="truncate font-medium text-foreground text-xs">{choreography.action || title}</span>
        </div>
        <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground">{choreography.actorName}</span>
      </header>

      {/* Ghost-to-Real Structural Skeleton matching this step's real layout */}
      <HswVisualBlueprintStage
        scene={scene}
        choreography={choreography}
        slots={slots}
        liveFeed={liveFeed}
        reducedMotion={reducedMotion}
      />

      {liveFeed?.streamingText && (
        <p className="line-clamp-2 border-border/70 border-t bg-muted/20 px-4 py-2.5 text-foreground/85 text-xs leading-relaxed">
          {liveFeed.streamingText}
        </p>
      )}

      {/* Subtle real action footnote trace from SSE */}
      {visibleTrace.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-border/70 border-t bg-muted/15 px-4 py-2 font-mono text-[10.5px] text-muted-foreground">
          {visibleTrace.map((entry, idx) => {
            const isRunning = entry.status === "running";
            return (
              <span key={entry.id} className="inline-flex min-w-0 items-center gap-1.5">
                {idx > 0 && <span aria-hidden>·</span>}
                {isRunning ? (
                  <span className="size-1.5 shrink-0 rounded-full bg-teal-600 dark:bg-teal-400" aria-hidden />
                ) : (
                  <Check className="size-2.5 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden />
                )}
                <span className={cn("truncate", isRunning && "font-medium text-foreground")}>{entry.label}</span>
              </span>
            );
          })}
        </div>
      )}
    </section>
  );
}

/**
 * Compact 1-line live result ticker shown above already-populated cards while the agent is still
 * computing additional items — displays the latest finished output (`= 2`) + current action.
 */
export function LiveResultTicker({
  choreography,
  liveFeed,
  reducedMotion = false,
}: {
  choreography: LiveAgentChoreography;
  liveFeed?: HswLiveFeedData | null;
  reducedMotion?: boolean;
}) {
  const latestDone = liveFeed?.outputs.findLast((o) => o.status === "done") ?? null;
  const latestRunning = liveFeed?.outputs.findLast((o) => o.status === "running") ?? null;
  const runningLabel = latestRunning?.label ?? choreography.action;
  const showDone =
    Boolean(latestDone) &&
    (Boolean(latestDone?.result) || latestDone?.label.toLowerCase() !== runningLabel.toLowerCase());

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border/80 bg-muted/30 px-3 py-1.5 text-[11.5px]">
      {showDone && latestDone && (
        <span className="inline-flex min-w-0 items-center gap-1.5 text-muted-foreground">
          <Check className="size-3 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden />
          <span className="truncate">{latestDone.label}</span>
          {latestDone.result && <span className="truncate opacity-80">→ {latestDone.result}</span>}
        </span>
      )}
      <span className="inline-flex min-w-0 items-center gap-1.5 text-foreground">
        <span className="relative flex size-1.5 shrink-0" aria-hidden>
          {!reducedMotion && (
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-foreground/45 opacity-75" />
          )}
          <span className="relative inline-flex size-1.5 rounded-full bg-foreground/80" />
        </span>
        <span className="truncate font-medium">{runningLabel}</span>
      </span>
    </div>
  );
}

/**
 * Displays confirmed researcher decisions from answered Ask cards immediately on the canvas
 * so every confirmation lands visually as a locked-in study premise (`1 + 1 = 2`).
 */
export function ConfirmedDecisionsStrip({
  facts,
  reducedMotion = false,
}: {
  facts: readonly ConfirmedFact[];
  reducedMotion?: boolean;
}) {
  if (facts.length === 0) return null;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      <span className="font-mono text-[9.5px] font-medium text-muted-foreground uppercase tracking-widest">
        Confirmed
      </span>
      <AnimatePresence initial={false}>
        {facts.map((fact) => (
          <motion.span
            key={fact.id}
            title={fact.question}
            initial={reducedMotion ? false : { opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: reducedMotion ? 0 : 0.2 }}
            className="inline-flex max-w-full items-center gap-1 rounded-md border border-border/80 bg-muted/40 px-2 py-0.5 text-[11px] text-foreground/90"
          >
            <Check className="size-2.5 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden />
            <span className="truncate">{fact.answer}</span>
          </motion.span>
        ))}
      </AnimatePresence>
    </div>
  );
}
