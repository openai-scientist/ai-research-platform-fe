"use client";

import type { ReactNode } from "react";

import { cn } from "cn";
import { ArrowRight, Check, ChevronDown, Clock, Info } from "lucide-react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { Design, StreamDelta, StudyRecordItem } from "@/lib/api/services/fetch-design";

import { TypedLine } from "../run-studio/run-bits";
import { ActorAvatar, describe } from "./design-agents";
import type { PlanGate } from "./design-gate-queue";
import { ACTORS, type Actor, actorOf, type DesignView, stepMeta } from "./design-meta";
import { designSteps, nextStop, SIGN_ACT, stepTurn, type Viewer } from "./design-steps";
import type { PersonOf } from "./use-person-of";

const TEAM: Actor[] = ["you", "platform", "sandbox", "assistant", "critic", "pm"];

/** Who a person's record is of, for the one who reads it: "You" only for the reader's own. */

/** The records under the name the page gives who made them: the methodologist, the skeptic, a person by name. */
export function agentNames(
  records: StudyRecordItem[],
  designId: string,
  personOf: PersonOf,
): (record: StudyRecordItem) => string {
  const reviews = new Map<unknown, string>();
  for (const r of records) {
    const text = String(r.payload.text ?? "");
    if (r.kind !== "turn.started" || !text.startsWith(`[design ${designId}]`) || text.includes("\nProtocol:")) continue;
    reviews.set(r.payload.turn_id, r.payload.role === "critic" ? "Skeptic" : "Methodologist");
  }
  return (record) => {
    const actor = actorOf(record);
    const by = String(record.payload.by ?? record.actor.label ?? "");
    if (by.startsWith("methodologist")) return "Methodologist";
    if (by.startsWith("skeptic")) return "Skeptic";
    if (actor === "you") return personOf(record.actor.user_id);
    const review = record.payload.turn_id ? reviews.get(record.payload.turn_id) : undefined;
    return review ?? ACTORS[actor].name;
  };
}

function badge(yours: boolean, actor: Actor) {
  if (yours) return "Your turn";
  return actor === "critic" ? "Reviewing" : "Running";
}

