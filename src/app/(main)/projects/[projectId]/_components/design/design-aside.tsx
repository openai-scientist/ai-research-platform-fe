"use client";

import { type RefObject, useEffect, useRef } from "react";

import { cn } from "cn";
import { ArrowRight } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { Tabs, TabsContent } from "@/components/ui/tabs";
import type { StreamState } from "@/hooks/use-workspace-stream";
import type { AskScreen, Design, StreamDelta, StudyRecordItem } from "@/lib/api/services/fetch-design";

import { StudioAgentTabs } from "../../workspaces/_components/studio-layout";
import { TypedLine, WorkOrb } from "../run-studio/run-bits";
import { ActorAvatar, describe } from "./design-agents";
import { type Asked, DesignAssistant } from "./design-assistant";
import { ACTORS, type Actor, actorOf, type DesignView, stepMeta, viewOf } from "./design-meta";
import { nextStop, type Viewer } from "./design-steps";

const TEAM: Actor[] = ["you", "platform", "sandbox", "assistant", "critic", "pm"];

/** The records that belong to this design, plus the assistant's turns (they are Workspace-wide). */
export function designRecords(records: StudyRecordItem[], designId: string) {
  return records.filter(
    (r) =>
      r.object_id === designId ||
      r.kind.startsWith("turn.") ||
      r.kind.startsWith("tool.") ||
      r.kind.startsWith("approval.") ||
      r.kind === "message.done" ||
      (r.kind.startsWith("design.dry_run") && !r.object_id),
  );
}

/** Who works now: the dry run's code, a turn of the assistant, the critic, or the person the design waits for. */
export function workingActors(design: Design, records: StudyRecordItem[], critiquing: boolean): Set<Actor> {
  const on = new Set<Actor>();
  if (design.dry_run.running) {
    const last = [...records].reverse().find((r) => r.kind === "design.dry_run_step");
    on.add(last && ["sandbox", "harness"].includes(String(last.payload.step)) ? "sandbox" : "platform");
  }
  let open = 0;
  const critics = new Set<string>();
  for (const r of records) {
    const turn = String(r.payload.turn_id);
    if (r.kind === "turn.started" && r.payload.role === "critic") critics.add(turn);
    else if (r.kind === "turn.started") open += 1;
    else if (r.kind === "turn.finished" && !critics.has(turn)) open = Math.max(0, open - 1);
  }
  if (open > 0) on.add("assistant");
  if (critiquing) on.add("critic");
  return on;
}

/** Who works on this design and on what: one line per agent, the one at work with its orb and its live words. */
function Roster({
  records,
  live,
  active,
}: {
  records: StudyRecordItem[];
  live: Record<string, StreamDelta & { full: string }>;
  active: Set<Actor>;
}) {
  const still = useReducedMotion();
  const streaming = Object.values(live).at(-1);
  const last = new Map<Actor, string>();
  for (const r of records) {
    const d = describe(r);
    if (d) last.set(actorOf(r), d.text);
  }
  return (
    <ul className="flex flex-col">
      {TEAM.map((actor) => {
        const on = active.has(actor);
        let line = last.get(actor) ?? "Not started";
        if (on && actor === "assistant" && streaming) line = streaming.full;
        else if (on) line = `${line}…`;
        return (
          <motion.li
            key={actor}
            layout
            transition={{ type: "spring", stiffness: 380, damping: 34 }}
            className={cn(
              "grid grid-cols-[32px_minmax(0,1fr)] items-start gap-2.5 rounded-xl px-2.5 py-2",
              on && "bg-muted/70",
            )}
          >
            <span className="relative mt-0.5 grid size-8 place-items-center">
              {on && !still ? <WorkOrb step="write" size={32} /> : <ActorAvatar actor={actor} />}
            </span>
            <span className="min-w-0">
              <span className={cn("block font-medium text-[13px]", on ? ACTORS[actor].text : "text-foreground")}>
                {ACTORS[actor].name}
              </span>
              <span
                className={cn("block text-muted-foreground text-xs leading-snug", on ? "line-clamp-4" : "line-clamp-1")}
              >
                {on && !still ? <TypedLine text={line} typing /> : line}
              </span>
            </span>
          </motion.li>
        );
      })}
    </ul>
  );
}

/** The one thing to do next, as a button that goes there. */
function NextStop({ design, viewer, onView }: { design: Design; viewer: Viewer; onView(view: DesignView): void }) {
  const next = nextStop(design, viewer);
  if (!next) return <p className="px-2.5 text-muted-foreground text-xs">Locked: Execution runs exactly this plan.</p>;
  if (next.pm)
    return (
      <button type="button" onClick={() => onView(next.view)} className={NEXT}>
        <span className="text-muted-foreground text-xs">{next.lead}</span>
        <span className="font-medium text-sm">The Project Manager</span>
      </button>
    );
  return (
    <button type="button" onClick={() => onView(next.view)} className={NEXT}>
      <span className="text-muted-foreground text-xs">{next.lead}</span>
      <span className="flex items-center justify-between gap-2 font-medium text-sm">
        {stepMeta(next.view).number}. {stepMeta(next.view).label}
        <ArrowRight className="size-4" aria-hidden />
      </span>
    </button>
  );
}

