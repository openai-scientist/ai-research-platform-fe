"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
  AlertCircle,
  BookOpenText,
  Check,
  ChevronRight,
  ExternalLink,
  FastForward,
  Gavel,
  Handshake,
  Play,
  ShieldAlert,
  Swords,
} from "lucide-react";
import { motion } from "motion/react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { invalidateHswWorkspace, useHswMutationScope } from "@/hooks/use-hsw-workflow";
import {
  type HswStudioCritiqueObjection,
  type HswStudioExitCheck,
  type HswStudioSummary,
  hswApi,
  hswStudioSummaryApi,
  type QuestionCanvasResponse,
  type QuestionPhaseKey,
} from "@/lib/api/services/hsw";
import { ApiError } from "@/types/api";

import { objectionCount } from "../../data-studio/handoff-brief";
import type { LiveAgentChoreography } from "../../data-studio/sheet/live-agent-choreography";
import { StoryNarratorBar, StoryReplayButton, useGuidedStory } from "../../data-studio/sheet/result-story";
import { HandoffSummary } from "../../data-studio/sheet/scenes/handoff-summary";
import { stripInternalIdsFromCopy } from "../../data-studio/timeline-reducer";
import { WorkspaceAskButton } from "../../workspace-ask";
import { critiqueFeedback } from "../critique-feedback";
import { handoffReadiness } from "../handoff-readiness";
import { type HswLiveFeedData, LiveResultTicker, LiveScanBeam } from "../hsw-live-effects";
import { ethicsStatus, objectionReply, openCheckMeaning, plainLimitation, reviewCopy, termNotes } from "../plain-copy";
import { countFilledCanvasPieces, HswResearchCanvasView } from "./hsw-research-canvas";
import {
  capitalizeSentence,
  extractRecordText,
  formatClaimCeiling,
  formatMaybeInt,
  HswDetailDialog,
  HswNotice,
  HswRingCard,
  HswSection,
  humanizeHswKey,
} from "./scene-shared";

type ObjectionFilter = "all" | "open" | "answered" | "blocking";

const STEP_LABELS: Record<string, string> = {
  context: "Context",
  question: "Question",
  literature: "Literature",
  synthesis: "Synthesis",
  hypothesis: "Hypothesis",
  critique: "Critique",
  handoff: "Handoff",
};

/** The two sides of the review, with the same letters and colours as in the panel on the right. */
function DebateAvatar({
  who,
  size = "md",
  className,
}: {
  who: "critic" | "agent";
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <span
      title={who === "critic" ? "Critic" : "Hypothesis agent"}
      className={cn(
        "relative inline-grid shrink-0 place-items-center rounded-full font-semibold ring-1 ring-inset",
        who === "critic"
          ? "bg-violet-500/12 text-violet-700 ring-violet-500/25 dark:text-violet-300"
          : "bg-sky-500/12 text-sky-700 ring-sky-500/25 dark:text-sky-300",
        size === "sm" ? "size-5 text-[9px]" : "size-7 text-[10.5px]",
        className,
      )}
    >
      {who === "critic" ? "Cr" : "Ha"}
    </span>
  );
}

/** Two wordings of one point, compared without case and closing marks. */
const sameText = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, "");

function countApplicableChecks(checks: readonly HswStudioExitCheck[]) {
  let passed = 0;
  let applicable = 0;
  let failed = 0;
  let unknown = 0;
  for (const c of checks) {
    if (c.state === "na") continue;
    applicable += 1;
    if (c.state === "pass") passed += 1;
    else if (c.state === "fail") failed += 1;
    else unknown += 1;
  }
  return { passed, applicable, failed, unknown, pending: applicable - passed };
}

function checkStateBadge(state: string): { label: string; dotClass: string; badgeClass: string } {
  if (state === "pass") {
    return {
      label: "Met",
      dotClass: "bg-teal-600 dark:bg-teal-400",
      badgeClass: "border-teal-600/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300",
    };
  }
  if (state === "fail") {
    return {
      label: "Not met",
      dotClass: "bg-rose-600 dark:bg-rose-400",
      badgeClass: "border-rose-500/35 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:text-rose-300",
    };
  }
  if (state === "na") {
    return {
      label: "N/A",
      dotClass: "bg-muted-foreground/40",
      badgeClass: "border-border bg-muted/40 text-muted-foreground",
    };
  }
  return {
    label: "Pending",
    dotClass: "bg-amber-500 dark:bg-amber-400",
    badgeClass: "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
  };
}

function objectionOutcomeBadge(item: HswStudioCritiqueObjection): { label: string; className: string } {
  const outcome = item.resolution?.outcome?.trim();
  if (outcome) {
    const reply = objectionReply(outcome);
    return {
      label: reply.label,
      className: reply.settled
        ? "border-teal-600/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
        : "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
    };
  }
  if ((item.status ?? "").toLowerCase() === "rejected") {
    return {
      label: "Set aside",
      className: "border-border bg-muted/50 text-muted-foreground",
    };
  }
  return {
    label: item.blocking ? "Blocking" : "Open",
    className: item.blocking
      ? "border-rose-500/35 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:text-rose-300"
      : "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
  };
}

const REVIEW_LABELS: Record<string, string> = {
  missed_study: "Missing study",
  refutable: "Test criteria",
  chain: "Supporting evidence",
  confounder: "Alternative explanation",
  claim: "Research focus",
  measure: "Measurement",
  critique: "Independent review",
  resolved: "Review responses",
  feasible: "Test feasibility",
  chosen: "Question and hypothesis selection",
  package: "Handoff brief",
  ready: "Design readiness",
  ethics: "Ethics review",
};

function extractDoiFromText(text: string): string | null {
  const match = /\bdoi[:\s]+(10\.[^\s)]+)/i.exec(text);
  return match ? match[1].replace(/[.,;]+$/, "") : null;
}

function formatObjectionBody(item: HswStudioCritiqueObjection): { main: string; note: string | null } {
  if (item.check === "refutable" && /\bsesoi is null\b/i.test(item.text)) {
    return {
      main: "No minimum effect was set, so it is unclear what result would disprove this hypothesis.",
      note: null,
    };
  }
  const cleaned = reviewCopy(item.text)
    .replace(/\s*\(doi[:\s]+10\.[^)]+\)/gi, "")
    .replace(/\s*\(\.\.\.\s*$/, "")
    .replace(/\s*\(…\s*$/, "")
    .replace(/\.?\);\s*no search of the review found it\.?$/i, "). No search of this review found it.")
    .trim();

  // Turn "The reviewer expects <Paper> in this review (<note>)" into a crisp title + optional reason note.
  const missedMatch =
    /^The reviewer expects (.+?)\s+in this review(?:\s*\((.+?)\)?)?\.?(\s+No search of this review found it\.)?$/i.exec(
      cleaned,
    );
  if (missedMatch) {
    const paperTitle = missedMatch[1].trim();
    const rawNote = missedMatch[2]?.replace(/[)….\s]+$/, "").trim() ?? "";
    const said = rawNote.length > 3 ? (missedMatch[2]?.endsWith("...") ? `${rawNote}…` : `${rawNote}.`) : "";
    const note = `${said}${missedMatch[3] ?? ""}`.trim() || null;
    return { main: paperTitle, note };
  }

  return { main: cleaned, note: null };
}

/** Why an objection was set aside, for a reader who does not know the rule behind it. */
function plainRejection(why: string): string {
  if (/cites neither/i.test(why)) return "It points to no study and no result in the data, so nobody has to answer it.";
  return capitalizeSentence(reviewCopy(why));
}

/** What still needs a reader comes first; what was fixed or refused by a safeguard comes last. */
function objectionRank(item: HswStudioCritiqueObjection): number {
  if (item.resolution) return objectionReply(item.resolution.outcome).settled ? 4 : 2;
  if (item.rejected_why || (item.status ?? "").toLowerCase() === "rejected") return 3;
  return item.blocking ? 0 : 1;
}
const isHandled = (item: HswStudioCritiqueObjection) => objectionRank(item) > 2;

function isHumanResponder(by: string | null | undefined): boolean {
  const lower = (by ?? "").trim().toLowerCase();
  if (!lower) return false;
  return lower === "user" || lower === "human" || lower === "researcher" || lower.includes("@");
}

