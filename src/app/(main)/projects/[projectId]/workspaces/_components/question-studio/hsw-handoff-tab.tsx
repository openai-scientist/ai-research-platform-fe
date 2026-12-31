"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowRight, Check, ChevronDown, Circle, Lock, ShieldCheck } from "lucide-react";
import { motion } from "motion/react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import { invalidateHswWorkspace, useHswMutationScope } from "@/hooks/use-hsw-workflow";
import {
  hswApi,
  type QuestionCanvasResponse,
  type QuestionEvidenceResponse,
  type QuestionHandoffResponse,
  type QuestionPhaseKey,
  type QuestionPhasesResponse,
  type QuestionProgressResponse,
} from "@/lib/api/services/hsw";

import { findingWords } from "../../../_components/finding-words";
import { objectionCount } from "../data-studio/handoff-brief";
import {
  AgentSpotlightBadge,
  type LiveAgentChoreography,
  useChangedKeys,
} from "../data-studio/sheet/live-agent-choreography";
import { stripInternalIdsFromCopy, summarizeQuestionRefs } from "../data-studio/timeline-reducer";
import {
  type HswLiveFeedData,
  LiveResultTicker,
  LiveScanBeam,
  LiveWorkingCanvas,
  TourReplayPill,
  useProgressiveCount,
} from "./hsw-live-effects";
import { ReadinessRingSvg } from "./hsw-visuals";
import { reviewCopy, unitAfter } from "./plain-copy";

const CRITIQUE_GATE_COPY: Record<string, { title: string; detail: string }> = {
  critique: {
    title: "Independent critique run",
    detail: "An independent review has evaluated the question and hypotheses.",
  },
  resolved: {
    title: "All objections answered",
    detail: "Every blocking and advisory objection is fixed or logged as a limitation.",
  },
  feasible: {
    title: "Test plan feasibility",
    detail: "Hypotheses can be tested within available columns and sample budget.",
  },
  chosen: {
    title: "Primary question & set locked",
    detail: "A primary research question and active hypothesis set are selected.",
  },
  package: {
    title: "Handoff brief assembled",
    detail: "Question, hypotheses, constraints, and ethics sign-off are packaged.",
  },
  ready: {
    title: "Ready for Design",
    detail: "Pinned Data Card and downstream prerequisites satisfy Design.",
  },
};

const COLUMN_AND_METRIC_RE =
  /(\b10\.\d{4,9}\/[^\s),;]+|\b[a-z]+_[a-z0-9_]+\b|(?:>=|<=|>|<|≥|≤)?\s*[+-]?\d+(?:\.\d+)?(?:th|st|nd|rd)?(?:[- ]percentile|%|(?:\s*(?:pts|pp|rows?|Brier(?:\s+points?)?|AUC|ROC-AUC)))?|\bPoint\s+\d+\b)/gi;

function sanitizeReviewCopy(raw: string): string {
  return stripInternalIdsFromCopy(raw)
    .replace(/\b(?:run|challengecheck|decision|job|step|card|check)-[a-f0-9]{6,}\b/gi, "the prior run")
    .replace(/\bthe prior run\s+the prior run\b/gi, "the prior run")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function renderColumnHighlights(text: string): ReactNode {
  const parts = text.split(COLUMN_AND_METRIC_RE);
  if (parts.length <= 1) return text;
  return parts.map((part, idx) => {
    if (!part) return null;
    if (/^10\.\d{4,9}\//.test(part)) {
      const cleanDoi = part.replace(/[.;,)]+$/, "");
      const trailing = part.slice(cleanDoi.length);
      return (
        <span key={`${idx}-${part}`}>
          <a
            href={`https://doi.org/${cleanDoi.split("/").map(encodeURIComponent).join("/")}`}
            target="_blank"
            rel="noreferrer"
            className="rounded bg-muted/70 px-1 py-px font-mono text-[0.86em] text-teal-800 underline-offset-2 hover:underline dark:text-teal-300"
          >
            {cleanDoi}
          </a>
          {trailing}
        </span>
      );
    }
    if (/^[a-z]+_[a-z0-9_]+$/i.test(part)) {
      return (
        <code
          key={`${idx}-${part}`}
          className="rounded bg-muted/70 px-1 py-px font-mono text-[0.88em] text-foreground/90"
        >
          {part}
        </code>
      );
    }
    if (/^Point\s+\d+$/i.test(part)) {
      return (
        <span key={`${idx}-${part}`} className="font-mono text-[0.88em] font-semibold text-foreground">
          {part}
        </span>
      );
    }
    if (/\d/.test(part) && (/[.%+-]/.test(part) || /percentile|pts|pp|row|brier|auc/i.test(part))) {
      return (
        <span
          key={`${idx}-${part}`}
          className="rounded bg-muted/70 px-1 py-px font-mono text-[0.88em] font-medium text-foreground tabular-nums"
        >
          {part}
        </span>
      );
    }
    return <span key={`${idx}-${part}`}>{part}</span>;
  });
}

const LIMITATION_PHRASE_RE =
  /(\b(?:remains unresolved|not appraised or confirmed|not appraised|not confirmed|not resolved|cannot be answered(?: on the data(?: yet)?)?|cannot be disclosed|withheld[^.,;]*|retained the objection|unverified|stale|leakage)\b|\b(?:needs|requires|must)\s+[^.,;]{4,80})/gi;

/**
 * Restrained editorial highlighting for carried limitations:
 * soft rose tint on unresolved/blocker phrases, subtle underline on follow-up actions,
 * and neutral mono for columns, points, and numeric thresholds.
 */
