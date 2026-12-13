"use client";

import type { ReactNode } from "react";

import { cn } from "cn";
import { Check } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import { AgentAvatar, PulseDot } from "../../../_components/run-studio/run-bits";
import { READINESS_LABEL, type Readiness } from "./dossier-model";
import type { DerivedPhaseState } from "./workflow/types";

export const EYEBROW = "font-medium text-muted-foreground text-xs uppercase tracking-[0.08em]";

const READINESS_TONE: Record<Readiness, { pill: string; dot: string }> = {
  raw: { pill: "bg-muted text-muted-foreground", dot: "bg-muted-foreground" },
  in_progress: { pill: "bg-sky-500/12 text-sky-700 dark:text-sky-300", dot: "bg-sky-500" },
  verified: { pill: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300", dot: "bg-emerald-500" },
  handed_off: { pill: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300", dot: "bg-emerald-500" },
};

/** Where a dataset stands, in the same pill language as a run's status. */
export function ReadinessPill({
  readiness,
  detail,
  className,
}: {
  readiness: Readiness;
  detail?: string;
  className?: string;
}) {
  const tone = READINESS_TONE[readiness];
  return (
    <Badge
      variant="secondary"
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 font-medium text-xs",
        tone.pill,
        className,
      )}
    >
      {readiness === "in_progress" ? (
        <PulseDot className={tone.dot} />
      ) : readiness === "raw" ? null : (
        <Check className="size-3.5" aria-hidden />
      )}
      {READINESS_LABEL[readiness]}
      {detail && <span className="font-normal opacity-80">· {detail}</span>}
    </Badge>
  );
}

export interface Point {
  tone: "warn" | "ok" | "plain";
  text: string;
}

const POINT_DOT = { warn: "bg-amber-500", ok: "bg-emerald-500", plain: "bg-border" } as const;

/** Steward's reading of where a dataset stands. Only text the backend produced goes in. */
export function StewardNote({
  intro,
  points,
  className,
}: {
  intro?: ReactNode;
  points: readonly Point[];
  className?: string;
}) {
  if (!intro && !points.length) return null;
  return (
    <div className={cn("grid grid-cols-[auto_minmax(0,1fr)] gap-2.5 text-sm leading-relaxed", className)}>
      <AgentAvatar agent="steward" size="sm" className="mt-0.5" />
      <div className="min-w-0">
        {intro}
        {points.length > 0 && (
          <ul className="mt-1 flex flex-col gap-1 text-muted-foreground text-[13px]">
            {points.map((point) => (
              <li key={point.text} className="flex gap-2">
                <span aria-hidden className={cn("mt-2 size-[5px] shrink-0 rounded-full", POINT_DOT[point.tone])} />
                <span className="min-w-0">{point.text}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export interface Decision {
  key: string;
  step: string;
  what: string;
  why?: string | null;
  who?: string | null;
  pending?: boolean;
}

export function DecisionRow({ decision }: { decision: Decision }) {
  return (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-0.5 border-border/60 border-b py-3 text-sm last:border-b-0 sm:grid-cols-[6rem_minmax(0,1fr)_auto]">
      <span className="pt-0.5 font-mono text-muted-foreground text-[11px]">{decision.step}</span>
      <div className="min-w-0">
        <b className={cn("font-medium", decision.pending && "text-amber-800 dark:text-amber-300")}>{decision.what}</b>
        {decision.why && <p className="mt-0.5 text-[13px] text-muted-foreground">{decision.why}</p>}
      </div>
      {decision.who && (
        <span className="col-start-2 whitespace-nowrap text-[11.5px] text-muted-foreground sm:col-start-3">
          {decision.who}
        </span>
      )}
    </div>
  );
}

export interface TrailVersion {
  key: string;
  label: string;
  note?: string;
  best?: boolean;
  /** A version that does not exist yet. */
  future?: boolean;
  onSelect?: () => void;
  selected?: boolean;
}

export function VersionTrail({ versions }: { versions: readonly TrailVersion[] }) {
  return (
    <ul>
      {versions.map((version) => {
        const content = (
          <>
            <span
              aria-hidden
              className={cn(
                "mt-0.5 size-[18px] rounded-[5px] border-[1.5px] bg-card",
                version.best && "border-emerald-500 bg-emerald-500",
                version.future && "border-dashed",
                version.selected && !version.best && "border-foreground",
              )}
            />
            <span className="min-w-0">
              <span className="flex items-center gap-1.5">
                <b className={cn("font-mono font-semibold text-[12.5px]", version.future && "text-muted-foreground")}>
                  {version.label}
                </b>
                {version.best && (
                  <Badge
                    variant="secondary"
                    className="rounded-full bg-emerald-500/12 px-1.5 font-medium text-[11px] text-emerald-700 dark:text-emerald-300"
                  >
                    latest
                  </Badge>
                )}
              </span>
              {version.note && <small className="block text-[11.5px] text-muted-foreground">{version.note}</small>}
            </span>
          </>
        );
        return (
          <li
            key={version.key}
            className="relative pb-3.5 last:pb-0 before:absolute before:top-5 before:bottom-0.5 before:left-[8.5px] before:w-px before:bg-border last:before:hidden"
          >
            {version.onSelect ? (
              <Button
                variant="ghost"
                size="sm"
                type="button"
                aria-pressed={version.selected}
                onClick={version.onSelect}
                className="h-auto justify-start whitespace-normal grid w-full cursor-pointer grid-cols-[18px_minmax(0,1fr)] gap-2.5 rounded-md text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {content}
              </Button>
            ) : (
              <div className="grid grid-cols-[18px_minmax(0,1fr)] gap-2.5">{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The nine steps of a run, one line each: what was done, what waits, what comes next. */
export function StepList({ states }: { states: readonly DerivedPhaseState[] }) {
  return (
    <ol>
      {states.map((state) => {
        const done = state.status === "done";
        const line = done
          ? state.summary
          : state.isCurrent
            ? state.needsYou
              ? (state.unmetExits[0] ?? state.summary)
              : state.summary
            : state.goal;
        return (
          <li
            key={state.key}
            aria-current={state.isCurrent ? "step" : undefined}
            className="relative grid grid-cols-[18px_minmax(0,1fr)] gap-2.5 pb-3.5 last:pb-0 before:absolute before:top-5 before:bottom-0.5 before:left-[8.5px] before:w-px before:bg-border last:before:hidden"
          >
            <span
              aria-hidden
              className={cn(
                "mt-0.5 grid size-[18px] place-items-center rounded-full border bg-card",
                done && "border-foreground bg-foreground text-background",
                state.isCurrent && (state.needsYou ? "border-2 border-amber-500" : "border-2 border-sky-500"),
              )}
            >
              {done ? (
                <Check className="size-3 stroke-[3]" />
              ) : state.isCurrent ? (
                <span
                  className={cn(
                    "size-1.5 rounded-full motion-safe:animate-pulse",
                    state.needsYou ? "bg-amber-500" : "bg-sky-500",
                  )}
                />
              ) : null}
            </span>
            <span className="min-w-0">
              <b
                className={cn(
                  "block font-medium text-[13px]",
                  !done && !state.isCurrent && "font-normal text-muted-foreground",
                )}
              >
                <span className="mr-1.5 font-mono text-[10.5px] text-muted-foreground">
                  {String(state.phase).padStart(2, "0")}
                </span>
                {state.title}
              </b>
              {line && (
                <small
                  className={cn(
                    "block text-[11.5px] text-muted-foreground",
                    state.isCurrent && state.needsYou && "text-amber-800 dark:text-amber-300",
                  )}
                >
                  {line}
                </small>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
