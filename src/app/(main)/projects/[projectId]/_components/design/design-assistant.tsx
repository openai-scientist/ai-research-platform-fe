"use client";

import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";

import {
  type AppendMessage,
  AssistantRuntimeProvider,
  ComposerPrimitive,
  MessagePrimitive,
  type MessageState,
  type ReasoningMessagePartProps,
  type TextMessagePartProps,
  type ThreadMessageLike,
  ThreadPrimitive,
  type ToolCallMessagePartProps,
  useExternalStoreRuntime,
} from "@assistant-ui/react";
import { cn } from "cn";
import { ArrowUp, Check, LoaderCircle, X } from "lucide-react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { toast } from "sonner";
import { type OrbState, ThinkingOrb } from "thinking-orbs";

import { RunAnswerNotice } from "@/components/run-answer-gate";
import { Button } from "@/components/ui/button";
import { showApiError } from "@/hooks/use-api";
import type { StreamState } from "@/hooks/use-workspace-stream";
import { type AskScreen, fetchDesign, type StreamDelta, type StudyRecordItem } from "@/lib/api/services/fetch-design";

import { PulseDot } from "../run-studio/run-bits";
import { pointText } from "./design-labels";
import { useMyApprovals } from "./use-my-approvals";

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

type Sent = { turn: string; text: string; platform?: boolean };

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

/** One turn of the assistant, as the study record and the live stream tell it. */
function assistantMessage(
  turn: string,
  records: StudyRecordItem[],
  live: Record<string, StreamDelta & { full: string }>,
): ThreadMessageLike {
  const mine = records.filter((r) => String(r.payload.turn_id ?? "") === turn);
  const parts: Exclude<ThreadMessageLike["content"], string>[number][] = [];
  const tools = new Map<string, { name: string; args: Record<string, unknown>; done?: StudyRecordItem }>();
  let text = "";
  let finished = false;
  for (const r of mine) {
    const p = r.payload;
    if (r.kind === "agent.reasoning" && typeof p.text === "string" && p.text.trim())
      parts.push({ type: "reasoning", text: p.text });
    if (r.kind === "tool.started") {
      const id = String(p.call_id ?? r.seq);
      const given =
        typeof p.arguments === "object" && p.arguments !== null ? (p.arguments as Record<string, unknown>) : {};
      // the agent says why it makes each call: shown under the call
      tools.set(id, { name: String(p.tool ?? ""), args: { ...given, why: p.why ?? null } });
      parts.push({ type: "tool-call", toolCallId: id, toolName: String(p.tool ?? "tool"), args: {} });
    }
    if (r.kind === "tool.finished") {
      const id = String(p.call_id ?? "");
      const known = tools.get(id);
      if (known) known.done = r;
    }
    if (r.kind === "message.done") text = String(p.text ?? "");
    if (r.kind === "turn.finished") finished = true;
  }
  // a tool call shows its arguments and, once finished, how it ended
  const content = parts.map((part) => {
    if (part.type !== "tool-call") return part;
    const known = tools.get(part.toolCallId ?? "");
    return {
      ...part,
      args: (known?.args ?? {}) as never,
      result: known?.done
        ? { status: String(known.done.payload.status ?? "done"), ms: Number(known.done.payload.duration_ms ?? 0) }
        : undefined,
    };
  });
  const streaming = live[turn]?.full ?? "";
  const shown = text || streaming;
  if (shown) content.push({ type: "text", text: shown });
  return {
    id: `assistant-${turn}`,
    role: "assistant",
    content,
    status: finished ? { type: "complete", reason: "stop" } : { type: "running" },
  };
}

function orbOf(message: MessageState): OrbState {
  const parts = message.content;
  const last = parts.at(-1);
  if (last?.type === "tool-call" && last.result === undefined) return "searching";
  if (last?.type === "text") return "composing";
  if (last?.type === "reasoning") return "solving";
  return "working";
}

function Text({ text }: TextMessagePartProps) {
  return (
    <div className="min-w-0 break-words text-sm leading-relaxed [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:mt-2 [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1.5 [&_table]:block [&_table]:max-w-full [&_table]:overflow-x-auto [&_table]:text-xs [&_td]:py-1 [&_td]:pr-3 [&_th]:pr-3 [&_th]:text-left [&_ul]:list-disc [&_ul]:pl-5">
      <Markdown remarkPlugins={[remarkGfm]}>{text}</Markdown>
    </div>
  );
}

