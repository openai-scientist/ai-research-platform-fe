"use client";

import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { ArrowDown, ArrowLeft, Check, Play, ShieldAlert, Sparkles, Table2, X } from "lucide-react";

import { ThinkingLoader } from "@/components/affectui/thinking-loader";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import type { WorkspaceStreamStatus } from "@/lib/api/services/dsw";
import type { DataStep } from "@/lib/api/services/fetch-data-threads";

import { Caret } from "../../../_components/run-studio/run-bits";
import { ApprovalRequestCard } from "./approval-request-card";
import { planChart } from "./ask-chart-spec";
import { AskResearcherCard } from "./ask-researcher-card";
import { AskerAvatar } from "./asker-avatar";
import { ChartThumb } from "./chart-thumb";
import { formatStepRailSummary, type StudioPhase, stepTakeaway, stepTitle } from "./studio-model";
import type {
  AgentTurnStatus,
  ApprovalRequestItem,
  AskQuestionItem,
  CanvasSelection,
  ExploreResultItem,
  StreamingBuffer,
  TimelineActor,
  TimelineItem,
} from "./timeline-reducer";
import { groupTimelineEntries, SystemJobRow, ToolCallGroup } from "./tool-call-group";
import { PHASE_META_BY_KEY } from "./workflow/phase-status";
import type { WorkflowPhaseKey } from "./workflow/types";
import { WorkingNode } from "./working-node";

import "./rail.css";

export interface PendingExploreAsk {
  parentId: string | null;
  question: string;
}

const TEAM_MEMBERS: readonly {
  actor: "steward" | "agent" | "critic";
  name: string;
  ab: string;
  avatarBg: string;
  pillBg: string;
  text: string;
}[] = [
  {
    actor: "steward",
    name: "Steward",
    ab: "ST",
    avatarBg: "bg-slate-600 text-white dark:bg-slate-500",
    pillBg: "bg-slate-500/12",
    text: "text-slate-700 dark:text-slate-300",
  },
  {
    actor: "agent",
    name: "Data agent",
    ab: "DA",
    avatarBg: "bg-sky-600 text-white dark:bg-sky-500",
    pillBg: "bg-sky-500/12",
    text: "text-sky-700 dark:text-sky-300",
  },
  {
    actor: "critic",
    name: "Critic",
    ab: "CR",
    avatarBg: "bg-violet-600 text-white dark:bg-violet-500",
    pillBg: "bg-violet-500/12",
    text: "text-violet-700 dark:text-violet-300",
  },
];

const ACTOR_STYLE: Record<TimelineActor, { name: string; ab: string; bg: string; text: string }> = {
  steward: {
    name: "Steward",
    ab: "ST",
    bg: "bg-slate-600 text-white dark:bg-slate-500",
    text: "text-slate-700 dark:text-slate-300",
  },
  agent: {
    name: "Data agent",
    ab: "DA",
    bg: "bg-sky-600 text-white dark:bg-sky-500",
    text: "text-sky-700 dark:text-sky-300",
  },
  critic: {
    name: "Critic",
    ab: "CR",
    bg: "bg-violet-600 text-white dark:bg-violet-500",
    text: "text-violet-700 dark:text-violet-300",
  },
  formulator: {
    name: "Data Formulator",
    ab: "DF",
    bg: "bg-sky-500 text-white",
    text: "text-sky-700 dark:text-sky-300",
  },
  you: { name: "You", ab: "YO", bg: "bg-amber-500 text-white", text: "text-amber-800 dark:text-amber-300" },
};

const THINKING_PHASES = [
  "Reading the table and checking columns…",
  "Reviewing the codebook and study record…",
  "Running the deterministic checks…",
  "Preparing the next step…",
];

function formatResolvedAskSummary(item: AskQuestionItem): string {
  switch (item.responseKind) {
    case "delegate":
      return "Delegated to safe default";
    case "defer":
      return "Deferred for later";
    case "clarify":
      return item.answerText ? `Asked to clarify: ${item.answerText}` : "Asked to clarify";
    case "answer":
      return item.answerText ? `You answered: ${item.answerText}` : "Answered";
    default:
      return item.answerText ? `You chose ${item.answerText}` : "Answered";
  }
}

