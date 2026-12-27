"use client";

import { type RefObject, useEffect, useMemo, useRef } from "react";

import Link from "next/link";

import { cn } from "cn";
import { ArrowRight, Check, Clock, Info } from "lucide-react";

import { useRunAnswerGate } from "@/components/run-answer-gate";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import type { StreamState } from "@/hooks/use-workspace-stream";
import { submitWorkspaceTurn } from "@/hooks/workspace-turn";
import { dswAgentChat } from "@/lib/api/services/dsw/agent-chat";
import type { StreamDelta, StudyRecordItem } from "@/lib/api/services/fetch-design";
import type { PhaseKey } from "@/lib/api/services/fetch-execution";

import { StudioAgentTabs } from "../../workspaces/_components/studio-layout";
import { ActorAvatar } from "../design/design-agents";
import { type Asked, type AssistantSource, DesignAssistant } from "../design/design-assistant";
import { ACTORS, type Actor } from "../design/design-meta";
import type { PersonOf } from "../design/use-person-of";
import { activityLines } from "./execution-activity";
import { type Now, plain, STEP_COPY } from "./execution-model";
import { Caret } from "./live";

/** The words the platform's own turns are shown as: their text is written for the model. */
const PLATFORM = "[platform]";

/** Where the person's own words end in a question: what they had open follows. */
const SCREEN = "\n\n<screen>";

