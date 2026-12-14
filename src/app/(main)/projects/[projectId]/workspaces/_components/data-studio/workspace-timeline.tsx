"use client";

import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import Link from "next/link";

import { cn } from "cn";
import { ArrowDown, Check, PanelRightClose, PanelRightOpen, Play, ShieldAlert, Sparkles, X } from "lucide-react";

import { ThinkingLoader } from "@/components/affectui/thinking-loader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { WorkspaceStreamStatus } from "@/lib/api/services/dsw";

import { AgentAvatar, Caret } from "../../../_components/run-studio/run-bits";
import { AGENTS } from "../../../_components/run-studio/run-meta";
import { ApprovalRequestCard } from "./approval-request-card";
import { AskResearcherCard } from "./ask-researcher-card";
import { AskerAvatar } from "./asker-avatar";
import { type DockedDecisionSpec, SheetDecisionPanel } from "./sheet/sheet-decision-panel";
import type { SheetHoverPreview } from "./sheet/sheet-model";
import { type StewardContext, StewardContextTab } from "./steward-context";
import type { StudioPhase } from "./studio-model";
import type {
  AgentTurnStatus,
  ApprovalRequestItem,
  AskQuestionItem,
  CanvasSelection,
  StreamingBuffer,
  TimelineActor,
  TimelineItem,
} from "./timeline-reducer";
import { groupTimelineEntries, SystemJobRow, ToolCallGroup } from "./tool-call-group";
import { PHASE_META_BY_KEY } from "./workflow/phase-status";
import type { WorkflowPhaseKey } from "./workflow/types";
import "./rail.css";