function formatResolvedApprovalSummary(item: ApprovalRequestItem): string {
  if (item.state === "rejected") return `Rejected · ${item.title}`;
  return item.predictionGiven ? `Approved · ${item.title} (${item.predictionGiven})` : `Approved · ${item.title}`;
}

function ActorDot({
  actor,
  questionIcon = false,
  projectId,
  userId,
}: {
  actor: TimelineActor;
  questionIcon?: boolean;
  projectId: string;
  userId?: string;
}) {
  if (questionIcon) {
    return (
      <span className="relative z-10 grid size-6 shrink-0 place-items-center rounded-full bg-amber-500 font-mono font-semibold text-[10px] text-white">
        ?
      </span>
    );
  }
  if (actor === "you") {
    return (
      <span className="relative z-10 flex size-6 shrink-0 items-center justify-center">
        <AskerAvatar projectId={projectId} userId={userId} />
      </span>
    );
  }
  const style = ACTOR_STYLE[actor];
  return (
    <span
      className={cn(
        "relative z-10 grid size-6 shrink-0 place-items-center rounded-full font-mono font-semibold text-[9px]",
        style.bg,
      )}
    >
      {style.ab}
    </span>
  );
}

function PhasePill({ phase, tag }: { phase?: WorkflowPhaseKey; tag?: string }) {
  if (tag) {
    return <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">{tag}</span>;
  }
  if (!phase) return null;
  const meta = PHASE_META_BY_KEY[phase];
  return (
    <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
      {String(meta.number).padStart(2, "0")} {meta.shortTitle}
    </span>
  );
}

