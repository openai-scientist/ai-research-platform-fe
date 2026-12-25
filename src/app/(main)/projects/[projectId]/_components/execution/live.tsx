"use client";

import { createContext, type ReactNode, useContext, useLayoutEffect, useState } from "react";

import { cn } from "cn";

/* Results that arrive while someone watches are written out; those already there are simply shown.
   Only recorded results are replayed: nothing here pretends to know how far a run is. */

/** How long a run's log takes to write out. */
export const LOG_MS = 4200;

/** The results this tab has seen missing: they are news once they come. */
const awaited = new Set<string>();

export const awaitResult = (key: string) => void awaited.add(key);

const still = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** `play` grows each time the result under `key` should be written out: when it arrives, or on `replay`. */
export function useArrival(key: string, here: boolean) {
  const [play, setPlay] = useState(0);
  const [replays, setReplays] = useState(0);
  // before the paint, so that a new result never shows whole for a moment first
  useLayoutEffect(() => {
    if (!here) awaited.add(key);
    else if (awaited.delete(key) && !still()) setPlay((n) => n + 1);
  }, [key, here]);
  return {
    play,
    replays,
    replay: () => {
      setPlay((n) => n + 1);
      setReplays((n) => n + 1);
    },
  };
}

/** How many of `total` characters to show; all of them unless `play` says to write them out. */
export function useStreamed(total: number, play: number, ms: number): number {
  const [count, setCount] = useState(Number.POSITIVE_INFINITY);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a text that grows while it is written does not start over
  useLayoutEffect(() => {
    if (!play) return;
    let frame = 0;
    const start = performance.now();
    setCount(0);
    const step = (now: number) => {
      const share = (now - start) / ms;
      setCount(share >= 1 ? Number.POSITIVE_INFINITY : Math.floor(Math.max(0, share) * total));
      if (share < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [play]);
  return Math.min(count, total);
}

/** One text written out; a screen reader is given it whole. */
export function Streamed({ text, play, className }: { text: string; play: number; className?: string }) {
  const shown = useStreamed(text.length, play, Math.min(2200, 300 + text.length * 14));
  if (shown >= text.length) return <span className={className}>{text}</span>;
  return (
    <span className={className}>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {text.slice(0, shown)}
        <Caret />
        {/* holds the lines the rest will take, so nothing below jumps */}
        <span className="invisible">{text.slice(shown)}</span>
      </span>
    </span>
  );
}

export const Caret = () => (
  <span
    className="-mr-[0.4em] ml-px inline-block h-[1em] w-[0.35em] animate-pulse rounded-[1px] bg-sky-500 align-[-0.12em]"
    aria-hidden
  />
);

/** Seconds a figure waits before it draws itself; null when it is simply there. */
const Drawing = createContext<number | null>(null);
export const useDrawing = () => useContext(Drawing);

/** A part of the results that comes in `after` milliseconds, its figures drawing themselves. */
export function Reveal({
  play,
  after = 0,
  className,
  children,
}: {
  play: number;
  after?: number;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Drawing.Provider value={play ? after / 1000 + 0.25 : null}>
      <div
        key={play}
        className={cn("min-w-0", play && "fade-in slide-in-from-bottom-3 animate-in duration-500", className)}
        style={play ? { animationDelay: `${after}ms`, animationFillMode: "backwards" } : undefined}
      >
        {children}
      </div>
    </Drawing.Provider>
  );
}