export function renderLimitationHighlights(text: string): ReactNode {
  const segments = text.split(LIMITATION_PHRASE_RE);
  if (segments.length <= 1) return renderColumnHighlights(text);

  return segments.map((seg, idx) => {
    if (!seg) return null;
    if (/^(?:needs|requires|must)\s+/i.test(seg)) {
      return (
        <span
          key={`act-${idx}-${seg.slice(0, 12)}`}
          className="font-medium text-foreground underline decoration-muted-foreground/45 decoration-dotted underline-offset-[3px]"
        >
          {renderColumnHighlights(seg)}
        </span>
      );
    }
    if (
      /^(?:remains unresolved|not appraised|not confirmed|not resolved|cannot be answered|cannot be disclosed|withheld|retained the objection|unverified|stale|leakage)/i.test(
        seg,
      )
    ) {
      return (
        <mark
          key={`risk-${idx}-${seg.slice(0, 12)}`}
          className="rounded bg-rose-500/[0.09] px-1 py-px font-medium text-rose-900 not-italic dark:text-rose-200"
        >
          {renderColumnHighlights(seg)}
        </mark>
      );
    }
    return <span key={`txt-${idx}`}>{renderColumnHighlights(seg)}</span>;
  });
}

export interface ParsedLimitation {
  stage: string | null;
  kind: "fail" | "open" | "note";
  headline: string;
  requirement: string | null;
  source: string;
}

const KNOWN_STAGES = new Set(["context", "question", "literature", "synthesis", "hypothesis", "critique", "handoff"]);

function capitalizeFirst(value: string): string {
  const s = value.trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

/**
 * Parses verbose backend carried-limitation strings like:
 * `Synthesis: put the evidence together: <rule> (fail: <reason>)`
 * into a crisp scannable headline + stage pill + muted requirement line, with all internal IDs stripped.
 */
export function parseCarriedLimitation(rawText: string, source: string, detail?: string): ParsedLimitation {
  const cleaned = stripInternalIdsFromCopy(rawText).replace(/\.\s*\)/g, ")");
  const cleanDetail = detail ? stripInternalIdsFromCopy(detail) : null;

  let body = cleaned;
  let stage: string | null = null;
  const stagePrefix = body.match(/^([A-Za-z]+)\s*:\s*([\s\S]+)$/);
  if (stagePrefix && KNOWN_STAGES.has((stagePrefix[1] ?? "").toLowerCase())) {
    stage = capitalizeFirst(stagePrefix[1] ?? "");
    body = (stagePrefix[2] ?? "").trim();
  }

  // Extract trailing `(fail: ...)` or `(left open: ...)` reason if present.
  const openIdx = body.search(/\(\s*(fail|left\s+open)\s*:/i);
  if (openIdx >= 0) {
    const before = body.slice(0, openIdx).trim();
    let tail = body.slice(openIdx).trim();
    if (tail.startsWith("(") && tail.endsWith(")")) {
      tail = tail.slice(1, -1).trim();
    }
    const kindMatch = tail.match(/^(fail|left\s+open)\s*:\s*([\s\S]+)$/i);
    const kind: "fail" | "open" = kindMatch && /^fail/i.test(kindMatch[1] ?? "") ? "fail" : "open";
    const reason = capitalizeFirst(reviewCopy((kindMatch?.[2] ?? tail).replace(/\.$/, "")));
    // Drop redundant phase tagline like `put the evidence together: ` from requirement rule.
    const ruleParts = before.split(/:\s+/);
    const requirement =
      ruleParts.length > 1 && (ruleParts[0]?.length ?? 0) < 42
        ? capitalizeFirst(ruleParts.slice(1).join(": "))
        : capitalizeFirst(before);

    return {
      stage,
      kind,
      headline: reason || capitalizeFirst(before),
      requirement: cleanDetail ?? (requirement || null),
      source,
    };
  }

  return {
    stage,
    kind: "note",
    headline: capitalizeFirst(reviewCopy(body)),
    requirement: cleanDetail,
    source,
  };
}

function formatGateInfo(key: string, description?: string | null): { title: string; detail: string } {
  const preset = CRITIQUE_GATE_COPY[key.toLowerCase()];
  if (preset) {
    const customDesc =
      description && description.trim().toLowerCase() !== key.trim().toLowerCase() ? description.trim() : null;
    return {
      title: preset.title,
      detail: customDesc ?? preset.detail,
    };
  }
  const readableTitle =
    description && description.trim().toLowerCase() !== key.trim().toLowerCase()
      ? description.trim()
      : key.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());
  return { title: readableTitle, detail: "Required before handing off to Design." };
}