function Reasoning({ text }: ReasoningMessagePartProps) {
  return <p className="line-clamp-4 border-l-2 pl-2.5 text-muted-foreground text-xs italic leading-relaxed">{text}</p>;
}

function ToolRow({ toolName, args, result }: ToolCallMessagePartProps) {
  const done = result as { status?: string; ms?: number } | undefined;
  const said = (args as { why?: unknown }).why;
  const why = typeof said === "string" && said.trim() ? said : null;
  return (
    <div className="flex items-start gap-2 text-muted-foreground text-xs">
      {done ? (
        <Check
          className={cn("mt-0.5 size-3.5 shrink-0", done.status === "error" ? "text-rose-600" : "text-emerald-600")}
          aria-hidden
        />
      ) : (
        <LoaderCircle className="mt-0.5 size-3.5 shrink-0 animate-spin" aria-hidden />
      )}
      <span className="min-w-0">
        <span className="text-foreground/80">{TOOL_TITLES[toolName] ?? toolName.replaceAll("_", " ")}</span>
        {done?.ms ? <span className="ml-1.5 tabular-nums">{done.ms} ms</span> : null}
        {why && <span className="block">{why}</span>}
      </span>
    </div>
  );
}

function UserMessage({ message }: { message: MessageState }) {
  if (message.metadata.custom.platform) {
    return (
      <MessagePrimitive.Root className="flex justify-center">
        <div className="max-w-[92%] rounded-full bg-amber-500/12 px-3 py-1 text-center text-amber-900 text-xs dark:text-amber-200">
          Asked by the platform: <MessagePrimitive.Parts />
        </div>
      </MessagePrimitive.Root>
    );
  }
  return (
    <MessagePrimitive.Root className="flex justify-end">
      <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-muted px-3 py-2 text-sm">
        <MessagePrimitive.Parts />
      </div>
    </MessagePrimitive.Root>
  );
}

function AssistantMessage({ message }: { message: MessageState }) {
  const running = message.status?.type === "running";
  const empty = message.content.length === 0;
  return (
    <MessagePrimitive.Root className="grid grid-cols-[auto_minmax(0,1fr)] gap-2.5">
      <span className="mt-0.5">
        {running ? (
          <ThinkingOrb state={orbOf(message)} size={20} aria-label="The assistant is working" />
        ) : (
          <span className="grid size-5 place-items-center rounded-full bg-blue-500/12 font-semibold text-[8.5px] text-blue-700 ring-1 ring-blue-500/30 ring-inset dark:text-blue-300">
            As
          </span>
        )}
      </span>
      <div className="flex min-w-0 flex-col gap-1.5">
        {empty && running && <p className="text-muted-foreground text-sm">Thinking…</p>}
        <MessagePrimitive.Parts components={{ Text, Reasoning, tools: { Fallback: ToolRow } }} />
      </div>
    </MessagePrimitive.Root>
  );
}

