"use client";

import { type RefObject, useEffect, useMemo, useRef } from "react";

import { cn } from "cn";
import { ArrowRight } from "lucide-react";

import { Tabs, TabsContent } from "@/components/ui/tabs";
import type { StreamState } from "@/hooks/use-workspace-stream";
import { submitWorkspaceTurn } from "@/hooks/workspace-turn";
import { dswAgentChat } from "@/lib/api/services/dsw/agent-chat";
import type { StreamDelta, StudyRecordItem } from "@/lib/api/services/fetch-design";
import type { PhaseKey } from "@/lib/api/services/fetch-execution";

import { StudioAgentTabs } from "../../workspaces/_components/studio-layout";
import { ActorAvatar } from "../design/design-agents";
import { type AssistantSource, DesignAssistant } from "../design/design-assistant";
import { ACTORS, type Actor } from "../design/design-meta";
import { activityLines } from "./execution-activity";
import { type Now, plain, STEP_COPY } from "./execution-model";

const NEXT =
  "flex w-full flex-col items-start gap-0.5 rounded-xl bg-foreground px-3.5 py-3 text-left text-background outline-none transition-transform hover:-translate-y-px focus-visible:ring-2 focus-visible:ring-ring [&_span]:text-inherit";

/** The words the platform's own turns are shown as: their text is written for the model. */
const PLATFORM = "[platform]";

function assistantSource({
  projectId,
  workspaceId,
  runId,
  asked,
}: {
  projectId: string;
  workspaceId: string;
  runId: string;
  asked: string | null;
}): AssistantSource {
  const sessions = async () => (await dswAgentChat.listSessions(projectId, workspaceId, undefined, runId)) ?? [];
  return {
    ask: async (text) => {
      const all = (await sessions()).filter((s) => s.role === "assistant");
      // the session the platform's own turns run in, so that the answer knows what was found
      const session =
        all.find((s) => s.id === asked) ??
        all.at(0) ??
        (await dswAgentChat.openSession(projectId, workspaceId, { mode: null, role: "assistant" }, runId)).data;
      // a new turn when the session is idle; a message only into a turn that is running
      let turn = session.turn_id;
      await submitWorkspaceTurn({
        projectId,
        workspaceId,
        runId,
        sessionId: session.id,
        text,
        startOnly: false,
        running: session.status === "running",
        signal: new AbortController().signal,
        sync: (_, turnId) => {
          turn = turnId ?? turn;
        },
      });
      return turn ?? "";
    },
    heard: (record) => {
      const text = String(record.payload.text);
      if (text.startsWith(PLATFORM)) return { text: "Look into the work and write what you find.", platform: true };
      return { text, platform: false };
    },
    decide: async (record, approve) => {
      const session = (await sessions()).find((s) => s.turn_id === String(record.payload.turn_id));
      if (!session) throw new Error("This request no longer waits for you.");
      await dswAgentChat.decideApprovals(
        projectId,
        workspaceId,
        session.id,
        [{ call_id: String(record.payload.call_id), approve }],
        runId,
      );
    },
    approvalTitle: "The assistant asks before it goes on",
    approvalText: (record) => {
      const args = (record.payload.arguments ?? {}) as Record<string, unknown>;
      return plain([args.what, args.why ?? record.payload.why].filter((v) => typeof v === "string").join(" "));
    },
    title: "Ask about this run",
    help: "It reads the plan and the results, and can run exploratory analyses. It never changes the locked plan.",
    placeholder: "Ask about this run…",
    suggestions: [
      "What do these results mean, in plain words?",
      "What can I not conclude from this run?",
      "Why is the baseline better or worse here?",
    ],
  };
}

const TEAM: Actor[] = ["you", "platform", "sandbox", "assistant", "critic"];

