"use client";

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { Check, CheckCircle2, Lightbulb, Plus, XCircle } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import { GlossaryTerm } from "@/components/glossary-term";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { HypothesisItem, QuestionProgressResponse, ResearchQuestionItem } from "@/lib/api/services/hsw";

import {
  AgentSpotlightBadge,
  type LiveAgentChoreography,
  useChangedKeys,
} from "../data-studio/sheet/live-agent-choreography";
import { StoryNarratorBar, StoryReplayButton, useGuidedStory } from "../data-studio/sheet/result-story";
import { stripInternalIdsFromCopy } from "../data-studio/timeline-reducer";
import { WorkspaceAskButton } from "../workspace-ask";
import { WithdrawHypothesisDialog, WriteHypothesisDialog } from "./hsw-dialogs";
import { type HswLiveFeedData, LiveResultTicker, LiveScanBeam } from "./hsw-live-effects";
import { unitAfter } from "./plain-copy";

const INTERNAL_ID_PATTERN = /^[a-z_]+-[a-f0-9]{8,}$/i;

const TOKEN_HIGHLIGHT_RE =
  /((?:>=|<=|>|<|≥|≤)\s*[+-]?\d+(?:\.\d+)?%?(?:\s*(?:AUC|ROC-AUC|pts|pp|SD))?|\b\d+(?:\.\d+)?%(?:\s+(?:bootstrap\s+)?CI)?|[+-]\d+(?:\.\d+)?(?:\s*(?:AUC|ROC-AUC|pts|pp))?|\b0\.\d+(?:\s*→\s*0\.\d+\+?)?|\b[a-z]+_[a-z0-9_]+\b)/gi;

const streamedClausesDone = new Set<string>();

export type RevisionPhase = "idle" | "flagging" | "replacing" | "settled";

function renderHighlightedText(text: string, tone: "neutral" | "support" | "refute" = "neutral"): ReactNode {
  const clean = stripInternalIdsFromCopy(text);
  const parts = clean.split(TOKEN_HIGHLIGHT_RE);
  if (parts.length <= 1) return clean;

  const numCls =
    tone === "support"
      ? "rounded bg-teal-500/15 px-1 py-px font-mono text-[0.9em] font-semibold text-teal-900 tabular-nums dark:text-teal-200"
      : tone === "refute"
        ? "rounded bg-rose-500/14 px-1 py-px font-mono text-[0.9em] font-semibold text-rose-900 tabular-nums dark:text-rose-200"
        : "rounded bg-amber-500/14 px-1 py-px font-mono text-[0.9em] font-semibold text-foreground tabular-nums";

  return parts.map((part, idx) => {
    if (!part) return null;
    if (/^[a-z]+_[a-z0-9_]+$/i.test(part)) {
      return (
        <code
          key={`${idx}-${part}`}
          className="rounded bg-muted px-1 py-px font-mono text-[0.85em] font-medium text-foreground/90"
        >
          {part}
        </code>
      );
    }
    if (/\d/.test(part) && TOKEN_HIGHLIGHT_RE.test(part)) {
      TOKEN_HIGHLIGHT_RE.lastIndex = 0;
      return (
        <mark key={`${idx}-${part}`} className={cn("not-italic", numCls)}>
          {part}
        </mark>
      );
    }
    TOKEN_HIGHLIGHT_RE.lastIndex = 0;
    return <span key={`${idx}-${part}`}>{part}</span>;
  });
}

function splitWords(text: string): string[] {
  return text.match(/\S+\s*/g) ?? [];
}

/**
 * Editorial streaming text with live red-flag -> strike-through -> replacement typing animation.
 * - First appearance / Replay tour: types out smoothly word-by-word with a subtle caret.
 * - Live revision (oldText -> newText): flashes red with the old text struck through,
 *   then streams the replacement text right into place and settles cleanly.
 */
