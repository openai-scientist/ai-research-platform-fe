"use client";

import { type RefObject, useEffect, useMemo, useState } from "react";

import {
  ActionBarPrimitive,
  type AppendMessage,
  AssistantRuntimeProvider,
  ComposerPrimitive,
  MessagePrimitive,
  type MessageState,
  type TextMessagePartProps,
  type ThreadMessageLike,
  ThreadPrimitive,
  useExternalStoreRuntime,
} from "@assistant-ui/react";
import { cn } from "cn";
import { ArrowUp, Check, ChevronDown, Copy, LoaderCircle, Sparkles } from "lucide-react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import { showApiError } from "@/hooks/use-api";
import type { StreamState } from "@/hooks/use-workspace-stream";
import type { StreamDelta, StudyRecordItem } from "@/lib/api/services/fetch-design";

import { Approvals, type AssistantSource } from "../design/design-assistant";

const TOOL_TITLES: Record<string, string> = {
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

type Sent = { turn: string; text: string; platform?: boolean };

interface TurnTool {
  id: string;
  name: string;
  why: string | null;
  done: boolean;
  status?: string;
  ms?: number;
}

interface TurnData {
  turn: string;
  tools: TurnTool[];
  reasoning: string[];
  text: string;
  finished: boolean;
  platform: boolean;
}

function collectTurn(
  turn: string,
  platform: boolean,
  records: StudyRecordItem[],
  live: Record<string, StreamDelta & { full: string }>,
): TurnData {
  const mine = records.filter((r) => String(r.payload.turn_id ?? "") === turn);
  const tools: TurnTool[] = [];
  const byId = new Map<string, TurnTool>();
  const reasoning: string[] = [];
  let text = "";
  let finished = false;

  for (const r of mine) {
    const p = r.payload;
    if (r.kind === "agent.reasoning" && typeof p.text === "string" && p.text.trim()) {
      reasoning.push(p.text.trim());
    }
    if (r.kind === "tool.started") {
      const id = String(p.call_id ?? r.seq);
      const entry: TurnTool = {
        id,
        name: String(p.tool ?? "tool"),
        why: typeof p.why === "string" && p.why.trim() ? p.why.trim() : null,
        done: false,
      };
      byId.set(id, entry);
      tools.push(entry);
    }
    if (r.kind === "tool.finished") {
      const id = String(p.call_id ?? "");
      const known = byId.get(id);
      if (known) {
        known.done = true;
        known.status = String(p.status ?? "done");
        known.ms = Number(p.duration_ms ?? 0);
      }
    }
    if (r.kind === "message.done") text = String(p.text ?? "");
    if (r.kind === "turn.finished") finished = true;
  }

  const streaming = live[turn]?.full ?? "";
  return { turn, tools, reasoning, text: text || streaming, finished, platform };
}

function AssistantMarkdown({ text }: TextMessagePartProps) {
  return (
    <div className="min-w-0 break-words text-[13.5px] text-foreground/95 leading-relaxed [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-px [&_code]:font-mono [&_code]:text-[0.85em] [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:mt-2 [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1.5 [&_table]:block [&_table]:max-w-full [&_table]:overflow-x-auto [&_table]:text-xs [&_td]:py-1 [&_td]:pr-3 [&_th]:pr-3 [&_th]:text-left [&_ul]:list-disc [&_ul]:pl-5">
      <Markdown remarkPlugins={[remarkGfm]}>{text}</Markdown>
    </div>
  );
}

function ToolGroupCard({ tools, running }: { tools: TurnTool[]; running: boolean }) {
  const [open, setOpen] = useState(false);
  if (!tools.length) return null;
  const pending = tools.filter((t) => !t.done);
  const label =
    pending.length > 0
      ? (TOOL_TITLES[pending[0].name] ?? pending[0].name.replaceAll("_", " "))
      : `Checked ${tools.length} ${tools.length === 1 ? "source" : "sources"}`;

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="overflow-hidden rounded-lg border border-border/70 bg-background/80">
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="flex w-full cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 text-left text-muted-foreground text-xs transition-colors hover:text-foreground"
          >
            <span className="flex min-w-0 items-center gap-1.5">
              {pending.length > 0 || running ? (
                <LoaderCircle className="size-3 shrink-0 animate-spin text-sky-600 dark:text-sky-400" aria-hidden />
              ) : (
                <Check className="size-3 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden />
              )}
              <span className="truncate font-medium text-foreground/85">{label}</span>
            </span>
            <ChevronDown className={cn("size-3.5 shrink-0 transition-transform", open && "rotate-180")} aria-hidden />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className="border-border/60 border-t px-2.5 py-2">
          <ul className="flex flex-col gap-1.5">
            {tools.map((t) => (
              <li key={t.id} className="flex items-start gap-2 text-[11.5px] text-muted-foreground">
                {t.done ? (
                  <Check
                    className={cn(
                      "mt-0.5 size-3 shrink-0",
                      t.status === "error" ? "text-rose-600 dark:text-rose-400" : "text-teal-600 dark:text-teal-400",
                    )}
                    aria-hidden
                  />
                ) : (
                  <LoaderCircle className="mt-0.5 size-3 shrink-0 animate-spin" aria-hidden />
                )}
                <span className="min-w-0 flex-1">
                  <span className="text-foreground/85">{TOOL_TITLES[t.name] ?? t.name.replaceAll("_", " ")}</span>
                  {t.ms ? <span className="ml-1.5 font-mono text-[10.5px] tabular-nums">{t.ms} ms</span> : null}
                  {t.why && <span className="block text-[11px] text-muted-foreground">{t.why}</span>}
                </span>
              </li>
            ))}
          </ul>
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
}

function PlatformAutoTurn({ data }: { data: TurnData }) {
  const [open, setOpen] = useState(false);
  const running = !data.finished;
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="overflow-hidden rounded-xl border border-border/70 bg-muted/30">
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-muted-foreground text-xs transition-colors hover:text-foreground"
          >
            <span className="flex min-w-0 items-center gap-1.5">
              {running ? (
                <Spinner className="size-3 shrink-0 text-sky-600 dark:text-sky-400" />
              ) : (
                <Sparkles className="size-3 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden />
              )}
              <span className="truncate font-medium text-foreground/85">
                {running ? "Assistant is reviewing the run…" : "Automatic review after sandbox run"}
              </span>
            </span>
            <ChevronDown className={cn("size-3.5 shrink-0 transition-transform", open && "rotate-180")} aria-hidden />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className="flex flex-col gap-2.5 border-border/60 border-t px-3 py-2.5">
          {data.tools.length > 0 && <ToolGroupCard tools={data.tools} running={running} />}
          {data.text ? (
            <div className="min-w-0 break-words text-muted-foreground text-xs leading-relaxed [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-4 [&_p]:my-1 [&_ul]:list-disc [&_ul]:pl-4">
              <Markdown remarkPlugins={[remarkGfm]}>{data.text}</Markdown>
            </div>
          ) : (
            <p className="text-muted-foreground text-xs">{running ? "Working…" : "Completed without notes."}</p>
          )}
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
}

function ExecutionUserMessage({ message }: { message: MessageState }) {
  if (message.metadata.custom.platform) return null;
  return (
    <MessagePrimitive.Root className="flex w-full justify-end">
      <div className="max-w-[86%] rounded-2xl rounded-br-sm bg-sidebar-accent px-3.5 py-2.5 text-[13.5px] text-sidebar-accent-foreground leading-relaxed">
        <MessagePrimitive.Parts />
      </div>
    </MessagePrimitive.Root>
  );
}

function ExecutionAssistantMessage({
  message,
  turns,
}: {
  message: MessageState;
  turns: ReadonlyMap<string, TurnData>;
}) {
  const turnId = String(message.metadata.custom.turn ?? "");
  const data = turns.get(turnId);
  if (data?.platform) {
    return (
      <MessagePrimitive.Root className="min-w-0">
        <PlatformAutoTurn data={data} />
      </MessagePrimitive.Root>
    );
  }

  const running = message.status?.type === "running";
  const hasText = Boolean(data?.text);

  return (
    <MessagePrimitive.Root className="flex min-w-0 flex-col gap-2">
      {data && data.tools.length > 0 && <ToolGroupCard tools={data.tools} running={running} />}
      {!hasText && running && (
        <div className="flex items-center gap-2 text-muted-foreground text-xs">
          <Spinner className="size-3.5 text-sky-600 dark:text-sky-400" />
          <span>Thinking…</span>
        </div>
      )}
      {hasText && <MessagePrimitive.Parts components={{ Text: AssistantMarkdown }} />}
      {hasText && !running && (
        <ActionBarPrimitive.Root className="flex items-center gap-1 pt-0.5">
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

/** HSW/Codex-style assistant thread for Execution: full-width replies, grouped tools, collapsible platform auto-turns. */
export function ExecutionAssistant({
  projectId,
  workspaceId,
  source,
  records,
  live,
  stream,
  disabled,
  closed,
  draftRef,
}: {
  projectId: string;
  workspaceId: string;
  source: AssistantSource;
  records: StudyRecordItem[];
  live: Record<string, StreamDelta & { full: string }>;
  stream: StreamState;
  disabled: boolean;
  closed?: string | null;
  draftRef: RefObject<string>;
}) {
  const [sent, setSent] = useState<Sent[]>([]);
  const [sending, setSending] = useState(false);
  const unasked = disabled || Boolean(closed);

  const { messages, turns } = useMemo(() => {
    const asked: Sent[] = records.flatMap((r) => {
      if (r.kind !== "turn.started" || r.payload.role === "critic" || typeof r.payload.text !== "string") return [];
      const found = source.heard(r);
      return found ? [{ turn: String(r.payload.turn_id), ...found }] : [];
    });
    const known = new Set(asked.map((m) => m.turn));
    const thread = [...asked, ...sent.filter((m) => !known.has(m.turn))];
    const turnMap = new Map<string, TurnData>();
    const list: ThreadMessageLike[] = [];

    for (const item of thread) {
      const data = collectTurn(item.turn, Boolean(item.platform), records, live);
      turnMap.set(item.turn, data);
      if (!item.platform) {
        list.push({
          id: `user-${item.turn}`,
          role: "user",
          content: item.text,
          metadata: { custom: { platform: false, turn: item.turn } },
        });
      }
      list.push({
        id: `assistant-${item.turn}`,
        role: "assistant",
        content: data.text ? [{ type: "text", text: data.text }] : [],
        status: data.finished ? { type: "complete", reason: "stop" } : { type: "running" },
        metadata: { custom: { platform: Boolean(item.platform), turn: item.turn } },
      });
    }
    return { messages: list, turns: turnMap };
  }, [source, sent, records, live]);

  const running = sending || messages.some((m) => m.role === "assistant" && m.status?.type === "running");

  async function onNew(message: AppendMessage) {
    const text = message.content
      .map((part) => (part.type === "text" ? part.text : ""))
      .join("")
      .trim();
    if (!text) return;
    setSending(true);
    try {
      const turn_id = await source.ask(text);
      setSent((list) => [...list, { turn: turn_id, text }]);
    } catch (error) {
      showApiError(error);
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
          className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto overflow-x-hidden px-3.5 py-3.5"
        >
          <ThreadPrimitive.Empty>
            <div className="flex flex-col gap-3 pt-1">
              <div className="flex flex-col gap-1">
                <p className="inline-flex items-center gap-1.5 font-semibold text-foreground text-xs">
                  <Sparkles className="size-3.5 text-teal-600 dark:text-teal-400" aria-hidden />
                  {source.title}
                </p>
                <p className="text-muted-foreground text-xs leading-relaxed">{source.help}</p>
              </div>
              {!closed && (
                <div className="flex flex-col gap-1.5">
                  {source.suggestions.map((prompt) => (
                    <ThreadPrimitive.Suggestion
                      key={prompt}
                      prompt={prompt}
                      send
                      className="cursor-pointer rounded-xl border border-border/80 bg-background px-3 py-2 text-left text-foreground/90 text-xs leading-snug transition-colors hover:border-foreground/25 hover:bg-muted/40 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {prompt}
                    </ThreadPrimitive.Suggestion>
                  ))}
                </div>
              )}
            </div>
          </ThreadPrimitive.Empty>

          <ThreadPrimitive.Messages>
            {({ message }) =>
              message.role === "user" ? (
                <ExecutionUserMessage message={message} />
              ) : (
                <ExecutionAssistantMessage message={message} turns={turns} />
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

        <div className="flex flex-col gap-1.5 border-t bg-sidebar px-3 py-2.5">
          {stream !== "live" && !closed && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-lg border border-amber-500/25 bg-amber-500/8 px-2.5 py-1.5 text-amber-900 text-xs dark:text-amber-200"
            >
              <Spinner className="size-3" />
              <span>Connecting to the live stream…</span>
            </div>
          )}

          {closed ? (
            <p className="py-1 text-muted-foreground text-xs">{closed}</p>
          ) : (
            <ComposerPrimitive.Root className="flex flex-col gap-1.5 rounded-xl border border-border bg-background p-2 shadow-2xs focus-within:border-foreground/30">
              <ComposerPrimitive.Input
                rows={2}
                placeholder={source.placeholder}
                className="max-h-32 min-h-10 w-full resize-none bg-transparent px-1 py-0.5 text-xs leading-relaxed outline-none placeholder:text-muted-foreground"
              />
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="px-1 text-[11px] text-muted-foreground">Execution assistant</span>
                <ComposerPrimitive.Send
                  aria-label="Send"
                  className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-lg bg-foreground text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ArrowUp className="size-3.5" />
                </ComposerPrimitive.Send>
              </div>
            </ComposerPrimitive.Root>
          )}
        </div>
      </ThreadPrimitive.Root>
    </AssistantRuntimeProvider>
  );
}
