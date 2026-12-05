"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { Check, PenLine, RotateCcw, ShieldCheck, SkipForward, Swords } from "lucide-react";
import { motion } from "motion/react";

import { Button } from "@/components/ui/button";
import type { AgentRole } from "@/lib/run-stream/contract";
import {
  type DatasetActivity,
  type DatasetState,
  number,
  record,
  records,
  string,
  strings,
  words,
} from "@/lib/run-stream/dataset-model";

import { AgentAvatar, PulseDot } from "../run-bits";
import { AGENTS } from "../run-meta";
import { Strike, TypeText } from "../scenes/scene-ui";
import { useSceneAutoPlay } from "../use-scene-auto-play";
import { RolesDiagram } from "./roles-diagram";
import type { DatasetArtifacts } from "./use-artifacts";

const formatNum = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });
const completedDebateReveals = new Set<string>();

const ROLE_ONLY_ACTIONS = new Set([
  "map_question",
  "question_map",
  "define_outcome",
  "confirm_timing",
  "scan_relations",
  "research_leads",
  "draft_map",
  "question_variants",
  "role_map",
  "pair_fitness",
]);

function displayValue(value: unknown) {
  const n = number(value);
  return n === undefined ? (string(value) ?? "—") : formatNum.format(n);
}

function formatRepairAction(title: string) {
  const normalized = title.trim().toLowerCase().replaceAll("_", " ");
  if (normalized === "record no rule" || normalized.includes("no rule")) {
    return {
      heading: "Verified no extra cleaning rule needed",
      badge: "Waived",
      explanation: "Steward reviewed the open quality rule and confirmed no row or value modification is required.",
    };
  }
  if (normalized.includes("recipe") || normalized.includes("clean")) {
    return {
      heading: "Applied cleaning rule",
      badge: "Fixed",
      explanation: "Steward recorded a deterministic cleaning rule for downstream stages.",
    };
  }
  if (normalized.includes("dictionary") || normalized.includes("describe")) {
    return {
      heading: "Updated column dictionary",
      badge: "Updated",
      explanation: "Steward refined column meanings and metadata from observed data.",
    };
  }
  if (normalized.includes("provenance") || normalized.includes("source")) {
    return {
      heading: "Updated dataset provenance",
      badge: "Updated",
      explanation: "Steward recorded source metadata and documentation details.",
    };
  }
  if (normalized.includes("check")) {
    return {
      heading: words(title),
      badge: "Checked",
      explanation: "Steward proposed and evaluated a data quality rule on the exploration table.",
    };
  }
  return {
    heading: words(title),
    badge: "Updated",
    explanation: "Steward updated dataset artifacts while resolving quality checks.",
  };
}

