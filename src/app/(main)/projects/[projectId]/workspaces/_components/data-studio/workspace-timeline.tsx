"use client";

import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { ArrowDown, Check, Play, ShieldAlert, Sparkles, Table2 } from "lucide-react";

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
  CanvasSelection,
  ExploreResultItem,
  StreamingBuffer,
  TimelineActor,
  TimelineItem,
} from "./timeline-reducer";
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
 * Right-side (~400px) unified workspace timeline:
 * Team header row (Steward / Data agent / Critic), vertical rail of Study Records + live streamed
 * text + clickable artifact cards + amber ask_researcher/approval cards + interleaved Data
 * Formulator Explore results, auto-scroll unless scrolled up, and the pinned dual-target composer.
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
            <Spinner className="size-3.5 shrink-0" />
            <span>Running intake checks on the dataset…</span>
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

        {(items.length > 0 || streaming !== null || isWorking || pendingExplore !== null || allPhasesDone) && (
          <div className="relative flex flex-col gap-3.5 pb-4">
            <span aria-hidden="true" className="absolute top-2 bottom-2 left-[11px] w-px bg-border" />

            {items.map((item) => {
              const selected = isItemSelected(item);
              const actorMeta = ACTOR_STYLE[item.actor];
              const isAsk = item.kind === "ask_question";
              const isApproval = item.kind === "approval_request";
              const headerWho = isAsk || isApproval ? `${actorMeta.name} asks you` : actorMeta.name;

              return (
                <div key={item.id} className="relative grid grid-cols-[24px_minmax(0,1fr)] items-start gap-2.5">
                  <ActorDot
                    actor={item.actor}
                    questionIcon={isAsk || isApproval}
                    projectId={projectId}
                    userId={userId}
                  />

                  <div className="flex min-w-0 flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span
                        className={cn(
                          "font-semibold",
                          isAsk || isApproval ? "text-amber-800 dark:text-amber-300" : actorMeta.text,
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

                    {item.kind === "tool_card" && (
                      <button
                        type="button"
                        disabled={!item.clickable || !item.artifactPhase}
                        onClick={() => {
                          if (item.clickable && item.artifactPhase) {
                            onSelectPhaseCard(item.artifactPhase, item.id);
                          }
                        }}
                        aria-pressed={selected}
                        className={cn(
                          "flex w-full flex-col gap-0.5 rounded-lg px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                          item.clickable ? "cursor-pointer" : "cursor-default",
                          selected
                            ? "bg-sky-500/12 ring-[1.5px] ring-sky-500/70 dark:bg-sky-400/15"
                            : item.status === "failed"
                              ? "bg-destructive/5 ring-1 ring-destructive/30"
                              : item.status === "refused" || item.status === "withheld"
                                ? "bg-amber-500/8 ring-1 ring-amber-500/30"
                                : "bg-card ring-1 ring-border hover:enabled:bg-accent/50",
                        )}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="min-w-0 truncate font-medium text-[13px] text-foreground">{item.title}</span>
                          {item.status === "running" ? (
                            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-sky-700 dark:text-sky-300">
                              <Spinner className="size-2.5" />
                              Running
                            </span>
                          ) : item.clickable ? (
                            <span className="shrink-0 font-medium text-[11px] text-sky-700 dark:text-sky-300">
                              Open
                            </span>
                          ) : (
                            <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground">
                              {item.status}
                            </span>
                          )}
                        </span>
                        {item.subtitle && (
                          <span className="line-clamp-2 text-[11.5px] text-muted-foreground">{item.subtitle}</span>
                        )}
                      </button>
                    )}

                    {item.kind === "ask_question" && (
                      <AskResearcherCard
                        item={item}
                        canWrite={canWrite}
                        submitting={submittingCallId === item.callId}
                        onAnswer={onAnswerAsk}
                      />
                    )}

                    {item.kind === "approval_request" && (
                      <ApprovalRequestCard
                        item={item}
                        canWrite={canWrite}
                        submitting={submittingCallId === item.callId}
                        onDecide={onDecideApproval}
                        onOpenPhase={onSelectPhaseCard}
                      />
                    )}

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

                    {item.kind === "system_job" && (
                      <div
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs ring-1",
                          item.status === "failed"
                            ? "bg-destructive/10 text-destructive ring-destructive/30"
                            : "bg-muted/50 text-muted-foreground ring-border",
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          {item.status === "queued" && (
                            <Spinner className="size-3 shrink-0 text-sky-600 dark:text-sky-400" />
                          )}
                          {item.status === "finished" && (
                            <Check
                              className="size-3 shrink-0 text-emerald-600 dark:text-emerald-400"
                              aria-hidden="true"
                            />
                          )}
                          {item.status === "failed" && <ShieldAlert className="size-3 shrink-0" aria-hidden="true" />}
                          <span className="truncate font-medium text-foreground/90">{item.label}</span>
                          {item.detail && <span className="truncate text-[11px] opacity-80">· {item.detail}</span>}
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
                    )}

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

            {/* Agent working indicator when running without streaming text */}
            {isWorking && !streaming && (
              <div className="relative grid grid-cols-[24px_minmax(0,1fr)] items-center gap-2.5">
                <ActorDot actor={effectiveTeamActive ?? "agent"} projectId={projectId} userId={userId} />
                <span className="inline-flex items-center gap-1.5 text-sky-700 text-xs dark:text-sky-300">
                  <Spinner className="size-3" />
                  <span>
                    {turnStatus === "starting"
                      ? "Starting the data agent…"
                      : `${ACTOR_STYLE[effectiveTeamActive ?? "agent"].name} is working…`}
                  </span>
                </span>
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

            {/* All 8 phases done */}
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
        <div className="pointer-events-none absolute right-0 bottom-32 left-0 flex justify-center">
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

      <div className="shrink-0">{composer}</div>
    </section>
  );
}
