"use client";

import { type ReactNode, type RefObject, useEffect, useRef } from "react";

import { cn } from "cn";

import { Tabs, TabsContent } from "@/components/ui/tabs";
import type { StreamState } from "@/hooks/use-workspace-stream";
import type { AskScreen, Design, StreamDelta, StudyRecordItem } from "@/lib/api/services/fetch-design";

import { StudioAgentTabs } from "../../workspaces/_components/studio-layout";
import { ActorAvatar, designActivity } from "./design-agents";
import { agentNames, DesignNow } from "./design-aside-now";
import { type Asked, type AssistantSource, DesignAssistant } from "./design-assistant";
import type { PlanGate } from "./design-gate-queue";
import { ACTORS, type Actor, actorOf, type DesignView, recordedAt, viewOf } from "./design-meta";
import type { Viewer } from "./design-steps";
import { type PersonOf, usePersonOf } from "./use-person-of";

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
  const open = new Set<string>();
  const waiting = new Set<string>();
  const critics = new Set<string>();
  for (const r of records) {
    const turn = String(r.payload.turn_id);
    // a turn that waits for the person's answer is not at work
    if (r.kind === "approval.requested") waiting.add(turn);
    if (r.kind === "approval.decided") waiting.delete(turn);
    if (r.kind === "turn.started" && r.payload.role === "critic") critics.add(turn);
    else if (r.kind === "turn.started") open.add(turn);
    else if (r.kind === "turn.finished") {
      open.delete(turn);
      waiting.delete(turn);
    }
  }
  if ([...open].some((turn) => !waiting.has(turn))) on.add("assistant");
  if (critiquing) on.add("critic");
  return on;
}

function Activity({
  records,
  designId,
  personOf,
  onView,
}: {
  records: StudyRecordItem[];
  designId: string;
  personOf: PersonOf;
  onView(view: DesignView): void;
}) {
  const end = useRef<HTMLDivElement>(null);
  const nameOf = agentNames(records, designId, personOf);
  const items = designActivity(records);
  const last = items.at(-1)?.record.seq;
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
      {items.map(({ record: r, said: d }) => {
        const actor = actorOf(r);
        const view = viewOf(r);
        return (
          <li key={r.seq} className="grid grid-cols-[auto_1fr] gap-2.5 py-2.5 text-xs">
            <ActorAvatar actor={actor} name={nameOf(r)} size="sm" className="mt-0.5" />
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <b className={cn("font-semibold", ACTORS[actor].text)}>{nameOf(r)}</b>
              <time
                className="ml-1.5 font-mono text-[10.5px] text-muted-foreground tabular-nums"
                dateTime={r.created_at}
              >
                {recordedAt(r.created_at)}
              </time>
              <p className="mt-0.5 text-foreground/90 leading-relaxed">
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
              {d.notes?.some((note) => note.text) && (
                <ol className="mt-1.5 flex list-decimal flex-col gap-1.5 pl-4 text-muted-foreground leading-relaxed">
                  {d.notes.map((note) => (
                    <li key={`${note.about}:${note.text}`}>
                      <span className="line-clamp-2" title={note.text}>
                        {note.about && <span className="font-medium text-foreground/90">{note.about}: </span>}
                        {note.text}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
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
  source,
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
  context,
  tab,
  onTab,
  pendingNow,
  viewer,
  draftRef,
  proposals,
  gate,
  gatesWaiting,
  onReviewGate,
  asks,
  onReviewAsk,
  onHandOn,
  onSign,
  closing,
}: {
  projectId: string;
  source: AssistantSource;
  design: Design;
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
  /** The step that is open. */
  context: string;
  /** Held by the screen: the panel is unmounted while a narrow screen has it closed. */
  tab: string;
  onTab(tab: string): void;
  /** The design waits for this viewer's decision. */
  pendingNow: boolean;
  viewer: Viewer;
  /** The question being typed, kept above the panel. */
  draftRef: RefObject<string>;
  /** What the assistant proposed and nobody used yet. */
  proposals?: ReactNode;
  gate: PlanGate | null;
  gatesWaiting: number;
  onReviewGate(): void;
  /** What the assistant asks this person now, and how many of its questions wait. */
  asks: { title: string | null; count: number };
  onReviewAsk(): void;
  onHandOn(): void;
  onSign(): void;
  /** What the run leaves of the question, once it has ended. */
  closing: ReactNode;
}) {
  const count = designActivity(records).length;
  const personOf = usePersonOf(projectId);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Tabs value={tab} onValueChange={onTab} className="flex min-h-0 flex-1 flex-col gap-0">
        <StudioAgentTabs pendingNow={pendingNow} count={count} pendingChat={false} />
        <TabsContent value="now" className="min-h-0 flex-1 overflow-y-auto">
          <DesignNow
            design={design}
            viewer={viewer}
            records={records}
            live={live}
            active={active}
            gate={gate}
            gatesWaiting={gatesWaiting}
            asks={asks}
            onReviewAsk={onReviewAsk}
            activity={count}
            personOf={personOf}
            onReviewGate={onReviewGate}
            onHandOn={onHandOn}
            onSign={onSign}
            onView={onView}
            onTab={onTab}
            closing={closing}
          />
        </TabsContent>
        <TabsContent value="activity" className="min-h-0 flex-1 overflow-y-auto px-3 py-1">
          <Activity records={records} designId={design.id} personOf={personOf} onView={onView} />
        </TabsContent>
        {/* kept mounted, so a question being typed outlives a look at another tab */}
        <TabsContent value="chat" forceMount className="min-h-0 flex-1 data-[state=inactive]:hidden">
          <DesignAssistant
            source={source}
            records={records}
            live={live}
            stream={stream}
            disabled={!canWrite}
            closed={assistantClosed}
            pending={ask}
            screen={screen}
            context={context}
            draftRef={draftRef}
            proposals={proposals}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