/** The agents that have done something here or are at work, one line each. */
export function Team({
  design,
  records,
  live,
  active,
  yours,
  personOf,
}: {
  design: Design;
  records: StudyRecordItem[];
  live: Record<string, StreamDelta & { full: string }>;
  active: Set<Actor>;
  /** What the person is asked for now; null when nothing waits for them. */
  yours: string | null;
  personOf: PersonOf;
}) {
  const streaming = Object.values(live).at(-1);
  const nameOf = agentNames(records, design.id, personOf);
  const last = new Map<Actor, { text: string; name: string }>();
  for (const r of records) {
    const d = describe(r);
    if (d) last.set(actorOf(r), { text: d.text, name: nameOf(r) });
  }
  const shown = TEAM.filter((a) => last.has(a) || active.has(a) || (a === "you" && yours));
  if (!shown.length) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <p className="px-1 font-medium text-[11px] text-muted-foreground">Team status</p>
      <ul className="flex flex-col gap-1 rounded-xl border border-border/70 bg-background p-1.5 shadow-2xs">
        {shown.map((actor) => {
          const isYouTurn = actor === "you" && Boolean(yours);
          const isWorking = active.has(actor);
          let line = last.get(actor)?.text ?? "Working…";
          if (isYouTurn) line = yours as string;
          else if (isWorking && actor === "assistant" && streaming) line = streaming.full;
          return (
            <li
              key={actor}
              className={cn(
                "grid grid-cols-[28px_minmax(0,1fr)] items-start gap-2.5 rounded-lg px-2 py-1.5",
                isYouTurn && "bg-amber-500/[0.08]",
                isWorking && "bg-sky-500/[0.08]",
              )}
            >
              <span className="mt-0.5 grid size-7 place-items-center">
                <ActorAvatar actor={actor} name={isYouTurn ? undefined : last.get(actor)?.name} size="md" />
              </span>
              <span className="min-w-0">
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-[12.5px] text-foreground">
                    {isYouTurn ? ACTORS.you.name : (last.get(actor)?.name ?? ACTORS[actor].name)}
                  </span>
                  {(isYouTurn || isWorking) && (
                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center rounded-full border px-1.5 py-px font-semibold text-[10px]",
                        isYouTurn
                          ? "border-amber-500/30 bg-amber-500/12 text-amber-800 dark:text-amber-300"
                          : "border-sky-500/30 bg-sky-500/12 text-sky-800 dark:text-sky-300",
                      )}
                    >
                      {badge(isYouTurn, actor)}
                    </span>
                  )}
                </span>
                <span
                  title={line}
                  className={cn(
                    "block text-[11.5px] text-muted-foreground leading-snug [overflow-wrap:anywhere]",
                    isYouTurn || isWorking ? "line-clamp-3" : "line-clamp-1",
                  )}
                >
                  {isWorking ? <TypedLine text={line} typing /> : line}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const TILE = "rounded-xl border border-border/70 bg-background px-3 py-2.5 shadow-2xs";
const PRESS =
  "cursor-pointer text-left transition-colors hover:border-foreground/20 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function Quiet({ done, title, detail }: { done?: boolean; title: string; detail: string }) {
  const Icon = done ? Check : Clock;
  return (
    <div
      className={cn(
        "flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs",
        done
          ? "border-emerald-500/25 bg-emerald-500/8 text-emerald-900 dark:text-emerald-200"
          : "border-border/80 bg-background",
      )}
    >
      <Icon className={cn("mt-0.5 size-3.5 shrink-0", !done && "text-muted-foreground")} aria-hidden />
      <div className="min-w-0">
        <p className="font-semibold leading-snug">{title}</p>
        <p className="mt-0.5 leading-relaxed opacity-85">{detail}</p>
      </div>
    </div>
  );
}

/** The Now tab, in the order and look of the other studios: what is next, the progress, the agents, the data. */
export function DesignNow({
  design,
  viewer,
  records,
  live,
  active,
  gate,
  gatesWaiting,
  asks,
  onReviewAsk,
  activity,
  personOf,
  onReviewGate,
  onHandOn,
  onSign,
  onView,
  onTab,
  closing,
}: {
  design: Design;
  viewer: Viewer;
  records: StudyRecordItem[];
  live: Record<string, StreamDelta & { full: string }>;
  active: Set<Actor>;
  /** The decision of the plan in front; null when none waits or this person may not answer it. */
  gate: PlanGate | null;
  gatesWaiting: number;
  /** What the assistant asks this person now; its question comes before anything the plan waits for. */
  asks: { title: string | null; count: number };
  onReviewAsk(): void;
  activity: number;
  personOf: PersonOf;
  onReviewGate(): void;
  /** Opens the way to Execution of a locked plan. */
  onHandOn(): void;
  /** Opens the sheet on which a plan is signed and sent. */
  onSign(): void;
  onView(view: DesignView): void;
  onTab(tab: string): void;
  closing: ReactNode;
}) {
  const next = nextStop(design, viewer);
  const turn = next ? stepTurn(design, next.view, viewer) : null;
  const decision = gatesWaiting > 0 ? gate : null;
  const asked = asks.count > 0 ? (asks.title ?? "The assistant asks you something") : null;
  const yours = asked ?? (decision ? decision.message.replace(/\.$/, "") : null);
  const steps = designSteps(design, viewer).filter((s) => s.status !== "not_applicable");
  const done = steps.filter((s) => s.status === "done").length;
  const pending = gatesWaiting + asks.count + (!gatesWaiting && !asks.count && turn === "yours" ? 1 : 0);
  const stepName = (view: DesignView) => `${stepMeta(view).number}. ${stepMeta(view).label}`;

  const goNext = () => {
    if (!next) return;
    if (design.status === "committed" && viewer.handOn) onHandOn();
    else if (next.title === SIGN_ACT) onSign();
    else onView(next.view);
  };
  const openPending = () => {
    if (asked) onReviewAsk();
    else if (decision) onReviewGate();
    else goNext();
  };

  let status = <Quiet done title="Locked" detail="Execution runs exactly this plan." />;
  if (viewer.handOn === "handed")
    status = <Quiet done title="Locked, Execution has it" detail="Execution runs exactly this plan." />;
  if (viewer.handOn === "asked")
    status = (
      <Quiet title="Handed off, not accepted yet" detail="The Execution card shows whom the request waits for." />
    );
  if (viewer.handOn === "stopped")
    status = (
      <Quiet
        title="Locked, Execution does not have it"
        detail="Its request was withdrawn, turned down or never sent."
      />
    );
  if (viewer.handOn === "missed")
    status = (
      <Quiet title="Locked, never handed off" detail="Its run was finished without it, so Execution cannot run it." />
    );
  if (!yours && next?.pm) status = <Quiet title="Waiting for the Project Manager" detail={stepName(next.view)} />;
  else if (!yours && next && viewer.closed && viewer.handOn !== "stopped")
    status = <Quiet title="Not done" detail={stepName(next.view)} />;
  else if (yours || next) {
    const working = !yours && (active.size > 0 || turn === "working");
    const mine = Boolean(yours) || turn === "yours";
    let lead = next?.lead ?? "Next step";
    if (asked) lead = "The assistant asks you";
    else if (mine) lead = `Next for you · ${stepMeta(decision ? "draft" : (next as { view: DesignView }).view).label}`;
    else if (working) lead = "Current step";
    let title = next ? (next.title ?? stepName(next.view)) : "";
    if (viewer.critic === "working" || viewer.critic === "failed") title = next?.lead ?? title;
    if (yours) title = yours;
    status = (
      <button
        type="button"
        onClick={openPending}
        className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl bg-foreground px-3.5 py-3 text-left text-background shadow-sm outline-none transition-[transform,opacity] hover:opacity-95 focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.99]"
      >
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="flex items-center gap-1.5 font-medium text-[11px] text-background/70">
            {(mine || working) && (
              <span
                className={cn("size-1.5 shrink-0 rounded-full", mine ? "bg-amber-400" : "bg-sky-400")}
                aria-hidden
              />
            )}
            <span className="truncate">{lead}</span>
          </span>
          <span className="font-semibold text-sm tracking-tight">{title}</span>
        </span>
        <span
          aria-hidden
          className="grid size-7 shrink-0 place-items-center rounded-full bg-background/12 transition-transform group-hover:translate-x-0.5"
        >
          <ArrowRight className="size-3.5" />
        </span>
      </button>
    );
  }

  const data = design.data;
  const facts: [string, string][] = [
    ["Rows", data.rows.toLocaleString("en-US")],
    ["Rows kept aside", data.sealed_rows ? data.sealed_rows.toLocaleString("en-US") : "0"],
    ["Outcome", data.outcome ?? "–"],
  ];
  const count = (value: string | number, label: string) => (
    <>
      <span className="truncate font-semibold text-base tabular-nums leading-tight">{value}</span>
      <span className="mt-0.5 text-[11px] text-muted-foreground">{label}</span>
    </>
  );

  return (
    <div className="flex flex-col gap-3 p-3">
      {status}
      {closing}
      <div className="grid grid-cols-3 gap-2">
        <div className={cn(TILE, "flex flex-col justify-between gap-1.5")}>
          <div className="flex flex-col">{count(`${done}/${steps.length}`, "Steps done")}</div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-foreground/75 transition-[width]"
              style={{ width: `${steps.length ? Math.round((done / steps.length) * 100) : 0}%` }}
            />
          </div>
        </div>
        {pending > 0 ? (
          <button type="button" onClick={openPending} className={cn(TILE, PRESS, "flex flex-col justify-between")}>
            {count(pending, "Pending")}
          </button>
        ) : (
          <div className={cn(TILE, "flex flex-col justify-between")}>{count(0, "Pending")}</div>
        )}
        <button
          type="button"
          onClick={() => onTab("activity")}
          className={cn(TILE, PRESS, "flex flex-col justify-between")}
        >
          {count(activity, "Activity")}
        </button>
      </div>
      <Team design={design} records={records} live={live} active={active} yours={yours} personOf={personOf} />
      <Collapsible
        defaultOpen
        className="group overflow-hidden rounded-xl border border-border/70 bg-background shadow-2xs"
      >
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2.5 text-left font-medium text-foreground text-xs transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex min-w-0 items-center gap-2">
              <Info className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="truncate">Run context</span>
            </span>
            <ChevronDown
              className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180"
              aria-hidden
            />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className="border-border/60 border-t px-3 py-2">
          <dl className="divide-y divide-border/60 text-xs">
            {facts.map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-2 py-1.5">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="truncate font-medium font-mono text-foreground tabular-nums" title={value}>
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
