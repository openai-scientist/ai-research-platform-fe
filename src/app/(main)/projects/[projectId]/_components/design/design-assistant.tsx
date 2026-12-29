"use client";

import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";

import {
  ActionBarPrimitive,
  type AppendMessage,
  AssistantRuntimeProvider,
  MessagePrimitive,
  type MessageState,
  type ThreadMessageLike,
  ThreadPrimitive,
  useExternalStoreRuntime,
} from "@assistant-ui/react";
import { Check, ChevronDown, Copy, Sparkles, X } from "lucide-react";
import { toast } from "sonner";

import { RunAnswerNotice } from "@/components/run-answer-gate";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import { showApiError } from "@/hooks/use-api";
import type { StreamState } from "@/hooks/use-workspace-stream";
import { type AskScreen, fetchDesign, type StreamDelta, type StudyRecordItem } from "@/lib/api/services/fetch-design";

import { DraftAnswerText } from "../../explore/_components/explore-live-activity";
import { AskComposer } from "../../workspaces/_components/ask-composer";
import { AgentLiveActivity } from "../../workspaces/_components/data-studio/agent-live-activity";
import type { LiveThinkingStep } from "../../workspaces/_components/data-studio/timeline-reducer";
import { ChatUserBubble } from "../chat-primitives";
import { pointText } from "./design-labels";
import { useMyApprovals } from "./use-my-approvals";

import "../../explore/_components/explore.css";

const TOOL_TITLES: Record<string, string> = {
  design_list: "Listed the designs",
  design_read: "Read the design",
  design_explain: "Looked up why a value was chosen",
  design_suggest: "Proposed a value",
  design_draft_answer: "Drafted an answer to a critique item",
  design_read_run_function: "Read the run function",
  design_write_run_function: "Wrote the run function",
  design_dry_run: "Started the dry run",
  design_dry_run_wait: "Waited for the dry run",
  read_input: "Read a pinned input",
  execution_study: "Read the study and its plan",
  execution_status: "Checked the runs",
  execution_reading: "Read the results",
  execution_analyse: "Ran an exploratory analysis",
  execution_request: "Sent a request to Design",
  execution_deviation: "Proposed a departure from the plan",
  execution_draft_conclusion: "Drafted a conclusion",
  read_skill: "Read its instructions",
};

const SUGGESTIONS = [
  "Why does this design split the rows this way?",
  "Which metric fits an outcome with few positives?",
  "What should my smallest difference be, and why?",
];

type Sent = { turn: string; text: string; platform?: boolean; at: number };

/** A question asked from the page, with what it was asked about. */
export type Asked = { id: number; text: string; focus?: AskScreen["focus"] };

/** Where the researcher's own words end in a turn's text (the screen follows), and the first words of
    a turn the platform asked for after a failed dry run. */
const SCREEN = "\n\n<screen>";
const FIX = "[dry run failed]";

/** The researcher's words of a recorded question about this design, or null when it is about another one. */
function questionOf(text: string, prefixes: string[]): { text: string; platform: boolean } | null {
  const prefix = prefixes.find((p) => text.startsWith(p));
  if (!prefix) return null;
  const words = text.slice(prefix.length).split(SCREEN)[0].trim();
  if (words.startsWith(FIX)) return { text: "The dry run failed. Find the cause and fix it.", platform: true };
  return { text: words, platform: false };
}

interface Turn {
  steps: LiveThinkingStep[];
  text: string;
  finished: boolean;
  startedAt: number;
  platform: boolean;
}

const short = (text: string, max = 140) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
};

