"use client";

import { useEffect, useState } from "react";

/** Answers are revealed over about this long, whatever their length. */
const MIN_REVEAL_MS = 450;
const MAX_REVEAL_MS = 2600;
const MS_PER_CHAR = 9;
const FRAME_MS = 24;

/** Steps whose answer was already revealed once: a remount (panel toggle, scroll) shows it whole. */
const revealed = new Set<string>();

/** How many characters to add per frame so `length` is shown within the reveal time. */
export function revealStep(length: number): number {
  const duration = Math.min(MAX_REVEAL_MS, Math.max(MIN_REVEAL_MS, length * MS_PER_CHAR));
  return Math.max(1, Math.ceil(length / (duration / FRAME_MS)));
}

/**
 * The first `count` characters of a Markdown answer, ending on a whole word, with an open
 * `**`, `` ` `` or `$$` closed so a half-shown answer never flashes raw Markdown.
 */
export function revealSlice(text: string, count: number): string {
  if (count >= text.length) return text;
  let end = count;
  while (end < text.length && !/\s/.test(text[end] ?? "")) end++;
  return closeOpenMarkdown(text.slice(0, end));
}

/**
 * Markdown cut short (a reveal, or an answer still being written) with an open `**` or `` ` ``
 * closed, and a formula or citation marker not yet whole held back, so it never shows raw syntax.
 */
export function closeOpenMarkdown(partial: string): string {
  let shown = partial;
  if ((shown.match(/\$\$/g)?.length ?? 0) % 2 === 1) shown = shown.slice(0, shown.lastIndexOf("$$"));
  for (const mark of ["`", "**"]) {
    if (shown.split(mark).length % 2 === 1) continue;
    // Closing a mark with nothing after it yet would show the marks themselves ("****").
    const opened = shown.lastIndexOf(mark);
    shown = shown.slice(opened + mark.length).trim() ? shown + mark : shown.slice(0, opened);
  }
  return shown.replace(/\[\d*$/, "");
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/**
 * `text` typed out word by word the first time a just-answered step is shown; `key` names that
 * step, and null shows the text whole (history, reloads). Returns the text to render and whether
 * the reveal is still running.
 */
export function useRevealedText(text: string, key: string | null): { text: string; revealing: boolean } {
  // Decided when the answer is first shown: the waiting turn it replaces may go a render later.
  const [revealKey] = useState(() => (key !== null && !revealed.has(key) && !prefersReducedMotion() ? key : null));
  const [count, setCount] = useState(revealKey === null ? text.length : 0);

  useEffect(() => {
    if (revealKey === null) return;
    const step = revealStep(text.length);
    const timer = window.setInterval(() => {
      setCount((current) => {
        const next = Math.min(text.length, current + step);
        if (next >= text.length) {
          window.clearInterval(timer);
          revealed.add(revealKey);
        }
        return next;
      });
    }, FRAME_MS);
    return () => window.clearInterval(timer);
  }, [revealKey, text]);

  if (revealKey === null) return { text, revealing: false };
  return { text: revealSlice(text, count), revealing: count < text.length };
}