/**
 * Ask the assistant of the Design Workspace. The thread is assistant-ui's, fed by the Workspace's own stream: the
 * study record gives the turn, its thoughts and tool calls; the live deltas give the answer as it is written.
 */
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
  /** Sends a question; answers with the turn that takes it. */
  ask(text: string): Promise<string>;
  /** The question a recorded turn was given, or null when the turn is not part of this conversation. */
  heard(record: StudyRecordItem): { text: string; platform: boolean } | null;
  /** Resolves false when the person cancelled and nothing was sent. */
  decide(record: StudyRecordItem, approve: boolean): Promise<unknown>;
  approvalTitle: string;
  approvalText(record: StudyRecordItem): string;
  title: string;
  help: string;
  placeholder: string;
  suggestions: string[];
}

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
  screen,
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
  /** What the researcher has on screen now, sent with each question. */
  screen?: () => AskScreen;
  /** The unsent question, held by the screen: this panel is unmounted while a narrow screen has it closed. */
  draftRef: RefObject<string>;
  /** What the assistant proposed and nobody used yet, over the composer. */
  proposals?: ReactNode;
}) {
  const [sent, setSent] = useState<Sent[]>([]);
  const [sending, setSending] = useState(false);
  const unasked = disabled || Boolean(closed);

  // The conversation about this design is read back from the study record: each turn records the question it was
  // asked, so a reload or another device shows the same thread. A question just sent shows until its record arrives.
  const prefixes = useMemo(
    () => [`About the design "${designTitle}" (id ${designId}): `, `About the design "${designTitle}": `],
    [designTitle, designId],
  );
  const messages = useMemo<ThreadMessageLike[]>(() => {
    const asked: Sent[] = records.flatMap((r) => {
      if (r.kind !== "turn.started" || r.payload.role === "critic" || typeof r.payload.text !== "string") return [];
      const found = source ? source.heard(r) : questionOf(r.payload.text, prefixes);
      return found ? [{ turn: String(r.payload.turn_id), ...found }] : [];
    });
    const known = new Set(asked.map((m) => m.turn));
    const thread = [...asked, ...sent.filter((m) => !known.has(m.turn))];
    return thread.flatMap((m) => [
      {
        id: `user-${m.turn}`,
        role: "user" as const,
        content: pointText(m.text),
        metadata: { custom: { platform: Boolean(m.platform) } },
      },
      assistantMessage(m.turn, records, live),
    ]);
  }, [prefixes, source, sent, records, live]);
  const running = sending || messages.some((m) => m.role === "assistant" && m.status?.type === "running");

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
    void send(pending.text, pending.focus);
  }, [pending?.id]);

  async function send(text: string, focus?: AskScreen["focus"]) {
    if (!text) return;
    setSending(true);
    try {
      const now = screen?.();
      const turn_id = source
        ? await source.ask(text)
        : (
            await fetchDesign.ask(projectId, workspaceId, designId, {
              text,
              screen: now ? { ...now, focus: focus ?? now.focus ?? null } : null,
            })
          ).turn_id;
      setSent((list) => [...list, { turn: turn_id, text }]);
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
          className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden px-3.5 py-3.5"
        >
          <ThreadPrimitive.Empty>
            <div className="flex flex-col gap-3 pt-2">
              <div className="flex items-center gap-2.5">
                <ThinkingOrb state="breathing" size={32} aria-label="The assistant" />
                <div className="min-w-0">
                  <p className="font-medium text-sm">{source ? source.title : "Ask about this design"}</p>
                  <p className="text-muted-foreground text-xs leading-relaxed">
                    {source
                      ? source.help
                      : "It reads the design through its tools, never a row of data. It proposes; you decide."}
                  </p>
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                {(closed ? [] : (source?.suggestions ?? SUGGESTIONS)).map((prompt) => (
                  <ThreadPrimitive.Suggestion
                    key={prompt}
                    prompt={prompt}
                    send
                    className="rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-muted disabled:opacity-60"
                  >
                    {prompt}
                  </ThreadPrimitive.Suggestion>
                ))}
              </div>
            </div>
          </ThreadPrimitive.Empty>
          <ThreadPrimitive.Messages>
            {({ message }) =>
              message.role === "user" ? <UserMessage message={message} /> : <AssistantMessage message={message} />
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
        {/* the composer of the other studios */}
        <div className="flex flex-col gap-2 px-3 pt-1.5 pb-3">
          {closed && <p className="text-muted-foreground text-xs">{closed}</p>}
          <ComposerPrimitive.Root
            hidden={Boolean(closed)}
            className="flex flex-col gap-2.5 overflow-hidden rounded-2xl border border-border bg-background px-3.5 pt-3 pb-2.5 shadow-xs transition-[border-color,box-shadow] focus-within:border-foreground/35 focus-within:ring-2 focus-within:ring-ring/20 dark:border-border/80 dark:focus-within:border-foreground/25 dark:focus-within:ring-0"
          >
            <ComposerPrimitive.Input
              rows={2}
              aria-label="Message"
              placeholder={
                source ? source.placeholder : disabled ? "You can read this design only." : "Ask about this design…"
              }
              className="block max-h-30 min-h-11 w-full resize-none bg-transparent text-foreground text-sm leading-6 outline-none placeholder:text-muted-foreground"
            />
            <div className="flex items-center justify-between gap-2">
              <p className="flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs">
                <PulseDot className={stream === "live" ? "bg-emerald-500" : "bg-amber-500"} pulse={stream === "live"} />
                <span className="truncate">{stream === "live" ? "Live" : "Connecting…"}</span>
              </p>
              <ComposerPrimitive.Send
                aria-label="Send"
                className="grid size-7 shrink-0 place-items-center rounded-full bg-foreground text-background hover:bg-foreground/90 disabled:opacity-40"
              >
                <ArrowUp className="size-4" />
              </ComposerPrimitive.Send>
            </div>
          </ComposerPrimitive.Root>
        </div>
      </ThreadPrimitive.Root>
    </AssistantRuntimeProvider>
  );
}
