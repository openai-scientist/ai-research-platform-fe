"use client";

import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  ActionBarPrimitive,
  AssistantRuntimeProvider,
  MessagePrimitive,
  ThreadPrimitive,
  useExternalStoreRuntime,
} from "@assistant-ui/react";
import { cn } from "cn";
import {
  AlertTriangle,
  ArrowDown,
  Check,
  ChevronDown,
  Copy,
  FileText,
  Info,
  PanelRightClose,
  PanelRightOpen,
  Play,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { WorkspaceStreamStatus } from "@/lib/api/services/dsw";

import { ChatUserBubble } from "../../../_components/chat-primitives";
import { DraftAnswerText } from "../../../explore/_components/explore-live-activity";
import { AgentBrandMark, AgentLiveActivity } from "./agent-live-activity";
import { type ComposerBridge, ComposerBridgeContext } from "./composer-bridge";
import { ComposerDecisionDock } from "./composer-decision-dock";
import type { DockedDecisionSpec } from "./sheet/sheet-decision-panel";
import type { SheetHoverPreview } from "./sheet/sheet-model";
import { type StewardContext, StewardContextTab } from "./steward-context";
import type { StudioPhase } from "./studio-model";
import { dswTone } from "./studio-tone";
import type {
  AgentTurnStatus,
  ApprovalRequestItem,
  AskQuestionItem,
  CanvasSelection,
  LiveThinkingStep,
  StreamingBuffer,
  SystemJobItem,
  TimelineActor,
  TimelineItem,
  TutorTimelineState,
} from "./timeline-reducer";
import {
  type GroupedTimelineEntry,
  groupTimelineEntries,
  SystemJobRow,
  ToolCallGroup,
  toolActionLabel,
} from "./tool-call-group";
import type { WorkflowPhaseKey } from "./workflow/types";

import "../../../explore/_components/explore.css";
import "./rail.css";

const INTERNAL_ID_TAG =
  /\s*\[(?:(?:finding|step|ver|version|datasetversion|check|artifact|doc|run|job)-[a-z0-9_-]+|column:[^\]]+)(?:\s*[;,]\s*(?:(?:finding|step|ver|version|datasetversion|check|artifact|doc|run|job)-[a-z0-9_-]+|column:[^\]]+))*\](?!\()/gi;

function isInternalWorkflowPrompt(text: string): boolean {
  const trimmed = text.trim();
  return (
    trimmed.includes("The question asked to the researcher:") ||
    trimmed.includes("The researcher's answer:") ||
    /^Work through (Understand|Survey|Diagnose|Treat|Explore|Verify|Validate|Handoff):/i.test(trimmed) ||
    /^Continue to (Understand|Survey|Diagnose|Treat|Explore|Verify|Validate|Handoff):/i.test(trimmed) ||
    /^Run Survey on this dataset:/i.test(trimmed) ||
    /^Complete Handoff:/i.test(trimmed) ||
    /^Propose missing column meanings, units and roles/i.test(trimmed) ||
    /^Use .+ and take it in through platform/i.test(trimmed)
  );
}

function stripInternalIds(text: string): string {
  return text.replace(INTERNAL_ID_TAG, "").replace(/[ \t]+([.,;:])/g, "$1");
}

function StewardTextPart({ text }: { text: string }) {
  return <DraftAnswerText text={stripInternalIds(text)} writing={false} animate={false} />;
}

const ACTOR_NAME: Record<TimelineActor, string> = {
  steward: "Steward",
  agent: "Data agent",
  critic: "Skeptic",
  you: "You",
};

function JobHistory({
  jobs,
  onOpen,
}: {
  jobs: SystemJobItem[];
  onOpen: (phase: WorkflowPhaseKey, id: string) => void;
}) {
  const latest = jobs[jobs.length - 1];
  const earlier = jobs.slice(0, -1);
  const failures = earlier.filter((job) => job.status === "failed").length;
  return (
    <div className="flex flex-col gap-1.5">
      {earlier.length > 0 && (
        <Collapsible className="group flex flex-col gap-1">
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm" className="h-auto w-fit gap-1.5 px-1 text-muted-foreground text-xs">
              <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" />
              {earlier.length} earlier {earlier.length === 1 ? "step" : "steps"}
              {failures ? ` · ${failures} failed` : ""}
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-1 border-l pl-3">
            {earlier.map((job) => (
              <SystemJobRow key={job.id} item={job} onSelectPhaseCard={onOpen} />
            ))}
          </CollapsibleContent>
        </Collapsible>
      )}
      <SystemJobRow item={latest} onSelectPhaseCard={onOpen} />
    </div>
  );
}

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

const NO_CONTEXT: StewardContext = { version: null, sealed: false, locks: [], review: "Copilot", pending: 0 };

/**
 * Finds trailing tool/job items belonging to the currently active turn so they can stream
 * inside `AgentLiveActivity` when `liveSteps` was not supplied by the reducer (e.g. fixtures).
 */
function trailingTurnItems(items: readonly TimelineItem[]): TimelineItem[] {
  let boundary = -1;
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const kind = items[i].kind;
    if (kind === "user_message" || kind === "agent_message" || kind === "ask_question" || kind === "approval_request") {
      boundary = i;
      break;
    }
  }
  return items.slice(boundary + 1);
}

/**
 * Right-side (~400px) workspace agent chat panel in VS Code Codex / Antigravity style:
 * - Clean full-width conversation stream with no repetitive avatar gutter or actor-name spam
 * - Explore-style live streaming thinking glyph, elapsed timer, and vertical step rail while working
 * - Decision / Ask User / Approval tray expanding smoothly upward from the bottom composer shell
 */
type ActivityRole = "agent" | "critic" | "system" | "you";

const ACTIVITY_ROLE_META: Record<ActivityRole, { initials: string; name: string; badge: string; nameClass: string }> = {
  agent: {
    initials: "Da",
    name: "Data agent",
    badge: "bg-sky-500/12 text-sky-700 ring-sky-500/25 dark:text-sky-300",
    nameClass: "text-sky-700 dark:text-sky-300",
  },
  critic: {
    initials: "Cr",
    name: "Critic",
    badge: "bg-violet-500/12 text-violet-700 ring-violet-500/25 dark:text-violet-300",
    nameClass: "text-violet-700 dark:text-violet-300",
  },
  system: {
    initials: "Sy",
    name: "System",
    badge: "bg-muted text-muted-foreground ring-foreground/10",
    nameClass: "text-foreground",
  },
  you: {
    initials: "You",
    name: "You",
    badge: "bg-amber-500/15 text-amber-800 ring-amber-500/30 dark:text-amber-300",
    nameClass: "text-amber-800 dark:text-amber-300",
  },
};

