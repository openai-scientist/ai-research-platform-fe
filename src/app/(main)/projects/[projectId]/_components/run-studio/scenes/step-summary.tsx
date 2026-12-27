"use client";

import { useContext } from "react";

import { cn } from "cn";
import { ArrowLeft, ArrowRight, Flag } from "lucide-react";

import type { StageContent } from "@/lib/run-stream/run-state";

import { AnimatedNumber } from "../animated-number";
import { WorkspaceContext } from "../workspace-context";
import { Icon, M, WorkOrb } from "../writing/lib";
import { Card, StateMark } from "../writing/scenes-gather";

/* Tiles read on a plain card: the name and what it came to in full-contrast text, the state in the mark and the
   frame. Only a part that needs a look (warn) or runs now (now) takes a colour, so the eye goes there. */
export const SUMMARY_TILE: Record<TileState, string> = {
  ok: "bg-card ring-foreground/15",
  warn: "bg-amber-50 ring-amber-500/70 dark:bg-amber-400/12 dark:ring-amber-400/60",
  now: "bg-sky-50 ring-2 ring-sky-500/70 dark:bg-sky-400/12 dark:ring-sky-400/60",
  wait: "bg-muted/50 ring-foreground/12",
};
export const SUMMARY_TILE_TEXT: Record<TileState, string> = {
  ok: "text-foreground/80",
  warn: "font-medium text-amber-900 dark:text-amber-200",
  now: "font-medium text-sky-900 dark:text-sky-200",
  wait: "text-muted-foreground",
};

/* A step of the literature review at a glance, as the writing stage opens each of its stages: the takeaway, what
   runs now, the counts as they climb, and one tile per part of the step in run order, each with what it came to.
   The first tile is what the step took from the one before, the last what it hands to the next; both open that
   step. A tile that waits on the researcher is amber. */

export type TileState = "wait" | "now" | "ok" | "warn";

export interface SummaryTile {
  key: string;
  name: string;
  state: TileState;
  label: string;
  /** `from` takes from the step before, `to` hands to the next; both open it. */
  link?: "from" | "to";
  /** The part waits on the person now. */
  asks?: boolean;
  onClick?: () => void;
}

export interface SummaryCount {
  label: string;
  value?: number;
  /** A count shown as words, such as a kappa. */
  text?: string;
  tone?: string;
}

export const fmt = new Intl.NumberFormat("en-US");

export function StepSummary({
  title,
  line,
  counts,
  tiles,
  label,
}: {
  title: string;
  line: string;
  counts: SummaryCount[];
  tiles: SummaryTile[];
  label: string;
}) {
  const working = tiles.some((tile) => tile.state === "now");
  // a tile that waits on the person holds the step open, whatever the others came to
  const waiting = !working && tiles.some((tile) => tile.asks);
  const done = tiles.every((tile) => tile.state === "ok" || tile.state === "warn");
  return (
    <Card className="flex flex-col gap-4 p-4 sm:p-5" data-step-summary="">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3" data-label={label}>
        <span className="grid size-10 shrink-0 place-items-center">
          {working ? (
            <WorkOrb state="working" size={32} />
          ) : waiting ? (
            <Flag className="size-6 text-amber-700 dark:text-amber-400" aria-label="Waiting for you" />
          ) : done ? (
            <Icon n="circleCheck" className="size-7 text-emerald-700 dark:text-emerald-400" />
          ) : (
            <Icon n="list" className="size-6 text-muted-foreground" />
          )}
        </span>
        <div className="min-w-0 flex-1 basis-64">
          <h3 className="text-balance font-semibold text-[17px] tracking-tight">{title}</h3>
          <M
            as="p"
            key={line}
            in="fade"
            dur={200}
            className={cn("mt-0.5 text-[13px]", working ? "text-foreground" : "text-pretty text-muted-foreground")}
          >
            {line}
          </M>
        </div>
        <dl className="flex flex-wrap gap-x-5 gap-y-2">
          {counts.map((count) => {
            const on = count.text !== undefined || (count.value ?? 0) > 0;
            return (
              <div key={count.label} className="flex min-w-14 flex-col">
                <dt className="text-muted-foreground text-xs">{count.label}</dt>
                <dd
                  className={cn(
                    "font-semibold text-[22px] tabular-nums leading-tight",
                    on ? count.tone : "text-muted-foreground",
                  )}
                >
                  {count.text ?? <AnimatedNumber value={count.value ?? 0} duration={600} />}
                </dd>
              </div>
            );
          })}
        </dl>
      </div>
      <ol className={cn("grid grid-cols-2 gap-2", tiles.length >= 5 ? "sm:grid-cols-5" : "sm:grid-cols-4")}>
        {tiles.map((tile, i) => {
          const body = (
            <>
              <span className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1 font-medium text-[11px] text-foreground/60 tabular-nums">
                  {tile.link === "from" && <ArrowLeft className="size-3" aria-hidden />}
                  {tile.link ? (tile.link === "from" ? "Takes" : "Hands off") : i}
                  {tile.link === "to" && <ArrowRight className="size-3" aria-hidden />}
                </span>
                <StateMark k={tile.state} />
              </span>
              <span className="min-w-0">
                <b className="block truncate font-semibold text-[13px] text-foreground">{tile.name}</b>
                <span className={cn("block truncate text-xs", SUMMARY_TILE_TEXT[tile.state])} title={tile.label}>
                  {tile.label}
                </span>
              </span>
            </>
          );
          const frame = cn(
            "flex h-full w-full min-w-0 flex-col gap-2 rounded-lg p-2.5 text-left outline-none ring-1 ring-inset transition-[background-color,box-shadow] duration-500",
            SUMMARY_TILE[tile.state],
            tile.link && "border-dashed",
          );
          return (
            <li key={tile.key} className={cn(tiles.length % 2 === 1 && i === tiles.length - 1 && "max-sm:col-span-2")}>
              {tile.onClick ? (
                <button
                  type="button"
                  onClick={tile.onClick}
                  aria-label={`${tile.name}: ${tile.label}`}
                  className={cn(
                    frame,
                    "hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring dark:hover:brightness-125",
                  )}
                >
                  {body}
                </button>
              ) : (
                <div className={frame}>{body}</div>
              )}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

/** Scrolls the scene to the element a tile is about. */
export const scrollTo = (selector: string) => () =>
  document.querySelector(selector)?.scrollIntoView({ block: "start", behavior: "smooth" });

export const plural = (n: number, one: string, many: string) => `${fmt.format(n)} ${n === 1 ? one : many}`;

/** The content of the newest screen of a step of the review, and a way to open it. */
export function useStep() {
  const workspace = useContext(WorkspaceContext);
  const state = workspace?.state;
  const keyOf = (stage: string) => state?.stageOrder.findLast((key) => state.stages[key]?.content.stage === stage);
  return {
    gate: state?.gate ?? null,
    content<S extends StageContent["stage"]>(stage: S) {
      const key = keyOf(stage);
      const content = key ? state?.stages[key]?.content : undefined;
      return content?.stage === stage ? (content as Extract<StageContent, { stage: S }>) : undefined;
    },
    open(stage: string) {
      const key = keyOf(stage);
      return key && workspace?.openStage ? () => workspace.openStage?.(key) : undefined;
    },
  };
}
