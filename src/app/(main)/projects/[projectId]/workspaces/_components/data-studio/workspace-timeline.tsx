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
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  Info,
  Play,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { createPortal } from "react-dom";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogClose, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { WorkspaceStreamStatus } from "@/lib/api/services/dsw";

import { ChatUserBubble } from "../../../_components/chat-primitives";
import { DraftAnswerText } from "../../../explore/_components/explore-live-activity";
import { StudioAgentTabs, StudioAside, useStudioPanel } from "../studio-layout";
import { AgentLiveActivity } from "./agent-live-activity";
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
  PauseExplanation,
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
import { tutorReadableText } from "./tutor-readable-text";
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
    /^Your independent analysis is locked:/i.test(trimmed) ||
    /^The Workspace's original inputs/i.test(trimmed) ||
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

const RAIL_ANSWER_TEXT_CLASS = "text-[13.5px] leading-relaxed sm:text-[13.5px]";

function StewardTextPart({ text }: { text: string }) {
  return (
    <DraftAnswerText
      text={stripInternalIds(text)}
      writing={false}
      animate={false}
      fadeWords={false}
      className={RAIL_ANSWER_TEXT_CLASS}
    />
  );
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

function activityRows(items: readonly TimelineItem[]) {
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
}

function activityRole(role: ActivityRole, agentLabel: string) {
  return role === "agent"
    ? {
        ...ACTIVITY_ROLE_META.agent,
        name: agentLabel,
        initials: agentLabel
          .split(" ")
          .map((word) => word[0])
          .join(""),
      }
    : ACTIVITY_ROLE_META[role];
}
const roles: ActivityRole[] = ["you", "agent", "critic", "system"];
type ActivityRows = ReturnType<typeof activityRows>;

function deriveWorkingStatus({
  liveSteps,
  entries,
  workingRole,
  streamingText,
  currentStep,
}: {
  liveSteps: readonly LiveThinkingStep[];
  entries: ActivityRows;
  workingRole: ActivityRole;
  streamingText?: string;
  currentStep?: string;
}): { line: string; badge: string } {
  const step = liveSteps.findLast((s) => s.status === "running") ?? liveSteps.at(-1) ?? null;
  const cleanStream = streamingText ? stripInternalIds(streamingText).replace(/\s+/g, " ").trim() : "";
  const roleActivity = entries.findLast((entry) => entry.role === workingRole);
  const latestActivity = entries.at(-1);

  let line: string;
  if (step) {
    const label = stripInternalIds(step.label).trim();
    const detail = step.detail ? stripInternalIds(step.detail).trim() : "";
    line = detail && detail.toLowerCase() !== label.toLowerCase() ? `${label} · ${detail}` : label;
  } else if (cleanStream) {
    line = cleanStream;
  } else if (roleActivity?.text) {
    line = roleActivity.text;
  } else if (latestActivity?.text) {
    line = latestActivity.text;
  } else {
    line = currentStep ? `Preparing ${currentStep}…` : "Starting next step…";
  }

  const probe = `${step?.label ?? ""} ${line}`;
  let badge: string;
  if (/\b(conclude|check|audit|critic|contradict)\b/i.test(probe)) badge = "Checking";
  else if (/\b(review|skeptic)\b/i.test(probe)) badge = "Reviewing";
  else if (/\b(search|catalog|candidate)\b/i.test(probe)) badge = "Searching";
  else if (/\b(read|skill|document|guide|load)\b/i.test(probe)) badge = "Reading";
  else if (/\b(seal|intake|ingest)\b/i.test(probe)) badge = "Intake";
  else if (/\b(meaning|role|dictionary|context|unit)\b/i.test(probe)) badge = "Mapping";
  else if (/\b(survey|profile)\b/i.test(probe)) badge = "Profiling";
  else if (/\b(diagnos|finding|coverage|outlier|range)\b/i.test(probe)) badge = "Diagnosing";
  else if (/\b(treat|clean|recipe|preview|step)\b/i.test(probe)) badge = "Cleaning";
  else if (/\b(explor|eda|chart|feature|pattern|multiverse)\b/i.test(probe)) badge = "Exploring";
  else if (/\b(verif|validat|compar)\b/i.test(probe)) badge = "Validating";
  else if (/\b(handoff|timing|publish)\b/i.test(probe)) badge = "Handoff";
  else if (cleanStream) badge = "Writing";
  else badge = currentStep && currentStep.length > 0 ? currentStep : "Active";

  return { line, badge };
}

function StudioRoster({
  entries,
  agentLabel,
  working,
  action,
  workingBadge,
  decision,
  agentStatus,
  idle,
}: {
  entries: ActivityRows;
  agentLabel: string;
  working: ActivityRole | null;
  action: string;
  workingBadge?: string;
  decision: boolean;
  agentStatus?: string;
  idle: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="px-1 font-medium text-[11px] text-muted-foreground">Team status</p>
      <ul className="flex flex-col gap-1 rounded-xl border border-border/70 bg-background p-1.5 shadow-2xs">
        {roles.map((role) => {
          const meta = activityRole(role, agentLabel);
          const last = entries.findLast((entry) => entry.role === role);
          const isYouTurn = role === "you" && decision;
          const isAgentWorking = role === working;
          const on = isAgentWorking || isYouTurn;
          if (!last && !on && role !== "agent" && role !== "you") return null;
          let line = last?.text ?? (role === "you" ? "No decision pending" : idle);
          if (role === "agent" && agentStatus) line = agentStatus;
          if (isAgentWorking) line = action;
          if (isYouTurn) line = "Waiting for your review.";
          const isCriticWorking = isAgentWorking && role === "critic";
          return (
            <li
              key={role}
              className={cn(
                "grid grid-cols-[30px_minmax(0,1fr)] items-start gap-2.5 rounded-lg px-2.5 py-2 transition-colors",
                isYouTurn && "bg-amber-500/10 ring-1 ring-amber-500/25 dark:bg-amber-400/12 dark:ring-amber-400/25",
                isAgentWorking &&
                  (isCriticWorking
                    ? "bg-violet-500/10 ring-1 ring-violet-500/25 dark:bg-violet-400/12 dark:ring-violet-400/25"
                    : "bg-sky-500/10 ring-1 ring-sky-500/25 dark:bg-sky-400/12 dark:ring-sky-400/25"),
              )}
            >
              <span className="relative mt-0.5 grid size-[30px] place-items-center" aria-hidden>
                {isAgentWorking && (
                  <>
                    <motion.span
                      className={cn(
                        "pointer-events-none absolute inset-0 rounded-full ring-2 motion-reduce:hidden",
                        isCriticWorking ? "ring-violet-500/65" : "ring-sky-500/65",
                      )}
                      initial={{ scale: 1, opacity: 0.7 }}
                      animate={{ scale: 1.55, opacity: 0 }}
                      transition={{ duration: 1.4, repeat: Number.POSITIVE_INFINITY, ease: "easeOut" }}
                    />
                    <motion.span
                      className={cn(
                        "pointer-events-none absolute inset-0 rounded-full ring-2 motion-reduce:hidden",
                        isCriticWorking ? "ring-violet-500/45" : "ring-sky-500/45",
                      )}
                      initial={{ scale: 1, opacity: 0.55 }}
                      animate={{ scale: 1.55, opacity: 0 }}
                      transition={{ duration: 1.4, delay: 0.7, repeat: Number.POSITIVE_INFINITY, ease: "easeOut" }}
                    />
                  </>
                )}
                <span
                  className={cn(
                    "relative z-10 grid size-[30px] place-items-center rounded-full font-semibold text-[10px] ring-1 ring-inset",
                    meta.badge,
                  )}
                >
                  {meta.initials}
                </span>
              </span>
              <span className="min-w-0">
                <span className="flex items-center justify-between gap-2">
                  <span className={cn("truncate font-medium text-[13px]", on ? meta.nameClass : "text-foreground")}>
                    {meta.name}
                  </span>
                  {isYouTurn && (
                    <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 font-medium text-[10px] text-amber-800 dark:text-amber-300">
                      Your turn
                    </span>
                  )}
                  {isAgentWorking && (
                    <span
                      className={cn(
                        "shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 font-medium text-[10px]",
                        isCriticWorking
                          ? "bg-violet-500/15 text-violet-800 dark:text-violet-300"
                          : "bg-sky-500/15 text-sky-800 dark:text-sky-300",
                      )}
                    >
                      {workingBadge && workingBadge.length > 0 ? workingBadge : "Active"}
                    </span>
                  )}
                </span>
                <span
                  title={line}
                  className={cn(
                    "mt-0.5 block text-muted-foreground text-xs leading-snug [overflow-wrap:anywhere]",
                    on ? "line-clamp-3" : "line-clamp-1",
                  )}
                >
                  {line}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ActivityFeed({
  entries,
  agentLabel,
  isWorking,
  onSelectPhaseCard,
}: {
  entries: ActivityRows;
  agentLabel: string;
  isWorking: boolean;
  onSelectPhaseCard: (phase: WorkflowPhaseKey, sourceId: string) => void;
}) {
  const [roleFilter, setRoleFilter] = useState<ActivityRole | null>(null);
  const filtered = roleFilter ? entries.filter((entry) => entry.role === roleFilter) : entries;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-1.5 border-b px-3.5 py-2.5">
        {roles.map((r) => {
          const meta = activityRole(r, agentLabel);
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
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 py-3">
        {filtered.length === 0 ? (
          <p className="py-10 text-center text-muted-foreground text-xs">
            {isWorking ? "Agents are starting…" : "No activity recorded yet."}
          </p>
        ) : (
          <ol className="flex flex-col gap-3.5">
            {filtered.map((entry) => {
              const meta = activityRole(entry.role, agentLabel);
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

// Each channel owns its draft, running state and submit callback.
type RailMessage = { id: string; role: "user" | "assistant"; text: string };
const EMPTY_MESSAGES: RailMessage[] = [];
function useRailRuntime(runtimeEntries: RailMessage[], isWorking: boolean) {
  const composerBridge = useRef<ComposerBridge | null>(null);
  const dispatchMessage = async (message: { content: readonly { type: string; text?: string }[] }) => {
    const text = message.content
      .filter((part) => part.type === "text")
      .map((part) => part.text ?? "")
      .join("");
    if (text.trim() && composerBridge.current && !composerBridge.current.disabled) composerBridge.current.submit(text);
  };

  // Adapted from assistant-ui ExternalStoreRuntime; DSW owns the event store.
  const runtime = useExternalStoreRuntime<RailMessage>({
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

  return { runtime, composerBridge };
}

export function useOpenDecisions(items: readonly TimelineItem[]) {
  return useMemo(() => {
    const openAsk =
      items.findLast((item): item is AskQuestionItem => item.kind === "ask_question" && item.state === "open") ?? null;
    const openApprovals = items.filter(
      (item): item is ApprovalRequestItem => item.kind === "approval_request" && item.state === "open",
    );
    return { openAsk, openApprovals, openApproval: openApprovals.at(-1) ?? null };
  }, [items]);
}

export function WorkspaceTimeline({
  agentLabel = "Data agent",
  questionWorkflow = false,
  expandedGates = false,
  currentStep,
  criticRunning = false,
  onCurrentStep,
  doneCount,
  stepCount,
  projectId: _projectId,
  userId: _userId,
  studioPhase,
  items,
  streaming,
  turnStatus,
  pauseExplanation = null,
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
  runTerminalStatus = null,
  activeDecision = null,
  onHoverPreview,
  onStartAgent,
  onSelectPhaseCard,
  onAnswerAsk,
  onDecideApproval,
  controls,
  composer,
  actionHost,
  askComposer,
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
  openChatRequest,
  tutor,
  completedCopy,
  readyCopy,
}: {
  projectId: string;
  userId?: string;
  agentLabel?: string;
  questionWorkflow?: boolean;
  expandedGates?: boolean;
  currentStep?: string;
  criticRunning?: boolean;
  onCurrentStep?: () => void;
  doneCount?: number;
  stepCount?: number;
  studioPhase: StudioPhase;
  items: readonly TimelineItem[];
  streaming: StreamingBuffer | null;
  turnStatus: AgentTurnStatus;
  /** Structured explanation shown in the Now tab when the run is paused. */
  pauseExplanation?: PauseExplanation | null;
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
  /** Terminal run status from the server (`failed` or `stopped`) to suppress misleading "Next for you" prompts. */
  runTerminalStatus?: "failed" | "stopped" | null;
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
  actionHost?: HTMLDivElement | null;
  askComposer?: ReactNode;
  context?: StewardContext;
  /** Additional decision context. */
  decisionExtra?: ReactNode;
  /** Replaces the run context content, e.g. with the setup context. */
  contextNode?: ReactNode;
  storageKey?: string;
  userTextOverrides?: ReadonlyMap<string, string>;
  emptyWelcome?: ReactNode;
  openRequest?: number;
  /** Increment to open the rail (if collapsed) and switch directly to the Ask the assistant tab. */
  openChatRequest?: number;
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

  const separateChat = askComposer !== undefined && !setupChat;
  const [railTab, setRailTab] = useState<"now" | "chat" | "activity">(
    setupChat || (!separateChat && (!currentStep || activeDecision || context.pending > 0)) ? "chat" : "now",
  );
  const layout = useStudioPanel();
  const [setupCollapsed, setSetupCollapsed] = useState(defaultCollapsed);
  const collapsed = layout ? !layout.open : setupCollapsed;
  const drawer = layout?.compact ?? false;
  const setOpen = layout?.setOpen;
  const setupTrigger = useRef<HTMLButtonElement>(null);
  function closePanel() {
    if (setOpen) setOpen(false);
    else {
      setSetupCollapsed(true);
      requestAnimationFrame(() => setupTrigger.current?.focus());
    }
  }
  const [panelWidth, setPanelWidth] = useState(setupChat ? 400 : 352);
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
    if (collapsed || drawer || !panelRef.current?.parentElement) return;
    const parent = panelRef.current.closest<HTMLElement>("[data-workspace-studio]") ?? panelRef.current.parentElement;
    const observer = new ResizeObserver(() => {
      const explorerWidth =
        parent.querySelector<HTMLElement>('nav[aria-label="Workspace"]')?.getBoundingClientRect().width ?? 0;
      setMaxPanelWidth(Math.max(340, Math.min(600, parent.clientWidth - explorerWidth - 400)));
    });
    observer.observe(parent);
    return () => observer.disconnect();
  }, [collapsed, drawer]);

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

  const reducedMotion = useReducedMotion();
  const { openAsk, openApproval, openApprovals } = useOpenDecisions(items);
  const hasCanvasDecision = separateChat && Boolean(activeDecision || openAsk || openApproval);
  const pendingId = activeDecision?.id ?? openAsk?.callId ?? openApproval?.callId ?? null;
  const [hiddenGate, setHiddenGate] = useState<string | null>(null);
  const [choice, setChoice] = useState<{ id: string; value: string } | null>(null);
  const gateOpen = hasCanvasDecision && hiddenGate !== pendingId;
  // Only the canvas behind the gate is unavailable. The header and both rails stay interactive.
  useLayoutEffect(() => {
    const host = actionHost?.parentElement;
    if (!gateOpen || !host) return;
    const inertNodes = new Set<HTMLElement>();
    const sync = () => {
      for (const node of Array.from(host.children)) {
        if (node instanceof HTMLElement && node !== actionHost && !node.inert) {
          node.inert = true;
          inertNodes.add(node);
        }
      }
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(host, { childList: true });
    return () => {
      observer.disconnect();
      for (const node of inertNodes) node.inert = false;
    };
  }, [gateOpen, actionHost]);
  const reviewOnClose = useRef(false);
  const reopenGate = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // A review decision temporarily disappears while the agent checks the evidence.
    const awaitingRecheck = !pendingId && hiddenGate?.startsWith("verify-review-");
    if (hiddenGate && hiddenGate !== pendingId && !awaitingRecheck) setHiddenGate(null);
    if (choice && choice.id !== pendingId) setChoice(null);
  }, [hiddenGate, choice, pendingId]);
  const reviewedRequest = useRef(0);
  const lastChatRequest = useRef(0);

  useEffect(() => {
    if (!openChatRequest || lastChatRequest.current === openChatRequest) return;
    lastChatRequest.current = openChatRequest;
    if (setOpen) setOpen(true);
    else setSetupCollapsed(false);
    setRailTab("chat");
  }, [openChatRequest, setOpen]);

  useEffect(() => {
    const requested = Boolean(openRequest && reviewedRequest.current !== openRequest);
    const linked = focusDecision && pendingId && focusedDecision.current !== pendingId;
    if (!requested && !linked) return;
    if (hasCanvasDecision) {
      setHiddenGate(null);
    } else {
      if (collapsed) {
        if (setOpen) setOpen(true);
        else setSetupCollapsed(false);
      }
      if (railTab !== "chat") setRailTab("chat");
      if (collapsed || railTab !== "chat") return;
      if (pendingId) document.getElementById(`decision-${pendingId}`)?.focus();
    }
    if (openRequest) reviewedRequest.current = openRequest;
    focusedDecision.current = pendingId;
  }, [collapsed, focusDecision, hasCanvasDecision, openRequest, pendingId, railTab, setOpen]);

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

  const usingTutorChat = separateChat || Boolean(!setupChat && railTab === "chat" && tutor);
  const chatIsWorking = usingTutorChat
    ? tutor?.turnStatus === "working" || tutor?.turnStatus === "starting"
    : isWorking;
  const chatStreaming = usingTutorChat ? (tutor?.streaming ?? null) : streaming;
  const chatLiveSteps = usingTutorChat ? (tutor?.liveSteps ?? []) : effectiveLiveSteps;
  const chatStartedAtMs = usingTutorChat ? (tutor?.turnStartedAtMs ?? Date.now()) : effectiveStartedAtMs;

  const visibleItems = useMemo(() => {
    if (usingTutorChat) {
      return (tutor?.items ?? []).filter((item) => item.kind === "user_message" || item.kind === "agent_message");
    }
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
        // Keep Chat readable: hide internal workflow prompt boilerplate, but always show Data agent replies
        // so the researcher never misses why a turn paused or what the agent asked for next.
        if (item.kind === "user_message") {
          return !isInternalWorkflowPrompt(item.text);
        }
        if (item.kind === "agent_message") return item.actor !== "critic";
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

  const runtimeEntries = useMemo(() => {
    return groupedEntries.map((entry) => {
      if (entry.kind === "job_history") return { id: entry.jobs[0].id, entry, role: "assistant" as const, text: "" };
      if (entry.kind === "tool_group") return { id: entry.id, entry, role: "assistant" as const, text: "" };
      const item = entry.item;
      const role = item.kind === "user_message" ? ("user" as const) : ("assistant" as const);
      const original = item.kind === "user_message" || item.kind === "agent_message" ? item.text : "";
      const fromMainItems = item.kind === "user_message" && items.includes(item);
      const ordinal = fromMainItems
        ? items
            .slice(0, items.indexOf(item))
            .filter((previous) => previous.kind === "user_message" && previous.text === item.text).length
        : 0;
      const text = fromMainItems
        ? (userTextOverrides?.get(JSON.stringify([item.text, ordinal])) ?? original)
        : original;
      return {
        id: item.id,
        entry,
        role,
        text: usingTutorChat && item.kind === "agent_message" ? tutorReadableText(text) : text,
      };
    });
  }, [groupedEntries, items, userTextOverrides, usingTutorChat]);

  const { runtime, composerBridge } = useRailRuntime(runtimeEntries, chatIsWorking);
  const now = useRailRuntime(EMPTY_MESSAGES, isWorking);
  const skeptic = activeDecision
    ? items.findLast((i) => i.kind === "critic_card" && i.artifactPhase === selection?.phase)
    : null;
  const skepticNote = skeptic?.kind === "critic_card" ? skeptic.subtitle : null;
  const selectedSourceId = selection?.sourceId ?? null;

  const lastEntryId = runtimeEntries.at(-1)?.id;
  const lastKey = [
    railTab,
    runtimeEntries.length,
    lastEntryId,
    chatStreaming?.text.length,
    chatLiveSteps.length,
    usingTutorChat ? 0 : streaming?.text.length,
    usingTutorChat ? 0 : effectiveLiveSteps.length,
  ].join(":");

  // biome-ignore lint/correctness/useExhaustiveDependencies: auto-scroll smoothly whenever timeline grows or streams
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (lastEntryId?.startsWith("optimistic-")) {
      followingScrollRef.current = true;
      setScrolledUp(false);
    }
    if (!followingScrollRef.current) return;
    const frame = requestAnimationFrame(() => {
      if (followingScrollRef.current && scrollRef.current) {
        scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [lastKey, lastEntryId]);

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

  const hasOpenDockDecision = pendingId !== null;
  const showConversationStream =
    groupedEntries.length > 0 ||
    chatStreaming !== null ||
    chatIsWorking ||
    (!usingTutorChat && (isWorking || allPhasesDone));

  const entries = useMemo(() => activityRows(items), [items]);
  const savedAnswers = items.filter((item) => item.kind === "ask_question" && item.state === "answered").length;
  const canStart = !isWorking && !criticRunning && studioPhase === "ready" && !allPhasesDone && !hasAgentActivity;
  function idleSummary() {
    if (allPhasesDone) return completedCopy ?? "All data steps are complete.";
    if (studioPhase === "checking") return "Checking the dataset…";
    if (studioPhase === "empty") return "Choose a dataset to begin.";
    if (!canStart) return "Ready for the next task.";
    if (!canWrite) return "A project writer can start the agent.";
    return readyCopy?.description ?? "Start the agent to work through this workspace.";
  }
  const contextMenu = (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              variant={setupChat ? "ghost" : "outline"}
              size={setupChat ? "icon-sm" : "sm"}
              aria-label="Workspace context"
              className={
                setupChat
                  ? undefined
                  : "w-full justify-start rounded-xl border-border/70 bg-background font-medium text-xs shadow-2xs hover:border-foreground/20"
              }
            >
              <Info data-icon={setupChat ? undefined : "inline-start"} />
              {!setupChat && "Workspace context"}
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Workspace context</TooltipContent>
      </Tooltip>
      <PopoverContent
        align="end"
        side={setupChat ? "bottom" : "top"}
        sideOffset={8}
        collisionPadding={12}
        className="max-h-[min(70dvh,var(--radix-popover-content-available-height))] w-[min(22rem,calc(100vw-2rem))] gap-0 overflow-y-auto overscroll-contain p-0"
      >
        <div className="sticky top-0 z-10 border-b bg-popover/95 px-3.5 py-2.5 backdrop-blur">
          <PopoverTitle className="font-semibold text-sm">Workspace context</PopoverTitle>
        </div>
        {contextNode ?? <StewardContextTab context={context} />}
      </PopoverContent>
    </Popover>
  );
  function nextAction() {
    if (hasOpenDockDecision) {
      if (!hasCanvasDecision) {
        setRailTab("chat");
        if (pendingId) requestAnimationFrame(() => document.getElementById(`decision-${pendingId}`)?.focus());
      } else if (drawer) {
        reviewOnClose.current = true;
        setOpen?.(false);
      } else setHiddenGate(null);
      return;
    }
    if (canStart && canWrite) {
      onStartAgent();
      return;
    }
    onCurrentStep?.();
    if (drawer) setOpen?.(false);
  }
  let nextLabel = currentStep;
  if (hasOpenDockDecision) nextLabel = separateChat && !hasCanvasDecision ? "Review approval" : "Review decision";
  else if (criticRunning && !isWorking) nextLabel = "Independent review in progress";
  else if (canStart && canWrite) nextLabel = readyCopy?.cta ?? "Start " + agentLabel.toLowerCase();
  const pendingCount = separateChat
    ? Math.max(
        context.pending,
        Number(Boolean(activeDecision || openAsk)) +
          openApprovals.filter((item) => item.callId !== activeDecision?.id).length,
      )
    : context.pending;
  const dockDecision = activeDecision?.options.some((option) => option.minimizeOnPick)
    ? {
        ...activeDecision,
        options: activeDecision.options.map((option) => {
          if (!option.minimizeOnPick) return option;
          return {
            ...option,
            onPick: () => {
              setHiddenGate(activeDecision.id);
              option.onPick();
            },
          };
        }),
      }
    : activeDecision;
  const decisionDock = (
    <ComposerDecisionDock
      questionWorkflow={questionWorkflow}
      inCanvas={separateChat}
      reviewStep={expandedGates && separateChat ? currentStep : undefined}
      selectedOptionId={choice && choice.id === pendingId ? choice.value : undefined}
      onSelectOption={pendingId ? (value) => setChoice({ id: pendingId, value }) : undefined}
      agentLabel={agentLabel}
      activeDecision={dockDecision}
      openAsk={openAsk}
      openApproval={openApproval}
      skepticNote={skepticNote}
      canWrite={canWrite && (separateChat || !collapsed)}
      submittingCallId={submittingCallId}
      setupChat={setupChat}
      onHoverPreview={onHoverPreview}
      onAnswerAsk={onAnswerAsk}
      onDecideApproval={onDecideApproval}
      composer={composer}
    />
  );
  const panel = (
    <section
      data-setup-chat={setupChat && !collapsed ? "open" : undefined}
      ref={panelRef}
      aria-label="Workspace timeline"
      style={{ "--steward-width": `${visibleWidth}px` } as React.CSSProperties}
      className={cn(
        drawer
          ? "flex min-h-0 flex-1 flex-col bg-sidebar"
          : setupChat
            ? "fixed inset-0 z-50 flex h-dvh min-h-0 w-full flex-col bg-background lg:relative lg:inset-auto lg:z-auto lg:h-full lg:w-(--steward-width) lg:flex-none lg:border-l"
            : "relative flex h-full min-h-0 w-(--steward-width) flex-col bg-sidebar",
        setupChat && "col-start-2 row-span-2 row-start-1 bg-muted/30 max-lg:bg-background",
        collapsed && "hidden",
      )}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: the interactive splitter supports keyboard and pointer resizing */}
      <div
        role="separator"
        aria-label="Resize assistant panel"
        aria-orientation="vertical"
        aria-valuemin={340}
        aria-valuemax={maxPanelWidth}
        aria-valuenow={visibleWidth}
        tabIndex={0}
        className={
          drawer
            ? "hidden"
            : "absolute inset-y-0 left-0 z-10 hidden w-2 -translate-x-1/2 cursor-col-resize touch-none outline-none hover:bg-primary/20 focus-visible:bg-primary/30 lg:block"
        }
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

      <Tabs
        value={railTab}
        onValueChange={(value) => {
          if (value === "now" || value === "activity" || value === "chat") {
            if (value !== "now") onHoverPreview?.(null);
            setRailTab(value);
          }
        }}
        className="min-h-0 flex-1 gap-0"
      >
        {setupChat && (
          <div className="flex min-h-14 shrink-0 items-center gap-1 border-b bg-card px-2 py-2">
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
            {contextMenu}
            <Button variant="ghost" size="icon-sm" aria-label="Close assistant panel" onClick={closePanel}>
              <X />
            </Button>
          </div>
        )}

        {!setupChat && (
          <StudioAgentTabs
            count={entries.length}
            pendingNow={hasCanvasDecision}
            pendingChat={separateChat ? Boolean(openApproval) : hasOpenDockDecision}
          />
        )}
        {controls}

        {!setupChat && (
          <>
            <TabsContent value="now" className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                <div className="flex flex-col gap-3.5 p-3">
                  {runTerminalStatus === "failed" ? (
                    <div
                      role="status"
                      className="flex flex-col gap-2 rounded-xl border border-rose-500/35 bg-rose-500/[0.07] px-3.5 py-3 text-xs dark:border-rose-400/35"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 font-semibold text-rose-900 dark:text-rose-200">
                          <span className="size-1.5 shrink-0 rounded-full bg-rose-500" aria-hidden="true" />
                          Run failed
                        </span>
                        <button
                          type="button"
                          onClick={() => setRailTab("activity")}
                          className="inline-flex cursor-pointer items-center gap-1 font-medium text-[11px] text-rose-800 underline-offset-4 hover:underline dark:text-rose-300"
                        >
                          Inspect activity
                          <ArrowRight className="size-3" aria-hidden="true" />
                        </button>
                      </div>
                      <p className="text-[11.5px] text-rose-900/85 leading-relaxed dark:text-rose-200/85">
                        {(() => {
                          const failureNote = items.findLast(
                            (item) =>
                              (item.kind === "decision_note" && /fail|error/i.test(`${item.title} ${item.detail}`)) ||
                              (item.kind === "system_job" && item.status === "failed"),
                          );
                          if (failureNote?.kind === "decision_note") {
                            return failureNote.detail || failureNote.title;
                          }
                          if (failureNote?.kind === "system_job") {
                            return failureNote.detail || failureNote.label;
                          }
                          return "This run ended with an error. Check Activity for recorded details or start a new run.";
                        })()}
                      </p>
                    </div>
                  ) : runTerminalStatus === "stopped" ? (
                    <div
                      role="status"
                      className="flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-muted/40 px-3.5 py-2.5 text-muted-foreground text-xs"
                    >
                      <span className="flex items-center gap-1.5 font-medium text-foreground">
                        <span className="size-1.5 shrink-0 rounded-full bg-muted-foreground/65" aria-hidden="true" />
                        Run stopped
                      </span>
                      <button
                        type="button"
                        onClick={() => setRailTab("activity")}
                        className="cursor-pointer text-[11px] underline-offset-4 hover:text-foreground hover:underline"
                      >
                        Activity
                      </button>
                    </div>
                  ) : allPhasesDone && !hasOpenDockDecision ? (
                    <div className="flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-3.5 py-2.5 text-emerald-900 text-xs dark:text-emerald-200">
                      <Check className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>{idleSummary()}</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={!hasOpenDockDecision && canStart && canWrite && busyAgentAction}
                      onClick={nextAction}
                      className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl bg-foreground px-3.5 py-3 text-left text-background shadow-sm outline-none transition-[transform,opacity] hover:opacity-95 focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="flex items-center gap-1.5 font-medium text-[11px] text-background/70">
                          {hasOpenDockDecision && (
                            <span className="size-1.5 shrink-0 rounded-full bg-amber-400" aria-hidden="true" />
                          )}
                          {!hasOpenDockDecision && (isWorking || criticRunning) && (
                            <span className="size-1.5 shrink-0 rounded-full bg-sky-400" aria-hidden="true" />
                          )}
                          <span className="truncate">
                            {(isWorking || criticRunning) && !hasOpenDockDecision ? "Current step" : "Next for you"}
                            {nextLabel !== currentStep && currentStep && " · " + currentStep}
                          </span>
                        </span>
                        <span className="font-semibold text-sm tracking-tight">{nextLabel}</span>
                      </span>
                      <span
                        aria-hidden="true"
                        className="grid size-7 shrink-0 place-items-center rounded-full bg-background/12 transition-transform group-hover:translate-x-0.5"
                      >
                        <ArrowRight className="size-3.5" />
                      </span>
                    </button>
                  )}
                  {pauseExplanation && !isWorking && !hasOpenDockDecision && !allPhasesDone && (
                    <div
                      role="status"
                      className={cn(
                        "flex flex-col gap-1.5 rounded-xl border px-3 py-2.5 text-xs",
                        pauseExplanation.tone === "error"
                          ? "border-rose-500/35 bg-rose-500/[0.06] dark:border-rose-400/35"
                          : pauseExplanation.tone === "warning"
                            ? "border-amber-500/35 bg-amber-500/[0.06] dark:border-amber-400/35"
                            : "border-border/80 bg-muted/35",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5 font-semibold text-foreground">
                          <span
                            className={cn(
                              "size-1.5 shrink-0 rounded-full",
                              pauseExplanation.tone === "error"
                                ? "bg-rose-500"
                                : pauseExplanation.tone === "warning"
                                  ? "bg-amber-500"
                                  : "bg-muted-foreground/65",
                            )}
                            aria-hidden="true"
                          />
                          <span className="truncate">{pauseExplanation.title}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setRailTab("activity")}
                          className="shrink-0 cursor-pointer text-[11px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                        >
                          Activity
                        </button>
                      </div>
                      <p className="text-[11.5px] text-muted-foreground leading-relaxed">{pauseExplanation.reason}</p>
                    </div>
                  )}
                  {streamStatus === "reconnecting" && (
                    <span
                      role="status"
                      className="flex items-center gap-2 rounded-lg border border-amber-500/25 bg-amber-500/8 px-3 py-1.5 text-amber-900 text-xs dark:text-amber-200"
                    >
                      <Spinner className="size-3" />
                      Reconnecting…
                    </span>
                  )}

                  <div className="grid grid-cols-3 gap-2">
                    <div className="flex flex-col justify-between gap-1.5 rounded-xl border border-border/70 bg-background px-3 py-2.5 shadow-2xs">
                      <div>
                        <p className="truncate font-semibold text-base tabular-nums leading-tight">
                          {doneCount === undefined ? "—" : `${doneCount}/${stepCount}`}
                        </p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">Steps done</p>
                      </div>
                      {doneCount !== undefined && stepCount !== undefined && stepCount > 0 && (
                        <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-foreground/75 transition-[width]"
                            style={{ width: `${Math.min(100, Math.round((doneCount / stepCount) * 100))}%` }}
                          />
                        </div>
                      )}
                    </div>

                    {pendingCount > 0 ? (
                      <button
                        type="button"
                        onClick={nextAction}
                        className="flex cursor-pointer flex-col justify-between rounded-xl border border-amber-500/35 bg-amber-500/[0.08] px-3 py-2.5 text-left shadow-2xs transition-colors hover:bg-amber-500/14 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-amber-400/30 dark:bg-amber-400/10 dark:hover:bg-amber-400/16"
                      >
                        <span className="flex items-center gap-1.5 truncate font-semibold text-amber-900 text-base tabular-nums leading-tight dark:text-amber-200">
                          <span className="size-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
                          {pendingCount}
                        </span>
                        <span className="mt-0.5 text-[11px] text-amber-800/85 dark:text-amber-300/85">Pending</span>
                      </button>
                    ) : (
                      <div className="flex flex-col justify-between rounded-xl border border-border/70 bg-background px-3 py-2.5 shadow-2xs">
                        <p className="truncate font-semibold text-base tabular-nums leading-tight">{pendingCount}</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">Pending</p>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => setRailTab("activity")}
                      className="flex cursor-pointer flex-col justify-between rounded-xl border border-border/70 bg-background px-3 py-2.5 text-left shadow-2xs transition-colors hover:border-foreground/20 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="truncate font-semibold text-base tabular-nums leading-tight">
                        {entries.length}
                      </span>
                      <span className="mt-0.5 text-[11px] text-muted-foreground">Activity</span>
                    </button>
                  </div>
                  {currentStep && doneCount !== undefined && stepCount !== undefined && doneCount < stepCount && (
                    <p className="-mt-1 px-1 text-[11.5px] text-muted-foreground leading-relaxed">
                      Now on <span className="font-medium text-foreground">{currentStep}</span>
                      {savedAnswers > 0 && ` · ${savedAnswers} ${savedAnswers === 1 ? "answer" : "answers"} saved`}. A
                      step counts once everything in it is settled.
                    </p>
                  )}

                  {(() => {
                    const workingRole: ActivityRole | null = isWorking
                      ? effectiveTeamActive === "critic"
                        ? "critic"
                        : "agent"
                      : criticRunning
                        ? "critic"
                        : null;
                    const liveStatus = workingRole
                      ? deriveWorkingStatus({
                          liveSteps: effectiveLiveSteps,
                          entries,
                          workingRole,
                          streamingText: streaming?.text,
                          currentStep,
                        })
                      : null;
                    return (
                      <StudioRoster
                        entries={entries}
                        agentLabel={agentLabel}
                        decision={hasOpenDockDecision}
                        idle={idleSummary()}
                        agentStatus={
                          activeDecision?.id.startsWith("verify-review-")
                            ? "Waiting for your review decision."
                            : undefined
                        }
                        working={workingRole}
                        action={
                          criticRunning && !isWorking ? "Checking the dataset independently." : (liveStatus?.line ?? "")
                        }
                        workingBadge={criticRunning && !isWorking ? "Reviewing" : liveStatus?.badge}
                      />
                    );
                  })()}

                  <Collapsible className="group overflow-hidden rounded-xl border border-border/70 bg-background shadow-2xs">
                    <CollapsibleTrigger asChild>
                      <button
                        type="button"
                        className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2.5 text-left font-medium text-foreground text-xs transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <Info className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                          <span className="truncate">Workspace context</span>
                        </span>
                        <ChevronDown
                          className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180"
                          aria-hidden="true"
                        />
                      </button>
                    </CollapsibleTrigger>
                    <CollapsibleContent className="border-border/60 border-t">
                      {contextNode ?? <StewardContextTab context={context} />}
                    </CollapsibleContent>
                  </Collapsible>
                </div>
              </div>
            </TabsContent>
            <TabsContent value="activity" className="min-h-0 flex flex-col">
              <ActivityFeed
                agentLabel={agentLabel}
                entries={entries}
                isWorking={isWorking}
                onSelectPhaseCard={onSelectPhaseCard}
              />
            </TabsContent>
          </>
        )}
        <TabsContent value="chat" className={railTab === "chat" ? "flex min-h-0 flex-col" : "hidden"}>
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
                {!separateChat && !emptyWelcome && studioPhase === "empty" && items.length === 0 && (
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

                {!separateChat && !emptyWelcome && studioPhase === "checking" && items.length === 0 && (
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

                {!separateChat &&
                  !emptyWelcome &&
                  studioPhase === "ready" &&
                  !hasAgentActivity &&
                  items.length === 0 && (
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
                      Ask about this workspace, step, or an open decision. Answers stay in this side chat and never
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
                            <div key={item.id} className="flex min-w-0 flex-col items-end gap-1">
                              {phaseAnchor}
                              {item.queued && (
                                <Badge variant="secondary" className={dswTone.analysis}>
                                  Queued
                                </Badge>
                              )}
                              <MessagePrimitive.Root className="flex w-full justify-end">
                                <ChatUserBubble className="max-w-[85%] rounded-2xl rounded-br-sm bg-sidebar-accent px-3.5 py-2.5 text-[13.5px] text-sidebar-accent-foreground leading-relaxed">
                                  <MessagePrimitive.Parts />
                                </ChatUserBubble>
                              </MessagePrimitive.Root>
                            </div>
                          );
                        }

                        if (item.kind === "agent_message") {
                          return (
                            <div key={item.id} className="flex min-w-0 flex-col gap-1.5">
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
                                    <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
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

                    {/* Live thinking + smooth streaming reply inside Ask the assistant */}
                    {(chatIsWorking || chatStreaming !== null) && (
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
                            <DraftAnswerText
                              text={
                                usingTutorChat
                                  ? tutorReadableText(chatStreaming.text, true)
                                  : stripInternalIds(chatStreaming.text)
                              }
                              writing
                              animate
                              fadeWords={false}
                              className={RAIL_ANSWER_TEXT_CLASS}
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {/* All 9 phases done */}
                    {!usingTutorChat && allPhasesDone && !isWorking && (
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

            {separateChat ? (
              <div className="flex min-h-0 flex-col overflow-y-auto">
                {hasCanvasDecision && (
                  <div className="mx-3 mb-1.5 flex items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-amber-500/8 px-3 py-1.5 text-amber-950 text-xs dark:text-amber-200">
                    <span role="status" className="flex min-w-0 items-center gap-2 font-medium">
                      <span className="size-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
                      <span className="truncate">
                        {pendingCount} {pendingCount === 1 ? "decision" : "decisions"} waiting
                      </span>
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={nextAction}
                      className="h-6 shrink-0 px-2 text-amber-950 hover:bg-amber-500/15 hover:text-amber-950 dark:text-amber-200 dark:hover:bg-amber-400/15 dark:hover:text-amber-100"
                    >
                      Review
                      <ArrowRight data-icon="inline-end" />
                    </Button>
                  </div>
                )}
                {askComposer}
              </div>
            ) : (
              decisionDock
            )}
          </ThreadPrimitive.Root>
        </TabsContent>
      </Tabs>
    </section>
  );
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ComposerBridgeContext.Provider value={composerBridge}>
        {setupChat && collapsed && (
          <div className="col-start-2 row-start-1 flex items-start border-b bg-background py-3 pr-3 md:pr-5">
            <Button
              ref={setupTrigger}
              variant="outline"
              aria-label="Ask Steward"
              onClick={() => {
                if (setOpen) setOpen(true);
                else setSetupCollapsed(false);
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
        {separateChat &&
          actionHost &&
          createPortal(
            <AssistantRuntimeProvider runtime={now.runtime}>
              <ComposerBridgeContext.Provider value={now.composerBridge}>
                <ThreadPrimitive.Root className="contents">
                  <Dialog
                    modal={false}
                    open={hasCanvasDecision && gateOpen}
                    onOpenChange={(open) => {
                      if (!open) onHoverPreview?.(null);
                      setHiddenGate(open ? null : pendingId);
                    }}
                  >
                    <AnimatePresence>
                      {hasCanvasDecision && !gateOpen && (
                        <motion.div
                          key="gate-minimized"
                          initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.78 }}
                          animate={reducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1 }}
                          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.78 }}
                          transition={{ type: "spring", stiffness: 380, damping: 28 }}
                          className="absolute inset-x-4 bottom-4 z-40 mx-auto flex w-fit max-w-full origin-bottom items-center gap-3 whitespace-nowrap rounded-full border border-amber-500/50 bg-card py-1.5 pr-1.5 pl-4 text-sm shadow-lg ring-1 ring-amber-500/30 dark:border-amber-400/45 dark:ring-amber-400/25"
                        >
                          <span className="relative flex size-2 shrink-0" aria-hidden="true">
                            <span className="absolute inline-flex size-full animate-ping rounded-full bg-amber-500 opacity-75 motion-reduce:hidden" />
                            <span className="relative inline-flex size-2 rounded-full bg-amber-500" />
                          </span>
                          <span className="truncate">
                            <b className="font-semibold">Waiting for you:</b>{" "}
                            {activeDecision?.question ?? openAsk?.question ?? openApproval?.title}
                          </span>
                          <Button
                            ref={reopenGate}
                            size="sm"
                            className="rounded-full"
                            onClick={() => setHiddenGate(null)}
                          >
                            <ChevronUp data-icon="inline-start" />
                            Review decision
                          </Button>
                        </motion.div>
                      )}
                      {hasCanvasDecision && gateOpen && (
                        <motion.div
                          key="gate-backdrop"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          transition={{ duration: 0.2 }}
                          className="absolute inset-0 z-40"
                        >
                          <DialogClose
                            data-workspace-backdrop=""
                            aria-label="Hide decision"
                            tabIndex={-1}
                            className="size-full cursor-default bg-black/50"
                          />
                        </motion.div>
                      )}
                      {hasCanvasDecision && gateOpen && (
                        <DialogPrimitive.Content
                          key="gate-sheet"
                          forceMount
                          asChild
                          data-workspace-gate=""
                          onInteractOutside={(event) => event.preventDefault()}
                          aria-describedby={undefined}
                          onOpenAutoFocus={(event) => {
                            event.preventDefault();
                            document.getElementById(`decision-${pendingId}`)?.focus({ preventScroll: true });
                          }}
                          onCloseAutoFocus={(event) => {
                            if (document.activeElement?.closest("[data-agent-debate]")) {
                              event.preventDefault();
                              return;
                            }
                            if (reopenGate.current) {
                              event.preventDefault();
                              reopenGate.current.focus({ preventScroll: true });
                            }
                          }}
                        >
                          <motion.div
                            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.6 }}
                            animate={reducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1 }}
                            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.6 }}
                            transition={{ type: "spring", stiffness: 340, damping: 28, mass: 0.8 }}
                            className="absolute inset-x-2 bottom-2 z-50 mx-auto flex max-h-[calc(100%-1rem)] w-[calc(100%-1rem)] max-w-4xl origin-bottom flex-col overflow-hidden rounded-2xl border-2 border-amber-500/60 bg-card pb-[env(safe-area-inset-bottom)] text-card-foreground shadow-2xl ring-1 ring-amber-500/20 outline-none sm:inset-x-4 sm:bottom-4 sm:max-h-[calc(100%-2rem)] sm:w-[calc(100%-2rem)] dark:border-amber-400/50 dark:ring-amber-400/20"
                          >
                            <div className="flex shrink-0 items-center justify-between border-b bg-card px-4 py-2">
                              <DialogTitle className="flex items-center gap-2 font-semibold text-foreground text-sm">
                                <span className="relative flex size-2 shrink-0" aria-hidden="true">
                                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-amber-500 opacity-75 motion-reduce:hidden" />
                                  <span className="relative inline-flex size-2 rounded-full bg-amber-500" />
                                </span>
                                Your decision
                              </DialogTitle>
                              <DialogClose asChild>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="text-muted-foreground hover:text-foreground"
                                >
                                  <ChevronDown data-icon="inline-start" /> Hide to review workspace
                                </Button>
                              </DialogClose>
                            </div>
                            {decisionDock}
                          </motion.div>
                        </DialogPrimitive.Content>
                      )}
                    </AnimatePresence>
                  </Dialog>
                </ThreadPrimitive.Root>
              </ComposerBridgeContext.Provider>
            </AssistantRuntimeProvider>,
            actionHost,
          )}
        <StudioAside
          onReturnFocus={() => {
            if (!reviewOnClose.current) return false;
            reviewOnClose.current = false;
            setHiddenGate(null);
            return true;
          }}
        >
          {panel}
        </StudioAside>
      </ComposerBridgeContext.Provider>
    </AssistantRuntimeProvider>
  );
}