function ExploreResultCard({
  item,
  selected,
  canWrite,
  actionDisabled,
  onSelect,
  onRetry,
  onEdit,
}: {
  item: ExploreResultItem;
  selected: boolean;
  canWrite: boolean;
  actionDisabled: boolean;
  onSelect: (step: DataStep) => void;
  onRetry: (step: DataStep) => void;
  onEdit?: (step: DataStep) => void;
}) {
  const { step } = item;
  const plan = useMemo(() => planChart(step.chart, step.columns, step.rows), [step.chart, step.columns, step.rows]);
  const title = stepTitle(step);
  const takeaway = stepTakeaway(step);

  if (step.status === "error") {
    return (
      <div className="flex flex-col gap-2 rounded-lg bg-destructive/10 px-2.5 py-2 text-destructive text-xs leading-relaxed ring-1 ring-destructive/30">
        <span>
          {step.message && step.message.length > 0 ? step.message : "The code Data Formulator wrote failed to run."}
        </span>
        {canWrite && (
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={actionDisabled}
              onClick={() => onRetry(step)}
              className="border-destructive/40 bg-background text-destructive hover:bg-destructive/10 hover:text-destructive"
            >
              Retry
            </Button>
            {onEdit && (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={actionDisabled}
                onClick={() => onEdit(step)}
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                Edit
              </Button>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={() => onSelect(step)}
        aria-pressed={selected}
        aria-label={`Open Explore result ${item.stepNumber}: ${title}`}
        className={cn(
          "flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
          selected
            ? "bg-sky-500/12 ring-[1.5px] ring-sky-500/70 dark:bg-sky-400/15"
            : "bg-card ring-1 ring-border hover:bg-accent/50",
        )}
      >
        <span className="grid h-11 w-14 shrink-0 place-items-center rounded-md bg-muted/60 text-sky-600 dark:text-sky-400">
          {plan ? <ChartThumb plan={plan} /> : <Table2 className="size-4 text-muted-foreground" aria-hidden="true" />}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center justify-between gap-2">
            <span className="min-w-0 truncate font-medium text-[13px] text-foreground" title={title}>
              {title}
            </span>
            <span className="shrink-0 font-mono text-[10.5px] text-sky-700 dark:text-sky-300">Open</span>
          </span>
          <span className="truncate text-[11.5px] text-muted-foreground">
            {formatStepRailSummary(step)} · {item.stepNumber}
          </span>
        </span>
      </button>
      {takeaway && <p className="text-muted-foreground text-xs leading-snug">{takeaway}</p>}
    </div>
  );
}

/**
 * Right-side (~400px) unified workspace timeline in affectUI style (Studio4):
 * - Team header row (Steward / Data agent / Critic)
 * - Grouped affectUI ToolCallGroups ("Using tools…" -> "✓ Used N tools · 5.1s")
 * - affectUI ThinkingLoader with shimmering phase labels -> "✓ Worked for Ns"
 * - Streamed agent text, green "✓ You chose …" resolved rows, interleaved Explore results
 * - Amber reminder "<agent> asks you · answer on the sheet ←" above composer while a decision is open
 */
export function WorkspaceTimeline({
  projectId,
  userId,
  studioPhase,
  items,
  streaming,
  turnStatus,
  activeActor,
  streamStatus,
  selection,
  pendingExplore,
  canWrite,
  busyAgentAction,
  submittingCallId,
  allPhasesDone,
  hasAgentActivity,
  decisionsLiveOnSheet = true,
  sheetDecisionReminder = null,
  onFocusSheet,
  onStartAgent,
  onSelectPhaseCard,
  onSelectExploreStep,
  onRetryExploreStep,
  onEditExploreStep,
  onAnswerAsk,
  onDecideApproval,
  composer,
}: {
  projectId: string;
  userId?: string;
  studioPhase: StudioPhase;
  items: readonly TimelineItem[];
  streaming: StreamingBuffer | null;
  turnStatus: AgentTurnStatus;
  activeActor: TimelineActor | null;
  streamStatus: WorkspaceStreamStatus;
  selection: CanvasSelection | null;
  pendingExplore: PendingExploreAsk | null;
  canWrite: boolean;
  busyAgentAction: boolean;
  submittingCallId: string | null;
  allPhasesDone: boolean;
  hasAgentActivity: boolean;
  /** When true, open decisions dock on the left Data Sheet and the rail stays concise. */
  decisionsLiveOnSheet?: boolean;
  /** Optional amber reminder label shown above the composer (e.g. "Steward asks you · Intake"). */
  sheetDecisionReminder?: string | null;
  onFocusSheet?: () => void;
  onStartAgent: () => void;
  onSelectPhaseCard: (phase: WorkflowPhaseKey, sourceId: string) => void;
  onSelectExploreStep: (step: DataStep) => void;
  onRetryExploreStep: (step: DataStep) => void;
  onEditExploreStep?: (step: DataStep) => void;
  onAnswerAsk: (
    callId: string,
    payload: { response: "choose" | "answer" | "clarify"; answer: string } | { response: "delegate" | "defer" },
  ) => void;
  onDecideApproval: (input: { callId: string; approve: boolean; prediction?: string; rejectReason?: string }) => void;
  composer: ReactNode;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const followingScrollRef = useRef(true);
  const [scrolledUp, setScrolledUp] = useState(false);

  const isWorking = turnStatus === "working" || turnStatus === "starting";
  const latestActor = activeActor ?? (isWorking ? "agent" : (items[items.length - 1]?.actor ?? "steward"));
  const effectiveTeamActive = latestActor === "critic" ? "critic" : latestActor === "steward" ? "steward" : "agent";

  const groupedEntries = useMemo(() => groupTimelineEntries(items), [items]);
  const selectedSourceId = selection?.kind === "phase" ? selection.sourceId : null;

  // Derive open decision reminder from items if not explicitly provided
  const resolvedReminder = useMemo(() => {
    if (sheetDecisionReminder) return sheetDecisionReminder;
    if (!decisionsLiveOnSheet) return null;
    const openItem = [...items]
      .reverse()
      .find(
        (item) =>
          (item.kind === "ask_question" && item.state === "open") ||
          (item.kind === "approval_request" && item.state === "open"),
      );
    if (!openItem) return null;
    const actorName = ACTOR_STYLE[openItem.actor]?.name ?? "Data agent";
    return `${actorName} asks you`;
  }, [decisionsLiveOnSheet, items, sheetDecisionReminder]);

  const lastKey = `${items.length}:${items[items.length - 1]?.id ?? ""}:${streaming?.text.length ?? 0}:${pendingExplore ? "1" : "0"}`;

  // biome-ignore lint/correctness/useExhaustiveDependencies: auto-scroll whenever timeline grows or streams
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && followingScrollRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [lastKey]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    followingScrollRef.current = atBottom;
    setScrolledUp(!atBottom);
  };

  const jumpToLatest = () => {
    const el = scrollRef.current;
    if (!el) return;
    followingScrollRef.current = true;
    setScrolledUp(false);
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };

  const isItemSelected = (item: TimelineItem): boolean => {
    if (!selection) return false;
    if (item.kind === "explore_result") {
      return selection.kind === "explore" && selection.stepId === item.step.id;
    }
    if (selection.kind === "phase") {
      return selection.sourceId === item.id;
    }
    return false;
  };

  return (
    <section
      aria-label="Workspace timeline"
      className="relative flex h-full min-h-0 w-full flex-1 flex-col bg-background lg:w-[25rem] lg:flex-none lg:border-l xl:w-[26rem]"
    >
      {/* Team header row */}
      <div className="flex shrink-0 items-center gap-1 border-b px-3 py-2">
        {TEAM_MEMBERS.map((member) => {
          const on = member.actor === effectiveTeamActive;
          return (
            <span
              key={member.actor}
              title={member.name}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full p-0.5 transition-all",
                on && member.pillBg,
                on && "pr-2.5",
              )}
            >
              <span
                className={cn(
                  "grid size-6 shrink-0 place-items-center rounded-full font-mono font-semibold text-[9px] transition-opacity",
                  member.avatarBg,
                  !on && "opacity-45",
                )}
              >
                {member.ab}
              </span>
              {on && <span className={cn("whitespace-nowrap font-semibold text-xs", member.text)}>{member.name}</span>}
            </span>
          );
        })}

        <span className="ml-auto flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
          {streamStatus === "reconnecting" && (
            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
              <Spinner className="size-2.5" />
              Reconnecting
            </span>
          )}
          {streamStatus !== "reconnecting" && <span>Timeline</span>}
        </span>
      </div>

      {/* Scrollable timeline rail */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 py-3.5"
      >
        {studioPhase === "empty" && items.length === 0 && (
          <Empty className="min-h-full rounded-none border-0 bg-transparent p-6">
            <EmptyHeader>
              <EmptyTitle>No dataset selected</EmptyTitle>
              <EmptyDescription className="max-w-xs text-xs">
                Choose a dataset on the left or describe what you need below. The data agent&apos;s work will appear
                here.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}

        {studioPhase === "checking" && items.length === 0 && (
          <div className="flex items-center gap-2 rounded-xl bg-sky-500/10 p-3 text-sky-700 text-xs ring-1 ring-sky-500/20 dark:text-sky-300">
            <ThinkingLoader
              variant="plain"
              size="sm"
              phases={["Reading the file…", "Scanning columns and gaps…", "Fingerprinting the table…"]}
            />
          </div>
        )}

        {studioPhase === "ready" && !hasAgentActivity && items.length === 0 && !pendingExplore && (
          <div className="flex flex-col gap-2.5 rounded-xl bg-card p-3.5 shadow-2xs ring-1 ring-foreground/10">
            <div className="flex items-center gap-2">
              <span className="grid size-7 place-items-center rounded-lg bg-sky-500/12 text-sky-700 dark:text-sky-300">
                <Sparkles className="size-3.5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="font-semibold text-foreground text-xs">Dataset ready for the data agent</p>
                <p className="text-[11.5px] text-muted-foreground">
                  The agent works through all 9 phases and stops whenever a call is yours.
                </p>
              </div>
            </div>
            {canWrite ? (
              <Button
                type="button"
                size="sm"
                disabled={busyAgentAction}
                onClick={onStartAgent}
                className="w-fit whitespace-nowrap text-xs"
              >
                {busyAgentAction ? <Spinner className="size-3.5" /> : <Play className="size-3.5" />}
                Start the data agent
              </Button>
            ) : (
              <p className="text-[11.5px] text-muted-foreground">
                Read-only access: a project writer can start the data agent.
              </p>
            )}
          </div>
        )}

        {(groupedEntries.length > 0 || streaming !== null || isWorking || pendingExplore !== null || allPhasesDone) && (
          <div className="relative flex flex-col gap-3.5 pb-4">
            <span aria-hidden="true" className="absolute top-2 bottom-2 left-[11px] w-px bg-border" />

            {groupedEntries.map((entry) => {
              if (entry.kind === "tool_group") {
                const actorMeta = ACTOR_STYLE[entry.actor];
                return (
                  <div
                    key={entry.id}
                    className="ds-land relative grid grid-cols-[24px_minmax(0,1fr)] items-start gap-2.5"
                  >
                    <ActorDot actor={entry.actor} projectId={projectId} userId={userId} />
                    <div className="flex min-w-0 flex-col gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span className={cn("font-semibold", actorMeta.text)}>{actorMeta.name}</span>
                        <PhasePill phase={entry.phase} />
                      </div>
                      <ToolCallGroup
                        tools={entry.tools}
                        selectedSourceId={selectedSourceId}
                        onSelectPhaseCard={onSelectPhaseCard}
                      />
                    </div>
                  </div>
                );
              }

              const { item } = entry;
              const selected = isItemSelected(item);
              const actorMeta = ACTOR_STYLE[item.actor];
              const isAsk = item.kind === "ask_question";
              const isApproval = item.kind === "approval_request";
              const isOpenDecision = (isAsk && item.state === "open") || (isApproval && item.state === "open");
              const isResolvedAsk = isAsk && item.state === "answered";
              const isResolvedApproval = isApproval && item.state !== "open";

              // Resolved decisions show as "You" with green Studio4 pill row
              const displayActor: TimelineActor = isResolvedAsk || isResolvedApproval ? "you" : item.actor;
              const displayActorMeta = ACTOR_STYLE[displayActor];
              const headerWho = isOpenDecision ? `${actorMeta.name} asks you` : displayActorMeta.name;

              return (
                <div key={item.id} className="ds-land relative grid grid-cols-[24px_minmax(0,1fr)] items-start gap-2.5">
                  <ActorDot actor={displayActor} questionIcon={isOpenDecision} projectId={projectId} userId={userId} />

                  <div className="flex min-w-0 flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span
                        className={cn(
                          "font-semibold",
                          isOpenDecision ? "text-amber-800 dark:text-amber-300" : displayActorMeta.text,
                        )}
                      >
                        {headerWho}
                      </span>
                      {item.kind === "user_message" ? (
                        <PhasePill tag={item.tag} />
                      ) : item.kind === "explore_result" ? (
                        <PhasePill tag="Explore" />
                      ) : (
                        <PhasePill phase={item.phase} />
                      )}
                      {item.kind === "user_message" && item.queued && (
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-800 dark:text-amber-300">
                          queued
                        </span>
                      )}
                      {item.kind === "agent_message" && item.claim && (
                        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                          {item.claim}
                        </span>
                      )}
                    </div>

                    {item.kind === "user_message" && (
                      <div className="w-fit max-w-full rounded-lg bg-amber-500/12 px-2.5 py-1.5 text-[13px] text-foreground leading-relaxed dark:bg-amber-400/12">
                        {item.text}
                      </div>
                    )}

                    {item.kind === "agent_message" && (
                      <div className="whitespace-pre-wrap break-words text-[13px] text-foreground/90 leading-relaxed">
                        {item.text}
                      </div>
                    )}

                    {/* Resolved Ask -> Studio4 green "✓ You chose …" row */}
                    {isResolvedAsk && (
                      <div className="flex items-start gap-2 rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-emerald-900 text-xs ring-1 ring-emerald-500/25 dark:text-emerald-200">
                        <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        <span className="min-w-0 leading-snug">
                          <b className="font-semibold">{formatResolvedAskSummary(item)}</b>
                        </span>
                      </div>
                    )}

                    {/* Open Ask -> compact sheet pointer when on sheet, full card fallback on Choose */}
                    {isAsk &&
                      item.state === "open" &&
                      (decisionsLiveOnSheet ? (
                        <div className="flex flex-col gap-1.5 rounded-lg bg-amber-500/10 px-2.5 py-2 text-xs ring-1 ring-amber-500/35">
                          <p className="font-medium text-foreground leading-snug">{item.question}</p>
                          {onFocusSheet && (
                            <button
                              type="button"
                              onClick={onFocusSheet}
                              className="inline-flex w-fit cursor-pointer items-center gap-1 font-medium text-[11.5px] text-amber-800 underline-offset-2 hover:underline dark:text-amber-300"
                            >
                              <ArrowLeft className="size-3" aria-hidden="true" />
                              Answer on the sheet
                            </button>
                          )}
                        </div>
                      ) : (
                        <AskResearcherCard
                          item={item}
                          canWrite={canWrite}
                          submitting={submittingCallId === item.callId}
                          onAnswer={onAnswerAsk}
                        />
                      ))}

                    {/* Resolved Approval -> green or destructive compact pill */}
                    {isResolvedApproval && (
                      <div
                        className={cn(
                          "flex items-start gap-2 rounded-lg px-2.5 py-1.5 text-xs ring-1",
                          item.state === "approved"
                            ? "bg-emerald-500/10 text-emerald-900 ring-emerald-500/25 dark:text-emerald-200"
                            : "bg-destructive/10 text-destructive ring-destructive/30",
                        )}
                      >
                        {item.state === "approved" ? (
                          <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <X className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        )}
                        <span className="min-w-0 font-medium leading-snug">{formatResolvedApprovalSummary(item)}</span>
                      </div>
                    )}

                    {/* Open Approval -> compact sheet pointer when on sheet, full card fallback otherwise */}
                    {isApproval &&
                      item.state === "open" &&
                      (decisionsLiveOnSheet ? (
                        <div className="flex flex-col gap-1.5 rounded-lg bg-amber-500/10 px-2.5 py-2 text-xs ring-1 ring-amber-500/35">
                          <p className="font-medium text-foreground leading-snug">{item.title}</p>
                          {item.why && <p className="text-[11.5px] text-muted-foreground leading-snug">{item.why}</p>}
                          {onFocusSheet && (
                            <button
                              type="button"
                              onClick={onFocusSheet}
                              className="inline-flex w-fit cursor-pointer items-center gap-1 font-medium text-[11.5px] text-amber-800 underline-offset-2 hover:underline dark:text-amber-300"
                            >
                              <ArrowLeft className="size-3" aria-hidden="true" />
                              Review &amp; decide on the sheet
                            </button>
                          )}
                        </div>
                      ) : (
                        <ApprovalRequestCard
                          item={item}
                          canWrite={canWrite}
                          submitting={submittingCallId === item.callId}
                          onDecide={onDecideApproval}
                          onOpenPhase={onSelectPhaseCard}
                        />
                      ))}

                    {item.kind === "critic_card" && (
                      <button
                        type="button"
                        onClick={() => onSelectPhaseCard(item.artifactPhase, item.id)}
                        aria-pressed={selected}
                        className={cn(
                          "flex w-full cursor-pointer flex-col gap-0.5 rounded-lg px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                          selected
                            ? "bg-violet-500/12 ring-[1.5px] ring-violet-500/70"
                            : "bg-card ring-1 ring-violet-500/25 hover:bg-violet-500/8",
                        )}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium text-[13px] text-foreground">{item.title}</span>
                          <span className="shrink-0 font-medium text-[11px] text-violet-700 dark:text-violet-300">
                            Open
                          </span>
                        </span>
                        <span className="text-[11.5px] text-muted-foreground">{item.subtitle}</span>
                      </button>
                    )}

                    {item.kind === "system_job" && <SystemJobRow item={item} onSelectPhaseCard={onSelectPhaseCard} />}

                    {item.kind === "decision_note" && (
                      <div
                        className={cn(
                          "flex flex-col gap-0.5 rounded-lg px-2.5 py-1.5 text-xs ring-1",
                          item.tone === "positive" &&
                            "bg-emerald-500/10 text-emerald-900 ring-emerald-500/25 dark:text-emerald-200",
                          item.tone === "warning" &&
                            "bg-amber-500/10 text-amber-900 ring-amber-500/25 dark:text-amber-200",
                          item.tone === "error" && "bg-destructive/10 text-destructive ring-destructive/30",
                          item.tone === "muted" && "bg-muted/60 text-foreground/85 ring-border",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 font-medium">
                            {item.tone === "positive" && <Check className="size-3 shrink-0" aria-hidden="true" />}
                            {item.tone === "error" && <ShieldAlert className="size-3 shrink-0" aria-hidden="true" />}
                            <span>{item.title}</span>
                          </span>
                          {item.artifactPhase && (
                            <button
                              type="button"
                              onClick={() => onSelectPhaseCard(item.artifactPhase as WorkflowPhaseKey, item.id)}
                              className="shrink-0 cursor-pointer font-medium text-[11px] text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                            >
                              Open
                            </button>
                          )}
                        </div>
                        {item.detail && <span className="text-[11.5px] opacity-85">{item.detail}</span>}
                      </div>
                    )}

                    {item.kind === "explore_result" && (
                      <ExploreResultCard
                        item={item}
                        selected={selected}
                        canWrite={canWrite}
                        actionDisabled={pendingExplore !== null}
                        onSelect={onSelectExploreStep}
                        onRetry={onRetryExploreStep}
                        onEdit={onEditExploreStep}
                      />
                    )}
                  </div>
                </div>
              );
            })}

            {/* Live streaming agent message */}
            {streaming && (
              <div className="relative grid grid-cols-[24px_minmax(0,1fr)] items-start gap-2.5">
                <ActorDot actor={streaming.actor} projectId={projectId} userId={userId} />
                <div className="flex min-w-0 flex-col gap-1">
                  <span className={cn("font-semibold text-[11px]", ACTOR_STYLE[streaming.actor].text)}>
                    {ACTOR_STYLE[streaming.actor].name}
                  </span>
                  <div className="whitespace-pre-wrap break-words text-[13px] text-foreground/90 leading-relaxed">
                    {streaming.text}
                    <Caret />
                  </div>
                </div>
              </div>
            )}

            {/* affectUI Thinking Loader while working without streaming text */}
            {isWorking && !streaming && (
              <div className="relative grid grid-cols-[24px_minmax(0,1fr)] items-center gap-2.5">
                <ActorDot actor={effectiveTeamActive ?? "agent"} projectId={projectId} userId={userId} />
                <div className="min-w-0">
                  <ThinkingLoader
                    variant="plain"
                    size="sm"
                    phases={
                      turnStatus === "starting" ? ["Starting the data agent…", ...THINKING_PHASES] : THINKING_PHASES
                    }
                    done={false}
                    doneLabel={(s) => `Worked for ${s}s`}
                  />
                </div>
              </div>
            )}

            {/* Pending Explore ask */}
            {pendingExplore && (
              <>
                <div className="relative grid grid-cols-[24px_minmax(0,1fr)] items-start gap-2.5">
                  <ActorDot actor="you" projectId={projectId} userId={userId} />
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span className={cn("font-semibold", ACTOR_STYLE.you.text)}>You</span>
                      <PhasePill tag="Explore" />
                    </div>
                    <div className="w-fit max-w-full rounded-lg bg-amber-500/12 px-2.5 py-1.5 text-[13px] text-foreground leading-relaxed dark:bg-amber-400/12">
                      {pendingExplore.question}
                    </div>
                  </div>
                </div>
                <div className="relative grid grid-cols-[24px_minmax(0,1fr)] items-start gap-2.5">
                  <ActorDot actor="formulator" projectId={projectId} userId={userId} />
                  <WorkingNode />
                </div>
              </>
            )}

            {/* All 9 phases done */}
            {allPhasesDone && !isWorking && (
              <div className="ml-8.5 flex flex-col gap-1 rounded-xl bg-emerald-500/10 p-3 text-emerald-900 ring-1 ring-emerald-500/30 dark:text-emerald-200">
                <b className="font-semibold text-xs">Data stage handed off</b>
                <span className="text-xs opacity-90">
                  All 9 phases are complete. Review any phase from the header switcher or explore further below.
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Jump to latest button when scrolled up */}
      {scrolledUp && (
        <div className="pointer-events-none absolute right-0 bottom-36 left-0 flex justify-center">
          <Button
            type="button"
            size="xs"
            variant="secondary"
            onClick={jumpToLatest}
            className="pointer-events-auto rounded-full shadow-md ring-1 ring-border"
          >
            <ArrowDown data-icon="inline-start" className="size-3" />
            Jump to latest
          </Button>
        </div>
      )}

      {/* Studio4 amber reminder while a decision is open on the sheet */}
      {resolvedReminder && (
        <button
          type="button"
          onClick={onFocusSheet}
          className="ds-land mx-3 mb-2 flex shrink-0 cursor-pointer items-center gap-2 rounded-xl bg-amber-500/12 px-3 py-2 text-left text-amber-900 text-xs ring-1 ring-amber-500/35 transition-colors hover:bg-amber-500/18 dark:text-amber-200"
        >
          <span className="ds-pulse-dot size-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
          <span className="min-w-0 truncate">
            <b className="font-semibold">{resolvedReminder}</b> · answer on the sheet ←
          </span>
        </button>
      )}

      <div className="shrink-0">{composer}</div>
    </section>
  );
}