/** Who took part and the last thing each did, as the Design studio lists its team. */
function Roster({ records }: { records: StudyRecordItem[] }) {
  const last = new Map(activityLines(records).map((line) => [line.actor, line.text]));
  return (
    <ul className="flex flex-col">
      {TEAM.map((actor) => (
        <li key={actor} className="grid grid-cols-[32px_minmax(0,1fr)] items-start gap-2.5 rounded-xl px-2.5 py-2">
          <span className="mt-0.5 grid size-8 place-items-center">
            <ActorAvatar actor={actor} />
          </span>
          <span className="min-w-0">
            <span className="block font-medium text-[13px]">{ACTORS[actor].name}</span>
            <span className="line-clamp-1 text-muted-foreground text-xs leading-snug">
              {last.get(actor) ?? "Not started"}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function Activity({ records }: { records: StudyRecordItem[] }) {
  const end = useRef<HTMLDivElement>(null);
  const items = activityLines(records);
  const last = items.at(-1)?.seq;
  useEffect(() => {
    if (last) end.current?.scrollIntoView({ block: "nearest" });
  }, [last]);
  if (!items.length)
    return (
      <p className="text-muted-foreground text-xs">
        Nothing recorded yet. Every step appears here the moment it is written to the study record.
      </p>
    );
  return (
    <ol className="flex flex-col gap-3">
      {items.map((item) => (
        <li key={item.seq} className="grid grid-cols-[auto_1fr] gap-2.5 text-xs">
          <ActorAvatar actor={item.actor} size="sm" />
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <b className={cn("font-semibold", ACTORS[item.actor].text)}>{ACTORS[item.actor].name}</b>
            <time className="ml-1.5 text-[10.5px] text-muted-foreground tabular-nums" dateTime={item.at}>
              {new Date(item.at).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
            </time>
            <p className="mt-px leading-relaxed">{item.text}</p>
          </div>
        </li>
      ))}
      <div ref={end} />
    </ol>
  );
}

export function ExecutionAside({
  projectId,
  workspaceId,
  runId,
  now,
  onStep,
  facts,
  records,
  live,
  stream,
  asked,
  canAsk,
  closed,
  tab,
  onTab,
  draftRef,
}: {
  projectId: string;
  workspaceId: string;
  runId: string;
  now: Now;
  onStep(step: PhaseKey): void;
  facts: [label: string, value: string][];
  records: StudyRecordItem[];
  live: Record<string, StreamDelta & { full: string }>;
  stream: StreamState;
  /** The session of the platform's own turns. */
  asked: string | null;
  canAsk: boolean;
  /** Why the assistant cannot be asked here; null when it can. */
  closed: string | null;
  tab: string;
  onTab(tab: string): void;
  draftRef: RefObject<string>;
}) {
  const source = useMemo(
    () => assistantSource({ projectId, workspaceId, runId, asked }),
    [projectId, workspaceId, runId, asked],
  );
  const count = activityLines(records).length;
  const decided = new Set(records.filter((r) => r.kind === "approval.decided").map((r) => r.payload.call_id));
  const approvals = records.some((r) => r.kind === "approval.requested" && !decided.has(r.payload.call_id));
  const copy = STEP_COPY[now.step];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Tabs value={tab} onValueChange={onTab} className="flex min-h-0 flex-1 flex-col gap-0">
        <StudioAgentTabs pendingNow={now.tone === "yours"} count={count} pendingChat={canAsk && approvals} />
        <TabsContent value="now" className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex flex-col gap-4 p-3">
            <button type="button" onClick={() => onStep(now.step)} className={NEXT}>
              <span className="font-medium text-sm">{now.title}</span>
              <span className="text-xs leading-relaxed opacity-80">{now.detail}</span>
              <span className="mt-1.5 flex w-full items-center justify-between gap-2 text-xs">
                {copy.label}
                <ArrowRight className="size-4" aria-hidden />
              </span>
            </button>
            <Roster records={records} />
            {facts.length > 0 && (
              <dl className="grid grid-cols-3 gap-2 px-1">
                {facts.map(([label, value]) => (
                  <div key={label} className="flex min-w-0 flex-col rounded-xl bg-muted/50 px-3 py-2">
                    <dd className="truncate font-semibold text-sm tabular-nums" title={value}>
                      {value}
                    </dd>
                    <dt className="text-[11px] text-muted-foreground">{label}</dt>
                  </div>
                ))}
              </dl>
            )}
          </div>
        </TabsContent>
        <TabsContent value="activity" className="min-h-0 flex-1 overflow-y-auto p-3">
          <Activity records={records} />
        </TabsContent>
        {/* kept mounted, so a question being typed outlives a look at another tab */}
        <TabsContent value="chat" forceMount className="min-h-0 flex-1 data-[state=inactive]:hidden">
          <DesignAssistant
            projectId={projectId}
            workspaceId={workspaceId}
            source={source}
            records={records}
            live={live}
            stream={stream}
            disabled={!canAsk}
            closed={closed}
            draftRef={draftRef}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