/** One turn of the assistant, as the study record and the live stream tell it. */
export function turnOf(
  sent: Sent,
  records: StudyRecordItem[],
  live: Record<string, StreamDelta & { full: string }>,
): Turn {
  const steps: LiveThinkingStep[] = [];
  let text = "";
  let finished = false;
  for (const r of records) {
    const p = r.payload;
    if (String(p.turn_id ?? "") !== sent.turn) continue;
    // a thought lasts until the next thing happens
    const last = steps.at(-1);
    if (last?.kind === "reasoning") last.status = "done";
    if (r.kind === "agent.reasoning" && typeof p.text === "string" && p.text.trim())
      steps.push({ id: r.id, kind: "reasoning", label: short(p.text), status: "running", at: r.created_at });
    if (r.kind === "tool.started") {
      const tool = String(p.tool ?? "tool");
      steps.push({
        id: r.id,
        callId: String(p.call_id ?? r.seq),
        kind: "tool",
        label: TOOL_TITLES[tool] ?? tool.replaceAll("_", " "),
        // the agent says why it makes each call: shown under the call
        detail: typeof p.why === "string" && p.why.trim() ? p.why.trim() : null,
        status: "running",
        at: r.created_at,
      });
    }
    if (r.kind === "tool.finished") {
      const step = steps.find((x) => x.callId === String(p.call_id ?? ""));
      if (step) {
        step.status = p.status === "error" ? "error" : "done";
        step.durationMs = Number(p.duration_ms ?? 0);
      }
    }
    if (r.kind === "message.done") text = String(p.text ?? "");
    if (r.kind === "turn.finished") finished = true;
  }
  return {
    steps,
    text: text || (live[sent.turn]?.full ?? ""),
    finished,
    startedAt: sent.at,
    platform: Boolean(sent.platform),
  };
}

const ANSWER = "text-[13.5px] leading-relaxed sm:text-[13.5px]";

/** What the assistant is doing, then its answer as it is written: the same in every studio. */
function TurnBody({ turn }: { turn: Turn }) {
  // an answer that was there from the start is shown at once
  const [watched] = useState(!turn.finished);
  return (
    <>
      {!turn.finished && (
        <AgentLiveActivity
          startedAtMs={turn.startedAt}
          steps={turn.steps}
          writing={Boolean(turn.text)}
          defaultCollapsed
        />
      )}
      {turn.text && (
        <DraftAnswerText
          text={turn.text}
          writing={!turn.finished}
          animate={watched}
          fadeWords={false}
          className={ANSWER}
        />
      )}
    </>
  );
}

function UserMessage({ message, quiet }: { message: MessageState; quiet: boolean }) {
  if (message.metadata.custom.platform) {
    // its answer says what it is about
    if (quiet) return null;
    return (
      <MessagePrimitive.Root className="flex justify-center">
        <div className="max-w-[92%] rounded-full bg-amber-500/12 px-3 py-1 text-center text-amber-900 text-xs dark:text-amber-200">
          Asked by the platform: <MessagePrimitive.Parts />
        </div>
      </MessagePrimitive.Root>
    );
  }
  return (
    <MessagePrimitive.Root className="flex w-full justify-end">
      <ChatUserBubble className="max-w-[85%] rounded-2xl rounded-br-sm bg-sidebar-accent px-3.5 py-2.5 text-[13.5px] text-sidebar-accent-foreground leading-relaxed">
        <MessagePrimitive.Parts />
      </ChatUserBubble>
    </MessagePrimitive.Root>
  );
}