export function HswHandoffTab({
  phase,
  evidence,
  canvas,
  onNavigate,
  projectId,
  workspaceId,
  canWrite,
  phases,
  progress,
  handoff,
  choreography = null,
  liveFeed = null,
  reducedMotion = false,
}: {
  phase: "critique" | "handoff";
  evidence: QuestionEvidenceResponse | undefined;
  canvas?: QuestionCanvasResponse | undefined;
  onNavigate: (phase: QuestionPhaseKey) => void;
  projectId: string;
  workspaceId: string;
  canWrite: boolean;
  phases: QuestionPhasesResponse | undefined;
  progress: QuestionProgressResponse | undefined;
  handoff: QuestionHandoffResponse | undefined;
  choreography?: LiveAgentChoreography | null;
  liveFeed?: HswLiveFeedData | null;
  reducedMotion?: boolean;
}) {
  const queryClient = useQueryClient();
  const { runId, reportError } = useHswMutationScope(projectId, workspaceId);

  const phaseList = phases?.phases ?? [];
  const [selectedPhase, setSelectedPhase] = useState<string | null>(phaseList[0]?.key ?? "context");
  const [expanded, setExpanded] = useState(false);
  const [runningCritique, setRunningCritique] = useState(false);
  const [threadFilter, setThreadFilter] = useState<"all" | "open" | "resolved">("all");

  const questions = progress?.questions ?? [];
  const primaryQuestion = questions.find((q) => Boolean(q.chosen || q.chosen_by));
  const hypotheses = progress?.hypotheses ?? [];
  const entries = evidence?.entries ?? [];

  const allExits = useMemo(
    () =>
      phaseList.flatMap((p) =>
        (p.exit ?? []).map((e) => ({
          phaseKey: p.key,
          phase: p.name.split(":")[0] ?? p.key,
          key: e.key,
          description: e.description,
          met: e.met,
          guidance: e.guidance,
          why: e.why,
        })),
      ),
    [phaseList],
  );
  const metExits = allExits.filter((e) => e.met).length;

  const activePhaseKey = selectedPhase ?? phaseList[0]?.key ?? null;
  const filteredExits = useMemo(
    () => (activePhaseKey ? allExits.filter((e) => e.phaseKey === activePhaseKey) : allExits),
    [allExits, activePhaseKey],
  );

  const limitations = phases?.limitations ?? handoff?.limitations ?? [];
  const blockers = progress?.open_blockers ?? progress?.blockers;
  const handed = Boolean(handoff?.handed);
  const unseenRows = progress?.data?.held_out?.rows ?? null;

  const activeCritique = handoff?.critique ?? canvas?.critique ?? null;

  // Collect carried limitations cleanly: explicit limitations + critique objections resolved as "limitation"
  const carriedLimits = useMemo(() => {
    const out: Array<{ text: string; detail?: string; source: string }> = [];
    const seen = new Set<string>();
    for (const raw of limitations) {
      const isStr = typeof raw === "string";
      const rec = isStr ? null : (raw as Record<string, unknown>);
      const text = isStr ? raw.trim() : String(rec?.text ?? rec?.reason ?? rec?.summary ?? rec?.message ?? "").trim();
      if (!text || seen.has(text.toLowerCase())) continue;
      seen.add(text.toLowerCase());
      const source = isStr ? "study" : String(rec?.from ?? rec?.phase ?? rec?.kind ?? "study");
      out.push({ text: findingWords(text), source });
    }
    for (const obj of activeCritique?.objections ?? []) {
      if (obj.answer?.outcome?.toLowerCase() !== "limitation") continue;
      const text = (obj.text ?? "").trim();
      if (!text || seen.has(text.toLowerCase())) continue;
      seen.add(text.toLowerCase());
      out.push({
        text,
        detail: obj.answer?.why?.trim() || undefined,
        source: obj.check ? `critique · ${obj.check}` : "critique",
      });
    }
    return out;
  }, [limitations, activeCritique?.objections]);

  const critiqueObjections = activeCritique?.objections ?? [];
  const changedObjectionKeys = useChangedKeys(
    useMemo(
      () =>
        critiqueObjections.map((obj, idx) => ({
          key: `${obj.subject ?? "obj"}-${idx}`,
          sig: `${obj.text ?? ""}|${obj.answer?.outcome ?? ""}|${obj.answer?.why ?? ""}`,
        })),
      [critiqueObjections],
    ),
  );
  const changedCheckKeys = useChangedKeys(
    useMemo(
      () =>
        allExits.map((c) => ({
          key: `${c.phaseKey}:${c.key}`,
          sig: `${c.met}|${c.guidance ?? ""}`,
        })),
      [allExits],
    ),
  );

  const isCritiqueLive = Boolean(choreography?.working) || runningCritique;
  const critiqueTotal = critiqueObjections.length;
  const critiqueReveal = useProgressiveCount(`${workspaceId}:critique:obj`, critiqueTotal, {
    stepMs: 380,
    reducedMotion,
    live: isCritiqueLive,
  });
  const liveStage = choreography?.working ? choreography.activeStageId : null;
  const latestObjectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (phase !== "critique" || critiqueReveal.visibleCount <= 0) return;
    if (!isCritiqueLive && !critiqueReveal.revealing && changedObjectionKeys.size === 0) return;
    latestObjectionRef.current?.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "nearest",
    });
  }, [
    phase,
    critiqueReveal.visibleCount,
    critiqueReveal.revealing,
    isCritiqueLive,
    changedObjectionKeys,
    reducedMotion,
  ]);

  const handleRunCritique = async () => {
    if (!canWrite || runningCritique) return;
    setRunningCritique(true);
    try {
      await hswApi.runCritique(projectId, workspaceId, runId);
      toast.success("Independent critique completed.");
      await invalidateHswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      reportError(err, "Could not run independent critique.");
    } finally {
      setRunningCritique(false);
    }
  };

  if (phase === "critique") {
    const checks = allExits.filter((e) => e.phaseKey === "critique");
    const critiqueObj = activeCritique;
    const objections = critiqueObj?.objections ?? [];
    const resolvedCount = objections.filter((o) => Boolean(o.answer?.outcome)).length;
    const metChecks = checks.filter((c) => c.met);
    const pendingChecks = checks.filter((c) => !c.met);
    const orderedChecks = [...pendingChecks, ...metChecks];

    const critiqueStateRaw = (critiqueObj?.state ?? "").toLowerCase();
    const isStale = critiqueStateRaw.includes("stale") || critiqueStateRaw.includes("outdated");
    const ringCircumference = 2 * Math.PI * 16;
    const ringRatio = checks.length > 0 ? metChecks.length / checks.length : 0;
    const ringDash = Math.round(ringCircumference * ringRatio);

    return (
      <article className="@container flex w-full min-w-0 flex-col gap-6">
        {/* 1. Compact Verdict Strip (Ring + 1-line status + Action) */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border/70 pb-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <svg viewBox="0 0 40 40" className="size-10 shrink-0" aria-hidden>
              <circle cx="20" cy="20" r="16" fill="none" strokeWidth="3.5" className="stroke-muted" />
              <circle
                cx="20"
                cy="20"
                r="16"
                fill="none"
                strokeWidth="3.5"
                strokeDasharray={`${ringDash} ${Math.ceil(ringCircumference)}`}
                strokeLinecap="round"
                transform="rotate(-90 20 20)"
                className={
                  pendingChecks.length === 0
                    ? "stroke-teal-600 dark:stroke-teal-400"
                    : "stroke-teal-600/85 dark:stroke-teal-400/85"
                }
              />
              <text
                x="20"
                y="23.5"
                textAnchor="middle"
                className="fill-foreground font-mono text-[10.5px] font-bold tabular-nums"
              >
                {metChecks.length}/{checks.length}
              </text>
            </svg>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-heading text-[15px] font-semibold text-foreground leading-snug">
                  {pendingChecks.length === 0
                    ? "Ready for handoff · All checks passed"
                    : `Almost ready for handoff · ${pendingChecks.length} ${pendingChecks.length === 1 ? "check" : "checks"} pending`}
                </h2>
                {isStale && (
                  <span className="rounded-full bg-amber-500/14 px-2 py-0.5 font-mono text-[11px] font-medium text-amber-800 whitespace-nowrap dark:text-amber-300">
                    Critique stale
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {objections.length > 0
                  ? objectionCount(
                      objections.map((o) => ({ outcome: o.answer?.outcome, dropped: Boolean(o.rejected_why) })),
                    ).text
                  : "No objections raised yet."}
                {isStale ? " Workspace changed since last critique." : ""}
              </p>
            </div>
          </div>

          {canWrite && (
            <Button
              type="button"
              size="sm"
              variant={isStale ? "default" : "outline"}
              className="h-8 shrink-0 whitespace-nowrap"
              disabled={runningCritique}
              onClick={() => void handleRunCritique()}
            >
              {runningCritique ? <Spinner data-icon="inline-start" /> : <ShieldCheck data-icon="inline-start" />}
              {runningCritique ? "Running critique…" : isStale ? "Re-run critique" : "Run critique"}
            </Button>
          )}
        </header>

        {/* 2. Balanced 2-Column PR Review (Left: Collapsible Threads, Right: Sticky Pre-flight Gates) */}
        <div className="grid grid-cols-1 items-start gap-6 @2xl:grid-cols-[minmax(0,1.35fr)_minmax(0,0.75fr)]">
          {/* Left: PR-Style Review Threads List (Open expanded, Fixed collapsible) */}
          <section aria-label="Review threads" className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <h3 className="font-heading text-sm font-semibold text-foreground">Review threads</h3>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {resolvedCount}/{objections.length} answered
                </span>

                {objections.length > 0 && (
                  <div className="inline-flex items-center gap-1 rounded-lg bg-muted/60 p-0.5 font-mono text-[11px]">
                    {(
                      [
                        { id: "all", label: "All", count: objections.length },
                        { id: "open", label: "Open", count: objections.length - resolvedCount },
                        { id: "resolved", label: "Answered", count: resolvedCount },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setThreadFilter(tab.id)}
                        className={cn(
                          "cursor-pointer rounded-md px-2 py-0.5 transition-colors",
                          threadFilter === tab.id
                            ? "bg-background font-medium text-foreground shadow-2xs"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {tab.label} <span className="tabular-nums opacity-75">{tab.count}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <TourReplayPill
                revealing={critiqueReveal.revealing}
                total={objections.length}
                visibleCount={critiqueReveal.visibleCount}
                onReplay={critiqueReveal.replay}
                onSkip={critiqueReveal.skip}
                label="Replay critique"
              />
            </div>

            {objections.length > 0 ? (
              <div className="flex flex-col gap-3">
                {isCritiqueLive && choreography && (
                  <LiveResultTicker choreography={choreography} liveFeed={liveFeed} reducedMotion={reducedMotion} />
                )}

                {objections
                  .slice(0, Math.max(1, critiqueReveal.visibleCount))
                  .map((obj, idx) => ({ obj, idx }))
                  .filter(({ obj }) => {
                    const isResolved = Boolean(obj.answer?.outcome);
                    if (threadFilter === "open") return !isResolved;
                    if (threadFilter === "resolved") return isResolved;
                    return true;
                  })
                  .map(({ obj, idx }) => {
                    const objKey = `${obj.subject ?? "obj"}-${idx}`;
                    const outcome = obj.answer?.outcome?.toLowerCase() ?? "";
                    const resolved = Boolean(outcome);
                    const isHigh = obj.severity === "high" || obj.blocking;
                    const isFresh = changedObjectionKeys.has(objKey);
                    const isStreamingTip =
                      idx === Math.min(objections.length, Math.max(1, critiqueReveal.visibleCount)) - 1;
                    const isSpotlitObj = isFresh || ((isCritiqueLive || critiqueReveal.revealing) && isStreamingTip);

                    const cleanText = obj.text ? sanitizeReviewCopy(obj.text) : "";
                    const cleanWhy = obj.answer?.why ? sanitizeReviewCopy(obj.answer.why) : "";
                    const outcomeLabel =
                      outcome === "fixed"
                        ? "Fixed"
                        : outcome === "limitation"
                          ? "Limitation"
                          : resolved
                            ? obj.answer?.outcome
                            : "Open";

                    return (
                      <motion.div
                        ref={isStreamingTip || isFresh ? latestObjectionRef : undefined}
                        key={objKey}
                        initial={reducedMotion ? false : { opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: reducedMotion ? 0 : 0.28, ease: [0.16, 1, 0.3, 1] }}
                        className={cn(
                          "relative overflow-hidden rounded-xl border border-border/80 bg-card transition-all",
                          isSpotlitObj && "border-violet-500/50 bg-violet-500/[0.04] ring-1 ring-violet-500/35",
                        )}
                      >
                        {isSpotlitObj && (isCritiqueLive || critiqueReveal.revealing) && (
                          <LiveScanBeam actor="critic" reducedMotion={reducedMotion} />
                        )}

                        {/* Objection row */}
                        <div className="flex items-start gap-3 px-4 py-3.5">
                          <span
                            aria-hidden
                            className={cn(
                              "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full font-mono text-[11px] font-bold",
                              isHigh
                                ? "bg-rose-500/12 text-rose-700 dark:text-rose-300"
                                : "bg-amber-500/14 text-amber-700 dark:text-amber-300",
                            )}
                          >
                            {isHigh ? "!" : "•"}
                          </span>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                                {isSpotlitObj && (isCritiqueLive || critiqueReveal.revealing) && (
                                  <AgentSpotlightBadge actor="critic" code="CR" compact />
                                )}
                                <span
                                  className={cn(
                                    "font-semibold capitalize",
                                    isHigh ? "text-rose-700 dark:text-rose-300" : "text-amber-700 dark:text-amber-300",
                                  )}
                                >
                                  {obj.severity ?? "Review"}
                                  {obj.blocking ? " · Blocking" : ""}
                                </span>
                                {obj.check && (
                                  <>
                                    <span aria-hidden>·</span>
                                    <span className="capitalize">{obj.check.replaceAll("_", " ")}</span>
                                  </>
                                )}
                              </div>

                              <span
                                className={cn(
                                  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] font-medium whitespace-nowrap",
                                  outcome === "fixed"
                                    ? "bg-teal-500/12 text-teal-800 dark:text-teal-300"
                                    : outcome === "limitation"
                                      ? "bg-muted text-muted-foreground"
                                      : resolved
                                        ? "bg-teal-500/12 text-teal-800 dark:text-teal-300"
                                        : "bg-amber-500/14 text-amber-800 dark:text-amber-300",
                                )}
                              >
                                {outcome === "fixed" && <Check className="size-3" aria-hidden />}
                                {outcomeLabel}
                              </span>
                            </div>

                            {cleanText && (
                              <p className="mt-1.5 text-[13.5px] font-medium text-foreground leading-snug">
                                {renderColumnHighlights(cleanText)}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Resolution row */}
                        {cleanWhy && (
                          <div className="border-t border-border/60 bg-muted/25 py-3 pr-4 pl-12 text-[13px] text-muted-foreground leading-relaxed">
                            <span className="mr-1 font-medium text-foreground">
                              {outcome === "limitation" ? "Logged:" : "Resolved:"}
                            </span>
                            <span>{renderColumnHighlights(cleanWhy)}</span>
                          </div>
                        )}
                      </motion.div>
                    );
                  })}
              </div>
            ) : isCritiqueLive && choreography ? (
              <LiveWorkingCanvas
                title="Running independent critique"
                scene="critic_lens"
                choreography={choreography}
                liveFeed={liveFeed}
                reducedMotion={reducedMotion}
                slots={[
                  {
                    id: "audit",
                    label: "Data & leakage audit",
                    hint: "Checking holdout separation, predictors & claim ceiling",
                    stages: ["audit"],
                  },
                  {
                    id: "objections",
                    label: "Review objections",
                    hint: "Logging blocking flaws & advisory concerns",
                    stages: ["objections"],
                  },
                  {
                    id: "resolve",
                    label: "Repairs & limitations",
                    hint: "Fixing objections or carrying transparent caveats",
                    stages: ["resolve"],
                  },
                  {
                    id: "verdict",
                    label: "Pre-flight gates",
                    hint: "Evaluating exit readiness for Design",
                    stages: ["verdict"],
                    value: checks.length > 0 ? `${metChecks.length}/${checks.length} gates passed` : null,
                  },
                ]}
              />
            ) : isCritiqueLive ? (
              <div className="relative overflow-hidden rounded-xl border border-violet-500/35 bg-violet-500/[0.04] px-4 py-6 text-center text-xs">
                <LiveScanBeam actor="critic" reducedMotion={reducedMotion} />
                <p className="font-medium text-violet-900 dark:text-violet-200">Running independent critique…</p>
                <p className="mt-1 text-muted-foreground">
                  Review threads and objections will stream in here as the independent reviewer checks the hypothesis
                  set.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-border/80 bg-muted/20 px-4 py-6 text-center text-sm text-muted-foreground">
                No objections logged yet. Run an independent critique to audit the hypothesis set.
              </div>
            )}
          </section>

          {/* Right: Sticky Pre-flight Gates */}
          <aside aria-label="Pre-flight gates" className="flex min-w-0 flex-col gap-3 @2xl:sticky @2xl:top-20">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-heading text-sm font-semibold text-foreground">Pre-flight gates</h3>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {metChecks.length}/{checks.length} passed
              </span>
            </div>

            {orderedChecks.length > 0 ? (
              <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/80 bg-card">
                {orderedChecks.map((check) => {
                  const info = formatGateInfo(check.key, check.description);
                  const isFreshCheck = changedCheckKeys.has(`${check.phaseKey}:${check.key}`);
                  const isGateSpotlit = isFreshCheck || (!check.met && isCritiqueLive && liveStage === "verdict");
                  if (!check.met) {
                    return (
                      <li
                        key={check.key}
                        className={cn(
                          "relative flex items-start gap-2.5 overflow-hidden bg-amber-500/[0.06] px-3.5 py-3 transition-colors",
                          isGateSpotlit && "bg-violet-500/[0.08]",
                        )}
                      >
                        {isGateSpotlit && isCritiqueLive && (
                          <LiveScanBeam actor="critic" reducedMotion={reducedMotion} />
                        )}
                        <span
                          aria-hidden
                          className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-amber-500/20 font-mono text-[10px] font-bold text-amber-800 dark:text-amber-300"
                        >
                          !
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-[13px] font-semibold text-amber-950 dark:text-amber-200">
                              <span>{info.title}</span>
                              {isGateSpotlit && isCritiqueLive && (
                                <AgentSpotlightBadge actor="critic" code="CR" compact />
                              )}
                            </span>
                            <span className="shrink-0 font-mono text-[11px] font-medium text-amber-700 dark:text-amber-300">
                              Pending
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">
                            {check.guidance || check.why || info.detail}
                          </p>
                        </div>
                      </li>
                    );
                  }
                  return (
                    <li
                      key={check.key}
                      className={cn(
                        "relative flex items-center gap-2.5 overflow-hidden px-3.5 py-2.5 text-[13px] transition-colors",
                        isFreshCheck && "bg-emerald-500/[0.08]",
                      )}
                    >
                      <span
                        aria-hidden
                        className="grid size-4 shrink-0 place-items-center rounded-full bg-teal-500/15 text-teal-700 dark:text-teal-300"
                      >
                        <Check className="size-2.5 stroke-[3]" />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-foreground/90" title={info.detail}>
                        {info.title}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-muted-foreground">Met</span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No readiness gates recorded yet.</p>
            )}

            {blockers && blockers.length > 0 && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/[0.05] px-3.5 py-3 text-xs">
                <div className="font-mono text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                  Reported blockers ({blockers.length})
                </div>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-muted-foreground">
                  {blockers.map((item, i) => {
                    const message = [item.message, item.reason, item.summary, item.title].find(
                      (value): value is string => typeof value === "string",
                    );
                    return (
                      <li key={String(item.id ?? message ?? i)}>
                        {message ? sanitizeReviewCopy(message) : "Review this blocker with the Hypothesis agent."}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </aside>
        </div>
      </article>
    );
  }
  const verifiedEntriesCount = entries.filter((e) => e.verification === "verified" && !e.stale).length;
  const ethicsItems = handoff?.ethics?.items ?? canvas?.ethics?.items ?? [];
  const ethicsReviewedCount = ethicsItems.filter((i) => i.answered || Boolean(i.answer) || Boolean(i.choice)).length;
  const otherConsideredQuestions = (handoff?.considered ?? []).filter((item) => item.kind === "question" && !item.kept);
  const openPhases = phaseList
    .map((p) => ({ phase: p, open: p.exit.filter((e) => !e.met) }))
    .filter((item) => item.open.length > 0);
  const phaseSummaries = phases?.summaries ?? [];

  return (
    <article className="@container flex w-full min-w-0 flex-col gap-6">
      {choreography?.working && (
        <LiveResultTicker choreography={choreography} liveFeed={liveFeed} reducedMotion={reducedMotion} />
      )}
      {/* 1. Executive Brief Masthead + Clean Continuous Readiness Ring */}
      <header
        className={cn(
          "relative flex flex-col gap-5 overflow-hidden rounded-2xl border border-border/80 bg-card p-5 transition-all @xl:flex-row @xl:items-center @xl:gap-6",
          choreography?.working && "border-sky-500/50 bg-sky-500/[0.03] ring-1 ring-sky-500/30",
        )}
      >
        {choreography?.working && <LiveScanBeam actor={choreography.actor} reducedMotion={reducedMotion} />}
        <ReadinessRingSvg
          phases={phaseList}
          onSelectPhase={(key) => {
            setSelectedPhase(key);
            setExpanded(true);
            requestAnimationFrame(() => document.getElementById("brief-requirements")?.scrollIntoView());
          }}
          metExits={metExits}
          totalExits={allExits.length}
        />

        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {choreography?.working && (
                <AgentSpotlightBadge actor={choreography.actor} code={choreography.actorCode} compact />
              )}
              <span className="font-mono text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                Design brief
              </span>
              <span
                className={cn(
                  "rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium whitespace-nowrap",
                  handed ? "bg-teal-500/12 text-teal-800 dark:text-teal-300" : "bg-muted text-muted-foreground",
                )}
              >
                {handed ? "Handed to Design" : "Draft package"}
              </span>
              {handoff?.schema_version && (
                <span className="rounded-full border border-border/80 bg-muted/40 px-2 py-0.5 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                  v{handoff.schema_version}
                </span>
              )}
            </div>
            <Button variant="outline" size="sm" onClick={() => onNavigate("critique")} className="whitespace-nowrap">
              Open critique
            </Button>
          </div>

          <h2 className="font-heading text-[17px] font-semibold text-foreground leading-snug tracking-tight">
            {primaryQuestion
              ? stripInternalIdsFromCopy(primaryQuestion.text)
              : "Select a primary research question to assemble the Design handoff brief."}
          </h2>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono text-xs text-muted-foreground tabular-nums">
            <span>
              Package:{" "}
              <strong className="font-medium text-foreground">
                {questions.length}Q · {hypotheses.length}H
              </strong>
            </span>
            <span className="inline-flex items-center gap-1">
              <Lock className="size-3 text-teal-600 dark:text-teal-400" aria-hidden />
              Holdout:{" "}
              <strong className="font-medium text-foreground">
                {unseenRows != null ? `${unseenRows} rows kept aside` : "—"}
              </strong>
            </span>
            <span>
              Ceiling:{" "}
              <strong className="font-medium text-foreground capitalize">{progress?.data?.readiness ?? "—"}</strong>
            </span>
          </div>
        </div>
      </header>

      {/* 2. Clean 2-Column Handoff Brief (Left: Package contents | Right: Readiness & Summary) */}
      <div className="grid grid-cols-1 items-start gap-6 @2xl:grid-cols-[minmax(0,1.3fr)_minmax(0,0.85fr)]">
        {/* LEFT COLUMN: Package Contents */}
        <div className="flex min-w-0 flex-col gap-5">
          {/* 2A. Hypotheses included in brief (compact 2-line summary per hypothesis) */}
          <section aria-label="Hypotheses in brief" className="flex flex-col gap-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <h3 className="font-heading text-sm font-semibold text-foreground">Hypotheses in brief</h3>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">{hypotheses.length}</span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate("hypothesis")}
                className="inline-flex cursor-pointer items-center gap-1 font-mono text-xs text-muted-foreground transition-colors hover:text-foreground"
              >
                Edit in Step 5
                <ArrowRight className="size-3" aria-hidden />
              </button>
            </div>

            {hypotheses.length > 0 ? (
              <ol className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/80 bg-card">
                {hypotheses.map((h, idx) => {
                  const cleanStatement = stripInternalIdsFromCopy(
                    h.rival
                      ? h.statement.replace(/^rival\s+check\s*:\s*/i, "").replace(/^\w/, (c) => c.toUpperCase())
                      : h.statement,
                  );
                  return (
                    <li key={h.id} className="flex flex-col gap-1.5 px-4 py-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-foreground px-1.5 py-px font-mono text-[11px] font-semibold text-background">
                            H{idx + 1}
                          </span>
                          <span
                            className={cn(
                              "font-mono text-[11px] font-medium",
                              h.rival ? "text-amber-700 dark:text-amber-300" : "text-teal-700 dark:text-teal-300",
                            )}
                          >
                            {h.rival ? "Rival explanation" : "Primary claim"}
                          </span>
                        </div>
                        {h.sesoi && typeof h.sesoi.value === "number" && (
                          <span className="rounded-full bg-muted px-2 py-px font-mono text-[11px] text-muted-foreground tabular-nums">
                            Smallest effect that matters: {h.sesoi.value}
                            {h.sesoi.metric ? ` ${unitAfter(h.sesoi.value, h.sesoi.metric.split("(")[0].trim())}` : ""}
                          </span>
                        )}
                      </div>
                      <p className="text-[13.5px] font-medium text-foreground leading-snug">
                        {renderColumnHighlights(cleanStatement)}
                      </p>
                      {h.refuted_if && (
                        <p className="text-xs text-muted-foreground leading-relaxed">
                          <span className="font-medium text-foreground/75">Wrong if:</span>{" "}
                          {renderColumnHighlights(stripInternalIdsFromCopy(h.refuted_if))}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="rounded-xl border border-dashed border-border/80 bg-muted/20 px-4 py-5 text-sm text-muted-foreground">
                No hypotheses recorded yet. Add testable claims in Step 5 before handing off.
              </p>
            )}
          </section>

          {/* 2A-2. Other directions considered (Handoff schema 1.1.0: considered[] with refs & why_not) */}
          {otherConsideredQuestions.length > 0 && (
            <section aria-label="Other directions considered" className="flex flex-col gap-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="font-heading text-sm font-semibold text-foreground">Other directions considered</h3>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {otherConsideredQuestions.length}
                </span>
              </div>

              <ul className="divide-y divide-border/60 rounded-xl border border-border/80 bg-card">
                {otherConsideredQuestions.map((item) => {
                  const refLabels = summarizeQuestionRefs(item.refs);
                  const cleanWhyNot = item.why_not ? sanitizeReviewCopy(item.why_not) : "";
                  return (
                    <li key={item.id} className="flex flex-col gap-1.5 px-4 py-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-muted-foreground">Not chosen / withdrawn</span>
                        {item.family && (
                          <span className="font-mono text-[11px] text-muted-foreground capitalize">{item.family}</span>
                        )}
                      </div>
                      <p className="text-[13px] font-medium text-foreground/95 leading-snug">{item.text}</p>
                      {cleanWhyNot && (
                        <p className="text-xs text-muted-foreground leading-relaxed">
                          <span className="font-medium text-foreground/75">Why not chosen:</span> {cleanWhyNot}
                        </p>
                      )}
                      {refLabels.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5 font-mono text-[10.5px]">
                          <span className="text-muted-foreground">Grounded in:</span>
                          {refLabels.map((label) => (
                            <span
                              key={label}
                              className="rounded border border-border/75 bg-muted/45 px-1.5 py-px text-foreground/80"
                            >
                              {label}
                            </span>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* 2B. Limitations carried forward (clean editorial list with restrained inline highlights) */}
          {carriedLimits.length > 0 && (
            <section aria-label="Limitations carried to Design" className="flex flex-col gap-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="font-heading text-sm font-semibold text-foreground">Limitations carried to Design</h3>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">{carriedLimits.length}</span>
              </div>

              <ul className="divide-y divide-border/60 rounded-xl border border-border/80 bg-card">
                {carriedLimits.map((item, idx) => {
                  const parsed = parseCarriedLimitation(item.text, item.source, item.detail);
                  const isFail = parsed.kind === "fail";
                  return (
                    <li key={`${item.source}-${idx}`} className="flex flex-col gap-1.5 px-4 py-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          {parsed.stage && <span className="font-semibold text-foreground">{parsed.stage}</span>}
                          <span
                            className={cn(
                              "inline-flex items-center gap-1.5 font-mono text-[11px]",
                              isFail
                                ? "text-rose-700/90 dark:text-rose-300/90"
                                : "text-amber-700/90 dark:text-amber-300/90",
                            )}
                          >
                            <span
                              aria-hidden
                              className={cn("size-1.5 rounded-full", isFail ? "bg-rose-500/80" : "bg-amber-500/80")}
                            />
                            {isFail ? "Unmet gate" : parsed.kind === "open" ? "Left open" : "Caveat"}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] text-muted-foreground capitalize whitespace-nowrap">
                          {parsed.source}
                        </span>
                      </div>

                      <p className="text-[13px] text-foreground/95 leading-relaxed">
                        {renderLimitationHighlights(parsed.headline)}
                      </p>

                      {parsed.requirement && (
                        <p className="pt-0.5 text-[11.5px] text-muted-foreground leading-relaxed">
                          <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground/80">
                            Gate rule ·{" "}
                          </span>
                          {parsed.requirement}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>

        {/* RIGHT COLUMN: Readiness + Unified Provenance Card */}
        <div className="flex min-w-0 flex-col gap-5">
          {/* 2C. Remaining before handoff */}
          {openPhases.length > 0 && (
            <section aria-label="Remaining before handoff" className="flex flex-col gap-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="font-heading text-sm font-semibold text-foreground">Remaining before handoff</h3>
                <span className="font-mono text-xs text-amber-700 tabular-nums dark:text-amber-300">
                  {allExits.length - metExits} open
                </span>
              </div>

              <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-amber-500/35 bg-card dark:border-amber-400/30">
                {openPhases.map(({ phase: p, open }) => {
                  const first = open[0];
                  if (!first) return null;
                  const shortName = p.name.split(":")[0] ?? p.key;
                  const isSelf = p.key === "handoff";
                  return (
                    <li key={p.key} className="flex flex-col gap-1.5 bg-amber-500/[0.045] px-4 py-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold text-foreground">
                          {shortName} · {open.length} open
                        </span>
                        {!isSelf && (
                          <Button
                            size="xs"
                            variant="outline"
                            className="h-6 bg-background text-[11px]"
                            onClick={() => onNavigate(p.key)}
                          >
                            Open {shortName}
                          </Button>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {first.guidance || first.description || first.why}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* 2D. Unified Package Provenance & Audit Trail Card */}
          <section aria-label="Package provenance" className="flex flex-col gap-2.5">
            <h3 className="font-heading text-sm font-semibold text-foreground">Package provenance</h3>
            <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/80 bg-card text-[13px]">
              <dl className="divide-y divide-border/60">
                <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <dt className="text-muted-foreground">Verified evidence</dt>
                  <dd className="flex items-center gap-2 font-mono text-xs tabular-nums">
                    <span className="font-medium text-foreground">
                      {verifiedEntriesCount}/{entries.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigate("synthesis")}
                      className="cursor-pointer text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                    >
                      View
                    </button>
                  </dd>
                </div>
                {ethicsItems.length > 0 && (
                  <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <dt className="text-muted-foreground">Ethics sign-off</dt>
                    <dd className="flex items-center gap-2 font-mono text-xs tabular-nums">
                      <span className="font-medium text-teal-700 dark:text-teal-300">
                        {ethicsReviewedCount}/{ethicsItems.length} reviewed
                      </span>
                      <button
                        type="button"
                        onClick={() => onNavigate("context")}
                        className="cursor-pointer text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                      >
                        View
                      </button>
                    </dd>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <dt className="text-muted-foreground">Critique objections</dt>
                  <dd className="flex items-center gap-2 font-mono text-xs tabular-nums">
                    <span className="font-medium text-foreground">
                      {(handoff?.critique?.objections ?? []).filter((o) => Boolean(o.answer?.outcome)).length}/
                      {(handoff?.critique?.objections ?? []).length} answered
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigate("critique")}
                      className="cursor-pointer text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                    >
                      View
                    </button>
                  </dd>
                </div>
                <div
                  className={cn(
                    "flex items-center justify-between gap-3 px-4 py-2.5 transition-colors",
                    liveStage === "exits" && "bg-sky-500/[0.06]",
                  )}
                >
                  <dt className="flex items-center gap-1.5 text-muted-foreground">
                    <span>Exit requirements</span>
                    {liveStage === "exits" && choreography?.working && (
                      <AgentSpotlightBadge actor={choreography.actor} code={choreography.actorCode} compact />
                    )}
                  </dt>
                  <dd className="flex items-center gap-2 font-mono text-xs tabular-nums">
                    <span className="font-medium text-foreground">
                      {metExits}/{allExits.length} met
                    </span>
                    {phaseList.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setExpanded(true);
                          requestAnimationFrame(() => document.getElementById("brief-requirements")?.scrollIntoView());
                        }}
                        className="cursor-pointer text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                      >
                        Inspect
                      </button>
                    )}
                  </dd>
                </div>
              </dl>

              {phaseSummaries.length > 0 && (
                <Collapsible className="group px-4 py-2.5 text-xs">
                  <CollapsibleTrigger className="flex w-full cursor-pointer text-left outline-none items-center justify-between font-medium text-muted-foreground transition-colors hover:text-foreground">
                    <span>Stage audit trail ({phaseSummaries.length})</span>
                    <ChevronDown
                      className="size-3.5 transition-transform group-data-[state=open]:rotate-180"
                      aria-hidden
                    />
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <ol className="relative mt-3 ml-2 flex flex-col gap-3 border-l border-border/80 pl-4 pt-0.5">
                      {phaseSummaries.map((s, idx) => {
                        const summaryText = s.summary ?? s.text ?? "";
                        const phaseKey = s.phase as QuestionPhaseKey;
                        const stepNum = String(idx + 1).padStart(2, "0");
                        return (
                          <li key={`sum-${s.phase}-${idx}`} className="relative flex flex-col gap-0.5">
                            <span
                              aria-hidden
                              className="absolute -left-[21px] top-1 grid size-2.5 place-items-center rounded-full bg-teal-600 ring-2 ring-card dark:bg-teal-400"
                            />
                            <div className="flex items-center justify-between gap-2">
                              <span className="flex items-center gap-1.5">
                                <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                                  {stepNum}
                                </span>
                                <span className="font-medium text-xs text-foreground capitalize">{s.phase}</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => onNavigate(phaseKey)}
                                className="cursor-pointer font-mono text-[10.5px] text-muted-foreground transition-colors hover:text-foreground"
                              >
                                Open
                              </button>
                            </div>
                            <p className="text-[11.5px] text-muted-foreground leading-relaxed">{summaryText}</p>
                          </li>
                        );
                      })}
                    </ol>
                  </CollapsibleContent>
                </Collapsible>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* 3. Expandable Full Requirements Inspector (opens on ring / Inspect click) */}
      {phaseList.length > 0 && expanded && (
        <section
          id="brief-requirements"
          aria-label="All exit requirements"
          className="flex flex-col gap-3.5 rounded-xl border border-border/80 bg-card px-4 py-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-2">
              <h3 className="font-heading text-sm font-semibold text-foreground">All requirements</h3>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {metExits}/{allExits.length} met
              </span>
            </div>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="cursor-pointer font-mono text-xs text-muted-foreground hover:text-foreground"
            >
              Hide
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {phaseList.map((p) => {
              const shortName = p.name.split(":")[0] ?? p.key;
              const phaseMet = p.exit.filter((e) => e.met).length;
              const isSelected = activePhaseKey === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setSelectedPhase(p.key)}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs transition-colors",
                    isSelected
                      ? "bg-foreground font-medium text-background"
                      : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <span>
                    0{p.phase + 1} {shortName}
                  </span>
                  <span
                    className={cn("font-mono text-[10.5px] tabular-nums", isSelected ? "opacity-80" : "opacity-70")}
                  >
                    {phaseMet}/{p.exit.length}
                  </span>
                </button>
              );
            })}
          </div>

          <ol className="divide-y divide-border/60 border-t border-border/60">
            {filteredExits.map((c, idx) => {
              const gateInfo = formatGateInfo(c.key, c.description);
              return (
                <motion.li
                  key={`${c.phaseKey}:${c.key}:${idx}`}
                  initial={{ opacity: 0, x: -4 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.18, delay: idx * 0.02, ease: [0.16, 1, 0.3, 1] }}
                  className="flex items-start justify-between gap-4 py-2.5 text-xs"
                >
                  <div className="flex min-w-0 items-start gap-2.5">
                    {c.met ? (
                      <Check className="mt-0.5 size-3.5 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden />
                    ) : (
                      <Circle className="mt-1 size-3 shrink-0 text-amber-500/80" aria-hidden />
                    )}
                    <div className="min-w-0">
                      <span className="font-medium text-foreground">{c.description || gateInfo.title}</span>
                      {!c.met && (c.guidance || c.why) && (
                        <p className="mt-0.5 text-muted-foreground">{c.guidance || c.why}</p>
                      )}
                    </div>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 font-mono text-[11px]",
                      c.met ? "text-teal-700 dark:text-teal-300" : "text-amber-700 dark:text-amber-300",
                    )}
                  >
                    {c.met ? "Met" : "Open"}
                  </span>
                </motion.li>
              );
            })}
          </ol>
        </section>
      )}
    </article>
  );
}