function HswStreamedDebateText({ text, streaming, onDone }: { text: string; streaming: boolean; onDone?: () => void }) {
  const [shownCount, setShownCount] = useState(() => (streaming ? 0 : text.length));
  const doneRef = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (!streaming) {
      setShownCount(text.length);
      doneRef.current = true;
      return;
    }
    setShownCount(0);
    doneRef.current = false;
    if (text.length === 0) {
      doneRef.current = true;
      onDoneRef.current?.();
      return;
    }
    const stepChars = Math.max(4, Math.ceil(text.length / 44));
    const timer = window.setInterval(() => {
      setShownCount((current) => {
        const next = Math.min(text.length, current + stepChars);
        if (next >= text.length && !doneRef.current) {
          doneRef.current = true;
          window.clearInterval(timer);
          window.setTimeout(() => onDoneRef.current?.(), 160);
        }
        return next;
      });
    }, 28);
    return () => window.clearInterval(timer);
  }, [text, streaming]);

  const visible = streaming ? text.slice(0, shownCount) : text;
  const stillTyping = streaming && shownCount < text.length;

  return (
    <>
      {visible}
      {stillTyping && (
        <span
          aria-hidden="true"
          className="ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] animate-pulse rounded-full bg-current opacity-70"
        />
      )}
    </>
  );
}

type HswDebateStreamPhase = "critic" | "assistant" | "done";