const NEXT =
  "flex w-full flex-col items-start gap-0.5 rounded-xl bg-foreground px-3.5 py-3 text-left text-background outline-none transition-transform hover:-translate-y-px focus-visible:ring-2 focus-visible:ring-ring [&_span]:text-inherit";

/** The data in a few words a person reads: rows, the sealed part, the outcome. */
function DataLine({ design }: { design: Design }) {
  const d = design.data;
  const facts = [
    [d.rows.toLocaleString("en-US"), "rows"],
    [d.sealed_rows ? d.sealed_rows.toLocaleString("en-US") : "0", "sealed"],
    [d.outcome ?? "–", "outcome"],
  ];
  return (
    <dl className="grid grid-cols-3 gap-2 px-1">
      {facts.map(([v, k]) => (
        <div key={k} className="flex flex-col rounded-xl bg-muted/50 px-3 py-2">
          <dd className="truncate font-semibold text-sm tabular-nums">{v}</dd>
          <dt className="text-[11px] text-muted-foreground">{k}</dt>
        </div>
      ))}
    </dl>
  );
}

function Activity({ records, onView }: { records: StudyRecordItem[]; onView(view: DesignView): void }) {
  const end = useRef<HTMLDivElement>(null);
  const items = records
    .map((r) => ({ r, d: describe(r) }))
    .filter((x): x is { r: StudyRecordItem; d: NonNullable<ReturnType<typeof describe>> } => x.d !== null);
  const last = items.at(-1)?.r.seq;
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
      {items.map(({ r, d }) => {
        const actor = actorOf(r);
        const view = viewOf(r);
        return (
          <li key={r.seq} className="grid grid-cols-[auto_1fr] gap-2.5 text-xs">
            <ActorAvatar actor={actor} size="sm" />
            <div className="min-w-0">
              <b className={cn("font-semibold", ACTORS[actor].text)}>{ACTORS[actor].name}</b>
              <time className="ml-1.5 text-[10.5px] text-muted-foreground tabular-nums" dateTime={r.created_at}>
                {new Date(r.created_at).toLocaleTimeString("en-US", {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                })}
              </time>
              <p className="mt-px leading-relaxed">
                {view ? (
                  <button type="button" className="text-left hover:underline" onClick={() => onView(view)}>
                    {d.text}
                  </button>
                ) : (
                  d.text
                )}
                {d.status && (
                  <span
                    className={cn(
                      "ml-1.5 font-medium",
                      d.bad ? "text-rose-700 dark:text-rose-300" : "text-muted-foreground",
                    )}
                  >
                    · {d.status}
                  </span>
                )}
              </p>
            </div>
          </li>
        );
      })}
      <div ref={end} />
    </ol>
  );
}

export function DesignAside({
  projectId,
  workspaceId,
  design,
  onView,
  records,
  live,
  stream,
  active,
  canWrite,
  assistantClosed,
  ask,
  screen,
  tab,
  onTab,
  pendingNow,
  viewer,
  draftRef,
}: {
  projectId: string;
  workspaceId: string;
  design: Design;
  view: DesignView;
  onView(view: DesignView): void;
  records: StudyRecordItem[];
  live: Record<string, StreamDelta & { full: string }>;
  stream: StreamState;
  active: Set<Actor>;
  canWrite: boolean;
  /** Why the assistant cannot be asked here; null when it can. */
  assistantClosed: string | null;
  ask?: Asked | null;
  /** What the researcher has on screen now, sent with each question to the assistant. */
  screen?: () => AskScreen;
  /** Held by the screen: the panel is unmounted while a narrow screen has it closed. */
  tab: string;
  onTab(tab: string): void;
  /** The design waits for this viewer's decision. */
  pendingNow: boolean;
  viewer: Viewer;
  /** The question being typed, kept above the panel. */
  draftRef: RefObject<string>;
}) {
  const count = records.filter((r) => describe(r)).length;
  const decided = new Set(records.filter((r) => r.kind === "approval.decided").map((r) => r.payload.call_id));
  const approvals = records.some((r) => r.kind === "approval.requested" && !decided.has(r.payload.call_id));
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Tabs value={tab} onValueChange={onTab} className="flex min-h-0 flex-1 flex-col gap-0">
        <StudioAgentTabs pendingNow={pendingNow} count={count} pendingChat={canWrite && approvals} />
        <TabsContent value="now" className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex flex-col gap-4 p-3">
            <NextStop design={design} viewer={viewer} onView={onView} />
            <Roster records={records} live={live} active={active} />
            <DataLine design={design} />
          </div>
        </TabsContent>
        <TabsContent value="activity" className="min-h-0 flex-1 overflow-y-auto p-3">
          <Activity records={records} onView={onView} />
        </TabsContent>
        {/* kept mounted, so a question being typed outlives a look at another tab */}
        <TabsContent value="chat" forceMount className="min-h-0 flex-1 data-[state=inactive]:hidden">
          <DesignAssistant
            projectId={projectId}
            workspaceId={workspaceId}
            designId={design.id}
            designTitle={design.title}
            records={records}
            live={live}
            stream={stream}
            disabled={!canWrite}
            closed={assistantClosed}
            pending={ask}
            screen={screen}
            draftRef={draftRef}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