function cleanActionSnippet(value?: string) {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed || /^a step the assistant took was recorded\.?$/i.test(trimmed)) return undefined;
  if (/^\s*(?:\{|\[)/.test(trimmed)) return undefined;
  return trimmed;
}

type DebateThread = {
  id: string;
  tag: string;
  column?: string;
  findingLabel?: string;
  findingText: string;
  actionHeading: string;
  actionKind: "rule" | "waiver" | "update" | "investigating";
  statusLabel: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
  artifacts: string[];
  verifyLine: string;
  pending?: boolean;
};

function findMentionedColumn(text: string, knownColumns: string[]): string | undefined {
  const lower = text.toLowerCase();
  return knownColumns.find((col) => lower.includes(col.toLowerCase()));
}

export function InvestigationAndRolesScene({
  state,
  artifacts,
  events,
  active,
  paused = false,
  reducedMotion,
  follow,
  stageId,
}: {
  state: DatasetState;
  artifacts: DatasetArtifacts;
  events: DatasetActivity[];
  active: boolean;
  paused?: boolean;
  reducedMotion: boolean;
  follow: boolean;
  stageId?: string;
}) {
  const workspaceRef = useRef<HTMLDivElement>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const userPausedDebateScrollRef = useRef(false);
  const [sharedReplaySignal, setSharedReplaySignal] = useState(0);
  const [manualHighlightCol, setManualHighlightCol] = useState<string | null>(null);

  // On entering this step, smoothly scroll the 2-column workspace into full view so neither column is clipped.
  useEffect(() => {
    void stageId;
    const el = workspaceRef.current;
    if (!el) return;
    const scroller = el.closest<HTMLElement>('[aria-label="Dataset scene"]');
    if (!scroller) return;
    const timer = window.setTimeout(() => {
      const scrollerRect = scroller.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const targetTop = scroller.scrollTop + (elRect.top - scrollerRect.top) - 16;
      if (targetTop > 8) {
        scroller.scrollTo({ top: targetTop, behavior: reducedMotion ? "auto" : "smooth" });
      }
    }, 160);
    return () => window.clearTimeout(timer);
  }, [reducedMotion, stageId]);

  const knownColumns = useMemo(() => {
    const names = new Set<string>();
    for (const row of records(artifacts.snapshot.question_map)) {
      const col = string(row.column);
      if (col) names.add(col);
    }
    for (const row of records(artifacts.card.variables)) {
      const col = string(row.name);
      if (col) names.add(col);
    }
    return [...names];
  }, [artifacts.card.variables, artifacts.snapshot.question_map]);

  const { threads, openChecks, totalAudited, passedAudited, ruleCount, waiverCount, updateCount } = useMemo(() => {
    const workEvents = state.activity.filter(
      (event) =>
        (event.screen === "roles" || event.step === "work") &&
        !ROLE_ONLY_ACTIONS.has((event.action ?? "").toLowerCase()),
    );
    const recipe = records(record(artifacts.snapshot.cleaning_recipe).steps);
    const recordedFindings = records(artifacts.snapshot.findings);
    const screeningChecks = records(record(artifacts.snapshot.ida_summary).checks);
    const allChecks = screeningChecks.length ? screeningChecks : records(artifacts.snapshot.data_checks);
    const changeEvents = workEvents.filter((event) => event.outputs?.length);
    const latestWorkEvent = [...workEvents]
      .reverse()
      .find(
        (event) =>
          event.type === "dataset.action" ||
          (event.type === "dataset.agent.tool" && Boolean(cleanActionSnippet(event.title))),
      );
    const recipeColumns = new Set(recipe.map((step) => string(step.column)?.toLowerCase()).filter(Boolean));
    const unmatchedEvents = changeEvents.filter(
      (event) => !(event.outputs ?? []).some((output) => recipeColumns.has(output.toLowerCase())),
    );
    const allStageItems = Object.values(state.items);
    const open = allStageItems.filter(
      (item) => item.screen === "roles" && item.state !== "green" && item.state !== "not_applicable",
    );
    const flagged = allChecks.filter((check) => string(check.result)?.toLowerCase() === "found");
    const total = allChecks.length || allStageItems.length;
    const flaggedCount = allChecks.length
      ? flagged.length
      : allStageItems.filter((item) => item.state === "red" || item.state === "needs_you").length;
    const passed = allChecks.length
      ? Math.max(0, allChecks.length - flaggedCount)
      : allStageItems.filter((item) => item.state === "green").length;

    const list: DebateThread[] = [];

    open.forEach((item, index) => {
      const liveAction = cleanActionSnippet(latestWorkEvent?.body ?? latestWorkEvent?.title);
      const findingText =
        item.reason ?? `${words(item.key)} is still open and needs Steward resolution before finalizing roles.`;
      list.push({
        id: `open-${item.key}`,
        tag: `O${index + 1}`,
        column: findMentionedColumn(findingText, knownColumns),
        findingLabel: "Open check",
        findingText,
        actionHeading: active && liveAction ? `Working on ${liveAction}` : `Investigating ${words(item.key)}`,
        actionKind: "investigating",
        statusLabel: active ? "In progress" : "Open",
        reason: active
          ? "Steward is auditing this check and deciding whether a cleaning rule or documented waiver is needed."
          : "Waiting for Steward resolution.",
        artifacts: [item.key],
        verifyLine: "Methodologist will confirm once Steward records the resolution.",
        pending: true,
      });
    });

    recipe.forEach((step, index) => {
      const column = string(step.column);
      const linkedFinding = recordedFindings.find((candidate) =>
        column ? strings(candidate.columns).some((name) => name.toLowerCase() === column.toLowerCase()) : false,
      );
      const finding =
        string(step.finding_id) ??
        string(step.check_id) ??
        string(step.issue_id) ??
        string(linkedFinding?.check_id) ??
        string(linkedFinding?.category);
      const recordedState = string(step.status ?? step.state ?? step.outcome)?.toLowerCase();
      const statusLabel =
        step.applied === true || ["applied", "complete", "completed"].includes(recordedState ?? "")
          ? "Applied"
          : step.proposed === true || ["proposed", "planned"].includes(recordedState ?? "")
            ? "Proposed"
            : step.open === true || ["open", "pending"].includes(recordedState ?? "")
              ? "Open"
              : "Applied";
      list.push({
        id: string(step.id) ?? `recipe-${index}`,
        tag: `R${index + 1}`,
        column,
        findingLabel: finding ? words(finding) : undefined,
        findingText:
          string(linkedFinding?.summary ?? linkedFinding?.reason) ??
          (column
            ? `Screening flagged ${column}${finding ? ` (${words(finding)})` : ""} for review before finalizing roles.`
            : "Screening flagged a data quality condition for resolution."),
        actionHeading: words(string(step.kind ?? step.action ?? step.id) ?? "Applied cleaning rule"),
        actionKind: "rule",
        statusLabel,
        before: step.before ?? step.old_value,
        after: step.after ?? step.new_value,
        reason: string(step.reason) ?? string(step.summary ?? step.change),
        artifacts: column ? [column] : [],
        verifyLine:
          statusLabel === "Applied"
            ? "Cleaning transformation verified; original source remains immutable."
            : "Rule recorded and tracked for verification.",
      });
    });

    unmatchedEvents.forEach((event) => {
      const info = formatRepairAction(event.title);
      const isWaiver = info.badge === "Waived";
      const idx = list.filter((t) => !t.pending).length + 1;
      const outputs = event.outputs ?? [];
      const mentionedCol =
        outputs.find((out) => knownColumns.some((col) => col.toLowerCase() === out.toLowerCase())) ??
        findMentionedColumn(`${event.title} ${event.body ?? ""}`, knownColumns);
      list.push({
        id: `event-${event.seq}`,
        tag: `R${idx}`,
        column: mentionedCol,
        findingLabel: isWaiver ? "Open quality rule" : "Metadata sync",
        findingText: isWaiver
          ? "Screening check required deciding whether to add a cleaning transformation or leave values untouched."
          : "Column meanings and dataset metadata needed alignment with the screened exploration profile.",
        actionHeading: info.heading,
        actionKind: isWaiver ? "waiver" : "update",
        statusLabel: info.badge,
        reason: event.body ?? info.explanation,
        artifacts: outputs,
        verifyLine: isWaiver
          ? "Waiver accepted; raw dataset values stay untouched and ready for role mapping."
          : "Dependent artifacts re-checked after metadata update.",
      });
    });

    const resolvedCols = new Set(list.map((t) => t.column?.toLowerCase()).filter(Boolean));
    flagged.forEach((check, index) => {
      const column = string(check.column ?? check.variable) ?? strings(check.columns)[0];
      if (column && resolvedCols.has(column.toLowerCase())) return;
      const label = words(string(check.id ?? check.name ?? check.kind ?? check.check) ?? `Finding ${index + 1}`);
      const reason =
        string(check.detail ?? check.summary ?? check.reason ?? check.message) ??
        `${label} was flagged during exploration screening.`;
      const stillWorking = active && open.length > 0;
      list.push({
        id: `flagged-${string(check.id ?? check.name) ?? index}`,
        tag: `F${index + 1}`,
        column,
        findingLabel: label,
        findingText: reason,
        actionHeading: stillWorking
          ? "Reviewing screening finding during repair pass"
          : "Audited finding; raw dataset values preserved",
        actionKind: stillWorking ? "investigating" : "waiver",
        statusLabel: stillWorking ? "Reviewing" : "Audited",
        reason: stillWorking
          ? "Steward is verifying whether this finding requires a cleaning rule or a documented caveat."
          : "Documented in the Data Card without altering original source values.",
        artifacts: column ? [column] : [],
        verifyLine: stillWorking
          ? "Waiting for repair pass to finalize."
          : "Methodologist confirmed finding is accounted for in role mapping.",
        pending: stillWorking,
      });
    });

    const resolved = list.filter((t) => !t.pending);
    return {
      threads: list,
      openChecks: open,
      totalAudited: total,
      passedAudited: passed,
      ruleCount: resolved.filter((t) => t.actionKind === "rule").length,
      waiverCount: resolved.filter((t) => t.actionKind === "waiver").length,
      updateCount: resolved.filter((t) => t.actionKind === "update").length,
    };
  }, [active, artifacts, knownColumns, state.activity, state.items]);

  const totalRevealSteps = threads.length * 3;
  const debateKey = stageId ?? state.stageId ?? "roles";
  const autoPlay = useSceneAutoPlay(
    `dataset-debate:${debateKey}`,
    active,
    totalRevealSteps > 0,
    reducedMotion,
    completedDebateReveals.has(debateKey),
  );
  const initialDone = !autoPlay || completedDebateReveals.has(debateKey);
  const canPlay = (autoPlay && !completedDebateReveals.has(debateKey)) || sharedReplaySignal > 0;
  const automaticReveal = useRef({ key: debateKey, steps: totalRevealSteps });
  if (automaticReveal.current.key !== debateKey || automaticReveal.current.steps === 0) {
    automaticReveal.current = { key: debateKey, steps: totalRevealSteps };
  }
  const playbackSteps =
    sharedReplaySignal > 0 ? totalRevealSteps : Math.min(totalRevealSteps, automaticReveal.current.steps);

  const [revealStep, setRevealStep] = useState<number>(() => (initialDone ? totalRevealSteps : 1));
  const [readingHold, setReadingHold] = useState(false);

  useEffect(() => {
    if (totalRevealSteps === 0) {
      return;
    }
    if (reducedMotion || !canPlay) {
      if (reducedMotion && totalRevealSteps > 0) completedDebateReveals.add(debateKey);
      setRevealStep(totalRevealSteps);
      return;
    }
    setRevealStep((cur) => (cur <= 0 ? 1 : Math.min(cur, totalRevealSteps)));
  }, [canPlay, debateKey, reducedMotion, totalRevealSteps]);

  const isRevealing = playbackSteps > 0 && revealStep > 0 && revealStep < playbackSteps && !reducedMotion && canPlay;

  useEffect(() => {
    if (reducedMotion || playbackSteps === 0 || !canPlay) return;
    if (paused && sharedReplaySignal === 0) return;
    if (revealStep >= playbackSteps) {
      if (!completedDebateReveals.has(debateKey)) {
        setReadingHold(true);
        const holdTimer = window.setTimeout(
          () => {
            completedDebateReveals.add(debateKey);
            setReadingHold(false);
          },
          sharedReplaySignal > 0 ? 300 : 1800,
        );
        return () => window.clearTimeout(holdTimer);
      }
      return;
    }
    const turnInThread = (revealStep - 1) % 3;
    const delayMs = turnInThread === 0 ? 820 : turnInThread === 1 ? 940 : 760;
    const timer = window.setTimeout(() => {
      setRevealStep((prev) => Math.min(playbackSteps, prev + 1));
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [canPlay, debateKey, paused, playbackSteps, reducedMotion, revealStep, sharedReplaySignal]);

  // Smoothly auto-scroll the debate pane to follow every newly revealed turn (even on Replay)
  useEffect(() => {
    void revealStep;
    if (!isRevealing || userPausedDebateScrollRef.current) return;
    const feed = feedRef.current;
    if (!feed) return;
    const scrollToEnd = () => {
      if (userPausedDebateScrollRef.current) return;
      feed.scrollTo({ top: feed.scrollHeight, behavior: reducedMotion ? "auto" : "smooth" });
    };
    const raf = window.requestAnimationFrame(scrollToEnd);
    const followUp = window.setTimeout(scrollToEnd, 140);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(followUp);
    };
  }, [isRevealing, reducedMotion, revealStep]);

  const effectiveRevealStep = reducedMotion || !canPlay ? totalRevealSteps : Math.min(revealStep, totalRevealSteps);
  const visibleThreads = threads.slice(0, Math.ceil(effectiveRevealStep / 3));
  const activeThreadIdx = Math.max(0, Math.ceil(effectiveRevealStep / 3) - 1);
  const activeTurnInThread = effectiveRevealStep > 0 ? (effectiveRevealStep - 1) % 3 : -1;
  const speakingRole: AgentRole | null = isRevealing
    ? activeTurnInThread === 0
      ? "skeptic"
      : activeTurnInThread === 1
        ? "steward"
        : "methodologist"
    : null;

  const autoHighlightCol = isRevealing ? (threads[activeThreadIdx]?.column ?? null) : null;
  const highlightedColumn = manualHighlightCol ?? autoHighlightCol;

  const handleReplayBoth = () => {
    if (debateKey) completedDebateReveals.delete(debateKey);
    userPausedDebateScrollRef.current = false;
    setManualHighlightCol(null);
    setRevealStep(totalRevealSteps > 0 ? 1 : 0);
    setSharedReplaySignal((n) => n + 1);
    feedRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  const tallyTotal = Math.max(1, passedAudited + ruleCount + waiverCount + updateCount + openChecks.length);
  const tally = [
    { label: "clear", count: passedAudited, bar: "bg-emerald-500" },
    { label: "rules", count: ruleCount, bar: "bg-sky-500" },
    { label: "waivers", count: waiverCount, bar: "bg-teal-500" },
    { label: "updates", count: updateCount, bar: "bg-blue-500" },
    { label: "open", count: openChecks.length, bar: "bg-amber-500" },
  ];

  const participants: { role: AgentRole; label: string }[] = [
    { role: "skeptic", label: "Skeptic" },
    { role: "steward", label: "Steward" },
    { role: "methodologist", label: "Methodologist" },
  ];

  return (
    <div
      ref={workspaceRef}
      className="-mx-3 grid min-w-0 items-stretch overflow-hidden border-border/70 border-y bg-background md:-mx-6 xl:h-[min(78vh,740px)] xl:grid-cols-[minmax(0,0.84fr)_minmax(0,1.16fr)] xl:divide-x xl:divide-border/70"
    >
      {/* LEFT PANE: Live Agent Debate */}
      <section
        data-intake-animating={isRevealing || readingHold ? "true" : undefined}
        className="flex min-h-0 min-w-0 flex-col bg-card/50 text-card-foreground max-xl:h-[min(62vh,520px)] max-xl:border-b xl:h-full"
      >
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h3 className="font-semibold text-sm">Agent debate</h3>
            <span className="font-mono text-muted-foreground text-xs tabular-nums">
              {totalAudited} checks · {threads.filter((t) => !t.pending).length} resolved
              {openChecks.length > 0 ? ` · ${openChecks.length} open` : ""}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {isRevealing ? (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="h-7 px-2 text-xs"
                onClick={() => {
                  if (debateKey) completedDebateReveals.add(debateKey);
                  setRevealStep(totalRevealSteps);
                }}
              >
                <SkipForward data-icon="inline-start" className="size-3" />
                Show all
              </Button>
            ) : (
              !reducedMotion && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  className="h-7 px-2 text-muted-foreground text-xs"
                  onClick={handleReplayBoth}
                >
                  <RotateCcw data-icon="inline-start" className="size-3" />
                  Replay both
                </Button>
              )
            )}
          </div>
        </header>

        {/* Participant bar + 2px resolution tally hairline */}
        <div className="relative flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-4 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            {participants.map(({ role, label }) => {
              const speaking = speakingRole === role;
              return (
                <span
                  key={role}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-1.5 py-0.5 transition-colors",
                    speaking ? "bg-background shadow-xs ring-1 ring-border/70" : "opacity-80",
                  )}
                >
                  <AgentAvatar agent={role} size="sm" />
                  <span className={cn("font-medium text-[11.5px]", AGENTS[role].text)}>{label}</span>
                  {speaking && <PulseDot className={AGENTS[role].solid} />}
                </span>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] text-muted-foreground tabular-nums">
            {tally
              .filter((part) => part.count > 0)
              .map((part) => (
                <span key={part.label} className="inline-flex items-center gap-1">
                  <span aria-hidden className={cn("size-1.5 rounded-full", part.bar)} />
                  {part.count} {part.label}
                </span>
              ))}
          </div>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex h-[2px] bg-muted/60" aria-hidden>
            {tally
              .filter((part) => part.count > 0)
              .map((part) => (
                <span key={part.label} className={part.bar} style={{ width: `${(part.count / tallyTotal) * 100}%` }} />
              ))}
          </div>
        </div>

        {/* Scrollable threaded debate turns */}
        <div
          ref={feedRef}
          onScroll={(event) => {
            const el = event.currentTarget;
            const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
            userPausedDebateScrollRef.current = !nearBottom;
          }}
          className="min-h-0 flex-1 divide-y divide-border/60 overflow-y-auto px-4 pt-2 pb-10"
        >
          {visibleThreads.length > 0 ? (
            visibleThreads.map((thread, index) => {
              const baseStep = index * 3;
              const showSteward = effectiveRevealStep >= baseStep + 2;
              const showMethodologist = effectiveRevealStep >= baseStep + 3;
              const freshSkeptic = isRevealing && effectiveRevealStep === baseStep + 1;
              const freshSteward = isRevealing && effectiveRevealStep === baseStep + 2;
              const freshMethodologist = isRevealing && effectiveRevealStep === baseStep + 3;
              const isSelectedCol =
                Boolean(thread.column) &&
                Boolean(highlightedColumn) &&
                thread.column?.toLowerCase() === highlightedColumn?.toLowerCase();

              return (
                <motion.article
                  key={thread.id}
                  initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.25 }}
                  onClick={() => {
                    if (thread.column) {
                      setManualHighlightCol((cur) => (cur === thread.column ? null : (thread.column ?? null)));
                    }
                  }}
                  className={cn(
                    "space-y-2.5 py-3 text-xs transition-colors",
                    thread.column && "cursor-pointer",
                    isSelectedCol && "-mx-2 rounded-lg bg-sky-500/[0.05] px-2",
                  )}
                >
                  {/* Turn 1: Skeptic */}
                  <div className="flex items-start gap-2.5">
                    <AgentAvatar agent="skeptic" size="sm" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[10.5px] text-muted-foreground">{thread.tag}</span>
                        <span className={cn("font-semibold", AGENTS.skeptic.text)}>Skeptic</span>
                        {thread.findingLabel && (
                          <span className="inline-flex items-center gap-1 rounded bg-rose-500/10 px-1.5 py-px font-medium text-[10px] text-rose-700 dark:text-rose-300">
                            <Swords className="size-2.5" aria-hidden />
                            {thread.findingLabel}
                          </span>
                        )}
                        {thread.column && (
                          <span className="rounded bg-muted px-1.5 py-px font-mono text-[10px] text-foreground">
                            {thread.column}
                          </span>
                        )}
                      </div>
                      <p className="text-foreground/90 leading-relaxed">
                        <TypeText text={thread.findingText} live={freshSkeptic && !reducedMotion} speed={180} />
                      </p>
                    </div>
                  </div>

                  {/* Turn 2: Steward */}
                  {showSteward && (
                    <motion.div
                      initial={reducedMotion ? false : { opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.24 }}
                      className="ml-4 flex items-start gap-2.5 border-border/70 border-l pl-3"
                    >
                      <AgentAvatar agent="steward" size="sm" />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={cn("font-semibold", AGENTS.steward.text)}>Steward</span>
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded px-1.5 py-px font-medium text-[10px]",
                              thread.actionKind === "investigating"
                                ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                                : "bg-teal-500/12 text-teal-700 dark:text-teal-300",
                            )}
                          >
                            <PenLine className="size-2.5" aria-hidden />
                            {thread.statusLabel}
                          </span>
                        </div>
                        <p className="font-medium text-foreground">{thread.actionHeading}</p>
                        {thread.before !== undefined && thread.after !== undefined && (
                          <p className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                            <Strike live={freshSteward && !reducedMotion}>{displayValue(thread.before)}</Strike>
                            <span className="text-muted-foreground">→</span>
                            <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                              {displayValue(thread.after)}
                            </span>
                          </p>
                        )}
                        {thread.reason && (
                          <p className="text-muted-foreground leading-relaxed">
                            <TypeText text={thread.reason} live={freshSteward && !reducedMotion} speed={190} />
                          </p>
                        )}
                        {thread.artifacts.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {thread.artifacts.slice(0, 5).map((artifact) => (
                              <span
                                key={artifact}
                                className="rounded bg-muted px-1.5 py-px font-mono text-[10px] text-muted-foreground"
                              >
                                {words(artifact)}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </motion.div>
                  )}

                  {/* Turn 3: Methodologist */}
                  {showMethodologist && (
                    <motion.div
                      initial={reducedMotion ? false : { opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.24 }}
                      className="ml-4 flex items-start gap-2.5 border-border/70 border-l pl-3"
                    >
                      <AgentAvatar agent="methodologist" size="sm" />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={cn("font-semibold", AGENTS.methodologist.text)}>Methodologist</span>
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-500/12 px-1.5 py-px font-medium text-[10px] text-emerald-700 dark:text-emerald-300">
                            {thread.pending ? (
                              <ShieldCheck className="size-2.5" aria-hidden />
                            ) : (
                              <Check className="size-2.5" strokeWidth={3} aria-hidden />
                            )}
                            {thread.pending ? "Pending check" : "Confirmed"}
                          </span>
                        </div>
                        <p className="text-muted-foreground leading-relaxed">
                          <TypeText text={thread.verifyLine} live={freshMethodologist && !reducedMotion} speed={200} />
                        </p>
                      </div>
                    </motion.div>
                  )}
                </motion.article>
              );
            })
          ) : (
            <div className="flex min-h-[340px] flex-col items-center justify-center gap-2 text-center text-muted-foreground text-xs">
              {active ? (
                <>
                  <span className="inline-flex items-center gap-2">
                    <PulseDot className="bg-teal-500" />
                    Agents are reviewing open quality checks…
                  </span>
                  <p className="max-w-xs text-muted-foreground/80">
                    Debate turns between Skeptic, Steward, and Methodologist will stream here as decisions are recorded.
                  </p>
                </>
              ) : (
                <p>No quality check resolutions or waivers were needed for this dataset.</p>
              )}
            </div>
          )}
        </div>
      </section>

      {/* RIGHT COLUMN: Live Relation Drawing (draws in parallel with the left Debate) */}
      <RolesDiagram
        artifacts={artifacts}
        events={events}
        active={active}
        paused={paused}
        reducedMotion={reducedMotion}
        follow={follow}
        stageId={stageId ?? state.stageId}
        compact
        highlightedColumn={highlightedColumn}
        replaySignal={sharedReplaySignal}
      />
    </div>
  );
}