function ActivityFeed({
  items,
  isWorking,
  onSelectPhaseCard,
}: {
  items: readonly TimelineItem[];
  isWorking: boolean;
  onSelectPhaseCard: (phase: WorkflowPhaseKey, sourceId: string) => void;
}) {
  const [roleFilter, setRoleFilter] = useState<ActivityRole | null>(null);

  const entries = useMemo(() => {
    const rows: {
      id: string;
      seq: number;
      role: ActivityRole;
      text: string;
      phase?: WorkflowPhaseKey;
    }[] = [];

    items.forEach((item, idx) => {
      const seq = idx + 1;
      if (item.kind === "system_job") {
        rows.push({
          id: item.id,
          seq,
          role: "system",
          text: item.detail ? `${item.label} — ${item.detail}` : item.label,
          phase: item.artifactPhase ?? item.phase,
        });
      } else if (item.kind === "tool_card") {
        // Hide noisy pre-intake read probes that were refused or withheld by guardrails
        if (item.status === "refused" || item.status === "withheld") {
          return;
        }
        const label = toolActionLabel(item);
        const detail = item.subtitle && item.subtitle !== "Running…" ? stripInternalIds(item.subtitle) : "";
        rows.push({
          id: item.id,
          seq,
          role: item.actor === "critic" ? "critic" : "agent",
          text: detail && detail !== label ? `${label}: ${detail}` : label,
          phase: item.artifactPhase ?? item.phase,
        });
      } else if (item.kind === "critic_card") {
        rows.push({
          id: item.id,
          seq,
          role: "critic",
          text: stripInternalIds(item.subtitle || item.title),
          phase: item.artifactPhase,
        });
      } else if (item.kind === "decision_note") {
        rows.push({
          id: item.id,
          seq,
          role: "agent",
          text: item.detail ? `${item.title} — ${stripInternalIds(item.detail)}` : item.title,
          phase: item.phase,
        });
      } else if (item.kind === "approval_request" && item.state !== "open") {
        rows.push({
          id: item.id,
          seq,
          role: "you",
          text: `${item.state === "approved" ? "Approved" : "Rejected"} · ${item.title}`,
          phase: item.phase,
        });
      } else if (item.kind === "ask_question" && item.state === "answered") {
        rows.push({
          id: item.id,
          seq,
          role: "you",
          text: item.answerText ? `Answered: ${item.answerText}` : `Answered · ${item.question}`,
          phase: item.phase,
        });
      } else if (item.kind === "user_message") {
        const trimmed = item.text.trim();
        if (trimmed.startsWith("Your independent analysis is locked:")) {
          rows.push({
            id: item.id,
            seq,
            role: "critic",
            text: "Independent blind analysis locked for review",
            phase: item.phase,
          });
        } else if (
          trimmed.includes("The question asked to the researcher:") ||
          trimmed.includes("The researcher's answer:")
        ) {
          rows.push({
            id: item.id,
            seq,
            role: "critic",
            text: "Checking your answer against the dataset evidence",
            phase: item.phase,
          });
        } else {
          const cleanPrompt = stripInternalIds(
            trimmed
              .replace(/\nView:\s*[\s\S]*$/i, "")
              .replace(/\nDataset:\s*[\s\S]*$/i, "")
              .trim(),
          );
          rows.push({
            id: item.id,
            seq,
            role: "you",
            text: cleanPrompt || stripInternalIds(item.text),
            phase: item.phase,
          });
        }
      }
    });
    return rows;
  }, [items]);

  const filtered = roleFilter ? entries.filter((e) => e.role === roleFilter) : entries;
  const roles: ActivityRole[] = ["agent", "critic", "system", "you"];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Cast avatar filter bar (matches Research Run Activity aside) */}
      <div className="flex shrink-0 items-center gap-1.5 border-b px-3.5 py-2.5">
        {roles.map((r) => {
          const meta = ACTIVITY_ROLE_META[r];
          const active = roleFilter === r;
          const count = entries.filter((e) => e.role === r).length;
          return (
            <button
              key={r}
              type="button"
              title={`${meta.name} (${count})`}
              aria-pressed={active}
              onClick={() => setRoleFilter((cur) => (cur === r ? null : r))}
              className={cn(
                "grid size-7 cursor-pointer place-items-center rounded-full font-semibold text-[10px] ring-1 ring-inset transition-all",
                meta.badge,
                active ? "ring-2 ring-foreground" : roleFilter ? "opacity-40 hover:opacity-80" : "hover:brightness-95",
              )}
            >
              {meta.initials}
            </button>
          );
        })}
        {roleFilter && (
          <button
            type="button"
            onClick={() => setRoleFilter(null)}
            className="ml-auto cursor-pointer text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          >
            All ({entries.length})
          </button>
        )}
      </div>

      {/* Flat chronological multi-agent log */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 py-3">
        {filtered.length === 0 ? (
          <p className="py-10 text-center text-muted-foreground text-xs">
            {isWorking ? "Agents are starting…" : "No activity recorded yet."}
          </p>
        ) : (
          <ol className="flex flex-col gap-3.5">
            {filtered.map((entry) => {
              const meta = ACTIVITY_ROLE_META[entry.role];
              const body = (
                <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2.5">
                  <span
                    className={cn(
                      "mt-0.5 grid size-6 shrink-0 place-items-center rounded-full font-semibold text-[9.5px] ring-1 ring-inset",
                      meta.badge,
                    )}
                  >
                    {meta.initials}
                  </span>
                  <div className="min-w-0 text-xs">
                    <div className="flex items-baseline gap-1.5">
                      <span className={cn("font-semibold", meta.nameClass)}>{meta.name}</span>
                      <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">#{entry.seq}</span>
                    </div>
                    <p className="mt-0.5 break-words text-[12.5px] text-foreground/90 leading-snug">{entry.text}</p>
                  </div>
                </div>
              );
              return (
                <li key={entry.id}>
                  {entry.phase ? (
                    <button
                      type="button"
                      onClick={() => onSelectPhaseCard(entry.phase as WorkflowPhaseKey, entry.id)}
                      className="w-full cursor-pointer rounded-md p-1 -m-1 text-left transition-colors hover:bg-muted/40"
                    >
                      {body}
                    </button>
                  ) : (
                    body
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}

export function WorkspaceTimeline({
  projectId: _projectId,
  userId: _userId,
  studioPhase,
  items,
  streaming,
  turnStatus,
  activeActor,
  streamStatus,
  selection,
  liveSteps,
  turnStartedAtMs,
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
  focusDecision = false,
  setupChat = false,
  defaultCollapsed = false,
  decisionExtra,
  contextNode,
  storageKey = "dsw-steward-width",
  userTextOverrides,
  emptyWelcome,
  openRequest,
  tutor,
  completedCopy,
  readyCopy,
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
  /** Real backend progress steps streamed during the active turn (reasoning, plans, tools, jobs). */
  liveSteps?: readonly LiveThinkingStep[];
  /** Timestamp (ms) when the current active turn started, for the live thinking timer. */
  turnStartedAtMs?: number | null;
  /** Optional link to open the workspace's dataset version directly in Project Explore. */
  exploreHref?: string | null;
  canWrite: boolean;
  busyAgentAction: boolean;
  submittingCallId: string | null;
  allPhasesDone: boolean;
  hasAgentActivity: boolean;
  /** Active decision card docked onto the expanding composer tray. */
  activeDecision?: DockedDecisionSpec | null;
  /** Independent side-channel Tutor Q&A stream (`POST /workspaces/{id}/ask`, `role="tutor"`). */
  tutor?: TutorTimelineState;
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
  /** Additional decision context. */
  decisionExtra?: ReactNode;
  /** Replaces the run context content, e.g. with the setup context. */
  contextNode?: ReactNode;
  storageKey?: string;
  userTextOverrides?: ReadonlyMap<string, string>;
  emptyWelcome?: ReactNode;
  openRequest?: number;
  /** Open and focus a pending decision when arriving from a decision link. */
  focusDecision?: boolean;
  /** Start as the narrow rail (setup keeps the chat one click away). */
  setupChat?: boolean;
  defaultCollapsed?: boolean;
  completedCopy?: string;
  readyCopy?: { title: string; description: string; cta: string };
}) {
  void _projectId;
  void _userId;

  const [railTab, setRailTab] = useState<"chat" | "activity">("chat");
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  useEffect(() => {
    if (setupChat) return;
    const compact = window.matchMedia("(max-width: 63.999rem)");
    const collapseOnSmallScreen = () => {
      if (compact.matches) setCollapsed(true);
    };
    collapseOnSmallScreen();
    compact.addEventListener("change", collapseOnSmallScreen);
    return () => compact.removeEventListener("change", collapseOnSmallScreen);
  }, [setupChat]);
  const setupTrigger = useRef<HTMLButtonElement>(null);
  function closePanel() {
    setCollapsed(true);
    if (setupChat) requestAnimationFrame(() => setupTrigger.current?.focus());
  }
  useEffect(() => {
    if (openRequest) {
      setRailTab("chat");
      setCollapsed(false);
    }
  }, [openRequest]);

  const [panelWidth, setPanelWidth] = useState(400);
  const [maxPanelWidth, setMaxPanelWidth] = useState(600);
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(storageKey));
      if (saved >= 340 && saved <= 600) setPanelWidth(saved);
    } catch {
      /* Storage is optional. */
    }
  }, [storageKey]);
  useEffect(() => {
    if (collapsed || !panelRef.current?.parentElement) return;
    let parent = panelRef.current.parentElement;
    while (parent.parentElement && ["contents", "none"].includes(window.getComputedStyle(parent).display))
      parent = parent.parentElement;
    const observer = new ResizeObserver(() => {
      const explorerWidth =
        parent.querySelector<HTMLElement>('nav[aria-label="Workspace"]')?.getBoundingClientRect().width ?? 0;
      setMaxPanelWidth(Math.max(340, Math.min(600, parent.clientWidth - explorerWidth - 400)));
    });
    observer.observe(parent);
    return () => observer.disconnect();
  }, [collapsed]);

  const visibleWidth = Math.min(panelWidth, maxPanelWidth);
  const resizePanel = (width: number) => {
    const next = Math.max(340, Math.min(maxPanelWidth, width));
    setPanelWidth(next);
    try {
      localStorage.setItem(storageKey, String(next));
    } catch {
      /* Storage is optional. */
    }
  };

  const scrollRef = useRef<HTMLDivElement>(null);
  const focusedDecision = useRef<string | null>(null);

  const openAsk = useMemo<AskQuestionItem | null>(() => {
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const item = items[i];
      if (item.kind === "ask_question" && item.state === "open") return item;
    }
    return null;
  }, [items]);

  const openApproval = useMemo<ApprovalRequestItem | null>(() => {
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const item = items[i];
      if (item.kind === "approval_request" && item.state === "open") return item;
    }
    return null;
  }, [items]);

  const pendingId = activeDecision?.id ?? openAsk?.callId ?? openApproval?.callId ?? null;

  useEffect(() => {
    if (!focusDecision || !pendingId || focusedDecision.current === pendingId) return;
    setRailTab("chat");
    if (collapsed) {
      setCollapsed(false);
      return;
    }
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(`decision-${pendingId}`);
      if (!target) return;
      (
        target.querySelector<HTMLElement>(
          "button:not(:disabled):not([data-decision-toggle]), input:not(:disabled), textarea:not(:disabled)",
        ) ?? target
      ).focus({ preventScroll: true });
      focusedDecision.current = pendingId;
    });
    return () => cancelAnimationFrame(frame);
  }, [focusDecision, pendingId, collapsed]);

  const followingScrollRef = useRef(true);
  const [scrolledUp, setScrolledUp] = useState(false);

  const isWorking = turnStatus === "working" || turnStatus === "starting";
  const latestActor = activeActor ?? (isWorking ? "agent" : (items[items.length - 1]?.actor ?? "steward"));
  const effectiveTeamActive = latestActor === "critic" ? "critic" : latestActor === "steward" ? "steward" : "agent";

  // Fallback start timestamp when `turnStartedAtMs` isn't supplied (e.g. fixture scenes or checking phase)
  const isTrackingElapsed = isWorking || studioPhase === "checking";
  const [fallbackStartedAtMs, setFallbackStartedAtMs] = useState<number | null>(() =>
    isTrackingElapsed ? Date.now() : null,
  );
  useEffect(() => {
    if (isTrackingElapsed) {
      setFallbackStartedAtMs((current) => current ?? Date.now());
    } else {
      setFallbackStartedAtMs(null);
    }
  }, [isTrackingElapsed]);
  const effectiveStartedAtMs = turnStartedAtMs ?? fallbackStartedAtMs ?? Date.now();

  // Derive live thinking steps while working, avoiding duplicate static tool cards for the active turn.
  const { effectiveLiveSteps, suppressedLiveToolIds } = useMemo(() => {
    if (!isWorking) {
      return { effectiveLiveSteps: [] as LiveThinkingStep[], suppressedLiveToolIds: new Set<string>() };
    }
    const trailing = trailingTurnItems(items);
    const trailingToolIds = new Set(trailing.filter((i) => i.kind === "tool_card").map((i) => i.id));

    if (liveSteps && liveSteps.length > 0) {
      return { effectiveLiveSteps: liveSteps, suppressedLiveToolIds: trailingToolIds };
    }

    const derived: LiveThinkingStep[] = [];
    for (const item of trailing) {
      if (item.kind === "tool_card") {
        derived.push({
          id: item.id,
          callId: item.callId,
          kind: "tool",
          label: toolActionLabel(item),
          detail: item.subtitle && item.subtitle !== "Running…" ? item.subtitle : null,
          status: item.status === "running" ? "running" : item.status === "ran" ? "done" : "error",
          durationMs: item.durationMs,
          at: item.createdAt,
          phase: item.artifactPhase ?? item.phase,
          sourceId: item.id,
          clickable: item.clickable,
        });
      } else if (item.kind === "system_job") {
        derived.push({
          id: item.id,
          jobId: item.jobId,
          kind: "job",
          label: item.label,
          detail: item.detail,
          status: item.status === "queued" ? "running" : item.status === "failed" ? "error" : "done",
          at: item.createdAt,
          phase: item.artifactPhase ?? item.phase,
          sourceId: item.id,
          clickable: Boolean(item.artifactPhase),
        });
      }
    }
    return { effectiveLiveSteps: derived, suppressedLiveToolIds: trailingToolIds };
  }, [isWorking, items, liveSteps]);

  const activityCount = useMemo(
    () =>
      items.filter(
        (item) =>
          item.kind === "tool_card" ||
          item.kind === "system_job" ||
          item.kind === "critic_card" ||
          item.kind === "decision_note",
      ).length,
    [items],
  );

  const usingTutorChat = Boolean(!setupChat && railTab === "chat" && tutor);
  const chatIsWorking = usingTutorChat
    ? tutor?.turnStatus === "working" || tutor?.turnStatus === "starting"
    : isWorking;
  const chatStreaming = usingTutorChat ? (tutor?.streaming ?? null) : streaming;
  const chatLiveSteps = usingTutorChat ? (tutor?.liveSteps ?? []) : effectiveLiveSteps;
  const chatStartedAtMs = usingTutorChat ? (tutor?.turnStartedAtMs ?? Date.now()) : effectiveStartedAtMs;

  const lastTurnWasChat = useMemo(() => {
    if (usingTutorChat) return true;
    const lastUser = items.findLast((item) => item.kind === "user_message");
    return Boolean(lastUser && !isInternalWorkflowPrompt(lastUser.text));
  }, [items, usingTutorChat]);

  const visibleItems = useMemo(() => {
    if (usingTutorChat && tutor) {
      return [...tutor.items];
    }
    let inChatTurn = false;
    return items.filter((item) => {
      // Open ask_question / approval_request items expand from the composer dock rather than floating mid-stream.
      if ((item.kind === "ask_question" || item.kind === "approval_request") && item.state === "open") {
        return false;
      }
      // While working, active-turn tools stream live inside AgentLiveActivity rather than duplicating above it.
      if (item.kind === "tool_card" && suppressedLiveToolIds.has(item.id)) {
        return false;
      }
      if (setupChat) return true;

      if (railTab === "chat") {
        // Keep Chat strictly conversational: only real user-typed messages, Data agent replies to them, and turn errors.
        // Gate triggers (e.g. "Propose cleaning steps"), approvals, tool calls, and background steps live in Activity.
        if (item.kind === "user_message") {
          const isInternal = isInternalWorkflowPrompt(item.text);
          inChatTurn = !isInternal;
          return !isInternal;
        }
        if (item.kind === "agent_message") return inChatTurn && item.actor !== "critic";
        return false;
      }

      // Activity tab: full multi-agent log (Data agent tools, Critic checks, System jobs, phase summaries).
      return (
        item.kind === "tool_card" ||
        item.kind === "system_job" ||
        item.kind === "critic_card" ||
        item.kind === "decision_note" ||
        (item.kind === "agent_message" && item.actor === "critic")
      );
    });
  }, [items, suppressedLiveToolIds, setupChat, railTab, usingTutorChat, tutor]);

  const groupedEntries = useMemo(() => {
    const result: (GroupedTimelineEntry | { kind: "job_history"; jobs: SystemJobItem[] })[] = [];
    let pending: TimelineItem[] = [];
    const flush = () => {
      result.push(...groupTimelineEntries(pending));
      pending = [];
    };
    for (const item of visibleItems) {
      if (item.kind !== "system_job") {
        pending.push(item);
        continue;
      }
      flush();
      const previous = result.at(-1);
      if (previous?.kind === "job_history") previous.jobs.push(item);
      else result.push({ kind: "job_history", jobs: [item] });
    }
    flush();
    return result;
  }, [visibleItems]);

  const composerBridge = useRef<ComposerBridge | null>(null);
  const runtimeEntries = useMemo(() => {
    return groupedEntries.map((entry) => {
      if (entry.kind === "job_history") return { id: entry.jobs[0].id, entry, role: "assistant" as const, text: "" };
      if (entry.kind === "tool_group") return { id: entry.id, entry, role: "assistant" as const, text: "" };
      const item = entry.item;
      const role = item.kind === "user_message" ? ("user" as const) : ("assistant" as const);
      const original = item.kind === "user_message" || item.kind === "agent_message" ? item.text : "";
      const ordinal =
        item.kind === "user_message"
          ? items
              .slice(0, items.indexOf(item))
              .filter((previous) => previous.kind === "user_message" && previous.text === item.text).length
          : 0;
      const text =
        item.kind === "user_message"
          ? (userTextOverrides?.get(JSON.stringify([item.text, ordinal])) ?? original)
          : original;
      return { id: item.id, entry, role, text };
    });
  }, [groupedEntries, items, userTextOverrides]);

  const dispatchMessage = async (message: { content: readonly { type: string; text?: string }[] }) => {
    const text = message.content
      .filter((part) => part.type === "text")
      .map((part) => part.text ?? "")
      .join("");
    if (text.trim() && composerBridge.current && !composerBridge.current.disabled) composerBridge.current.submit(text);
  };

  // Adapted from assistant-ui ExternalStoreRuntime; DSW owns the event store.
  const runtime = useExternalStoreRuntime<(typeof runtimeEntries)[number]>({
    messages: runtimeEntries,
    isRunning: isWorking,
    convertMessage: (message) => ({ id: message.id, role: message.role, content: message.text }),
    onNew: dispatchMessage,
    onCancel: async () => {
      composerBridge.current?.stop();
    },
    queue: isWorking
      ? {
          items: [],
          steerItems: [],
          enqueue: (message) => {
            void dispatchMessage(message);
          },
          steer: (message) => {
            void dispatchMessage(message);
          },
          move: () => undefined,
          edit: () => undefined,
          remove: () => undefined,
        }
      : undefined,
  });

  const skeptic = activeDecision
    ? items.findLast((i) => i.kind === "critic_card" && i.artifactPhase === selection?.phase)
    : null;
  const skepticNote = skeptic?.kind === "critic_card" ? skeptic.subtitle : null;
  const selectedSourceId = selection?.sourceId ?? null;

  const lastKey = `${items.length}:${items[items.length - 1]?.id ?? ""}:${streaming?.text.length ?? 0}:${effectiveLiveSteps.length}`;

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

  const hasOpenDockDecision = Boolean(activeDecision || openAsk || openApproval);
  const showConversationStream =
    groupedEntries.length > 0 || chatStreaming !== null || chatIsWorking || (!usingTutorChat && allPhasesDone);

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ComposerBridgeContext.Provider value={composerBridge}>
        {collapsed && !setupChat && (
          <section
            aria-label="Steward panel, collapsed"
            className="flex shrink-0 items-center gap-2 border-t bg-sidebar p-1 lg:w-12 lg:flex-col lg:border-t-0 lg:border-l lg:p-2"
          >
            <Button
              variant="ghost"
              size="sm"
              className="lg:size-8"
              aria-label="Open assistant panel"
              onClick={() => {
                setRailTab("chat");
                setCollapsed(false);
              }}
            >
              <PanelRightOpen />
              <span className="lg:hidden">{context.pending ? "Review decision" : "Assistant"}</span>
            </Button>
            <AgentBrandMark actor={effectiveTeamActive} working={isWorking} />
            {context.pending > 0 && (
              <Badge
                aria-label={`${context.pending} waiting for you`}
                className="bg-amber-500/15 text-amber-800 dark:text-amber-300"
              >
                {context.pending}
              </Badge>
            )}
          </section>
        )}
        {setupChat && collapsed && (
          <div className="col-start-2 row-start-1 flex items-start border-b bg-background py-3 pr-3 md:pr-5">
            <Button
              ref={setupTrigger}
              variant="outline"
              aria-label="Ask Steward"
              onClick={() => {
                setCollapsed(false);
                requestAnimationFrame(() => panelRef.current?.querySelector("textarea")?.focus());
              }}
            >
              {isWorking ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <Sparkles data-icon="inline-start" className={dswTone.analysisIcon} />
              )}
              <span className="hidden sm:inline">Ask Steward</span>
              <span className="sm:hidden">Ask</span>
              {context.pending > 0 && (
                <Badge variant="secondary" className={dswTone.attention}>
                  {context.pending}
                </Badge>
              )}
            </Button>
          </div>
        )}
        <section
          data-setup-chat={setupChat && !collapsed ? "open" : undefined}
          ref={panelRef}
          aria-label="Workspace timeline"
          style={{ "--steward-width": `${visibleWidth}px` } as React.CSSProperties}
          className={cn(
            "fixed inset-0 z-50 flex h-dvh min-h-0 w-full flex-col bg-background lg:relative lg:inset-auto lg:z-auto lg:h-full lg:w-(--steward-width) lg:flex-none lg:border-l",
            setupChat && "col-start-2 row-span-2 row-start-1 bg-muted/30 max-lg:bg-background",
            collapsed && "hidden",
          )}
        >
          {/* biome-ignore lint/a11y/useSemanticElements: the interactive splitter supports keyboard and pointer resizing */}
          <div
            role="separator"
            aria-label="Resize Steward panel"
            aria-orientation="vertical"
            aria-valuemin={340}
            aria-valuemax={maxPanelWidth}
            aria-valuenow={visibleWidth}
            tabIndex={0}
            className="absolute inset-y-0 left-0 z-10 hidden w-2 -translate-x-1/2 cursor-col-resize touch-none outline-none hover:bg-primary/20 focus-visible:bg-primary/30 lg:block"
            onKeyDown={(event) => {
              if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                event.preventDefault();
                resizePanel(visibleWidth + (event.key === "ArrowLeft" ? 16 : -16));
              }
            }}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId))
                resizePanel((panelRef.current?.getBoundingClientRect().right ?? event.clientX) - event.clientX);
            }}
          />

          {/* Compact IDE-style header row with Chat / Activity tabs */}
          <div
            className={cn(
              "flex shrink-0 items-center gap-1.5 border-b px-3",
              setupChat ? "min-h-14 bg-card py-2" : "h-10",
            )}
          >
            {setupChat ? (
              <div className="flex min-w-0 items-center gap-2">
                {isWorking && (
                  <span className="relative flex size-2 shrink-0" aria-hidden="true">
                    <span className="absolute inline-flex size-full animate-ping rounded-full bg-sky-500 opacity-75" />
                    <span className="relative inline-flex size-2 rounded-full bg-sky-500" />
                  </span>
                )}
                <strong className="truncate font-semibold text-sm">{ACTOR_NAME[effectiveTeamActive]}</strong>
                <span className="shrink-0 text-muted-foreground text-xs">· Setup assistant</span>
              </div>
            ) : (
              <div className="flex h-full items-center gap-4 text-xs" role="tablist" aria-label="Agent panel view">
                <button
                  type="button"
                  role="tab"
                  aria-selected={railTab === "chat"}
                  onClick={() => setRailTab("chat")}
                  className={cn(
                    "-mb-px flex h-full cursor-pointer items-center gap-1.5 border-b-2 font-medium transition-colors",
                    railTab === "chat"
                      ? "border-foreground text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span>Chat</span>
                  {hasOpenDockDecision && railTab !== "chat" && (
                    <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />
                  )}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={railTab === "activity"}
                  onClick={() => setRailTab("activity")}
                  className={cn(
                    "-mb-px flex h-full cursor-pointer items-center gap-1.5 border-b-2 font-medium transition-colors",
                    railTab === "activity"
                      ? "border-foreground text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {isWorking && (
                    <span className="relative flex size-1.5 shrink-0" aria-hidden="true">
                      <span className="absolute inline-flex size-full animate-ping rounded-full bg-sky-500 opacity-75" />
                      <span className="relative inline-flex size-1.5 rounded-full bg-sky-500" />
                    </span>
                  )}
                  <span>Activity</span>
                  {activityCount > 0 && (
                    <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">{activityCount}</span>
                  )}
                </button>
              </div>
            )}
            <span className="ml-auto flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
              {streamStatus === "reconnecting" && (
                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
                  <Spinner className="size-2.5" />
                  Reconnecting
                </span>
              )}
            </span>
            {context.pending > 0 && (
              <Badge
                aria-label={`${context.pending} waiting for you`}
                variant="secondary"
                className={dswTone.attention}
              >
                {context.pending}
              </Badge>
            )}
            <Popover>
              <Tooltip>
                <TooltipTrigger asChild>
                  <PopoverTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label="Workspace context">
                      <Info />
                    </Button>
                  </PopoverTrigger>
                </TooltipTrigger>
                <TooltipContent>Workspace context</TooltipContent>
              </Tooltip>
              <PopoverContent align="end" className="max-h-[70vh] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto">
                <PopoverTitle>Workspace context</PopoverTitle>
                {contextNode ?? <StewardContextTab context={context} />}
              </PopoverContent>
            </Popover>
            <Button variant="ghost" size="icon-sm" aria-label="Collapse Steward panel" onClick={closePanel}>
              {setupChat ? <X /> : <PanelRightClose />}
            </Button>
          </div>

          {controls}

          {/* Activity tab: clean multi-agent log matching Research Run (no chat composer) */}
          {!setupChat && railTab === "activity" ? (
            <ActivityFeed items={items} isWorking={isWorking} onSelectPhaseCard={onSelectPhaseCard} />
          ) : (
            /* Scrollable conversation stream + unified expanding composer dock */
            <ThreadPrimitive.Root className="relative flex min-h-0 flex-1 flex-col">
              <div className="relative flex min-h-0 flex-1 flex-col">
                <ThreadPrimitive.Viewport
                  autoScroll={false}
                  ref={scrollRef}
                  onScroll={handleScroll}
                  className={cn(
                    "relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 py-3.5",
                    setupChat && "px-4 py-5",
                  )}
                >
                  {decisionExtra}
                  {emptyWelcome && !streaming && !isWorking && !hasOpenDockDecision && (
                    <ThreadPrimitive.Empty>{emptyWelcome}</ThreadPrimitive.Empty>
                  )}
                  {!emptyWelcome && studioPhase === "empty" && items.length === 0 && (
                    <Empty className="min-h-full rounded-none border-0 bg-transparent p-6">
                      <EmptyHeader>
                        <EmptyTitle>No dataset selected</EmptyTitle>
                        <EmptyDescription className="max-w-xs text-xs">
                          Choose a dataset on the left or describe what you need below. The data agent&apos;s work will
                          appear here.
                        </EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  )}

                  {!emptyWelcome && studioPhase === "checking" && items.length === 0 && (
                    <div className="rounded-xl bg-sky-500/8 px-3 py-2.5 ring-1 ring-sky-500/20">
                      <AgentLiveActivity
                        startedAtMs={effectiveStartedAtMs}
                        steps={[
                          {
                            id: "checking-dataset",
                            kind: "job",
                            label: "Checking dataset…",
                            status: "running",
                            at: "",
                          },
                        ]}
                      />
                    </div>
                  )}

                  {!emptyWelcome && studioPhase === "ready" && !hasAgentActivity && items.length === 0 && (
                    <div className="flex flex-col gap-2.5 rounded-xl bg-card p-3.5 shadow-2xs ring-1 ring-foreground/10">
                      <div className="flex items-center gap-2">
                        <span className="grid size-7 place-items-center rounded-lg bg-sky-500/12 text-sky-700 dark:text-sky-300">
                          <Sparkles className="size-3.5" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="font-semibold text-foreground text-xs">
                            {readyCopy?.title ?? "Dataset ready for the data agent"}
                          </p>
                          <p className="text-[11.5px] text-muted-foreground">
                            {readyCopy?.description ??
                              "The agent works through all 9 phases and stops whenever a call is yours."}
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
                          {readyCopy?.cta ?? "Start the data agent"}
                        </Button>
                      ) : (
                        <p className="text-[11.5px] text-muted-foreground">A project writer can start the agent.</p>
                      )}
                      {exploreHref && (
                        <a href={exploreHref} className="text-xs underline underline-offset-4">
                          Ask about this data in Explore →
                        </a>
                      )}
                    </div>
                  )}

                  {usingTutorChat && groupedEntries.length === 0 && !chatIsWorking && !chatStreaming && (
                    <div className="flex flex-col gap-1.5 px-1 py-4 text-xs text-muted-foreground">
                      <p className="font-medium text-foreground">Workspace tutor</p>
                      <p className="leading-relaxed">
                        Ask about this dataset, phase, or an open decision. Answers stay in this side chat and never
                        steer or pause the active run.
                      </p>
                    </div>
                  )}

                  {showConversationStream && (
                    <div className="relative flex flex-col gap-3 pb-4">
                      <ThreadPrimitive.Messages>
                        {({ message }) => {
                          const runtimeEntry = runtimeEntries.find((entry) => entry.id === message.id);
                          if (!runtimeEntry) return null;

                          const entry = runtimeEntry.entry;
                          if (entry.kind === "job_history")
                            return (
                              <div key={entry.jobs[0].id} className="min-w-0">
                                {entry.jobs
                                  .filter(
                                    (job) => job.phase && items.find((item) => item.phase === job.phase)?.id === job.id,
                                  )
                                  .map((job) => (
                                    <span key={job.id} id={`thread-${job.phase}`} />
                                  ))}
                                <JobHistory jobs={entry.jobs} onOpen={onSelectPhaseCard} />
                              </div>
                            );

                          if (entry.kind === "tool_group") {
                            return (
                              <div key={entry.id} className="ds-land relative flex min-w-0 flex-col gap-1">
                                {entry.phase &&
                                  items.find((item) => item.phase === entry.phase)?.id === entry.tools[0].id && (
                                    <span id={`thread-${entry.phase}`} />
                                  )}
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
                            );
                          }

                          const { item } = entry;
                          const selected = isItemSelected(item);
                          const isResolvedAsk = item.kind === "ask_question" && item.state === "answered";
                          const isResolvedApproval = item.kind === "approval_request" && item.state !== "open";
                          const phaseAnchor =
                            item.phase && items.find((first) => first.phase === item.phase)?.id === item.id ? (
                              <span id={`thread-${item.phase}`} className="sr-only" />
                            ) : null;

                          if (item.kind === "user_message") {
                            return (
                              <div key={item.id} className="ds-land flex min-w-0 flex-col items-end gap-1">
                                {phaseAnchor}
                                {item.queued && (
                                  <Badge variant="secondary" className={dswTone.analysis}>
                                    Queued
                                  </Badge>
                                )}
                                <MessagePrimitive.Root className="flex w-full justify-end">
                                  <ChatUserBubble className="max-w-[85%] rounded-2xl bg-muted px-3.5 py-2.5 text-[13.5px] leading-relaxed">
                                    <MessagePrimitive.Parts />
                                  </ChatUserBubble>
                                </MessagePrimitive.Root>
                              </div>
                            );
                          }

                          if (item.kind === "agent_message") {
                            return (
                              <div key={item.id} className="ds-land flex min-w-0 flex-col gap-1.5">
                                {phaseAnchor}
                                {(item.actor === "critic" || item.claim) && (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {item.actor === "critic" && (
                                      <Badge
                                        variant="secondary"
                                        className="h-5 bg-orange-500/12 px-1.5 font-medium text-[10.5px] text-orange-700 dark:text-orange-300"
                                      >
                                        Skeptic
                                      </Badge>
                                    )}
                                    {item.claim && (
                                      <Badge variant="secondary" className={dswTone.analysis}>
                                        {item.claim}
                                      </Badge>
                                    )}
                                  </div>
                                )}
                                <MessagePrimitive.Root className="flex min-w-0 flex-col gap-1">
                                  <MessagePrimitive.Parts
                                    components={{
                                      Text: StewardTextPart,
                                    }}
                                  />
                                  <ActionBarPrimitive.Root className="flex items-center gap-1 pt-0.5">
                                    <ActionBarPrimitive.Copy asChild>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="xs"
                                        className="group h-6 gap-1 px-1.5 text-muted-foreground text-xs hover:text-foreground"
                                      >
                                        <Copy className="size-3 group-data-[copied=true]:hidden" aria-hidden="true" />
                                        <Check
                                          className="hidden size-3 text-emerald-600 group-data-[copied=true]:inline dark:text-emerald-400"
                                          aria-hidden="true"
                                        />
                                        <span className="group-data-[copied=true]:hidden">Copy</span>
                                        <span className="hidden group-data-[copied=true]:inline">Copied</span>
                                      </Button>
                                    </ActionBarPrimitive.Copy>
                                  </ActionBarPrimitive.Root>
                                </MessagePrimitive.Root>
                              </div>
                            );
                          }

                          if (isResolvedAsk) {
                            return (
                              <div
                                key={item.id}
                                className="ds-land flex min-w-0 items-start gap-2 rounded-lg bg-emerald-500/8 px-2.5 py-1.5 text-emerald-900 text-xs ring-1 ring-emerald-500/20 dark:text-emerald-200"
                              >
                                {phaseAnchor}
                                <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                                <span className="min-w-0 leading-snug">
                                  <b className="font-medium">{formatResolvedAskSummary(item)}</b>
                                </span>
                              </div>
                            );
                          }

                          if (isResolvedApproval) {
                            return (
                              <div
                                key={item.id}
                                className={cn(
                                  "ds-land flex min-w-0 items-start gap-2 rounded-lg px-2.5 py-1.5 text-xs ring-1",
                                  item.state === "approved"
                                    ? "bg-emerald-500/8 text-emerald-900 ring-emerald-500/20 dark:text-emerald-200"
                                    : "bg-destructive/10 text-destructive ring-destructive/25",
                                )}
                              >
                                {phaseAnchor}
                                {item.state === "approved" ? (
                                  <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                                ) : (
                                  <X className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                                )}
                                <span className="min-w-0 font-medium leading-snug">
                                  {formatResolvedApprovalSummary(item)}
                                </span>
                              </div>
                            );
                          }

                          if (item.kind === "critic_card") {
                            return (
                              <div key={item.id} className="ds-land min-w-0">
                                {phaseAnchor}
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  type="button"
                                  onClick={() => onSelectPhaseCard(item.artifactPhase, item.id)}
                                  aria-pressed={selected}
                                  className={cn(
                                    "flex h-auto w-full cursor-pointer flex-col items-stretch justify-start gap-0.5 whitespace-normal rounded-lg px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                                    selected
                                      ? "bg-sky-500/12 ring-[1.5px] ring-sky-500/60"
                                      : "bg-muted/35 ring-1 ring-border/80 hover:bg-muted/60",
                                  )}
                                >
                                  <span className="flex items-center justify-between gap-2">
                                    <span className="flex min-w-0 items-center gap-1.5">
                                      <span className="shrink-0 font-semibold text-[11px] text-orange-700 dark:text-orange-300">
                                        Skeptic
                                      </span>
                                      <span className="truncate font-medium text-foreground text-xs">{item.title}</span>
                                    </span>
                                    <span className="shrink-0 font-medium text-[11px] text-sky-700 dark:text-sky-300">
                                      Open
                                    </span>
                                  </span>
                                  <span className="text-[11.5px] text-muted-foreground leading-snug">
                                    {item.subtitle}
                                  </span>
                                </Button>
                              </div>
                            );
                          }

                          if (item.kind === "system_job") {
                            return (
                              <div key={item.id} className="ds-land min-w-0">
                                {phaseAnchor}
                                <SystemJobRow item={item} onSelectPhaseCard={onSelectPhaseCard} />
                              </div>
                            );
                          }

                          if (item.kind === "decision_note") {
                            const isMuted = item.tone === "muted";
                            return (
                              <div
                                key={item.id}
                                className={cn(
                                  "ds-land flex min-w-0 flex-col gap-0.5 text-xs",
                                  isMuted ? "px-1 py-1 text-foreground/90" : "rounded-lg border px-2.5 py-2",
                                  item.tone === "positive" &&
                                    "border-emerald-500/20 bg-emerald-500/8 text-emerald-900 dark:text-emerald-200",
                                  item.tone === "warning" &&
                                    "border-amber-500/25 bg-amber-500/8 text-amber-900 dark:text-amber-200",
                                  item.tone === "error" && "border-destructive/30 bg-destructive/10 text-destructive",
                                )}
                              >
                                {phaseAnchor}
                                <div className="flex items-center justify-between gap-2">
                                  <span className="flex min-w-0 items-center gap-1.5 font-medium">
                                    {item.tone === "positive" && (
                                      <Check className="size-3.5 shrink-0" aria-hidden="true" />
                                    )}
                                    {item.tone === "warning" && (
                                      <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                                    )}
                                    {item.tone === "error" && (
                                      <ShieldAlert className="size-3.5 shrink-0" aria-hidden="true" />
                                    )}
                                    {item.tone === "muted" && (
                                      <FileText
                                        className="size-3.5 shrink-0 text-muted-foreground"
                                        aria-hidden="true"
                                      />
                                    )}
                                    <span className="min-w-0 truncate">{item.title}</span>
                                    {entry.repeats && (
                                      <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                                        {entry.repeats}
                                      </Badge>
                                    )}
                                  </span>
                                  {item.artifactPhase && (
                                    <Button
                                      variant="ghost"
                                      size="xs"
                                      type="button"
                                      onClick={() => onSelectPhaseCard(item.artifactPhase as WorkflowPhaseKey, item.id)}
                                      className="h-auto shrink-0 cursor-pointer px-1 py-0 font-medium text-[11px] text-sky-700 hover:text-sky-800 dark:text-sky-300"
                                    >
                                      Open
                                    </Button>
                                  )}
                                </div>
                                {item.detail && (
                                  <span className="pl-5 text-[11.5px] text-muted-foreground leading-snug">
                                    {item.detail}
                                  </span>
                                )}
                              </div>
                            );
                          }

                          return null;
                        }}
                      </ThreadPrimitive.Messages>

                      {/* Live thinking (collapsed by default in Chat — click to expand steps) + smooth streaming reply */}
                      {(setupChat === true || lastTurnWasChat) && (chatIsWorking || chatStreaming !== null) && (
                        <div className="flex min-w-0 flex-col gap-3">
                          {chatIsWorking && (
                            <AgentLiveActivity
                              startedAtMs={chatStartedAtMs}
                              steps={chatLiveSteps}
                              writing={Boolean(chatStreaming?.text)}
                              stopping={busyAgentAction}
                              defaultCollapsed={!setupChat}
                              onSelectPhaseCard={onSelectPhaseCard}
                            />
                          )}
                          {chatStreaming && chatStreaming.text.length > 0 && (
                            <div className="min-w-0">
                              <DraftAnswerText text={stripInternalIds(chatStreaming.text)} writing animate />
                            </div>
                          )}
                        </div>
                      )}

                      {/* All 9 phases done */}
                      {allPhasesDone && !isWorking && (
                        <div className="flex flex-col gap-1 rounded-xl bg-emerald-500/10 p-3 text-emerald-900 ring-1 ring-emerald-500/30 dark:text-emerald-200">
                          <b className="font-semibold text-xs">
                            {completedCopy ? "Question stage complete" : "Data stage handed off"}
                          </b>
                          <span className="text-xs opacity-90">
                            {completedCopy ??
                              "All 9 phases are complete. Review any phase or continue in Project Explore."}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </ThreadPrimitive.Viewport>

                {/* Jump to latest circular button (matching Codex VS Code) */}
                {scrolledUp && (
                  <div className="pointer-events-none absolute right-0 bottom-3 left-0 flex justify-center">
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="secondary"
                      aria-label="Jump to latest"
                      onClick={jumpToLatest}
                      className="pointer-events-auto size-7 rounded-full border border-border bg-background/95 shadow-sm hover:bg-muted"
                    >
                      <ArrowDown className="size-3.5" />
                    </Button>
                  </div>
                )}
              </div>

              {/* Decisions stay beside the canvas */}
              <ComposerDecisionDock
                activeDecision={activeDecision}
                openAsk={openAsk}
                openApproval={openApproval}
                skepticNote={skepticNote}
                canWrite={canWrite && !collapsed}
                submittingCallId={submittingCallId}
                setupChat={setupChat}
                onHoverPreview={onHoverPreview}
                onAnswerAsk={onAnswerAsk}
                onDecideApproval={onDecideApproval}
                composer={composer}
              />
            </ThreadPrimitive.Root>
          )}
        </section>
      </ComposerBridgeContext.Provider>
    </AssistantRuntimeProvider>
  );
}