function HswDebateThreadCard({
  item,
  index,
  summary,
  streamPhase,
  reducedMotion,
  onCriticDone,
  onAssistantDone,
  cardRef,
}: {
  item: HswStudioCritiqueObjection;
  index: number;
  summary: HswStudioSummary | null | undefined;
  streamPhase: HswDebateStreamPhase;
  reducedMotion: boolean;
  onCriticDone?: () => void;
  onAssistantDone?: () => void;
  cardRef?: (el: HTMLDivElement | null) => void;
}) {
  const badge = objectionOutcomeBadge(item);
  const doi = extractDoiFromText(item.text);
  const criticCopy = formatObjectionBody(item);
  const hasResolution = Boolean(item.resolution);
  const isRejected = !hasResolution && Boolean(item.rejected_why);
  const hasReply = hasResolution || isRejected;
  const humanAnswered = isHumanResponder(item.resolution?.by);

  const responseText = item.resolution
    ? reviewCopy(item.resolution.why) || `Marked as ${humanizeHswKey(item.resolution.outcome).toLowerCase()}.`
    : item.rejected_why
      ? plainRejection(item.rejected_why)
      : "";

  const showTurn2 = hasReply && (streamPhase === "assistant" || streamPhase === "done");
  const isStreaming = streamPhase !== "done";

  return (
    <motion.div
      ref={cardRef}
      initial={reducedMotion ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reducedMotion ? 0 : 0.22, ease: [0.16, 1, 0.3, 1] }}
      className={cn(
        "flex flex-col gap-3 px-4 py-3.5 text-xs transition-colors duration-300",
        isStreaming && (streamPhase === "critic" ? "bg-violet-500/[0.035]" : "bg-sky-500/[0.035]"),
      )}
    >
      {/* Flat Turn 1: Independent Critic */}
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
        <div className="flex flex-col items-center">
          <DebateAvatar who="critic" size="md" />
          {showTurn2 && <span className="mt-1.5 w-px flex-1 bg-border/80" aria-hidden />}
        </div>

        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="font-semibold text-foreground text-xs">Critic</span>
              <span className="text-muted-foreground">·</span>
              <span className="font-medium text-foreground/90 text-xs">{objectionTitle(item, summary)}</span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                #{String(index + 1).padStart(2, "0")}
              </span>
              {item.blocking && !hasResolution && (
                <span className="font-medium text-[11px] text-rose-700 dark:text-rose-300">· Blocking</span>
              )}
              {streamPhase === "critic" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/12 px-2 py-0.5 font-medium text-[10px] text-violet-700 dark:text-violet-300">
                  <span className="size-1.5 animate-pulse rounded-full bg-violet-500" aria-hidden />
                  Speaking
                </span>
              )}
            </div>

            {streamPhase === "done" && (
              <div className="flex shrink-0 items-center gap-1.5">
                <Badge variant="outline" className={cn("h-5 shrink-0 px-2 font-medium text-[10.5px]", badge.className)}>
                  {badge.label}
                </Badge>
                <WorkspaceAskButton
                  focus={{
                    kind: "objection",
                    label: `${objectionTitle(item, summary)} #${String(index + 1).padStart(2, "0")}`,
                    detail: criticCopy.main.slice(0, 140),
                  }}
                />
              </div>
            )}
          </div>

          <p className="max-w-3xl text-[13px] text-foreground/95 leading-relaxed [overflow-wrap:anywhere]">
            <HswStreamedDebateText text={criticCopy.main} streaming={streamPhase === "critic"} onDone={onCriticDone} />
          </p>

          {streamPhase !== "critic" && criticCopy.note && (
            <p className="max-w-3xl text-muted-foreground text-xs leading-relaxed [overflow-wrap:anywhere]">
              {criticCopy.note}
            </p>
          )}

          {streamPhase !== "critic" && !hasReply && item.harm && (
            <p className="max-w-3xl text-muted-foreground text-xs leading-relaxed [overflow-wrap:anywhere]">
              <span className="font-medium text-foreground/80">If nothing changes:</span>{" "}
              {capitalizeSentence(reviewCopy(item.harm))}
            </p>
          )}

          {streamPhase !== "critic" && ((!hasReply && Boolean(item.clear_when)) || Boolean(doi)) && (
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
              {!hasReply && item.clear_when && (
                <span>
                  <span className="font-medium text-foreground/75">To resolve:</span>{" "}
                  {capitalizeSentence(reviewCopy(item.clear_when))}
                </span>
              )}
              {doi && (
                <a
                  href={`https://doi.org/${doi}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-[11px] text-sky-700 hover:underline dark:text-sky-400"
                >
                  <span>DOI</span>
                  <ExternalLink className="size-2.5" aria-hidden />
                </a>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Flat Turn 2: Hypothesis agent / Researcher / Safeguard (rendered only when a reply exists) */}
      {showTurn2 && hasResolution && item.resolution && (
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="grid grid-cols-[auto_minmax(0,1fr)] gap-3"
        >
          {humanAnswered ? (
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-teal-500/15 text-teal-700 dark:text-teal-300">
              <Gavel className="size-3.5" aria-hidden="true" />
            </span>
          ) : (
            <DebateAvatar who="agent" size="md" />
          )}

          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-foreground text-xs">
                {humanAnswered ? "Researcher" : "Hypothesis agent"}
              </span>
              <span className="text-[11px] text-muted-foreground">replied</span>
              {streamPhase === "assistant" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/12 px-2 py-0.5 font-medium text-[10px] text-sky-700 dark:text-sky-300">
                  <span className="size-1.5 animate-pulse rounded-full bg-sky-500" aria-hidden />
                  Replying
                </span>
              )}
            </div>
            <p className="max-w-3xl text-muted-foreground text-xs leading-relaxed [overflow-wrap:anywhere]">
              <HswStreamedDebateText
                text={responseText}
                streaming={streamPhase === "assistant"}
                onDone={onAssistantDone}
              />
            </p>
          </div>
        </motion.div>
      )}

      {showTurn2 && isRejected && (
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.2 }}
          className="grid grid-cols-[auto_minmax(0,1fr)] gap-3"
        >
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
            <ShieldAlert className="size-3.5" aria-hidden="true" />
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <span className="font-semibold text-foreground text-xs">Set aside by the platform</span>
            <p className="max-w-3xl text-muted-foreground text-xs leading-relaxed [overflow-wrap:anywhere]">
              <HswStreamedDebateText
                text={responseText}
                streaming={streamPhase === "assistant"}
                onDone={onAssistantDone}
              />
            </p>
          </div>
        </motion.div>
      )}
    </motion.div>
  );
}

function reviewLabel(key: string) {
  return REVIEW_LABELS[key] ?? humanizeHswKey(reviewCopy(key));
}

function objectionTitle(item: HswStudioCritiqueObjection, summary: HswStudioSummary | null | undefined) {
  const subject = item.subject?.split("@")[0];
  const h = summary?.hypotheses.findIndex((entry) => entry.detail.id === subject) ?? -1;
  const q = summary?.questions.findIndex((entry) => entry.detail.id === subject) ?? -1;
  const target = h >= 0 ? `H${h + 1}` : q >= 0 ? `Q${q + 1}` : null;
  const topic = item.check ? reviewLabel(item.check) : null;
  if (target) return topic ? `${target} · ${topic}` : target;
  if (topic) return topic;
  const label = stripInternalIdsFromCopy(subject ?? "");
  return label ? humanizeHswKey(label) : "Review note";
}

/* ============================================================================
 * STEP 06 · CRITIQUE V2 SCENE
 * ========================================================================== */
export function CritiqueScene({
  projectId,
  workspaceId,
  storyScope,
  canWrite,
  summary,
  liveAgent,
  liveFeed = null,
  reducedMotion = false,
}: {
  projectId: string;
  workspaceId: string;
  storyScope?: string;
  canWrite: boolean;
  summary: HswStudioSummary | null | undefined;
  liveAgent?: LiveAgentChoreography | null;
  liveFeed?: HswLiveFeedData | null;
  reducedMotion?: boolean;
}) {
  const queryClient = useQueryClient();
  const { runId, reportError } = useHswMutationScope(projectId, workspaceId);
  const [filter, setFilter] = useState<ObjectionFilter>("all");
  const [runningCritique, setRunningCritique] = useState(false);
  const [critiqueOutcomeUnknown, setCritiqueOutcomeUnknown] = useState(false);
  const critiqueInFlight = useRef(false);

  const review = summary?.review;
  const critique = review?.critique;
  const preflight = review?.preflight;
  const objections = useMemo(
    () => [...(critique?.objections ?? [])].sort((a, b) => objectionRank(a) - objectionRank(b)),
    [critique?.objections],
  );

  const isStale = (critique?.state ?? "").toLowerCase() === "stale";
  // No review round left: another one is refused, the run is completed with a restatement instead.
  const roundsSpent = Boolean(critique?.rounds && critique.rounds.used >= critique.rounds.max);
  const preflightCounts = useMemo(() => countApplicableChecks(preflight?.checks ?? []), [preflight?.checks]);

  const objCounts = useMemo(() => {
    let open = 0;
    let answered = 0;
    let blocking = 0;
    let rejected = 0;
    for (const item of objections) {
      if (item.resolution) answered += 1;
      else if ((item.status ?? "").toLowerCase() === "rejected" || item.rejected_why) rejected += 1;
      else open += 1;
      if (item.blocking && !item.resolution) blocking += 1;
    }
    const unsettled = objections.filter((item) => objectionRank(item) === 2).length;
    return { all: objections.length, open, answered, blocking, rejected, unsettled };
  }, [objections]);

  const filteredObjections = useMemo(() => {
    return objections.filter((item) => {
      if (filter === "open") {
        return !item.resolution && (item.status ?? "").toLowerCase() !== "rejected" && !item.rejected_why;
      }
      if (filter === "answered") return Boolean(item.resolution);
      if (filter === "blocking") return item.blocking && !item.resolution;
      return true;
    });
  }, [objections, filter]);

  const [handledOpen, setHandledOpen] = useState(true);

  // Live streaming debate playback (Critic -> Hypothesis agent, matching DSW CritiquePanel)
  const [debateCursor, setDebateCursor] = useState<{ index: number; speaker: "critic" | "assistant" } | null>(null);
  const cardRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const playedKeyRef = useRef<string | null>(null);
  const wasRunningRef = useRef(runningCritique);
  const userScrolledRef = useRef(false);

  const debateKey =
    critique?.id && objections.length > 0
      ? `${workspaceId}:${critique.id}:v${critique.version}:${objections.length}`
      : null;

  const startDebatePlayback = useCallback(() => {
    if (filteredObjections.length === 0 || reducedMotion) {
      setDebateCursor(null);
      return;
    }
    userScrolledRef.current = false;
    setDebateCursor({ index: 0, speaker: "critic" });
  }, [filteredObjections.length, reducedMotion]);

  const skipDebatePlayback = useCallback(() => {
    setDebateCursor(null);
  }, []);

  useEffect(() => {
    if (runningCritique) {
      wasRunningRef.current = true;
      return;
    }
    if (!debateKey) return;
    if (wasRunningRef.current && playedKeyRef.current !== debateKey) {
      wasRunningRef.current = false;
      playedKeyRef.current = debateKey;
      startDebatePlayback();
    } else {
      playedKeyRef.current = debateKey;
    }
  }, [debateKey, runningCritique, startDebatePlayback]);

  useEffect(() => {
    if (!debateCursor) return;
    const onUserScroll = () => {
      userScrolledRef.current = true;
    };
    window.addEventListener("wheel", onUserScroll, { passive: true });
    window.addEventListener("touchstart", onUserScroll, { passive: true });
    return () => {
      window.removeEventListener("wheel", onUserScroll);
      window.removeEventListener("touchstart", onUserScroll);
    };
  }, [debateCursor]);

  useEffect(() => {
    if (!debateCursor || userScrolledRef.current) return;
    const frame = requestAnimationFrame(() => {
      cardRefs.current[debateCursor.index]?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [debateCursor]);

  const handleCriticDone = useCallback(
    (idx: number) => {
      setDebateCursor((cur) => {
        if (!cur || cur.index !== idx || cur.speaker !== "critic") return cur;
        const item = filteredObjections[idx];
        const hasReply = Boolean(item?.resolution || item?.rejected_why);
        if (hasReply) return { index: idx, speaker: "assistant" };
        return idx + 1 < filteredObjections.length ? { index: idx + 1, speaker: "critic" } : null;
      });
    },
    [filteredObjections],
  );

  const handleAssistantDone = useCallback(
    (idx: number) => {
      setDebateCursor((cur) => {
        if (!cur || cur.index !== idx || cur.speaker !== "assistant") return cur;
        return idx + 1 < filteredObjections.length ? { index: idx + 1, speaker: "critic" } : null;
      });
    },
    [filteredObjections.length],
  );

  // A replay goes through every point in turn; at rest the handled ones wait behind one line.
  const handledFrom = filteredObjections.findIndex(isHandled);
  const folds = filter === "all" && !debateCursor && handledFrom >= 0;
  const shownObjections = folds ? filteredObjections.slice(0, handledFrom) : filteredObjections;
  const handledObjections = folds ? filteredObjections.slice(handledFrom) : [];
  const renderObjection = (item: HswStudioCritiqueObjection, idx: number) => {
    if (debateCursor && idx > debateCursor.index) return null;
    const streamPhase: HswDebateStreamPhase = !debateCursor || idx < debateCursor.index ? "done" : debateCursor.speaker;
    return (
      <HswDebateThreadCard
        key={`${critique?.id ?? "critique"}-v${critique?.version ?? 0}-${item.number}`}
        item={item}
        index={idx}
        summary={summary}
        streamPhase={streamPhase}
        reducedMotion={reducedMotion}
        onCriticDone={() => handleCriticDone(idx)}
        onAssistantDone={() => handleAssistantDone(idx)}
        cardRef={(el) => {
          cardRefs.current[idx] = el;
        }}
      />
    );
  };

  const handleRunCritique = async () => {
    if (!canWrite || critiqueInFlight.current || liveAgent?.working) return;
    critiqueInFlight.current = true;
    setRunningCritique(true);
    setCritiqueOutcomeUnknown(false);
    try {
      const response = await hswApi.runCritique(projectId, workspaceId, runId);
      if (response.data.state === "failed") {
        const reason =
          typeof response.data.reason === "string"
            ? response.data.reason
            : typeof response.data.text === "string"
              ? response.data.text
              : null;
        const feedback = critiqueFeedback({ state: "failed", reason });
        toast[feedback.type](feedback.title, { description: feedback.description });
        return;
      }
      if (runId) {
        const refreshed = (await hswStudioSummaryApi.getSummary(projectId, workspaceId, runId)).data.review.critique;
        if (refreshed.id === critique?.id && refreshed.version === critique?.version) {
          toast.warning("New critique not yet confirmed", {
            description: "Check the review status and Activity before retrying.",
          });
          return;
        }
        const feedback = critiqueFeedback(refreshed);
        toast[feedback.type](feedback.title, { description: feedback.description });
      }
    } catch (err) {
      if (err instanceof ApiError && (err.code === "TIMEOUT" || err.code === "NETWORK_ERROR")) {
        setCritiqueOutcomeUnknown(true);
        toast.warning("Critique response not received", {
          description: "The review may still be running. Check its status before retrying.",
        });
      } else {
        reportError(err, "Could not run independent critique.");
      }
    } finally {
      await invalidateHswWorkspace(queryClient, projectId, workspaceId);
      critiqueInFlight.current = false;
      setRunningCritique(false);
    }
  };

  const checksText =
    preflightCounts.applicable === 0
      ? "Checks before handoff not run yet"
      : preflightCounts.pending === 0
        ? "All checks before handoff passed"
        : `${preflightCounts.pending} ${preflightCounts.pending === 1 ? "check" : "checks"} before handoff still open`;
  // The record passes a review whose findings the later changes repair, though nobody read the repairs.
  const repaired = preflight?.checks.some((check) => check.name === "critique" && check.state === "pass");
  const ringTitle = isStale ? "Reviewed, then changed" : checksText;
  const settledCount = objCounts.answered - objCounts.unsettled;

  // the checks can all pass with objections left: say why both are true
  const optionalLeft =
    settledCount < objections.length &&
    preflightCounts.applicable > 0 &&
    preflightCounts.pending === 0 &&
    !critique?.blockers.length;

  const ringSubtitle = [
    isStale
      ? repaired
        ? "The later changes answer what the reviewer raised, but the reviewer has not read them"
        : "The reviewer has not read the later changes"
      : null,
    isStale ? checksText : null,
    objections.length > 0 ? `${settledCount} of ${objections.length} objections settled` : "No objections recorded yet",
    optionalLeft ? "the others do not block the handoff" : null,
    (critique?.blockers.length ?? 0) > 0
      ? `${critique?.blockers.length} open ${critique?.blockers.length === 1 ? "blocker" : "blockers"}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const preflightChecks = preflight?.checks ?? [];
  const preflightStory = useGuidedStory({
    scopeKey: `${storyScope ?? workspaceId}:critique-preflight`,
    total: preflightChecks.length,
    beatsPerItem: 2,
    beatMs: 420,
    isLive: (Boolean(liveAgent?.working) || runningCritique) && preflightChecks.length > 0,
    reducedMotion,
    signature: `pf:${preflightChecks.map((c) => `${c.name}:${c.state}`).join("|")}`,
    scrollBlock: "nearest",
  });
  const activePreflightCheck = preflightStory.playing ? (preflightChecks[preflightStory.activeIndex] ?? null) : null;

  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      {liveAgent?.working && (
        <LiveResultTicker choreography={liveAgent} liveFeed={liveFeed} reducedMotion={reducedMotion} />
      )}

      {/* 1. Preflight Ring Summary */}
      <HswRingCard
        passed={preflightCounts.passed}
        total={preflightCounts.applicable}
        title={ringTitle}
        subtitle={ringSubtitle}
        className={cn(liveAgent?.working && "border-sky-500/40 ring-1 ring-sky-500/15")}
        action={
          canWrite && !roundsSpent ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-7 gap-1"
              disabled={runningCritique || Boolean(liveAgent?.working)}
              onClick={() => void handleRunCritique()}
            >
              {runningCritique ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <Play data-icon="inline-start" className="size-3" />
              )}
              {runningCritique ? "Running critique…" : critique?.id ? "Re-run critique" : "Run critique"}
            </Button>
          ) : undefined
        }
      />

      {/* 2. What to do about a review that is out of date; the line above already says that it is */}
      {isStale && canWrite && (
        <HswNotice>
          <strong className="font-semibold">Review out of date.</strong>{" "}
          {roundsSpent
            ? `All ${critique?.rounds?.max ?? 3} review rounds are used: have the agent record the repairs, then complete the run with a restatement.`
            : "Run the review again before handoff."}
          {critique?.reason && <span className="block wrap-anywhere">{critique.reason}</span>}
        </HswNotice>
      )}
      {critiqueOutcomeUnknown && (
        <div role="status" className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>The review may still be running. Check Activity and refresh its status before retrying.</span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => void invalidateHswWorkspace(queryClient, projectId, workspaceId)}
          >
            Refresh status
          </Button>
        </div>
      )}

      {/* A finished review speaks for itself above; its state is only told when it is another one. */}
      {critique && !isStale && (runningCritique || critique.state?.toLowerCase() !== "done" || critique.reason) && (
        <p role="status" className="text-sm text-muted-foreground wrap-anywhere">
          {runningCritique
            ? "The independent review is running…"
            : `Review status: ${critique.state ? humanizeHswKey(critique.state) : "Not recorded"}.`}
          {critique.reason && ` ${critique.reason}`}
        </p>
      )}

      {/* 3. Two-column Agent Debate Threads + Sticky Pre-flight Checks */}
      <div className="grid grid-cols-1 items-start gap-4 @3xl:grid-cols-[minmax(0,1.8fr)_minmax(15.5rem,0.8fr)]">
        {/* Left: Agent debate · Critic vs Hypothesis agent */}
        <HswSection
          ariaLabel="Agent debate"
          title={
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <div className="flex items-center -space-x-1.5">
                <DebateAvatar who="agent" size="sm" className="ring-2 ring-background" />
                <DebateAvatar who="critic" size="sm" className="ring-2 ring-background" />
              </div>
              <span>Agent debate · Critic vs Hypothesis agent</span>
              {debateCursor && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 font-medium text-[10.5px] text-violet-800 dark:text-violet-200">
                  <span className="size-1.5 animate-pulse rounded-full bg-violet-500" aria-hidden />
                  <span className="font-mono tabular-nums">
                    #{String(debateCursor.index + 1).padStart(2, "0")}/
                    {String(filteredObjections.length).padStart(2, "0")}
                  </span>
                  <span>{debateCursor.speaker === "critic" ? "Critic" : "Hypothesis agent"}</span>
                </span>
              )}
            </div>
          }
          bodyClassName="p-0"
          className={cn(liveAgent?.working && "border-sky-500/40 ring-1 ring-sky-500/15")}
          action={
            <div className="flex flex-wrap items-center gap-1.5">
              {debateCursor ? (
                <Button type="button" variant="ghost" size="xs" onClick={skipDebatePlayback} className="gap-1 text-xs">
                  <FastForward className="size-3" aria-hidden />
                  Skip
                </Button>
              ) : filteredObjections.length > 0 && !runningCritique ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={startDebatePlayback}
                  className="gap-1 text-muted-foreground text-xs hover:text-foreground"
                >
                  <Play className="size-3" aria-hidden />
                  Replay debate
                </Button>
              ) : null}
            </div>
          }
        >
          {liveAgent?.working && <LiveScanBeam actor={liveAgent.actor} reducedMotion={reducedMotion} />}

          {/* DSW-style debate summary & filter bar */}
          {objections.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-border/70 border-y bg-muted/20 px-4 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                {objCounts.open > 0 && (
                  <span className="inline-flex items-center gap-1.5 font-medium text-orange-700 dark:text-orange-300">
                    <Swords className="size-3.5" aria-hidden />
                    <span className="font-mono tabular-nums">{objCounts.open}</span> not answered
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5 font-medium text-teal-700 dark:text-teal-300">
                  <Handshake className="size-3.5" aria-hidden />
                  <span className="font-mono tabular-nums">{settledCount}</span> settled by a fix
                </span>
                {objCounts.unsettled > 0 && (
                  <span className="font-medium text-amber-800 dark:text-amber-300">
                    <span className="font-mono tabular-nums">{objCounts.unsettled}</span> answered without a fix
                  </span>
                )}
                {objCounts.rejected > 0 && (
                  <span className="text-muted-foreground">
                    <span className="font-mono tabular-nums">{objCounts.rejected}</span> set aside for lack of evidence
                  </span>
                )}
              </div>

              {(objCounts.answered !== objCounts.all || filter !== "all") && (
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      { id: "all" as const, label: "All", count: objCounts.all },
                      ...(objCounts.open > 0 ? [{ id: "open" as const, label: "Open", count: objCounts.open }] : []),
                      ...(objCounts.answered > 0
                        ? [{ id: "answered" as const, label: "Answered", count: objCounts.answered }]
                        : []),
                      ...(objCounts.blocking > 0
                        ? [{ id: "blocking" as const, label: "Blocking", count: objCounts.blocking }]
                        : []),
                    ] as const
                  ).map((tab) => {
                    const active = filter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => {
                          setDebateCursor(null);
                          setFilter(tab.id);
                        }}
                        className={cn(
                          "inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 font-medium text-[11px] transition-colors",
                          active
                            ? "border-foreground bg-foreground text-background"
                            : "border-border/80 bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                        )}
                      >
                        <span>{tab.label}</span>
                        <span
                          className={cn("font-mono text-[10px] tabular-nums", active ? "opacity-80" : "opacity-65")}
                        >
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {filteredObjections.length === 0 && !(Boolean(liveAgent?.working) || runningCritique) ? (
            <div className="border-border/70 border-t px-4 py-8 text-center text-muted-foreground text-xs">
              {objections.length === 0 ? (
                <div className="inline-flex items-center gap-2 text-muted-foreground">
                  <Handshake className="size-3.5 text-teal-600 dark:text-teal-400" aria-hidden />
                  <span>No critique objections recorded yet.</span>
                </div>
              ) : (
                "No objections match the current filter."
              )}
            </div>
          ) : (
            <div className="divide-y divide-border/70 border-border/70 border-t">
              {shownObjections.map(renderObjection)}
              {handledObjections.length > 0 && (
                <Collapsible open={handledOpen} onOpenChange={setHandledOpen}>
                  <CollapsibleTrigger className="group flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left text-xs outline-none transition-colors hover:bg-muted/25 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
                    <span className="flex min-w-0 items-center gap-2 font-medium text-foreground">
                      <Check className="size-3.5 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden />
                      {handledObjections.length} {handledObjections.length === 1 ? "objection" : "objections"} already
                      dealt with
                    </span>
                    <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
                      {handledOpen ? "Hide" : "Show"}
                      <ChevronRight
                        className="size-3.5 transition-transform group-data-[state=open]:rotate-90"
                        aria-hidden
                      />
                    </span>
                  </CollapsibleTrigger>
                  <CollapsibleContent className="divide-y divide-border/70 border-border/70 border-t">
                    {handledObjections.map((item, i) => renderObjection(item, handledFrom + i))}
                  </CollapsibleContent>
                </Collapsible>
              )}
              {(Boolean(liveAgent?.working) || runningCritique) && filter === "all" && !debateCursor && (
                <motion.div
                  key={`ghost-obj-${objections.length}`}
                  initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22 }}
                  className="flex flex-col gap-3 bg-sky-500/[0.03] px-4 py-4"
                >
                  <div className="flex items-start gap-2.5">
                    <DebateAvatar who="critic" size="sm" className="mt-0.5 shrink-0" />
                    <div className="flex flex-1 flex-col gap-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-foreground text-xs">
                          Objection #{objections.length + 1}
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-medium text-[10.5px] text-sky-800 dark:text-sky-300">
                          <span
                            className={cn("size-1.5 rounded-full bg-sky-500", !reducedMotion && "animate-pulse")}
                            aria-hidden
                          />
                          Reviewing…
                        </span>
                      </div>
                      <Skeleton className="h-3.5 w-11/12 rounded" />
                      <Skeleton className="h-3 w-3/4 rounded opacity-75" />
                    </div>
                  </div>
                  <div className="ml-8 flex items-start gap-2.5 border-border/60 border-l pl-3">
                    <DebateAvatar who="agent" size="sm" className="mt-0.5 shrink-0 opacity-65" />
                    <div className="flex flex-1 flex-col gap-1.5">
                      <Skeleton className="h-3 w-3/5 rounded opacity-80" />
                      <Skeleton className="h-3 w-2/5 rounded opacity-60" />
                    </div>
                  </div>
                </motion.div>
              )}
            </div>
          )}
        </HswSection>

        {/* Right: Pre-flight Checks (sticky alongside the comment threads) */}
        <HswSection
          ariaLabel="Checks before handoff"
          title="Checks before handoff"
          subtitle={
            preflight && !preflight.applicable && preflight.why_not
              ? reviewCopy(preflight.why_not)
              : `${preflightCounts.passed} of ${preflightCounts.applicable} passed`
          }
          bodyClassName="p-0"
          className="@3xl:sticky @3xl:top-4"
          action={<StoryReplayButton story={preflightStory} label="Replay" />}
        >
          <StoryNarratorBar story={preflightStory}>
            {activePreflightCheck &&
              (preflightStory.beat === 0 ? (
                <>
                  Checking <strong>{reviewLabel(activePreflightCheck.name)}</strong>…
                </>
              ) : (
                <>
                  <strong>{reviewLabel(activePreflightCheck.name)}</strong> →{" "}
                  {checkStateBadge(activePreflightCheck.state).label}
                </>
              ))}
          </StoryNarratorBar>
          {preflightChecks.length > 0 ? (
            <ul className="divide-y divide-border/60 border-border/70 border-t">
              {preflightChecks.map((check, idx) => {
                const st = checkStateBadge(check.state);
                const gState = preflightStory.itemState(idx);
                const isWaiting = preflightStory.playing && gState === "waiting";
                const isActive = preflightStory.playing && gState === "active";
                const showVerdict =
                  !preflightStory.playing || gState === "done" || (isActive && preflightStory.beat >= 1);
                return (
                  <li
                    key={check.name}
                    ref={preflightStory.bindItem(idx)}
                    className={cn(
                      "flex items-start justify-between gap-3 px-4 py-2.5 text-xs transition-all duration-300",
                      isWaiting && "opacity-35",
                      isActive && "bg-sky-500/[0.06] ring-1 ring-inset ring-sky-500/35",
                    )}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-2">
                      <span
                        className={cn(
                          "mt-1.5 size-2 shrink-0 rounded-full transition-colors",
                          showVerdict ? st.dotClass : isActive ? "animate-pulse bg-sky-500" : "bg-muted-foreground/30",
                        )}
                        aria-hidden
                      />
                      <div className="min-w-0">
                        <div className="font-medium text-foreground">{reviewLabel(check.name)}</div>
                        {showVerdict && check.why && check.state !== "pass" && (
                          <p className="mt-0.5 text-[11px] text-muted-foreground leading-snug">
                            {reviewCopy(check.why)}
                          </p>
                        )}
                      </div>
                    </div>
                    {showVerdict ? (
                      <Badge
                        variant="outline"
                        className={cn(
                          "h-5 shrink-0 px-2 text-[10.5px] transition-transform duration-200",
                          isActive && preflightStory.beat === 1 && "scale-105",
                          st.badgeClass,
                        )}
                      >
                        {st.label}
                      </Badge>
                    ) : (
                      <span className="inline-flex h-5 shrink-0 items-center rounded-full border border-sky-500/35 bg-sky-500/10 px-2 font-mono text-[10px] text-sky-800 dark:text-sky-200">
                        {isActive ? "Checking…" : "Pending"}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="border-border/70 border-t px-4 py-6 text-center text-muted-foreground text-xs">
              No checks recorded yet.
            </div>
          )}
        </HswSection>
      </div>
    </div>
  );
}

/* ============================================================================
 * STEP 07 · HANDOFF V2 SCENE
 * ========================================================================== */
export function HandoffScene({
  finished = false,
  handed = false,
  asked = false,
  storyScope,
  summary,
  canvas,
  topic = "",
  runLabel = "",
  runDate,
  liveAgent,
  liveFeed = null,
  reducedMotion = false,
  onNavigate,
}: {
  /** The run is completed: what is out of date is told as a limit it left with, not as work to do. */
  finished?: boolean;
  /** Its request to Design was sent: before that, a completed run is only ready to be handed on. */
  handed?: boolean;
  /** The agent asks to hand off now: what is open goes along, so nothing here may say to stop. */
  asked?: boolean;
  storyScope?: string;
  summary: HswStudioSummary | null | undefined;
  canvas?: QuestionCanvasResponse | null;
  topic?: string;
  runLabel?: string;
  runDate?: string;
  liveAgent?: LiveAgentChoreography | null;
  liveFeed?: HswLiveFeedData | null;
  reducedMotion?: boolean;
  onNavigate: (phase: QuestionPhaseKey) => void;
}) {
  const [limitationsDialogOpen, setLimitationsDialogOpen] = useState(false);
  const filledPieces = useMemo(() => countFilledCanvasPieces(canvas), [canvas]);

  const ctx = summary?.context;
  const questions = summary?.questions ?? [];
  const hypotheses = summary?.hypotheses ?? [];
  const evidence = summary?.evidence;
  const review = summary?.review;

  const primaryQuestion = useMemo(() => questions.find((q) => q.role === "primary") ?? null, [questions]);

  // Count exit_requirements across applicable steps ONCE (preflight is already the critique step inside exit_requirements).
  const exitStats = useMemo(() => {
    const reqs = review?.exit_requirements ?? [];
    let passed = 0;
    let applicable = 0;
    const openByStep: Array<{
      step: QuestionPhaseKey;
      label: string;
      open: Array<{ name: string; text: string; meaning: string | null }>;
    }> = [];

    for (const req of reqs) {
      // a completed run was handed on: a later change does not make that step open again
      if (!req.applicable || (finished && req.step === "handoff")) continue;
      const counts = countApplicableChecks(req.checks);
      passed += counts.passed;
      applicable += counts.applicable;
      if (counts.pending > 0) {
        openByStep.push({
          step: req.step as QuestionPhaseKey,
          label: STEP_LABELS[req.step] ?? humanizeHswKey(req.step),
          open: req.pending.map((check) => ({
            name: check.name,
            text: check.why || humanizeHswKey(check.name),
            meaning: openCheckMeaning(check.name),
          })),
        });
      }
    }
    return { passed, applicable, pending: applicable - passed, openByStep };
  }, [review?.exit_requirements, finished]);

  const sealedRows =
    typeof ctx?.data.holdout.rows === "number" && ctx.data.holdout.rows > 0 ? ctx.data.holdout.rows : null;

  const verifiedLitCount = evidence?.verified_literature.length ?? 0;
  const dataEntriesCount = evidence?.data_entries.length ?? 0;
  const ethics = ethicsStatus(review);

  const critiqueState = review?.critique.state ?? null;
  const critiqueStale = (critiqueState ?? "").toLowerCase() === "stale";
  const critiqueObjections = review?.critique.objections ?? [];
  const objectionStand = objectionCount(
    critiqueObjections.map((o) => ({ outcome: o.resolution?.outcome, dropped: isHandled(o) && !o.resolution })),
  ).text.replace(/^The reviewer raised |\.$/g, "");

  const latestHandoff = review?.handoff.latest ?? null;
  let handoffAge = latestHandoff?.current ? "Current" : "Outdated";
  if (finished) handoffAge = handed ? "Handed off" : "Ready to hand off";
  const publishedReadiness = latestHandoff?.current ? latestHandoff.published_readiness : null;
  const publishedWithRepairs =
    publishedReadiness?.level === "handoff" && latestHandoff?.published_critique_state === "repaired";
  const carriedLimits = useMemo(
    () => (review?.limitations.carried ?? []).map(extractRecordText).filter(Boolean),
    [review?.limitations.carried],
  );
  const readinessNotes = useMemo(
    () => (review?.limitations.readiness_notes ?? []).map(extractRecordText).filter(Boolean),
    [review?.limitations.readiness_notes],
  );
  const limitations = useMemo(
    // the ethics questions are counted once, from their list, as they stand now
    () =>
      Array.from(new Set([...carriedLimits, ...readinessNotes]))
        .map(plainLimitation)
        .filter((item) => !item.text.startsWith("Ethics questions without an answer")),
    [carriedLimits, readinessNotes],
  );

  const ringTitle =
    exitStats.applicable === 0
      ? "Workflow checks not yet evaluated"
      : exitStats.pending === 0
        ? "All workflow checks met"
        : `${exitStats.pending} ${exitStats.pending === 1 ? "check is" : "checks are"} still open`;

  const stopped = handed ? "did not" : exitStats.pending === 1 ? "does not" : "do not";
  const ringSubtitle = [
    `${questions.length} ${questions.length === 1 ? "question" : "questions"}`,
    `${hypotheses.length} ${hypotheses.length === 1 ? "hypothesis" : "hypotheses"}`,
    sealedRows !== null
      ? `${formatMaybeInt(sealedRows)} rows kept aside${ctx?.data.holdout.opened ? ", already looked at" : ""}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const pinStatus = review?.provenance.pin_status;
  const pinned = !pinStatus
    ? "Not pinned"
    : pinStatus.toLowerCase() === "pass"
      ? "Unchanged since it was published"
      : humanizeHswKey(pinStatus);

  const unsolved = critiqueObjections.filter((item) => objectionRank(item) === 2).length;
  const unanswered = critiqueObjections.filter((item) => objectionRank(item) < 2).length;
  const main = hypotheses.flatMap((h, i) => (h.role === "rival" ? [] : [`H${i + 1}`]));
  const rivals = hypotheses.flatMap((h, i) => (h.role === "rival" ? [`H${i + 1}`] : []));
  const terms = termNotes([primaryQuestion?.question ?? "", ...hypotheses.map((h) => h.claim || h.title)]);
  const totalRows = ctx?.data.rows;
  const exploredRows = typeof totalRows === "number" && sealedRows !== null ? totalRows - sealedRows : null;
  const ceiling = formatClaimCeiling(ctx?.claim_ceiling, ctx?.data.readiness);
  // Design refuses a confirmation on data that is not ready for one, whatever rows were kept aside
  const dataConfirms = !ctx?.data.readiness || ctx.data.readiness === "confirmation";
  const ready = [
    main.length > 0
      ? `${main.join(" and ")} can be tested${rivals.length > 0 ? `, against ${rivals.join(" and ")} as the other explanation` : ""}.`
      : null,
    sealedRows !== null && !ctx?.data.holdout.opened && dataConfirms
      ? `The test reads the ${formatMaybeInt(sealedRows)} rows kept aside${exploredRows !== null && exploredRows > 0 ? `. The other ${formatMaybeInt(exploredRows)} were used to form the hypotheses` : ""}.`
      : null,
    ceiling === "Shows links, not causes"
      ? "A result can show an association, not a cause."
      : ceiling === "Exploration only"
        ? "A result from this data stays exploratory."
        : null,
    verifiedLitCount > 0
      ? `It rests on ${formatMaybeInt(verifiedLitCount)} checked ${verifiedLitCount === 1 ? "study" : "studies"} and ${formatMaybeInt(dataEntriesCount)} ${dataEntriesCount === 1 ? "result" : "results"} from the data.`
      : null,
  ].filter((line): line is string => line !== null);
  // The open points have their own card below, so the summary does not repeat them.
  const openTexts = new Set(
    exitStats.openByStep.flatMap((step) => step.open.map((check) => sameText(reviewCopy(check.text)))),
  );
  const otherLimits = limitations.filter((item) => !openTexts.has(sameText(item.text)));
  const careful = [
    sealedRows !== null && !ctx?.data.holdout.opened && !dataConfirms
      ? `The ${formatMaybeInt(sealedRows)} rows kept aside cannot confirm a result: the data does not pass every check a confirmation needs. Data preparation says which, under Limitations.`
      : null,
    sealedRows !== null && ctx?.data.holdout.opened
      ? `The ${formatMaybeInt(sealedRows)} rows kept aside were already looked at, so they cannot count as a fresh test. To confirm something new, bring new rows.`
      : null,
    critiqueStale && !publishedWithRepairs
      ? "The hypotheses changed after the last review, and the reviewer has not read those changes."
      : null,
    unsolved > 0
      ? `${unsolved} ${unsolved === 1 ? "objection was" : "objections were"} answered without a fix. Read ${unsolved === 1 ? "it" : "them"} in Critique before you design the test.`
      : null,
    unanswered > 0
      ? `${unanswered} ${unanswered === 1 ? "objection has" : "objections have"} no answer. Critique says what would settle ${unanswered === 1 ? "it" : "them"}.`
      : null,
    critiqueStale && publishedWithRepairs
      ? "Some fixes were made after the review, and the reviewer has not read them."
      : null,
    ...otherLimits.slice(0, 3).map((item) => (/[.!?]$/.test(item.text) ? item.text : `${item.text}.`)),
    ethics?.needed && ethics.open > 0
      ? `${ethics.open} ethics ${ethics.open === 1 ? "question has" : "questions have"} no answer yet.`
      : null,
  ].filter((line): line is string => line !== null);

  const provenanceRows = [
    {
      key: "literature",
      label: "Literature",
      summary: `${formatMaybeInt(verifiedLitCount)} checked ${verifiedLitCount === 1 ? "paper" : "papers"}`,
      content: `${formatMaybeInt(verifiedLitCount)} checked ${verifiedLitCount === 1 ? "paper" : "papers"}`,
    },
    {
      key: "data",
      label: "Results from the data",
      summary: `${formatMaybeInt(dataEntriesCount)} ${dataEntriesCount === 1 ? "result" : "results"}`,
      content: `${formatMaybeInt(dataEntriesCount)} ${dataEntriesCount === 1 ? "result" : "results"}`,
    },
    {
      key: "pinned",
      label: "Data",
      summary: pinned,
      content: `${pinned}${review?.provenance.pin_reason ? ` · ${reviewCopy(review.provenance.pin_reason)}` : ""}`,
    },
    {
      key: "ethics",
      label: "Ethics",
      summary: ethics?.text ?? "No checklist recorded",
      content: ethics?.text ?? "No checklist recorded",
    },
    {
      key: "critique",
      label: "Review",
      summary: critiqueObjections.length > 0 ? objectionStand : "Not run",
      content: (
        <>
          {critiqueObjections.length > 0 ? objectionStand : "Not run"}
          {critiqueStale ? (
            <span className="font-medium text-amber-800 dark:text-amber-300">
              {" · "}
              {publishedWithRepairs
                ? "The reviewer has not read the last fixes"
                : finished
                  ? "Before the last changes"
                  : "Review out of date"}
            </span>
          ) : critiqueState && critiqueObjections.length === 0 ? (
            <span> · {humanizeHswKey(critiqueState)}</span>
          ) : null}
        </>
      ),
    },
    {
      key: "brief",
      label: "Handoff brief",
      summary: latestHandoff ? `v${latestHandoff.version} · ${handoffAge}` : "Not published yet",
      content: latestHandoff
        ? `v${latestHandoff.version} · ${handoffAge}${
            latestHandoff.document_available ? " · Brief document ready" : " · Brief document pending"
          }`
        : "Not published yet",
    },
  ];

  const handoffStory = useGuidedStory({
    scopeKey: `${storyScope ?? "hsw"}:handoff`,
    total: provenanceRows.length,
    beatsPerItem: 2,
    beatMs: 420,
    isLive: Boolean(liveAgent?.working) && Boolean(summary),
    reducedMotion,
    signature: `ho:${latestHandoff?.version ?? 0}:${verifiedLitCount}:${hypotheses.length}:${exitStats.passed}/${exitStats.applicable}`,
    scrollBlock: "nearest",
  });
  const activeProv = handoffStory.playing ? (provenanceRows[handoffStory.activeIndex] ?? null) : null;

  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      {liveAgent?.working && (
        <LiveResultTicker choreography={liveAgent} liveFeed={liveFeed} reducedMotion={reducedMotion} />
      )}

      <>
        {/* 1. Where the checks stand, while there is still something to do about them */}
        {!finished && (
          <HswRingCard
            passed={exitStats.passed}
            total={exitStats.applicable}
            title={ringTitle}
            subtitle={ringSubtitle}
            className={cn(liveAgent?.working && "border-sky-500/40 ring-1 ring-sky-500/15")}
            action={
              latestHandoff ? (
                <Badge
                  variant="outline"
                  className={cn(
                    "h-6 px-2.5 text-[11px]",
                    latestHandoff.current
                      ? "border-teal-600/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                      : "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
                  )}
                >
                  {latestHandoff.current
                    ? `Current handoff v${latestHandoff.version}`
                    : `Previous handoff v${latestHandoff.version} (outdated)`}
                </Badge>
              ) : (
                <Badge variant="outline" className="h-6 px-2.5 text-[11px] text-muted-foreground">
                  Not handed off yet
                </Badge>
              )
            }
          />
        )}

        {critiqueStale && !finished && (
          <HswNotice
            action={
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="h-7 bg-background"
                onClick={() => onNavigate("critique")}
              >
                Review Critique
              </Button>
            }
          >
            {publishedWithRepairs ? (
              <>
                <strong className="font-semibold">Some answers came after the review.</strong> The fixes made since then
                are part of what was handed off, but the reviewer has not read them.
              </>
            ) : asked ? (
              <>
                <strong className="font-semibold">The study changed after its review.</strong> You can approve the
                handoff: the package will say so. To have the changes reviewed first, reject it and run Critique again.
              </>
            ) : (
              <>
                <strong className="font-semibold">Review out of date.</strong>{" "}
                {review?.critique.rounds && review.critique.rounds.used >= review.critique.rounds.max
                  ? "No review round is left: complete the run with a summary of fixes from the banner above, or start a new run."
                  : "Re-run Critique before handing off to Design."}
              </>
            )}
            {!finished && review?.critique.reason && (
              <span className="block wrap-anywhere">{review.critique.reason}</span>
            )}
          </HswNotice>
        )}
        {!finished && !publishedReadiness && review?.readiness && (
          <p role="status" className="text-sm text-muted-foreground">
            {handoffReadiness(review.readiness).label === "Ready for Design"
              ? "The study is ready for Design. Open checks do not stop it; they go along as known limits."
              : asked
                ? "Some checks are still open. If you approve, they go along as known limits."
                : "The study is not ready for Design yet. The open checks below say what is missing."}
          </p>
        )}
        {!finished && !review?.provenance.data_handoff && (
          <p className="text-sm text-muted-foreground">
            Reading the literature needs no data, but Design does. Open checks may be carried forward as limitations.
            Use Pin Data Card above, or open Context to select an accepted Data handoff.
            <Button variant="link" size="xs" onClick={() => onNavigate("context")}>
              Open Context
            </Button>
          </p>
        )}

        {/* 2. The question and the hypotheses that go to Design */}
        <HswSection
          ariaLabel="Research package"
          title="Research package"
          bodyClassName="p-0"
          className={cn(liveAgent?.working && "border-sky-500/40 ring-1 ring-sky-500/15")}
          action={
            <div className="flex items-center gap-1.5">
              <WorkspaceAskButton
                focus={{
                  kind: "brief",
                  label: primaryQuestion?.question || "Design brief",
                  detail: `${hypotheses.length} ${hypotheses.length === 1 ? "hypothesis" : "hypotheses"}`,
                }}
              />
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="h-7 gap-1 text-muted-foreground hover:text-foreground"
                onClick={() => onNavigate("question")}
              >
                Detail
                <ChevronRight data-icon="inline-end" className="size-3" />
              </Button>
            </div>
          }
        >
          {liveAgent?.working && <LiveScanBeam actor={liveAgent.actor} reducedMotion={reducedMotion} />}
          {/* Primary question highlight */}
          <div className="border-border/70 border-t bg-teal-500/[0.05] px-4 py-3.5 dark:bg-teal-400/[0.06]">
            <div className="font-(family-name:--font-lora) font-normal text-[17px] text-foreground leading-snug">
              {primaryQuestion?.question || "No primary research question selected yet."}
            </div>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {formatClaimCeiling(ctx?.claim_ceiling, ctx?.data.readiness)}
            </p>
          </div>

          {/* Hypothesis list */}
          {hypotheses.length > 0 || liveAgent?.working ? (
            <ul className="divide-y divide-border/60 border-border/70 border-t">
              {hypotheses.map((h, index) => {
                const isRival = h.role === "rival";
                return (
                  <li key={`${h.detail.id}-v${h.detail.version}`}>
                    <button
                      type="button"
                      onClick={() => onNavigate("hypothesis")}
                      className="group flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-left text-xs transition-colors hover:bg-muted/25"
                    >
                      <span className="shrink-0 rounded-md bg-foreground px-1.5 py-0.5 font-mono text-[11px] font-semibold text-background">
                        H{index + 1}
                      </span>
                      <span className="min-w-0 flex-1 font-medium text-foreground leading-snug [overflow-wrap:anywhere]">
                        {h.claim || h.title}
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Badge
                          variant="outline"
                          className={cn(
                            "h-5 px-2 text-[10.5px]",
                            isRival
                              ? "border-border bg-muted/40 text-muted-foreground"
                              : "border-teal-600/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300",
                          )}
                        >
                          {isRival ? "Rival" : "Hypothesis"}
                        </Badge>
                        <ChevronRight
                          className="size-3.5 text-muted-foreground/35 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground/70"
                          aria-hidden
                        />
                      </div>
                    </button>
                  </li>
                );
              })}
              {liveAgent?.working && (
                <li
                  key={`ghost-ho-${hypotheses.length}`}
                  className="flex items-center justify-between gap-3 bg-sky-500/[0.03] px-4 py-2.5"
                >
                  <span className="shrink-0 rounded-md bg-foreground/85 px-1.5 py-0.5 font-mono font-semibold text-[11px] text-background">
                    H{hypotheses.length + 1}
                  </span>
                  <Skeleton className="h-3.5 flex-1 rounded" />
                  <span className="inline-flex h-5 shrink-0 items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/10 px-2 font-medium text-[10.5px] text-sky-800 dark:text-sky-300">
                    <span
                      className={cn("size-1.5 rounded-full bg-sky-500", !reducedMotion && "animate-pulse")}
                      aria-hidden
                    />
                    Packaging…
                  </span>
                </li>
              )}
            </ul>
          ) : (
            <div className="border-border/70 border-t px-4 py-5 text-muted-foreground text-xs">
              No hypotheses assembled yet.
            </div>
          )}
          {terms.length > 0 && (
            <div className="flex flex-col gap-1 border-border/70 border-t bg-muted/20 px-4 py-3 text-[11.5px] text-muted-foreground leading-relaxed">
              {terms.map((note) => (
                <p key={note}>{note}</p>
              ))}
            </div>
          )}
        </HswSection>

        {finished && (
          <HandoffSummary can={ready} careful={careful} titles={["What Design gets", "What to keep in mind"]} />
        )}

        {/* 3. What is open, and what the package holds */}
        <div className="grid grid-cols-1 items-start gap-4 @2xl:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-4">
            <HswSection
              ariaLabel="Workflow checks"
              title={finished ? "Open points" : "Checks still open"}
              subtitle={
                finished && exitStats.pending > 0
                  ? `${exitStats.pending === 1 ? "It" : "They"} ${stopped} stop the handoff.`
                  : undefined
              }
              bodyClassName="p-0"
              action={
                <Badge
                  variant="outline"
                  className={cn(
                    "h-5 px-2 text-[10.5px]",
                    exitStats.pending === 0
                      ? "border-teal-600/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                      : "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
                  )}
                >
                  {exitStats.pending} open
                </Badge>
              }
            >
              {exitStats.openByStep.length === 0 ? (
                <div className="flex items-center gap-2 border-border/70 border-t px-4 py-5 text-teal-800 text-xs dark:text-teal-300">
                  <Check className="size-4 shrink-0" aria-hidden />
                  <span>Every check that applies to this run is met.</span>
                </div>
              ) : (
                <ul className="divide-y divide-border/60 border-border/70 border-t">
                  {exitStats.openByStep.map((item) => (
                    <li key={item.step}>
                      <button
                        type="button"
                        onClick={() => onNavigate(item.step)}
                        className="group flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left text-xs transition-colors hover:bg-muted/25"
                      >
                        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                          <div className="font-semibold text-foreground">{item.label}</div>
                          {item.open.map((check) => (
                            <div key={check.name} className="leading-relaxed">
                              <p className="text-foreground/90">{capitalizeSentence(reviewCopy(check.text))}.</p>
                              {check.meaning && <p className="text-muted-foreground">{check.meaning}</p>}
                            </div>
                          ))}
                        </div>
                        <ChevronRight
                          className="size-3.5 shrink-0 text-muted-foreground/35 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground/70"
                          aria-hidden
                        />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </HswSection>

            {/* Carried Limitations Card, unless the summary on top already lists them all */}
            {otherLimits.length > (finished ? 3 : 0) && (
              <HswSection
                ariaLabel="Carried limitations"
                title={"Other known limits"}
                action={
                  otherLimits.length > 3 ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      className="h-7 gap-1 text-muted-foreground hover:text-foreground"
                      onClick={() => setLimitationsDialogOpen(true)}
                    >
                      View all
                      <ChevronRight data-icon="inline-end" className="size-3" />
                    </Button>
                  ) : undefined
                }
              >
                {otherLimits.length > 0 ? (
                  <ul className="flex flex-col gap-2 text-muted-foreground text-xs leading-relaxed">
                    {otherLimits.slice(0, 3).map((item) => (
                      <li key={item.text} className="flex items-start gap-2">
                        <AlertCircle
                          className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400"
                          aria-hidden
                        />
                        <span className="min-w-0 [overflow-wrap:anywhere]">
                          {item.step && <span className="font-medium text-foreground">{item.step}: </span>}
                          {reviewCopy(item.text)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-muted-foreground text-xs">No limitations carried forward.</p>
                )}
              </HswSection>
            )}
          </div>
          {/* Package Provenance Table (strictly separates literature vs data entries) */}
          <HswSection
            ariaLabel="What the package holds"
            title="What the package holds"
            bodyClassName="p-0"
            action={<StoryReplayButton story={handoffStory} label="Replay assembly" />}
          >
            <StoryNarratorBar story={handoffStory}>
              {activeProv &&
                (handoffStory.beat === 0 ? (
                  <>
                    Verifying <strong>{activeProv.label}</strong> provenance…
                  </>
                ) : (
                  <>
                    <strong>{activeProv.label}</strong>: {activeProv.summary}
                  </>
                ))}
            </StoryNarratorBar>
            <Table className="text-xs">
              <TableHeader>
                <TableRow className="border-border/70 bg-muted/25 hover:bg-muted/25">
                  <TableHead className="h-8.5 w-36 pl-4 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Record
                  </TableHead>
                  <TableHead className="h-8.5 pr-4 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Coverage
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {provenanceRows.map((row, idx) => {
                  const gState = handoffStory.itemState(idx);
                  const isWaiting = handoffStory.playing && gState === "waiting";
                  const isActive = handoffStory.playing && gState === "active";
                  const showValue = !handoffStory.playing || gState === "done" || (isActive && handoffStory.beat >= 1);
                  return (
                    <TableRow
                      key={row.key}
                      ref={handoffStory.bindItem(idx)}
                      className={cn(
                        "border-border/60 transition-all duration-300",
                        isWaiting && "opacity-35",
                        isActive && "bg-sky-500/[0.06] ring-1 ring-inset ring-sky-500/35",
                      )}
                    >
                      <TableCell className="py-2.5 pl-4 font-medium text-foreground">{row.label}</TableCell>
                      <TableCell className="whitespace-normal py-2.5 pr-4 text-muted-foreground">
                        {showValue ? (
                          row.content
                        ) : (
                          <span className="font-mono text-[11px] text-sky-700 dark:text-sky-300">
                            {isActive ? "Verifying…" : "Queued"}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </HswSection>
        </div>

        {/* 4. The whole study on one page */}
        {canvas && (
          <section aria-label="Research canvas" className="flex flex-col gap-3 pt-2">
            <div>
              <h3 className="font-semibold text-foreground text-sm">The study on one page</h3>
              <p className="mt-0.5 text-muted-foreground text-xs">
                {filledPieces} of 9 pieces are filled. The rest fills in as the study goes on.
              </p>
            </div>
            <HswResearchCanvasView
              canvas={canvas}
              topic={topic}
              runLabel={runLabel}
              date={runDate}
              live={Boolean(liveAgent?.working)}
            />
          </section>
        )}

        {/* Carried Limitations Full Detail Modal */}
        <HswDetailDialog
          open={limitationsDialogOpen}
          onOpenChange={setLimitationsDialogOpen}
          title="Limitations carried forward"
          description="What stays open when this study goes on to Design."
          footer={
            <Button type="button" size="sm" variant="outline" onClick={() => setLimitationsDialogOpen(false)}>
              Close
            </Button>
          }
        >
          <ul className="divide-y rounded-lg border text-xs">
            {limitations.map((item) => (
              <li key={item.text} className="px-3 py-2 text-foreground/90 leading-relaxed">
                {item.step && <span className="font-medium text-foreground">{item.step}: </span>}
                {item.text}
              </li>
            ))}
          </ul>
        </HswDetailDialog>
      </>
    </div>
  );
}
