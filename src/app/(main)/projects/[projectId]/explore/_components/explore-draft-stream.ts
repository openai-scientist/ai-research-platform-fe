"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

/**
 * The answer an ask is streaming, kept outside React state: each piece the model writes would
 * otherwise re-render the whole chat. Only the component showing the answer subscribes.
 */
export interface DraftStream {
  append: (text: string) => void;
  reset: () => void;
  read: () => string;
  subscribe: (listener: () => void) => () => void;
}

export function createDraftStream(): DraftStream {
  let text = "";
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  return {
    append: (piece) => {
      text += piece;
      notify();
    },
    reset: () => {
      if (!text) return;
      text = "";
      notify();
    },
    read: () => text,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function useDraftText(stream: DraftStream): string {
  return useSyncExternalStore(stream.subscribe, stream.read, stream.read);
}

/** Characters per millisecond shown at the least (about 38 words a second), so it reads evenly. */
const MIN_RATE = 0.22;
/** A backlog is caught up within about this long, so the text never trails far behind. */
const CATCH_UP_MS = 450;

/**
 * How many characters to show after `elapsedMs`, when `shown` of `target` are on screen: steady
 * when pieces arrive steadily, faster when they arrive in bursts, never past what has arrived.
 */
export function nextShown(shown: number, target: number, elapsedMs: number): number {
  if (shown >= target) return target;
  const rate = Math.max(MIN_RATE, (target - shown) / CATCH_UP_MS);
  return Math.min(target, shown + Math.max(1, Math.round(rate * elapsedMs)));
}

/**
 * The first `count` characters of `text` ending on a whole word: a word still arriving (no space
 * after it yet) waits, so each word appears, and fades in, once.
 */
export function wholeWords(text: string, count: number, done: boolean): string {
  if (count >= text.length && done) return text;
  const cut = text.slice(0, count);
  const boundary = Math.max(cut.lastIndexOf(" "), cut.lastIndexOf("\n"));
  return boundary === -1 ? "" : cut.slice(0, boundary + 1);
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/**
 * `text` as it grows, a word at a time at an even pace from one animation frame to the next,
 * instead of in the bursts the network delivers it in. `done` shows the last word too.
 */
export function useSmoothText(text: string, done = false, settled = 0): string {
  const [shown, setShown] = useState(() =>
    prefersReducedMotion() || (done && settled >= text.length) ? text.length : Math.min(settled, text.length),
  );
  const targetRef = useRef(text);
  const shownRef = useRef(shown);
  targetRef.current = text;
  shownRef.current = shown;

  useEffect(() => {
    if (prefersReducedMotion()) {
      if (shownRef.current !== text.length) {
        shownRef.current = text.length;
        setShown(text.length);
      }
      return;
    }
    if (shownRef.current > text.length) {
      shownRef.current = text.length;
      setShown(text.length);
      return;
    }
    if (shownRef.current >= text.length) {
      return;
    }
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const target = targetRef.current.length;
      const next = nextShown(Math.min(shownRef.current, target), target, now - last);
      last = now;
      if (next !== shownRef.current) {
        shownRef.current = next;
        setShown(next);
      }
      if (next < target) {
        frame = requestAnimationFrame(tick);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [text.length]);

  const count = Math.min(shown, text.length);
  // Text already on screen when this began (`settled`) is shown as it is, whole words or not.
  return count <= settled ? text.slice(0, count) : wholeWords(text, count, done);
}

/**
 * Markdown split into its blocks (paragraphs, lists, tables, display formulas), never inside a
 * code fence or a `$$` formula, so finished blocks can keep their rendering while the last one
 * is still being written.
 */
export function markdownBlocks(markdown: string): string[] {
  const blocks: string[] = [];
  let current: string[] = [];
  let fenced = false;
  let formula = false;
  for (const line of markdown.split("\n")) {
    if (line.trimStart().startsWith("```")) fenced = !fenced;
    if (line.trim() === "$$") formula = !formula;
    if (!line.trim() && !fenced && !formula) {
      if (current.length) blocks.push(current.join("\n"));
      current = [];
      continue;
    }
    current.push(line);
  }
  if (current.length) blocks.push(current.join("\n"));
  return blocks;
}
