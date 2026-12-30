"use client";

import { useEffect, useState } from "react";

import type { TimelineItem } from "./timeline-reducer";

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

/**
 * One quiet line under the step counts of the Now tab: when the run last moved, what is saved and
 * which review round it is in. Who the run waits on is already said by the card above it.
 */
export function RunProgressLine({
  lastAt,
  savedAnswers,
  round,
}: {
  lastAt: number | null;
  savedAnswers: number;
  round?: { used: number; max: number } | null;
}) {
  const now = useNow();
  const parts = [
    lastAt ? `Last step ${ago(Math.max(0, now - lastAt))}` : null,
    savedAnswers > 0 ? `${savedAnswers} ${savedAnswers === 1 ? "answer" : "answers"} saved` : null,
    round && round.used > 0 && round.max > 0 ? `Review round ${Math.min(round.used, round.max)} of ${round.max}` : null,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return <p className="-mt-1 px-1 text-[11.5px] text-muted-foreground">{parts.join(" · ")}</p>;
}