export function StreamingRevisedText({
  streamKey,
  text,
  tone = "neutral",
  highlight = true,
  delayMs = 0,
  live = false,
  replayTick,
  skipTick,
  reducedMotion,
  onPhaseChange,
}: {
  streamKey: string;
  text: string;
  tone?: "neutral" | "support" | "refute";
  highlight?: boolean;
  delayMs?: number;
  live?: boolean;
  replayTick: number;
  skipTick: number;
  reducedMotion: boolean;
  onPhaseChange?: (phase: RevisionPhase) => void;
}) {
  const cleanText = useMemo(() => stripInternalIdsFromCopy(text), [text]);
  const words = useMemo(() => splitWords(cleanText), [cleanText]);
  const prevTextRef = useRef(cleanText);
  const lastReplayRef = useRef(replayTick);
  const lastSkipRef = useRef(skipTick);

  const [revPhase, setRevPhase] = useState<RevisionPhase>("idle");
  const [oldText, setOldText] = useState<string | null>(null);
  // On F5 / reopening an already-completed step (`live === false`), show full text immediately without re-typing.
  const skipInitialStream = reducedMotion || !live || streamedClausesDone.has(streamKey);
  const [visibleWords, setVisibleWords] = useState<number>(() => (skipInitialStream ? words.length : 0));
  const [isInitialStreaming, setIsInitialStreaming] = useState<boolean>(() => !skipInitialStream && words.length > 0);

  useEffect(() => {
    onPhaseChange?.(revPhase);
  }, [onPhaseChange, revPhase]);

  // Handle Skip ("Show all") immediately
  useEffect(() => {
    if (skipTick === lastSkipRef.current) return;
    lastSkipRef.current = skipTick;
    streamedClausesDone.add(streamKey);
    setVisibleWords(words.length);
    setIsInitialStreaming(false);
    setRevPhase("idle");
    setOldText(null);
  }, [skipTick, streamKey, words.length]);

  // Handle Replay tour
  useEffect(() => {
    if (replayTick === lastReplayRef.current) return;
    lastReplayRef.current = replayTick;
    if (reducedMotion) return;
    streamedClausesDone.delete(streamKey);
    setOldText(null);
    setRevPhase("idle");
    setVisibleWords(0);
    setIsInitialStreaming(words.length > 0);
  }, [replayTick, reducedMotion, streamKey, words.length]);

  // Detect live revisions when an already-rendered clause changes text
  useEffect(() => {
    const prev = prevTextRef.current;
    if (prev === cleanText) return;
    prevTextRef.current = cleanText;

    if (reducedMotion || !prev.trim() || !cleanText.trim()) {
      streamedClausesDone.add(streamKey);
      setVisibleWords(words.length);
      setIsInitialStreaming(false);
      setRevPhase("idle");
      setOldText(null);
      return;
    }

    setOldText(prev);
    setIsInitialStreaming(false);
    setVisibleWords(0);
    setRevPhase("flagging");
  }, [cleanText, reducedMotion, streamKey, words.length]);

  // Drive initial creation / replay word-by-word stream
  useEffect(() => {
    if (reducedMotion) {
      streamedClausesDone.add(streamKey);
      setVisibleWords(words.length);
      setIsInitialStreaming(false);
      return;
    }
    if (!isInitialStreaming || revPhase !== "idle") return;

    let intervalId: number | null = null;
    const chunkSize = Math.max(1, Math.ceil(words.length / 26));
    const startTimer = window.setTimeout(() => {
      intervalId = window.setInterval(() => {
        setVisibleWords((prev) => {
          const next = Math.min(words.length, prev + chunkSize);
          if (next >= words.length) {
            streamedClausesDone.add(streamKey);
            setIsInitialStreaming(false);
            if (intervalId !== null) window.clearInterval(intervalId);
          }
          return next;
        });
      }, 30);
    }, delayMs);

    return () => {
      window.clearTimeout(startTimer);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [delayMs, isInitialStreaming, reducedMotion, revPhase, streamKey, words.length]);

  // Drive Revision Phase 1 (red flag + strike-through) -> Phase 2 (stream replacement) -> Phase 3 (settled)
  useEffect(() => {
    if (revPhase === "flagging") {
      const t = window.setTimeout(() => {
        setRevPhase("replacing");
      }, 850);
      return () => window.clearTimeout(t);
    }

    if (revPhase === "replacing") {
      const chunkSize = Math.max(1, Math.ceil(words.length / 24));
      const intervalId = window.setInterval(() => {
        setVisibleWords((prev) => {
          const next = Math.min(words.length, prev + chunkSize);
          if (next >= words.length) {
            streamedClausesDone.add(streamKey);
            setRevPhase("settled");
            window.clearInterval(intervalId);
          }
          return next;
        });
      }, 28);
      return () => window.clearInterval(intervalId);
    }

    if (revPhase === "settled") {
      const t = window.setTimeout(() => {
        setRevPhase("idle");
        setOldText(null);
      }, 2200);
      return () => window.clearTimeout(t);
    }

    return undefined;
  }, [revPhase, streamKey, words.length]);

  const caret = (
    <span
      aria-hidden
      className="ml-0.5 inline-block h-[0.95em] w-[2px] translate-y-[0.12em] animate-pulse bg-foreground/75 align-baseline"
    />
  );

  if (revPhase === "flagging" && oldText) {
    return (
      <span className="inline">
        <del className="rounded bg-rose-500/15 px-1 py-px text-rose-800 decoration-rose-600/80 dark:text-rose-200">
          {oldText}
        </del>
      </span>
    );
  }

  if (revPhase === "replacing") {
    const partial = words.slice(0, visibleWords).join("");
    return (
      <span className="inline">
        {oldText && visibleWords < Math.min(6, words.length) && (
          <del className="mr-1.5 rounded bg-rose-500/12 px-1 py-px text-[0.92em] text-rose-700/75 line-through opacity-65 dark:text-rose-300/75">
            {oldText.length > 90 ? `${oldText.slice(0, 90)}…` : oldText}
          </del>
        )}
        <ins className="rounded bg-teal-500/12 px-0.5 text-foreground no-underline">
          {highlight ? renderHighlightedText(partial, tone) : partial}
        </ins>
        {caret}
      </span>
    );
  }

  if (isInitialStreaming) {
    if (visibleWords <= 0) {
      return <span className="inline-block min-h-[1em] text-muted-foreground/60">{caret}</span>;
    }
    const partial = words.slice(0, visibleWords).join("");
    return (
      <span className="inline">
        {highlight ? renderHighlightedText(partial, tone) : partial}
        {caret}
      </span>
    );
  }

  return (
    <span className={cn(revPhase === "settled" && "rounded bg-teal-500/[0.08] px-0.5 transition-colors duration-700")}>
      {highlight ? renderHighlightedText(cleanText, tone) : cleanText}
    </span>
  );
}

export function RevisionBadge({ phase }: { phase: RevisionPhase }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      {phase === "flagging" && (
        <motion.span
          key="flagging"
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0 }}
          className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/12 px-2 py-px font-mono text-[9.5px] font-semibold text-rose-800 dark:text-rose-200"
        >
          <span className="size-1.5 rounded-full bg-rose-600" aria-hidden />
          Revising
        </motion.span>
      )}
      {phase === "replacing" && (
        <motion.span
          key="replacing"
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0 }}
          className="inline-flex items-center gap-1 rounded-full border border-teal-600/35 bg-teal-500/12 px-2 py-px font-mono text-[9.5px] font-semibold text-teal-800 dark:text-teal-200"
        >
          <span className="size-1.5 animate-pulse rounded-full bg-teal-600" aria-hidden />
          Updating text…
        </motion.span>
      )}
      {phase === "settled" && (
        <motion.span
          key="settled"
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0 }}
          className="inline-flex items-center gap-1 rounded-full border border-emerald-600/30 bg-emerald-500/10 px-2 py-px font-mono text-[9.5px] font-medium text-emerald-800 dark:text-emerald-300"
        >
          <Check className="size-2.5" aria-hidden />
          Updated
        </motion.span>
      )}
    </AnimatePresence>
  );
}

