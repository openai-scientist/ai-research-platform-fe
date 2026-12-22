"use client";

import { useEffect, useState } from "react";

import { cn } from "cn";

import type { TimelineItem } from "./timeline-reducer";

export type RunWaitingOn = "you" | "agent" | "review" | "idle" | "done";

/** When the run last moved: the newest timeline entry, or the start of the turn in progress. */
export function lastProgressAt(items: readonly TimelineItem[], turnStartedAtMs: number | null): number | null {
  let latest = turnStartedAtMs ?? null;
  for (const item of items) {
    const at = "createdAt" in item && typeof item.createdAt === "string" ? Date.parse(item.createdAt) : Number.NaN;
    if (Number.isFinite(at) && (latest === null || at > latest)) latest = at;
  }
  return latest;
}

function ago(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ${minutes % 60} min ago`;
}

function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

const WAITING_TEXT: Record<RunWaitingOn, string> = {
  you: "Waiting on you",
  agent: "The agent is working",
  review: "The independent review is reading the run",
  idle: "Nothing is running; send a message to go on",
  done: "Finished",
};

/**
 * One line under the run's title for long runs: who the run waits on, what for, when it last
 * moved, and which review round it is in.
 */
export function RunProgressLine({
  waitingOn,
  waitingFor,
  lastAt,
  round,
}: {
  waitingOn: RunWaitingOn;
  /** What the researcher is asked to do, when the run waits on them. */
  waitingFor?: string | null;
  lastAt?: number | null;
  round?: { used: number; max: number } | null;
}) {
  const now = useNow();
  // "The agent is working" is what the Running pill beside it already says; only the time is new.
  let who: string | null = WAITING_TEXT[waitingOn];
  if (waitingOn === "agent") who = null;
  else if (waitingOn === "you" && waitingFor) who = `${WAITING_TEXT.you}: ${waitingFor}`;
  const parts = [
    who,
    waitingOn !== "done" && lastAt
      ? `${waitingOn === "agent" ? "Last step" : "last step"} ${ago(Math.max(0, now - lastAt))}`
      : null,
    round && round.max > 0 ? `review round ${Math.min(round.used, round.max)} of ${round.max}` : null,
  ].filter(Boolean);
  return (
    <p
      aria-live="polite"
      data-waiting-on={waitingOn}
      className={cn(
        "min-w-0 truncate text-amber-700 text-xs dark:text-amber-300",
        waitingOn === "you" && "font-medium",
      )}
    >
      {parts.join(" · ")}
    </p>
  );
}