const roles = { steward: "steward", agent: "methodologist", critic: "skeptic" } as const;
const ACTOR_STYLE = {
  steward: AGENTS.steward,
  agent: { ...AGENTS.methodologist, name: "Data agent" },
  critic: AGENTS.skeptic,
  you: { name: "You", text: "text-foreground" },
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

function ActorDot({ actor, projectId, userId }: { actor: TimelineActor; projectId: string; userId?: string }) {
  if (actor === "you") return <AskerAvatar projectId={projectId} userId={userId} />;
  return <AgentAvatar agent={roles[actor]} size="sm" className="relative" />;
}
const noopHoverPreview = () => undefined;
const NO_CONTEXT: StewardContext = { version: null, sealed: false, locks: [], review: "Copilot", pending: 0 };

/**
 * Right-side (~400px) unified workspace timeline in affectUI style:
 * - Team header row (Steward / Data agent / Critic) + subtle link to Project Explore when data is loaded
 * - Grouped affectUI ToolCallGroups ("Using tools…" -> "✓ Used N tools · 5.1s")
 * - affectUI ThinkingLoader with shimmering phase labels -> "✓ Worked for Ns"
 * - Streamed agent text, green "✓ You chose …" resolved rows
 * - AffectUI Decision Card docked directly above the composer (hover/focus previews on the sheet)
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
  exploreHref = null,
  canWrite,
  busyAgentAction,
  submittingCallId,
  allPhasesDone,
  hasAgentActivity,
  activeDecision = null,
  onHoverPreview,
  onStartAgent,
  onSelectPhaseCard,
  onAnswerAsk,
  onDecideApproval,
  controls,
  composer,
  context = NO_CONTEXT,
  decisionLabel = "Decision",
  decisionExtra,
  contextNode,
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
  /** Optional link to open the workspace's dataset version directly in Project Explore. */
  exploreHref?: string | null;
  canWrite: boolean;
  busyAgentAction: boolean;
  submittingCallId: string | null;
  allPhasesDone: boolean;
  hasAgentActivity: boolean;
  /** Active decision card docked directly above the composer in this rail. */
  activeDecision?: DockedDecisionSpec | null;
  /** Links option hover/focus in the rail Decision Card to live previews on the left Data Sheet. */
  onHoverPreview?: (preview: SheetHoverPreview | null) => void;
  onStartAgent: () => void;
  onSelectPhaseCard: (phase: WorkflowPhaseKey, sourceId: string) => void;
  onAnswerAsk: (
    callId: string,
    payload: { response: "choose" | "answer" | "clarify"; answer: string } | { response: "delegate" | "defer" },
  ) => void;
  onDecideApproval: (input: { callId: string; approve: boolean; prediction?: string; rejectReason?: string }) => void;
  controls?: ReactNode;
  composer: ReactNode;
  context?: StewardContext;
  /** Name of the first tab; setup calls it "Steward notes". */
  decisionLabel?: string;
  /** Shown above the decision (or the empty state) in the first tab. */
  decisionExtra?: ReactNode;
  /** Replaces the run context tab, e.g. with the setup context. */
  contextNode?: ReactNode;
}) {
  const [tab, setTab] = useState<"decision" | "timeline" | "context">(activeDecision ? "decision" : "timeline");
  const [collapsed, setCollapsed] = useState(false);
  const decisionId = activeDecision?.id ?? null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: open on Decision whenever a new decision arrives
  useEffect(() => {
    if (decisionId) setTab("decision");
  }, [decisionId]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const followingScrollRef = useRef(true);
  const [scrolledUp, setScrolledUp] = useState(false);

  const isWorking = turnStatus === "working" || turnStatus === "starting";
  const latestActor = activeActor ?? (isWorking ? "agent" : (items[items.length - 1]?.actor ?? "steward"));
  const effectiveTeamActive = latestActor === "critic" ? "critic" : latestActor === "steward" ? "steward" : "agent";

  const groupedEntries = useMemo(() => {
    let phase: WorkflowPhaseKey = "choose";
    return groupTimelineEntries(items).map((entry, index) => {
      const next = entry.kind === "tool_group" ? entry.phase : entry.item.phase;
      const heading = index === 0 || Boolean(next && next !== phase);
      phase = next ?? phase;
      return { entry, phase, heading };
    });
  }, [items]);
  const skeptic = activeDecision
    ? items.findLast((i) => i.kind === "critic_card" && i.artifactPhase === selection?.phase)
    : null;
  const selectedSourceId = selection?.sourceId ?? null;

  const lastKey = `${items.length}:${items[items.length - 1]?.id ?? ""}:${streaming?.text.length ?? 0}`;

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
    el.scrollTo({
      top: el.scrollHeight,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  };

  const isItemSelected = (item: TimelineItem): boolean => {
    if (!selection) return false;
    return selection.sourceId === item.id;
  };

  if (collapsed) {
    return (
      <section
        aria-label="Steward panel, collapsed"
        className="flex shrink-0 flex-row items-center gap-2 border-t bg-sidebar p-2 lg:w-12 lg:flex-col lg:border-t-0 lg:border-l"
      >
        <Button variant="ghost" size="icon-sm" aria-label="Open Steward panel" onClick={() => setCollapsed(false)}>
          <PanelRightOpen />
        </Button>
        <AgentAvatar agent={roles[effectiveTeamActive]} />
        {context.pending > 0 && (
          <Badge
            aria-label={`${context.pending} waiting for you`}
            className="bg-amber-500/15 text-amber-800 dark:text-amber-300"
          >
            {context.pending}
          </Badge>
        )}
      </section>
    );
  }

  return (
    <section
      aria-label="Workspace timeline"
      className="relative flex h-full min-h-0 w-full flex-1 flex-col bg-sidebar lg:w-[22rem] lg:flex-none lg:border-l"
    >
      {/* Team header row */}
      <div className="flex shrink-0 items-center gap-1 border-b px-3 py-2">
        <div className="flex items-center gap-2">
          <AgentAvatar agent={roles[effectiveTeamActive]} />
          <strong className="font-semibold text-sm">{ACTOR_STYLE[effectiveTeamActive].name}</strong>
        </div>{" "}
        <span className="ml-auto flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
          {streamStatus === "reconnecting" && (
            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
              <Spinner className="size-2.5" />
              Reconnecting
            </span>
          )}
        </span>
        <Button variant="ghost" size="icon-sm" aria-label="Collapse Steward panel" onClick={() => setCollapsed(true)}>
          <PanelRightClose />
        </Button>
      </div>

      {controls}
      {exploreHref && (
        <div className="flex shrink-0 items-center justify-end border-b bg-muted/20 px-3 py-1.5">
          <Link
            href={exploreHref}
            className="whitespace-nowrap font-medium text-sky-700 text-xs transition-colors hover:text-sky-600 hover:underline dark:text-sky-300 dark:hover:text-sky-200"
          >
            Ask about this data in Explore →
          </Link>
        </div>
      )}

      <Tabs value={tab} onValueChange={(value) => setTab(value as typeof tab)} className="shrink-0 border-b px-2 pt-1">
        <TabsList variant="line" aria-label="Steward panel">
          <TabsTrigger value="decision">
            {decisionLabel}
            {context.pending > 0 && (
              <Badge className="h-4 min-w-4 bg-amber-500/15 px-1 text-amber-800 dark:text-amber-300">
                {context.pending}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="timeline">Timeline</TabsTrigger>
          <TabsTrigger value="context">Context</TabsTrigger>
        </TabsList>
      </Tabs>

      <div className={cn("min-h-0 flex-1 overflow-y-auto px-3 py-3", tab !== "decision" && "hidden")}>
        {decisionExtra}
        {activeDecision ? (
          <div id="current-decision">
            {skeptic?.kind === "critic_card" && (
              <p className="pb-2 text-xs">
                <strong>Skeptic · </strong>
                {skeptic.subtitle}
              </p>
            )}
            <SheetDecisionPanel
              decision={activeDecision}
              canWrite={canWrite}
              onHoverPreview={onHoverPreview ?? noopHoverPreview}
            />
          </div>
        ) : (
          !decisionExtra && (
            <Empty className="border-0 bg-transparent p-4">
              <EmptyHeader>
                <EmptyTitle>Nothing is waiting for you</EmptyTitle>
                <EmptyDescription className="text-xs">
                  Steward stops here when a call is yours. Decisions you already made stay in the timeline.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )
        )}
      </div>
      {tab === "context" && (
        <div className="min-h-0 flex-1 overflow-y-auto">{contextNode ?? <StewardContextTab context={context} />}</div>
      )}

      {/* Scrollable timeline rail + jump-to-latest button */}
      <div className={cn("relative min-h-0 flex-1 flex-col", tab === "timeline" ? "flex" : "hidden")}>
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

          {studioPhase === "ready" && !hasAgentActivity && items.length === 0 && (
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

          {(groupedEntries.length > 0 || streaming !== null || isWorking || allPhasesDone) && (
            <div className="relative flex flex-col gap-3.5 pb-4">
              <span aria-hidden="true" className="absolute top-2 bottom-2 left-[11px] w-px bg-border" />

              {groupedEntries.map(({ entry, phase, heading }, index) => {
                const meta = PHASE_META_BY_KEY[phase];
                const section = heading && (
                  <h3
                    className="relative col-span-2 bg-sidebar py-1 font-semibold text-xs"
                    id={groupedEntries.findIndex((g) => g.phase === phase) === index ? "thread-" + phase : undefined}
                  >
                    <Button
                      variant="ghost"
                      size="xs"
                      className="w-full justify-start"
                      onClick={() =>
                        onSelectPhaseCard(phase, entry.kind === "single" ? entry.item.id : entry.tools[0].id)
                      }
                    >
                      {meta.number} · {meta.title}
                      <span className="ml-auto text-muted-foreground">
                        {phase === "handoff"
                          ? "Data card"
                          : phase === "explore" || phase === "verify"
                            ? "Run report"
                            : "Dataset"}{" "}
                        →
                      </span>
                    </Button>
                  </h3>
                );
                if (entry.kind === "tool_group") {
                  const actorMeta = ACTOR_STYLE[entry.actor];
                  return (
                    <div
                      key={entry.id}
                      className="ds-land relative grid grid-cols-[24px_minmax(0,1fr)] items-start gap-2.5"
                    >
                      {section}
                      <ActorDot actor={entry.actor} projectId={projectId} userId={userId} />
                      <div className="flex min-w-0 flex-col gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                          <span className={cn("font-semibold", actorMeta.text)}>{actorMeta.name}</span>
                        </div>

                        {entry.tools
                          .filter((t) => t.status === "refused" || t.status === "withheld")
                          .map((t) => (
                            <p key={t.id} className="text-destructive text-xs">
                              Blocked · {t.subtitle || t.title}
                            </p>
                          ))}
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

                // Open ask/approval rendered in the docked Decision Card directly above the composer
                if (isOpenDecision && activeDecision && activeDecision.id === item.callId) {
                  return heading ? <div key={item.id}>{section}</div> : null;
                }

                // Resolved decisions show as "You" with green Studio4 pill row
                const displayActor: TimelineActor = isResolvedAsk || isResolvedApproval ? "you" : item.actor;
                const displayActorMeta = ACTOR_STYLE[displayActor];
                const headerWho = isOpenDecision ? `${actorMeta.name} asks you` : displayActorMeta.name;

                return (
                  <div
                    key={item.id}
                    id={isOpenDecision ? "decision-" + item.callId : undefined}
                    className="ds-land relative grid grid-cols-[24px_minmax(0,1fr)] items-start gap-2.5"
                  >
                    {section}
                    <ActorDot actor={displayActor} projectId={projectId} userId={userId} />

                    <div className="flex min-w-0 flex-col gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span
                          className={cn(
                            "font-semibold",
                            isOpenDecision ? "text-amber-800 dark:text-amber-300" : displayActorMeta.text,
                          )}
                        >
                          {headerWho} {entry.repeats && <Badge variant="secondary">{entry.repeats} events</Badge>}{" "}
                          {item.decidedAt && new Date(item.decidedAt).toLocaleString()}
                        </span>

                        {item.kind === "user_message" && item.queued && (
                          <Badge
                            variant="secondary"
                            className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-800 dark:text-amber-300"
                          >
                            queued
                          </Badge>
                        )}
                        {item.kind === "agent_message" && item.claim && (
                          <Badge
                            variant="secondary"
                            className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                          >
                            {item.claim}
                          </Badge>
                        )}
                      </div>

                      {item.kind === "user_message" && (
                        <div className="w-fit max-w-full rounded-2xl rounded-tl-md bg-muted px-3 py-2 text-[13px] text-foreground leading-relaxed">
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

                      {/* Open Ask fallback (only when not docked in the Decision Card above the composer) */}
                      {isAsk && item.state === "open" && (
                        <AskResearcherCard
                          item={item}
                          canWrite={canWrite}
                          submitting={submittingCallId === item.callId}
                          onAnswer={onAnswerAsk}
                        />
                      )}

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
                          <span className="min-w-0 font-medium leading-snug">
                            {formatResolvedApprovalSummary(item)}
                          </span>
                        </div>
                      )}

                      {/* Open Approval fallback (only when not docked in the Decision Card above the composer) */}
                      {isApproval && item.state === "open" && (
                        <ApprovalRequestCard
                          item={item}
                          canWrite={canWrite}
                          submitting={submittingCallId === item.callId}
                          onDecide={onDecideApproval}
                          onOpenPhase={onSelectPhaseCard}
                        />
                      )}

                      {item.kind === "critic_card" && (
                        <Button
                          variant="ghost"
                          size="sm"
                          type="button"
                          onClick={() => onSelectPhaseCard(item.artifactPhase, item.id)}
                          aria-pressed={selected}
                          className={cn(
                            "h-auto justify-start whitespace-normal flex w-full cursor-pointer flex-col gap-0.5 rounded-lg px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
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
                        </Button>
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
                              <Button
                                variant="ghost"
                                size="sm"
                                type="button"
                                onClick={() => onSelectPhaseCard(item.artifactPhase as WorkflowPhaseKey, item.id)}
                                className="h-auto justify-start whitespace-normal shrink-0 cursor-pointer font-medium text-[11px] text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                              >
                                Open
                              </Button>
                            )}
                          </div>
                          {item.detail && <span className="text-[11.5px] opacity-85">{item.detail}</span>}
                        </div>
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

              {/* All 9 phases done */}
              {allPhasesDone && !isWorking && (
                <div className="ml-8.5 flex flex-col gap-1 rounded-xl bg-emerald-500/10 p-3 text-emerald-900 ring-1 ring-emerald-500/30 dark:text-emerald-200">
                  <b className="font-semibold text-xs">Data stage handed off</b>
                  <span className="text-xs opacity-90">
                    All 9 phases are complete. Review any phase from the header switcher or explore further in Project
                    Explore.
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Jump to latest button when scrolled up */}
        {scrolledUp && (
          <div className="pointer-events-none absolute right-0 bottom-3 left-0 flex justify-center">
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
      </div>

      <div className="shrink-0">{composer}</div>
    </section>
  );
}