function HypothesisCard({
  h,
  idx,
  workspaceId,
  anchoredQ,
  isActiveTarget,
  isWaiting,
  activeClause,
  choreography,
  revealing,
  replayTick,
  skipTick,
  reducedMotion,
  cardRef,
  onDetail,
  onWithdraw,
  onRevise,
}: {
  h: HypothesisItem;
  idx: number;
  workspaceId: string;
  anchoredQ: ResearchQuestionItem | undefined;
  isActiveTarget: boolean;
  isWaiting?: boolean;
  activeClause: number | null;
  choreography: LiveAgentChoreography | null;
  revealing: boolean;
  replayTick: number;
  skipTick: number;
  reducedMotion: boolean;
  onDetail?: () => void;
  /** Withdraw the hypothesis, when the researcher may write. */
  onWithdraw?: () => void;
  /** Write a new version of the hypothesis, starting from it. */
  onRevise?: () => void;
  cardRef?: (el: HTMLElement | null) => void;
}) {
  // What the handoff refuses (logos_question.rules.chain_problems): no chain, no cited theory, a rival without its prediction.
  const incomplete = [
    ...(h.chain?.mechanism?.trim() ? [] : ["no mechanism"]),
    ...((h.chain?.theory_grounds?.length ?? 0) > 0 ? [] : ["no source for the theory"]),
    ...(h.rival && !h.rival_prediction?.trim() ? ["no rival prediction"] : []),
  ];
  const colEntries = Object.entries(h.columns ?? {}).filter(([, cols]) => cols.length > 0);
  const readableGrounds = (h.grounds ?? []).filter((g) => !INTERNAL_ID_PATTERN.test(g.trim()));
  const reasoningText = onDetail ? h.reasoning?.find(Boolean) : h.reasoning?.join(" ");
  const compactTest = Boolean(onDetail && h.test?.supports && h.test.refutes);
  const questionText = anchoredQ?.text ?? "";
  const briefQuestion = questionText.replace(
    /^Among [^,]+, (how|what|does|is|are|do)\b/i,
    (_, word: string) => word.charAt(0).toUpperCase() + word.slice(1),
  );
  const refutation = h.refuted_if
    ?.replace(
      /^The claim is wrong if the association of .+ with .+ is zero, or smaller in size than the smallest effect of interest, which the design stage sets\.$/i,
      "The association is zero or smaller than the minimum effect set in Design.",
    )
    .replace(/^The claim is wrong if /i, "");

  const [clauseRev, setClauseRev] = useState<Record<string, RevisionPhase>>({});
  const setRevFor = useCallback((clause: string, phase: RevisionPhase) => {
    setClauseRev((prev) => (prev[clause] === phase ? prev : { ...prev, [clause]: phase }));
  }, []);

  const handleClaimRev = useCallback((p: RevisionPhase) => setRevFor("claim", p), [setRevFor]);
  const handleQuestionRev = useCallback((p: RevisionPhase) => setRevFor("question", p), [setRevFor]);
  const handleReasonRev = useCallback((p: RevisionPhase) => setRevFor("reason", p), [setRevFor]);
  const handleRefuteRev = useCallback((p: RevisionPhase) => setRevFor("refute", p), [setRevFor]);
  const handleTestRev = useCallback((p: RevisionPhase) => setRevFor("test", p), [setRevFor]);

  const cardFlagging = Object.values(clauseRev).some((p) => p === "flagging");
  const cardReplacing = Object.values(clauseRev).some((p) => p === "replacing");
  const isLive = Boolean(choreography?.working);
  const cardDelayBase = idx * 140;

  return (
    <motion.section
      ref={cardRef}
      id={`hypothesis-${h.id}`}
      initial={reducedMotion || (!isLive && !revealing) ? false : { opacity: 0, y: 12, scale: 0.99 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{
        duration: reducedMotion ? 0 : 0.32,
        ease: [0.16, 1, 0.3, 1],
      }}
      className={cn(
        "relative flex min-w-0 flex-col gap-3 overflow-hidden rounded-xl border border-border/80 bg-card p-4 shadow-2xs transition-all duration-300",
        isWaiting && "opacity-35",
        cardFlagging
          ? "border-rose-500/55 bg-rose-500/[0.03] ring-1 ring-rose-500/35"
          : cardReplacing
            ? "border-teal-600/45 bg-teal-500/[0.025] ring-1 ring-teal-600/25"
            : isActiveTarget && "border-sky-500/45 ring-1 ring-sky-500/25",
      )}
    >
      {(cardFlagging || cardReplacing || (isActiveTarget && (Boolean(choreography?.working) || revealing))) && (
        <LiveScanBeam actor={choreography?.actor ?? "agent"} reducedMotion={reducedMotion} />
      )}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold transition-colors",
              cardFlagging ? "bg-rose-600 text-white" : "bg-foreground text-background",
            )}
          >
            H{idx + 1}
          </span>
          <span className="text-xs font-medium text-muted-foreground capitalize">{h.form} hypothesis</span>
          {cardFlagging ? (
            <RevisionBadge phase="flagging" />
          ) : cardReplacing ? (
            <RevisionBadge phase="replacing" />
          ) : isActiveTarget && (Boolean(choreography?.working) || revealing) ? (
            <AgentSpotlightBadge
              actor={choreography?.actor ?? "agent"}
              code={choreography?.actorCode ?? "HA"}
              compact
            />
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {h.rival ? (
            <span className="rounded-full bg-amber-500/14 px-2 py-0.5 font-mono text-[11px] font-medium text-amber-800 dark:text-amber-300">
              Rival explanation
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 font-mono text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
              <Check className="size-3" aria-hidden />
              In the set
            </span>
          )}
          <WorkspaceAskButton
            focus={{
              kind: "hypothesis",
              label: `H${idx + 1}: ${stripInternalIdsFromCopy(h.statement ?? "").slice(0, 110)}`,
              detail: h.rival ? "Rival explanation" : `${h.form} hypothesis`,
            }}
          />
          {incomplete.length > 0 && (
            <span
              title={`Not ready for handoff: ${incomplete.join(", ")}. Revise it to add its reasoning.`}
              className="rounded-full bg-rose-500/12 px-2 py-0.5 font-mono text-[11px] font-medium text-rose-800 dark:text-rose-300"
            >
              Incomplete reasoning
            </span>
          )}
          {onDetail && (
            <Button type="button" size="xs" variant="outline" onClick={onDetail} aria-haspopup="dialog">
              Detail
            </Button>
          )}
          {onRevise && (
            <Button
              type="button"
              size="xs"
              variant={incomplete.length > 0 ? "outline" : "ghost"}
              onClick={onRevise}
              aria-haspopup="dialog"
            >
              Revise
            </Button>
          )}
          {onWithdraw && (
            <Button type="button" size="xs" variant="ghost" onClick={onWithdraw} aria-haspopup="dialog">
              Withdraw
            </Button>
          )}
        </div>
      </header>

      <ol className="flex flex-col gap-3 text-[12.5px]">
        {/* 1. Claim */}
        <li
          className={cn(
            "flex items-start gap-2.5 rounded-lg p-1.5 -mx-1.5 transition-all duration-300",
            clauseRev.claim === "flagging"
              ? "bg-rose-500/[0.08] ring-1 ring-rose-500/40"
              : clauseRev.claim === "replacing"
                ? "bg-teal-500/[0.06] ring-1 ring-teal-600/30"
                : activeClause === 0 && "bg-muted/45 ring-1 ring-border",
          )}
        >
          <span
            className={cn(
              "mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full font-mono text-[10px] font-semibold transition-colors",
              clauseRev.claim === "flagging"
                ? "bg-rose-600 text-white"
                : clauseRev.claim === "replacing"
                  ? "bg-teal-600 text-white"
                  : activeClause === 0
                    ? "bg-foreground text-background"
                    : "bg-foreground/10 text-foreground",
            )}
          >
            1
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
                Claim
              </span>
              <RevisionBadge phase={clauseRev.claim ?? "idle"} />
            </div>
            <p className="mt-0.5 font-(family-name:--font-lora) font-normal text-[17px] text-foreground leading-snug">
              <StreamingRevisedText
                streamKey={`${workspaceId}:hyp:${idx}:claim`}
                text={
                  onDetail
                    ? h.statement.replace(/^As a post-look model-sensitivity question, the /i, "The ")
                    : h.statement
                }
                tone="neutral"
                delayMs={cardDelayBase}
                live={isLive}
                replayTick={replayTick}
                skipTick={skipTick}
                reducedMotion={reducedMotion}
                onPhaseChange={handleClaimRev}
              />
            </p>
          </div>
        </li>

        {/* 2. Anchored question */}
        {anchoredQ && (
          <li
            className={cn(
              "flex items-start gap-2.5 rounded-lg p-1.5 -mx-1.5 transition-all duration-300",
              clauseRev.question === "flagging"
                ? "bg-rose-500/[0.08] ring-1 ring-rose-500/40"
                : clauseRev.question === "replacing"
                  ? "bg-teal-500/[0.06] ring-1 ring-teal-600/30"
                  : activeClause === 1 && "bg-muted/45 ring-1 ring-border",
            )}
          >
            <span
              className={cn(
                "mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full font-mono text-[10px] font-semibold transition-colors",
                clauseRev.question === "flagging"
                  ? "bg-rose-600 text-white"
                  : activeClause === 1
                    ? "bg-foreground text-background"
                    : "bg-amber-500/15 text-amber-800 dark:text-amber-300",
              )}
            >
              2
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
                  The question it answers
                </span>
                <RevisionBadge phase={clauseRev.question ?? "idle"} />
              </div>
              <div className="mt-1 flex items-start gap-1.5 rounded-r-md border-l-2 border-amber-500 bg-amber-500/[0.08] px-2.5 py-1.5 text-[12.5px] font-medium text-amber-950 dark:border-amber-400 dark:bg-amber-400/[0.08] dark:text-amber-100">
                <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden />
                <span className="leading-snug">
                  <StreamingRevisedText
                    streamKey={`${workspaceId}:hyp:${idx}:question`}
                    text={onDetail ? briefQuestion : questionText}
                    tone="neutral"
                    delayMs={cardDelayBase + 260}
                    live={isLive}
                    replayTick={replayTick}
                    skipTick={skipTick}
                    reducedMotion={reducedMotion}
                    onPhaseChange={handleQuestionRev}
                  />
                </span>
              </div>
            </div>
          </li>
        )}

        {/* 3. Why it should hold */}
        {(reasoningText || readableGrounds.length > 0 || colEntries.length > 0) && (
          <li
            className={cn(
              "flex items-start gap-2.5 rounded-lg p-1.5 -mx-1.5 transition-all duration-300",
              clauseRev.reason === "flagging"
                ? "bg-rose-500/[0.08] ring-1 ring-rose-500/40"
                : clauseRev.reason === "replacing"
                  ? "bg-teal-500/[0.06] ring-1 ring-teal-600/30"
                  : activeClause === 2 && "bg-muted/45 ring-1 ring-border",
            )}
          >
            <span
              className={cn(
                "mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full font-mono text-[10px] font-medium transition-colors",
                clauseRev.reason === "flagging"
                  ? "bg-rose-600 text-white"
                  : activeClause === 2
                    ? "bg-foreground text-background"
                    : "bg-muted text-muted-foreground",
              )}
            >
              3
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
                  Why it should hold
                </span>
                <RevisionBadge phase={clauseRev.reason ?? "idle"} />
              </div>
              {reasoningText && (
                <p className="mt-0.5 text-foreground/90 leading-relaxed">
                  <StreamingRevisedText
                    streamKey={`${workspaceId}:hyp:${idx}:reason`}
                    text={reasoningText}
                    tone="neutral"
                    delayMs={cardDelayBase + 520}
                    live={isLive}
                    replayTick={replayTick}
                    skipTick={skipTick}
                    reducedMotion={reducedMotion}
                    onPhaseChange={handleReasonRev}
                  />
                </p>
              )}
              {!reasoningText && readableGrounds.length > 0 && (
                <p className="mt-0.5 text-foreground/85 leading-relaxed">{readableGrounds.join(" · ")}</p>
              )}
              {(!onDetail || (!reasoningText && !readableGrounds.length)) && colEntries.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1 font-mono text-[10.5px]">
                  {colEntries.map(([role, cols]) => (
                    <span
                      key={role}
                      className="inline-flex items-center gap-1 rounded border border-border/70 bg-muted/45 px-1.5 py-px text-foreground/85"
                    >
                      <span className="text-muted-foreground">{role}:</span>
                      <span className="font-medium">{cols.join(", ")}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </li>
        )}

        {/* 4. Wrong if */}
        <li
          className={cn(
            "flex items-start gap-2.5 rounded-lg p-1.5 -mx-1.5 transition-all duration-300",
            clauseRev.refute === "flagging"
              ? "bg-rose-500/[0.1] ring-1 ring-rose-500/45"
              : clauseRev.refute === "replacing"
                ? "bg-teal-500/[0.06] ring-1 ring-teal-600/30"
                : activeClause === 3 && "bg-muted/45 ring-1 ring-border",
          )}
        >
          <span
            className={cn(
              "mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full font-mono text-[10px] font-semibold transition-colors",
              clauseRev.refute === "flagging"
                ? "bg-rose-600 text-white"
                : activeClause === 3
                  ? "bg-foreground text-background"
                  : "bg-rose-500/14 text-rose-700 dark:text-rose-300",
            )}
          >
            4
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-semibold text-rose-700 uppercase tracking-wider dark:text-rose-300">
                Wrong if
              </span>
              <RevisionBadge phase={clauseRev.refute ?? "idle"} />
            </div>
            <p className="mt-1 rounded-r-md border-l-2 border-rose-500/50 bg-rose-500/[0.04] px-2.5 py-1.5 text-foreground/90 leading-relaxed dark:border-rose-400/50">
              {refutation ? (
                <StreamingRevisedText
                  streamKey={`${workspaceId}:hyp:${idx}:refute`}
                  text={refutation}
                  tone="refute"
                  delayMs={cardDelayBase + 820}
                  live={isLive}
                  replayTick={replayTick}
                  skipTick={skipTick}
                  reducedMotion={reducedMotion}
                  onPhaseChange={handleRefuteRev}
                />
              ) : (
                "No refutation rule recorded."
              )}
            </p>
          </div>
        </li>

        {/* 5. Test plan & effect bar */}
        {(h.test ?? h.sesoi) && (
          <li
            className={cn(
              "flex items-start gap-2.5 rounded-lg border-t border-border/60 p-1.5 pt-3 -mx-1.5 transition-all duration-300",
              clauseRev.test === "flagging"
                ? "bg-rose-500/[0.08] ring-1 ring-rose-500/40"
                : clauseRev.test === "replacing"
                  ? "bg-teal-500/[0.06] ring-1 ring-teal-600/30"
                  : activeClause === 4 && "bg-muted/45 ring-1 ring-border",
            )}
          >
            <span
              className={cn(
                "mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full font-mono text-[10px] font-semibold transition-colors",
                clauseRev.test === "flagging"
                  ? "bg-rose-600 text-white"
                  : activeClause === 4
                    ? "bg-foreground text-background"
                    : "bg-teal-500/15 text-teal-800 dark:text-teal-300",
              )}
            >
              5
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] font-semibold text-teal-800 uppercase tracking-wider dark:text-teal-300">
                    Test plan
                  </span>
                  <RevisionBadge phase={clauseRev.test ?? "idle"} />
                </div>
                {(!onDetail || !h.test) && h.sesoi && typeof h.sesoi.value === "number" && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-teal-600/30 bg-teal-500/10 px-2 py-px font-mono text-[11px] text-teal-900 tabular-nums dark:border-teal-400/30 dark:text-teal-200">
                    <span className="text-[10px] text-teal-800/80 uppercase dark:text-teal-300">
                      <GlossaryTerm term="sesoi">Smallest effect that matters</GlossaryTerm>
                    </span>
                    <strong className="font-bold">{h.sesoi.value}</strong>
                    {h.sesoi.metric && (
                      <span className="text-[10.5px] text-teal-800/85 dark:text-teal-300/90">
                        {unitAfter(h.sesoi.value, h.sesoi.metric)}
                      </span>
                    )}
                  </span>
                )}
              </div>

              {!compactTest && h.test?.quantity && (
                <p className="text-foreground/90 leading-relaxed">
                  <StreamingRevisedText
                    streamKey={`${workspaceId}:hyp:${idx}:test`}
                    text={h.test.quantity}
                    tone="neutral"
                    delayMs={cardDelayBase + 1040}
                    live={isLive}
                    replayTick={replayTick}
                    skipTick={skipTick}
                    reducedMotion={reducedMotion}
                    onPhaseChange={handleTestRev}
                  />
                </p>
              )}

              {(Boolean(h.test?.supports) || Boolean(h.test?.refutes)) && (
                <div className="grid gap-1.5 @md:grid-cols-2">
                  {h.test?.supports && (
                    <div className="flex flex-col gap-0.5 rounded-lg border border-teal-600/25 bg-teal-500/[0.05] px-2.5 py-2 dark:border-teal-400/25">
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-teal-800 uppercase tracking-wider dark:text-teal-300">
                        <CheckCircle2 className="size-3" aria-hidden />
                        Supports
                      </span>
                      <p className="text-[12px] text-foreground/90 leading-relaxed">
                        <StreamingRevisedText
                          streamKey={`${workspaceId}:hyp:${idx}:supports`}
                          text={h.test.supports}
                          tone="support"
                          delayMs={cardDelayBase + 1160}
                          live={isLive}
                          replayTick={replayTick}
                          skipTick={skipTick}
                          reducedMotion={reducedMotion}
                        />
                      </p>
                    </div>
                  )}
                  {h.test?.refutes && (
                    <div className="flex flex-col gap-0.5 rounded-lg border border-rose-600/25 bg-rose-500/[0.045] px-2.5 py-2 dark:border-rose-400/25">
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-rose-800 uppercase tracking-wider dark:text-rose-300">
                        <XCircle className="size-3" aria-hidden />
                        Refutes
                      </span>
                      <p className="text-[12px] text-foreground/90 leading-relaxed">
                        <StreamingRevisedText
                          streamKey={`${workspaceId}:hyp:${idx}:refutes`}
                          text={h.test.refutes}
                          tone="refute"
                          delayMs={cardDelayBase + 1240}
                          live={isLive}
                          replayTick={replayTick}
                          skipTick={skipTick}
                          reducedMotion={reducedMotion}
                        />
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </li>
        )}
      </ol>
    </motion.section>
  );
}

const HYP_BEAT_LABELS = [
  "Drafting testable claim",
  "Anchoring to research question",
  "Explaining mechanism & variables",
  "Setting refutation rule",
  "Defining test plan & thresholds",
] as const;

function GhostHypothesisCard({ index, reducedMotion }: { index: number; reducedMotion: boolean }) {
  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: "easeOut" }}
      className="flex flex-col gap-3 rounded-xl border border-sky-500/30 bg-card p-4 shadow-2xs"
    >
      <header className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-foreground px-1.5 py-0.5 font-mono text-[11px] font-semibold text-background">
            H{index + 1}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-medium text-[10.5px] text-sky-800 dark:text-sky-300">
            <span className={cn("size-1.5 rounded-full bg-sky-500", !reducedMotion && "animate-pulse")} aria-hidden />
            Drafting…
          </span>
        </div>
        <Skeleton className="h-5 w-14 rounded-md" />
      </header>

      <ol className="flex flex-col gap-3 text-[12.5px]">
        {/* 1. Claim */}
        <li className="flex items-start gap-2.5 p-1.5 -mx-1.5">
          <span className="mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full bg-foreground/10 font-mono text-[10px] font-semibold text-foreground">
            1
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
              Claim
            </span>
            <Skeleton className="h-4 w-11/12 rounded" />
            <Skeleton className="h-4 w-3/4 rounded opacity-80" />
          </div>
        </li>

        {/* 2. Anchored question */}
        <li className="flex items-start gap-2.5 p-1.5 -mx-1.5">
          <span className="mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full bg-amber-500/15 font-mono text-[10px] font-semibold text-amber-800 dark:text-amber-300">
            2
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
              The question it answers
            </span>
            <div className="rounded-r-md border-amber-500/50 border-l-2 bg-amber-500/[0.06] px-2.5 py-2 dark:border-amber-400/50">
              <Skeleton className="h-3.5 w-5/6 rounded" />
            </div>
          </div>
        </li>

        {/* 3. Why it should hold */}
        <li className="flex items-start gap-2.5 p-1.5 -mx-1.5">
          <span className="mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full bg-muted font-mono text-[10px] font-medium text-muted-foreground">
            3
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
              Why it should hold
            </span>
            <Skeleton className="h-3.5 w-full rounded" />
            <Skeleton className="h-3.5 w-4/5 rounded opacity-75" />
          </div>
        </li>

        {/* 4. Wrong if */}
        <li className="flex items-start gap-2.5 p-1.5 -mx-1.5">
          <span className="mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full bg-rose-500/14 font-mono text-[10px] font-semibold text-rose-700 dark:text-rose-300">
            4
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="font-mono text-[10px] font-semibold text-rose-700 uppercase tracking-wider dark:text-rose-300">
              Wrong if
            </span>
            <div className="rounded-r-md border-rose-500/45 border-l-2 bg-rose-500/[0.04] px-2.5 py-2 dark:border-rose-400/45">
              <Skeleton className="h-3.5 w-11/12 rounded" />
            </div>
          </div>
        </li>

        {/* 5. Test plan */}
        <li className="flex items-start gap-2.5 border-border/60 border-t p-1.5 pt-3 -mx-1.5">
          <span className="mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full bg-teal-500/15 font-mono text-[10px] font-semibold text-teal-800 dark:text-teal-300">
            5
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <span className="font-mono text-[10px] font-semibold text-teal-800 uppercase tracking-wider dark:text-teal-300">
              Test plan
            </span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5 rounded-lg border border-teal-600/20 bg-teal-500/[0.04] p-2.5">
                <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-teal-800/75 uppercase tracking-wider dark:text-teal-300/75">
                  <CheckCircle2 className="size-3" aria-hidden />
                  Supports
                </span>
                <Skeleton className="h-3 w-5/6 rounded" />
              </div>
              <div className="flex flex-col gap-1.5 rounded-lg border border-rose-600/20 bg-rose-500/[0.04] p-2.5">
                <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-rose-800/75 uppercase tracking-wider dark:text-rose-300/75">
                  <XCircle className="size-3" aria-hidden />
                  Refutes
                </span>
                <Skeleton className="h-3 w-4/5 rounded" />
              </div>
            </div>
          </div>
        </li>
      </ol>
    </motion.div>
  );
}

export function HswHypothesesTab({
  projectId,
  workspaceId,
  storyScope,
  canWrite,
  progress,
  choreography = null,
  liveFeed = null,
  detailFor,
  reducedMotion = false,
}: {
  projectId: string;
  workspaceId: string;
  storyScope?: string;
  canWrite: boolean;
  progress: QuestionProgressResponse | undefined;
  choreography?: LiveAgentChoreography | null;
  detailFor?: (id: string) => (() => void) | undefined;
  liveFeed?: HswLiveFeedData | null;
  reducedMotion?: boolean;
}) {
  const questions = progress?.questions ?? [];
  const hypotheses: HypothesisItem[] = progress?.hypotheses ?? [];
  const [writeOpen, setWriteOpen] = useState(false);
  const [withdrawing, setWithdrawing] = useState<HypothesisItem | null>(null);
  const [revising, setRevising] = useState<HypothesisItem | null>(null);
  const [replayTick, setReplayTick] = useState(0);
  const [skipTick, setSkipTick] = useState(0);

  const changedHypKeys = useChangedKeys(
    useMemo(
      () =>
        hypotheses.map((h, idx) => ({
          key: `slot-${idx}`,
          sig: `${h.id}|${h.statement}|${h.refuted_if ?? ""}|${Boolean(h.rival)}|${(h.reasoning ?? []).join(" ")}|${h.test?.quantity ?? ""}`,
        })),
      [hypotheses],
    ),
  );

  const guided = useGuidedStory({
    scopeKey: `${storyScope ?? workspaceId}:hypotheses`,
    total: hypotheses.length,
    beatsPerItem: 5,
    beatMs: 520,
    isLive: Boolean(choreography?.working) && hypotheses.length > 0,
    reducedMotion,
    signature: `hyp:${hypotheses.map((h) => `${h.id}:${h.rival ? "r" : "p"}`).join("|")}`,
    scrollBlock: "center",
  });

  const stageClauseMap: Record<string, number> = {
    claim: 0,
    variables: 2,
    falsify: 3,
    rivals: 4,
  };
  const activeStageClause =
    choreography?.working && choreography.activeStageId ? (stageClauseMap[choreography.activeStageId] ?? null) : null;

  const guidedWithStream = useMemo(
    () => ({
      ...guided,
      replay: () => {
        setReplayTick((n) => n + 1);
        guided.replay();
      },
      skip: () => {
        setSkipTick((n) => n + 1);
        guided.skip();
      },
    }),
    [guided],
  );

  const activeHyp = guided.playing ? (hypotheses[guided.activeIndex] ?? null) : null;

  return (
    <article className="@container flex w-full min-w-0 flex-col gap-5">
      {/* 1. Soft header: Set pills + Write action */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h3 className="font-heading text-base font-semibold text-foreground tracking-tight">Hypotheses</h3>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <StoryReplayButton story={guidedWithStream} label="Replay walkthrough" />
          {hypotheses.length > 0 && (
            <div className="hidden items-center gap-1.5 sm:flex">
              <span className="font-mono text-xs text-muted-foreground">Set:</span>
              {hypotheses.map((h, i) => (
                <a
                  key={h.id}
                  href={`#hypothesis-${h.id}`}
                  className="rounded-md bg-foreground/90 px-2 py-0.5 font-mono text-[11px] font-semibold text-background transition-opacity hover:opacity-80"
                >
                  H{i + 1}
                </a>
              ))}
            </div>
          )}

          {canWrite && (
            <Button
              type="button"
              size="xs"
              className="h-7 whitespace-nowrap"
              disabled={questions.length === 0}
              onClick={() => setWriteOpen(true)}
            >
              <Plus data-icon="inline-start" />
              Write hypothesis
            </Button>
          )}
        </div>
      </div>

      {choreography?.working && (
        <LiveResultTicker choreography={choreography} liveFeed={liveFeed} reducedMotion={reducedMotion} />
      )}

      {hypotheses.length === 0 && !choreography?.working ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-y border-border/60 py-5 text-sm text-muted-foreground">
          <span>
            {questions.length === 0
              ? "Record and select a primary research question in Context & Questions before writing hypotheses."
              : "No hypotheses yet. A testable claim needs a linked question, a rationale and a clear refutation rule."}
          </span>
        </div>
      ) : (
        <>
          <StoryNarratorBar story={guidedWithStream} className="rounded-xl border border-sky-500/25">
            {activeHyp && (
              <>
                <strong>
                  H{guided.activeIndex + 1}
                  {activeHyp.rival ? " (Rival)" : ""}
                </strong>{" "}
                · {HYP_BEAT_LABELS[Math.min(guided.beat, HYP_BEAT_LABELS.length - 1)]}…
              </>
            )}
          </StoryNarratorBar>
          <div className="grid grid-cols-1 gap-4 @3xl:grid-cols-2">
            {hypotheses.map((h, idx) => {
              const anchoredQId = h.question_id ?? h.question;
              const anchoredQ = questions.find((q) => q.id === anchoredQId);
              const gState = guided.itemState(idx);
              const isWaiting = guided.playing && gState === "waiting";
              const isGuidedActive = guided.playing && gState === "active";
              const isFresh = changedHypKeys.has(`slot-${idx}`);
              const isActiveTarget = isGuidedActive || isFresh;
              const activeClause = isGuidedActive
                ? guided.beat
                : isActiveTarget && choreography?.working
                  ? activeStageClause
                  : null;
              return (
                <HypothesisCard
                  // Key by slot so when the agent replaces/revises H1/H2/H3, the card keeps its previous text and animates red strike-through -> replacement streaming.
                  key={`slot-${idx}`}
                  h={h}
                  idx={idx}
                  workspaceId={workspaceId}
                  anchoredQ={anchoredQ}
                  onDetail={detailFor?.(h.id)}
                  onWithdraw={canWrite ? () => setWithdrawing(h) : undefined}
                  onRevise={
                    canWrite
                      ? () => {
                          setRevising(h);
                          setWriteOpen(true);
                        }
                      : undefined
                  }
                  isActiveTarget={isActiveTarget}
                  isWaiting={isWaiting}
                  activeClause={activeClause}
                  choreography={choreography}
                  revealing={isGuidedActive}
                  replayTick={replayTick}
                  skipTick={skipTick}
                  reducedMotion={reducedMotion}
                  cardRef={guided.bindItem(idx)}
                />
              );
            })}
            {choreography?.working && hypotheses.length === 0 && (
              <GhostHypothesisCard key="ghost-h" index={0} reducedMotion={reducedMotion} />
            )}
            {/* With a hypothesis on the page the agent may as well be changing it, so no new one is promised. */}
            {choreography?.working && hypotheses.length > 0 && (
              <div className="flex items-center gap-2 rounded-xl border border-sky-500/30 bg-sky-500/[0.04] px-4 py-3 text-muted-foreground text-xs">
                <span
                  className={cn("size-1.5 shrink-0 rounded-full bg-sky-500", !reducedMotion && "animate-pulse")}
                  aria-hidden
                />
                The agent is still working on the hypotheses. This can take several minutes: they can change, and more
                can be added.
              </div>
            )}
          </div>
        </>
      )}

      {canWrite && (
        <WithdrawHypothesisDialog
          hypothesis={withdrawing}
          onOpenChange={(open) => !open && setWithdrawing(null)}
          projectId={projectId}
          workspaceId={workspaceId}
        />
      )}
      {canWrite && (
        <WriteHypothesisDialog
          open={writeOpen}
          onOpenChange={(open) => {
            setWriteOpen(open);
            if (!open) setRevising(null);
          }}
          revising={revising}
          projectId={projectId}
          workspaceId={workspaceId}
          questions={questions}
        />
      )}
    </article>
  );
}