function AssistantMessage({ turn, platformTitle }: { turn: Turn | undefined; platformTitle?: string }) {
  if (!turn) return null;
  if (turn.platform && platformTitle && turn.finished) {
    return (
      <MessagePrimitive.Root className="min-w-0">
        <Collapsible
          // a review that ends with a question must be seen
          defaultOpen={/\?["”’'*_)\s]*$/.test(turn.text ?? "")}
          className="group overflow-hidden rounded-xl border border-border/70 bg-muted/30"
        >
          <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-muted-foreground text-xs outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
            <span className="flex min-w-0 items-center gap-1.5">
              <Sparkles className="size-3 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden />
              <span className="truncate font-medium text-foreground/85">{platformTitle}</span>
            </span>
            <ChevronDown
              className="size-3.5 shrink-0 transition-transform group-data-[state=open]:rotate-180"
              aria-hidden
            />
          </CollapsibleTrigger>
          <CollapsibleContent className="border-border/60 border-t px-3 py-2.5">
            {turn.text ? (
              <TurnBody turn={turn} />
            ) : (
              <p className="text-muted-foreground text-xs">Completed without notes.</p>
            )}
          </CollapsibleContent>
        </Collapsible>
      </MessagePrimitive.Root>
    );
  }
  return (
    <MessagePrimitive.Root className="flex min-w-0 flex-col gap-3">
      <TurnBody turn={turn} />
      {turn.finished && turn.text && (
        <ActionBarPrimitive.Root className="-mt-2 flex items-center">
          <ActionBarPrimitive.Copy asChild>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="group h-6 gap-1 px-1.5 text-muted-foreground text-xs hover:text-foreground"
            >
              <Copy className="size-3 group-data-[copied=true]:hidden" aria-hidden />
              <Check
                className="hidden size-3 text-emerald-600 group-data-[copied=true]:inline dark:text-emerald-400"
                aria-hidden
              />
              <span className="group-data-[copied=true]:hidden">Copy</span>
              <span className="hidden group-data-[copied=true]:inline">Copied</span>
            </Button>
          </ActionBarPrimitive.Copy>
        </ActionBarPrimitive.Root>
      )}
    </MessagePrimitive.Root>
  );
}

/** The changes the assistant waits on you for (the run function it wrote): what it would do and why, with the code,
    and Approve or Reject. Nothing changes until you decide. */
export function Approvals({
  projectId,
  workspaceId,
  records,
  disabled,
  source,
}: {
  projectId: string;
  workspaceId: string;
  records: StudyRecordItem[];
  disabled: boolean;
  source?: AssistantSource;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  // an outside source (another studio) answers for its own conversation
  const pending = useMyApprovals(projectId, workspaceId, records, !source);
  if (!pending.length) return null;

  async function act(r: StudyRecordItem, approve: boolean) {
    const callId = String(r.payload.call_id);
    setBusy(callId);
    try {
      if (source) {
        // false: cancelled, nothing was sent
        if ((await source.decide(r, approve)) === false) return;
      } else {
        const sessions = await fetchDesign.waitingSessions(projectId, workspaceId);
        const session = sessions.find((x) => x.turn_id === String(r.payload.turn_id));
        if (!session) {
          toast.error("This change no longer waits for you.");
          return;
        }
        await fetchDesign.decide(projectId, workspaceId, session.id, callId, approve);
      }
      toast.success(approve ? "Change approved." : "Change rejected.");
    } catch (error) {
      showApiError(error);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-2 px-3 pt-3">
      {pending.map((r) => {
        const args = (r.payload.arguments ?? {}) as Record<string, unknown>;
        const code = typeof args.source === "string" ? args.source : null;
        const why = source ? source.approvalText(r) : String(args.why_text ?? r.payload.why ?? "");
        const callId = String(r.payload.call_id);
        return (
          <section key={callId} className="flex flex-col gap-2 rounded-xl bg-amber-500/10 p-3 text-sm">
            <span className="font-medium">
              {source ? source.approvalTitle : "The assistant wants to change the run function"}
            </span>
            {why && <span className="text-muted-foreground text-xs">{why}</span>}
            <RunAnswerNotice />
            {code && (
              <pre className="max-h-48 overflow-auto rounded-lg bg-background p-2 font-mono text-[11px] leading-snug ring-1 ring-foreground/10">
                {code}
              </pre>
            )}
            <div className="flex justify-end gap-2">
              <Button
                size="sm"
                variant="ghost"
                className="bg-rose-500/10 text-rose-800 hover:bg-rose-500/18 dark:text-rose-200"
                disabled={disabled || busy === callId}
                onClick={() => void act(r, false)}
              >
                <X data-icon="inline-start" />
                Reject
              </Button>
              <Button
                size="sm"
                className="bg-emerald-600 text-white hover:bg-emerald-700"
                disabled={disabled || busy === callId}
                onClick={() => void act(r, true)}
              >
                <Check data-icon="inline-start" />
                Approve
              </Button>
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** Where another screen's assistant differs from the design's: how it is asked, and what it says of itself. */
export interface AssistantSource {
  /** Sends a question, with the view it was asked from; answers with the turn that takes it. */
  ask(text: string, view: string | null): Promise<string>;
  /** The question a recorded turn was given, or null when the turn is not part of this conversation. */
  heard(record: StudyRecordItem): { text: string; platform: boolean } | null;
  /** Resolves false when the person cancelled and nothing was sent. */
  decide(record: StudyRecordItem, approve: boolean): Promise<unknown>;
  approvalTitle: string;
  approvalText(record: StudyRecordItem): string;
  title: string;
  help: string;
  suggestions: string[];
  /** The heading of what the assistant wrote when the platform asked it. */
  platformTitle: string;
}

/**
 * "Ask the assistant" of the Design and Execution studios. The thread is fed by the Workspace's own stream: the study
 * record gives the turn, its thoughts and tool calls; the live deltas give the answer as it is written.
 */
export function DesignAssistant({
  projectId,
  workspaceId,
  designId = "",
  designTitle = "",
  source,
  records,
  live,
  stream,
  disabled,
  closed,
  pending,
  onTaken,
  screen,
  context,
  draftRef,
  proposals,
}: {
  projectId: string;
  workspaceId: string;
  designId?: string;
  designTitle?: string;
  source?: AssistantSource;
  records: StudyRecordItem[];
  live: Record<string, StreamDelta & { full: string }>;
  stream: StreamState;
  disabled: boolean;
  /** Why no question can be asked here (no run to work in), said to the person. */
  closed?: string | null;
  /** A question asked from elsewhere on the screen, sent once by its id. */
  pending?: Asked | null;
  /** The pending question was taken up: it must not be sent again when this panel comes back. */
  onTaken?(): void;
  /** What the researcher has open, in the words of the page: shown in the box and sent with each question. */
  context: string;
  /** What the researcher has on screen now, sent with each question. */
  screen?: () => AskScreen;
  /** The unsent question, held by the screen: this panel is unmounted while a narrow screen has it closed. */
  draftRef: RefObject<string>;
  /** What the assistant proposed and nobody used yet, over the composer. */
  proposals?: ReactNode;
}) {
  const [sent, setSent] = useState<Sent[]>([]);
  const [sending, setSending] = useState(false);
  const [attach, setAttach] = useState(true);
  const unasked = disabled || Boolean(closed);

  // The conversation about this design is read back from the study record: each turn records the question it was
  // asked, so a reload or another device shows the same thread. A question just sent shows until its record arrives.
  const prefixes = useMemo(
    () => [`About the design "${designTitle}" (id ${designId}): `, `About the design "${designTitle}": `],
    [designTitle, designId],
  );
  const { messages, turns } = useMemo(() => {
    const asked: Sent[] = records.flatMap((r) => {
      if (r.kind !== "turn.started" || r.payload.role === "critic" || typeof r.payload.text !== "string") return [];
      const found = source ? source.heard(r) : questionOf(r.payload.text, prefixes);
      return found ? [{ turn: String(r.payload.turn_id), at: Date.parse(r.created_at), ...found }] : [];
    });
    const known = new Set(asked.map((m) => m.turn));
    const thread = [...asked, ...sent.filter((m) => !known.has(m.turn))];
    const turns = new Map(thread.map((m) => [m.turn, turnOf(m, records, live)]));
    const messages = thread.flatMap((m): ThreadMessageLike[] => {
      const turn = turns.get(m.turn);
      const custom = { platform: Boolean(m.platform), turn: m.turn };
      return [
        { id: `user-${m.turn}`, role: "user", content: pointText(m.text), metadata: { custom } },
        {
          id: `assistant-${m.turn}`,
          role: "assistant",
          content: turn?.text ? [{ type: "text", text: turn.text }] : [],
          status: turn?.finished ? { type: "complete", reason: "stop" } : { type: "running" },
          metadata: { custom },
        },
      ];
    });
    return { messages, turns };
  }, [prefixes, source, sent, records, live]);
  const running = sending || [...turns.values()].some((t) => !t.finished);

  async function onNew(message: AppendMessage) {
    const text = message.content
      .map((part) => (part.type === "text" ? part.text : ""))
      .join("")
      .trim();
    await send(text);
  }

  // a question asked from elsewhere on the screen (a critique item's "Ask the assistant") is sent once
  const asked = useRef<number | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: send once per asked question
  useEffect(() => {
    if (!pending || asked.current === pending.id || unasked) return;
    asked.current = pending.id;
    onTaken?.();
    if (!running) return void send(pending.text, pending.focus);
    // the assistant takes one question at a time: this one waits in the box, after what is written there
    screen?.();
    const composer = runtime.thread.composer;
    composer.setText([composer.getState().text.trim(), pending.text].filter(Boolean).join("\n\n"));
    toast.info("The assistant is still working.", {
      description: "Your question is in the box. Send it when it is done.",
    });
  }, [pending?.id]);

  async function send(text: string, focus?: AskScreen["focus"]) {
    if (!text) return;
    setSending(true);
    try {
      const now = screen?.();
      // removing the view counts for one question
      setAttach(true);
      const turn_id = source
        ? await source.ask(text, attach ? context : null)
        : (
            await fetchDesign.ask(projectId, workspaceId, designId, {
              text,
              screen: now && (attach || focus) ? { ...now, focus: focus ?? now.focus ?? null } : null,
            })
          ).turn_id;
      setSent((list) => [...list, { turn: turn_id, text, at: Date.now() }]);
    } catch (error) {
      showApiError(error);
      // the composer was emptied on send: give the question back, unless another is already being typed
      const composer = runtime.thread.composer;
      if (!composer.getState().text) composer.setText(text);
    } finally {
      setSending(false);
    }
  }

  const runtime = useExternalStoreRuntime<ThreadMessageLike>({
    messages,
    isRunning: running,
    isDisabled: unasked,
    convertMessage: (m) => m,
    onNew,
  });

  // put back what was being typed, never sending it; sending empties the composer, and so the kept text
  useEffect(() => {
    const composer = runtime.thread.composer;
    composer.setText(draftRef.current);
    return composer.subscribe(() => {
      draftRef.current = composer.getState().text;
    });
  }, [runtime, draftRef]);

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ThreadPrimitive.Root className="flex h-full min-h-0 flex-col">
        <ThreadPrimitive.Viewport
          data-cursor="assistant-thread"
          className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overflow-x-hidden px-3.5 py-3.5"
        >
          <ThreadPrimitive.Empty>
            <div className="flex flex-col gap-3 px-1 pt-2 text-xs">
              <div className="flex flex-col gap-1.5">
                <p className="font-medium text-foreground">{source ? source.title : "Ask about this design"}</p>
                <p className="text-muted-foreground leading-relaxed">
                  {source
                    ? source.help
                    : "It reads the design through its tools, never a row of data. It proposes; you decide."}
                </p>
              </div>
              <div className="flex flex-col gap-1.5">
                {(closed ? [] : (source?.suggestions ?? SUGGESTIONS)).map((prompt) => (
                  <ThreadPrimitive.Suggestion
                    key={prompt}
                    prompt={prompt}
                    send
                    className="cursor-pointer rounded-xl border border-border/80 bg-background px-3 py-2 text-left text-foreground/90 leading-snug transition-colors hover:border-foreground/25 hover:bg-muted/40 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {prompt}
                  </ThreadPrimitive.Suggestion>
                ))}
              </div>
            </div>
          </ThreadPrimitive.Empty>
          <ThreadPrimitive.Messages>
            {({ message }) =>
              message.role === "user" ? (
                <UserMessage message={message} quiet={Boolean(source)} />
              ) : (
                <AssistantMessage
                  turn={turns.get(String(message.metadata.custom.turn))}
                  platformTitle={source?.platformTitle}
                />
              )
            }
          </ThreadPrimitive.Messages>
        </ThreadPrimitive.Viewport>
        <Approvals
          projectId={projectId}
          workspaceId={workspaceId}
          records={records}
          disabled={disabled}
          source={source}
        />
        {proposals}
        {closed ? (
          <p className="border-t px-3 py-3 text-muted-foreground text-xs">{closed}</p>
        ) : (
          <AskComposer
            context={attach ? context : null}
            onDetach={() => setAttach(false)}
            running={running}
            disabled={disabled}
            placeholder={disabled ? "You can read this only." : undefined}
            notice={
              stream !== "live" && (
                <p role="status" className="flex items-center gap-2 px-1 text-muted-foreground text-xs">
                  <Spinner className="size-3" /> Connecting to the live stream…
                </p>
              )
            }
          />
        )}
      </ThreadPrimitive.Root>
    </AssistantRuntimeProvider>
  );
}
