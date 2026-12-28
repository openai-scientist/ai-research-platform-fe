import type { ReactNode } from "react";

import Link from "next/link";

import { cn } from "cn";
import { Check, Database, FlaskConical, Lightbulb, type LucideIcon, Play } from "lucide-react";

import type { WorkspaceKind } from "@/lib/api/services/fetch-workspaces";
import { STAGE_NAME } from "@/lib/projects/stage-name";

/** The icons the project's menu gives the stages. */
const ICON: Record<WorkspaceKind, LucideIcon> = {
  data: Database,
  question: Lightbulb,
  design: FlaskConical,
  execution: Play,
};

const NODE = {
  done: "border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  working: "border-sky-500/50 bg-sky-500/12 text-sky-700 dark:text-sky-300",
  waiting: "border-amber-500/60 bg-amber-500/15 text-amber-800 dark:text-amber-300",
  failed: "border-rose-500/50 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  stopped: "border-border bg-muted text-muted-foreground",
  none: "border-dashed border-border bg-card text-muted-foreground/60",
};

export type StageTone = keyof typeof NODE;

export interface TrackStep {
  kind: WorkspaceKind;
  tone: StageTone;
  /** Beside the name of the stage: "#002". */
  number?: string;
  note?: ReactNode;
  href?: string;
}

/** The four stages in the order work goes through them, and how far it is. */
export function StageTrack({ steps, label }: { readonly steps: readonly TrackStep[]; readonly label: string }) {
  return (
    <ol aria-label={label} className="grid grid-cols-4">
      {steps.map(({ kind, tone, number, note, href }, i) => {
        const Icon = ICON[kind];
        const body = (
          <>
            <span
              className={cn(
                "relative grid size-9 shrink-0 place-items-center rounded-full border transition-colors",
                NODE[tone],
              )}
            >
              <Icon className="size-4" aria-hidden="true" />
              {tone === "done" && (
                <span className="absolute -right-1 -bottom-0.5 grid size-4 place-items-center rounded-full bg-emerald-600 text-white ring-2 ring-card dark:bg-emerald-500 dark:text-emerald-950">
                  <Check className="size-2.5" strokeWidth={3.5} aria-hidden="true" />
                </span>
              )}
              {tone === "working" && (
                <span className="absolute top-0 right-0 size-2 animate-pulse rounded-full bg-sky-500 ring-2 ring-card motion-reduce:animate-none" />
              )}
            </span>
            <span className="flex min-w-0 max-w-full flex-col items-center gap-0.5 sm:items-start">
              <span
                className={cn(
                  "text-center font-medium text-xs leading-tight sm:text-left",
                  tone === "none" && "font-normal text-muted-foreground",
                  href && "underline-offset-4 group-hover/step:underline",
                )}
              >
                {STAGE_NAME[kind]}
                {number && <span className="font-normal text-muted-foreground tabular-nums"> {number}</span>}
              </span>
              {note && (
                <span className="text-center text-muted-foreground text-xs leading-tight sm:text-left">{note}</span>
              )}
            </span>
          </>
        );
        const cell = "flex min-w-0 flex-col items-center gap-2 px-1 sm:items-start sm:px-0 sm:pr-3";
        return (
          <li key={kind} className="relative min-w-0">
            {i < steps.length - 1 && (
              // from the edge of this circle to the edge of the next one
              <span
                aria-hidden="true"
                className={cn(
                  "absolute top-4.5 right-[calc(-50%+1.625rem)] left-[calc(50%+1.625rem)] h-px sm:right-2 sm:left-11",
                  tone === "done" ? "bg-emerald-500/50" : "bg-border",
                )}
              />
            )}
            {href ? (
              <Link
                prefetch={false}
                href={href}
                className={cn(
                  cell,
                  "group/step rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card",
                )}
              >
                {body}
              </Link>
            ) : (
              <div className={cell}>{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