function assistantSource({
  projectId,
  workspaceId,
  runId,
  asked,
  confirm,
}: {
  projectId: string;
  workspaceId: string;
  runId: string;
  asked: string | null;
  confirm(what: string): Promise<boolean>;
}): AssistantSource {
  const sessions = async () => (await dswAgentChat.listSessions(projectId, workspaceId, undefined, runId)) ?? [];
  return {
    ask: async (text, view) => {
      const all = (await sessions()).filter((s) => s.role === "assistant");
      // the session the platform's own turns run in, so that the answer knows what was found
      const session =
        all.find((s) => s.id === asked) ??
        all.at(0) ??
        (await dswAgentChat.openSession(projectId, workspaceId, { role: "assistant" }, runId)).data;
      // a new turn when the session is idle; a message only into a turn that is running
      let turn = session.turn_id;
      await submitWorkspaceTurn({
        projectId,
        workspaceId,
        runId,
        sessionId: session.id,
        text: view ? `${text}${SCREEN}\nThe researcher has this open: ${view}\n</screen>` : text,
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
      return { text: text.split(SCREEN)[0], platform: false };
    },
    decide: async (record, approve) => {
      if (!(await confirm(approve ? "an approval of what the assistant asked for" : "a rejection"))) return false;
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
    platformTitle: "Automatic review after sandbox run",
    help: "Ask about the locked plan, metrics, or results. It can run exploratory analyses and never changes the locked plan.",
    suggestions: [
      "What do these results mean, in plain words?",
      "What can I not conclude from this run?",
      "Why is the baseline better or worse here?",
    ],
  };
}

const TEAM: Actor[] = ["you", "sandbox", "assistant", "critic", "platform"];

/** What an actor does while the person is the one asked. */
const BESIDE_YOU: Record<Actor, string> = {
  you: "",
  pm: "",
  sandbox: "Running the test",
  assistant: "Reading the results and writing a draft",
  critic: "Reading the work",
  platform: "Recording the work",
};

/** Who took part and the last thing each did, styled like HSW's StudioRoster. */
function Roster({
  records,
  now,
  workingActor,
  starterId,
  personOf,
}: {
  records: StudyRecordItem[];
  now: Now;
  workingActor: Actor | null;
  /** Who works in the run while nobody has acted yet. */
  starterId: string | null;
  personOf: PersonOf;
}) {
  const lines = activityLines(records);
  const last = new Map(lines.map((line) => [line.actor, line.text]));
  const person = personOf(lines.findLast((line) => line.actor === "you")?.by ?? starterId);
  return (
    <div className="flex flex-col gap-1.5">
      <p className="px-1 font-medium text-[11px] text-muted-foreground">Team status</p>
      <ul className="flex flex-col gap-1 rounded-xl border border-border/70 bg-background p-1.5 shadow-2xs">
        {TEAM.map((actor) => {
          const isYouTurn = actor === "you" && now.tone === "yours";
          const isWorking = actor === workingActor;
          let badge: { label: string; cls: string } | null = null;
          if (isYouTurn) {
            badge = {
              label: "Your turn",
              cls: "border-amber-500/30 bg-amber-500/12 text-amber-800 dark:text-amber-300",
            };
          } else if (isWorking) {
            badge = {
              label: actor === "critic" ? "Reviewing" : "Running",
              cls: "border-sky-500/30 bg-sky-500/12 text-sky-800 dark:text-sky-300",
            };
          }

          let subtitle = last.get(actor) ?? (actor === "you" ? "No decision pending" : "Not started");
          const name = actor === "you" && !isYouTurn ? person : ACTORS[actor].name;
          if (isYouTurn) subtitle = now.detail;
          else if (isWorking) subtitle = now.tone === "yours" ? BESIDE_YOU[actor] : now.title;
          return (
            <li
              key={actor}
              className={cn(
                "grid grid-cols-[28px_minmax(0,1fr)] items-start gap-2.5 rounded-lg px-2 py-1.5 transition-colors",
                isYouTurn && "bg-amber-500/[0.08]",
                isWorking && "bg-sky-500/[0.08]",
              )}
            >
              <span className="mt-0.5 grid size-7 place-items-center">
                <ActorAvatar actor={actor} name={name} size="md" />
              </span>
              <span className="min-w-0">
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-[12.5px] text-foreground">{name}</span>
                  {badge && (
                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center rounded-full border px-1.5 py-px font-semibold text-[10px]",
                        badge.cls,
                      )}
                    >
                      {badge.label}
                    </span>
                  )}
                </span>
                <span className="line-clamp-1 text-[11.5px] text-muted-foreground leading-snug">{subtitle}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The end of what an agent is writing right now, as it writes it. */
function Writing({ live, onOpen }: { live: Record<string, StreamDelta & { full: string }>; onOpen(): void }) {
  const now = Object.values(live).findLast((l) => l.full.trim());
  if (!now) return null;
  const critic = now.role === "critic";
  const text = plain(now.full.replace(/[*#`>|]+/g, ""));
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={critic}
      className="flex w-full flex-col gap-1.5 rounded-xl border border-sky-500/30 bg-sky-500/[0.06] px-3.5 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring enabled:cursor-pointer enabled:hover:bg-sky-500/10"
    >
      <span className="flex items-center gap-2 font-medium text-foreground text-xs">
        <ActorAvatar actor={critic ? "critic" : "assistant"} size="sm" />
        {critic ? "The reviewer is writing" : "The assistant is writing"}
      </span>
      {/* anchored at its end: the newest words stay in view */}
      <span className="flex max-h-24 flex-col justify-end overflow-hidden text-foreground/85 text-xs leading-relaxed [overflow-wrap:anywhere]">
        <span>
          {text.length > 420 && "…"}
          {text.slice(-420)}
          <Caret />
        </span>
      </span>
    </button>
  );
}

function Activity({ records, personOf }: { records: StudyRecordItem[]; personOf: PersonOf }) {
  const end = useRef<HTMLDivElement>(null);
  const items = activityLines(records);
  const last = items.at(-1)?.seq;
  useEffect(() => {
    if (last) end.current?.scrollIntoView({ block: "nearest" });
  }, [last]);
  if (!items.length)
    return (
      <p className="px-1 py-2 text-muted-foreground text-xs leading-relaxed">
        Nothing recorded yet. Every step appears here the moment it is written to the study record.
      </p>
    );
  return (
    <ol className="divide-y divide-border/60">
      {items
        .map((item) => ({ ...item, name: item.actor === "you" ? personOf(item.by) : ACTORS[item.actor].name }))
        .map((item) => (
          <li key={item.seq} className="grid grid-cols-[auto_1fr] gap-2.5 py-2.5 text-xs">
            <ActorAvatar actor={item.actor} name={item.name} size="sm" className="mt-0.5" />
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <b className={cn("font-semibold", ACTORS[item.actor].text)}>{item.name}</b>
              <time className="ml-1.5 font-mono text-[10.5px] text-muted-foreground tabular-nums" dateTime={item.at}>
                {new Date(item.at).toLocaleTimeString("en-US", {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                })}
              </time>
              <p className="mt-0.5 text-foreground/90 leading-relaxed">{item.text}</p>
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
  starterId,
  personOf,
  now,
  reportHref,
  onStep,
  doneCount,
  stepCount,
  workingActor,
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
  question,
  onTaken,
  context,
}: {
  projectId: string;
  workspaceId: string;
  runId: string;
  starterId: string | null;
  personOf: PersonOf;
  now: Now;
  /** Where the finished study is read; null while its page is not known. */
  reportHref: string | null;
  onStep(step: PhaseKey): void;
  doneCount: number;
  stepCount: number;
  workingActor: Actor | null;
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
  /** The question asked from the page, until the assistant takes it. */
  question: Asked | null;
  onTaken(): void;
  /** The step that is open. */
  context: string;
}) {
  const { confirm } = useRunAnswerGate();
  const source = useMemo(
    () => assistantSource({ projectId, workspaceId, runId, asked, confirm }),
    [projectId, workspaceId, runId, asked, confirm],
  );
  const count = activityLines(records).length;
  const decided = new Set(records.filter((r) => r.kind === "approval.decided").map((r) => r.payload.call_id));
  const approvalCount = records.filter(
    (r) => r.kind === "approval.requested" && !decided.has(r.payload.call_id),
  ).length;
  const approvals = approvalCount > 0;
  const pendingCount = approvalCount + (now.tone === "yours" && !approvals ? 1 : 0);
  const copy = STEP_COPY[now.step];
  const progressPct = stepCount > 0 ? Math.min(100, Math.round((doneCount / stepCount) * 100)) : 0;

  const openPending = () => {
    if (approvals && canAsk) onTab("chat");
    else onStep(now.step);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Tabs value={tab} onValueChange={onTab} className="flex min-h-0 flex-1 flex-col gap-0">
        <StudioAgentTabs pendingNow={now.tone === "yours"} count={count} pendingChat={canAsk && approvals} />
        <TabsContent value="now" className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex flex-col gap-3 p-3">
            {/* Top status card — matches HSW WorkspaceTimeline Now tab */}
            {now.tone === "done" && (
              <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-3.5 py-2.5 text-emerald-900 text-xs dark:text-emerald-200">
                <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <div className="min-w-0">
                  <p className="font-semibold leading-snug">{now.title}</p>
                  <p className="mt-0.5 leading-relaxed opacity-85">{now.detail}</p>
                </div>
              </div>
            )}
            {now.tone === "done" && reportHref && (
              <Button asChild size="sm" className="w-full justify-between">
                <Link href={reportHref}>
                  Read the research report
                  <ArrowRight data-icon="inline-end" />
                </Link>
              </Button>
            )}

            {now.tone === "waiting" && (
              <div className="flex items-start gap-2.5 rounded-xl border border-border/80 bg-background px-3.5 py-2.5 text-xs">
                <Clock className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0">
                  <p className="font-semibold text-foreground leading-snug">{now.title}</p>
                  <p className="mt-0.5 text-muted-foreground leading-relaxed">{now.detail}</p>
                </div>
              </div>
            )}

            {(now.tone === "yours" || now.tone === "working") && (
              <button
                type="button"
                onClick={openPending}
                className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl bg-foreground px-3.5 py-3 text-left text-background shadow-sm outline-none transition-[transform,opacity] hover:opacity-95 focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.99]"
              >
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="flex items-center gap-1.5 font-medium text-[11px] text-background/70">
                    <span
                      className={cn(
                        "size-1.5 shrink-0 rounded-full",
                        now.tone === "yours" ? "bg-amber-400" : "bg-sky-400",
                      )}
                      aria-hidden
                    />
                    <span className="truncate">
                      {now.tone === "yours" ? "Next for you" : "Current step"} · {copy.label}
                    </span>
                  </span>
                  <span className="font-semibold text-sm tracking-tight">{now.title}</span>
                  <span className="line-clamp-2 text-[11.5px] text-background/75 leading-snug">{now.detail}</span>
                </span>
                <span
                  aria-hidden
                  className="grid size-7 shrink-0 place-items-center rounded-full bg-background/12 transition-transform group-hover:translate-x-0.5"
                >
                  <ArrowRight className="size-3.5" />
                </span>
              </button>
            )}

            {stream !== "live" && now.tone !== "done" && (
              <span
                role="status"
                className="flex items-center gap-2 rounded-lg border border-amber-500/25 bg-amber-500/8 px-3 py-1.5 text-amber-900 text-xs dark:text-amber-200"
              >
                <Spinner className="size-3" />
                Reconnecting…
              </span>
            )}

            <Writing live={live} onOpen={() => onTab("chat")} />

            {/* 3-column progress stats (mirrors HSW Steps done / Pending / Activity) */}
            <div className="grid grid-cols-3 gap-2">
              <div className="flex flex-col justify-between gap-1.5 rounded-xl border border-border/70 bg-background px-3 py-2.5 shadow-2xs">
                <div>
                  <p className="truncate font-semibold text-base tabular-nums leading-tight">
                    {stepCount > 0 ? `${doneCount}/${stepCount}` : "—"}
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">Steps done</p>
                </div>
                {stepCount > 0 && (
                  <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-foreground/75 transition-[width]"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                )}
              </div>

              {pendingCount > 0 ? (
                <button
                  type="button"
                  onClick={openPending}
                  className="flex cursor-pointer flex-col justify-between rounded-xl border border-border/70 bg-background px-3 py-2.5 text-left shadow-2xs transition-colors hover:border-foreground/20 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="truncate font-semibold text-base tabular-nums leading-tight">{pendingCount}</span>
                  <span className="mt-0.5 text-[11px] text-muted-foreground">Pending</span>
                </button>
              ) : (
                <div className="flex flex-col justify-between rounded-xl border border-border/70 bg-background px-3 py-2.5 shadow-2xs">
                  <p className="truncate font-semibold text-base tabular-nums leading-tight">0</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">Pending</p>
                </div>
              )}

              <button
                type="button"
                onClick={() => onTab("activity")}
                className="flex cursor-pointer flex-col justify-between rounded-xl border border-border/70 bg-background px-3 py-2.5 text-left shadow-2xs transition-colors hover:border-foreground/20 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="truncate font-semibold text-base tabular-nums leading-tight">{count}</span>
                <span className="mt-0.5 text-[11px] text-muted-foreground">Activity</span>
              </button>
            </div>

            <Roster records={records} now={now} workingActor={workingActor} starterId={starterId} personOf={personOf} />

            {facts.length > 0 && (
              <section
                aria-label="Run context"
                className="overflow-hidden rounded-xl border border-border/70 bg-background px-3 py-2.5 shadow-2xs"
              >
                <h3 className="flex items-center gap-2 font-medium text-foreground text-xs">
                  <Info className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  Run context
                </h3>
                <dl className="mt-1.5 divide-y divide-border/60 text-xs">
                  {facts.map(([label, value]) => (
                    <div key={label} className="flex items-center justify-between gap-2 py-1.5">
                      <dt className="text-muted-foreground first-letter:uppercase">{label}</dt>
                      <dd className="truncate font-medium font-mono text-foreground tabular-nums" title={value}>
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}
          </div>
        </TabsContent>
        <TabsContent value="activity" className="min-h-0 flex-1 overflow-y-auto px-3 py-1">
          <Activity records={records} personOf={personOf} />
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
            pending={question}
            onTaken={onTaken}
            context={context}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
