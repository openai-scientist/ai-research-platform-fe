"use client";

import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { cn } from "cn";
import { FastForward, Play } from "lucide-react";

import styles from "./result-story.module.css";
import type { DataSheetWorkspaceController } from "./use-data-sheet-workspace";

export function useResultStory(controller: DataSheetWorkspaceController, keys: string[], enabled: boolean) {
  const { activePhase, activeRunId, story, reducedMotion } = controller;
  const { setPhase, seen, live } = story;
  const [queue, setQueue] = useState<string[]>([]);
  const scope = `${activeRunId}/${activePhase}/`;
  const current = queue[0];
  const allowed = enabled && !reducedMotion;
  const lastLive = useRef(-Infinity);
  function finish() {
    setQueue([]);
  }

  // Only animate new rows on live updates. Polls must not restart the timer.
  useLayoutEffect(() => {
    if (live) lastLive.current = performance.now();
    if (!allowed) {
      if (queue.length) finish();
      return;
    }
    if (performance.now() - lastLive.current > 2500) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const added = keys.filter((key) => !seen.current.has(scope + key));
    if (!added.length) return;
    for (const key of added) seen.current.add(scope + key);
    setQueue((previous) => [...previous, ...added]);
  });

  const available = current !== undefined && keys.includes(current);
  useLayoutEffect(() => {
    if (current === undefined) return;
    const id = window.setTimeout(() => setQueue((previous) => previous.slice(1)), available ? 750 : 0);
    return () => window.clearTimeout(id);
  }, [current, available]);

  const playing = Boolean(queue.length && allowed);
  useLayoutEffect(() => {
    if (!playing) return;
    setPhase(activePhase);
    return () => setPhase(null);
  }, [activePhase, playing, setPhase]);

  return {
    className: styles.story,
    rowState: (id: string) => {
      if (!allowed || !current) return "shown";
      if (current === id) return "current";
      if (queue.includes(id)) return "next";
      return keys.includes(id) ? "shown" : "later";
    },
    current: allowed ? current : undefined,
    pending: (id: string) => allowed && queue.indexOf(id) > 0,
    finish,
  };
}

/* ============================================================================
 * GUIDED SPOTLIGHT STORYTELLING ENGINE (Direction 1 · Row/Cell Spotlight + Narrator)
 * ========================================================================== */

interface GuidedScopeRecord {
  seenCount: number;
  seenTokens: Set<string>;
  skipped: boolean;
}

const guidedScopeHistory = new Map<string, GuidedScopeRecord>();

function getScopeRecord(scopeKey: string): GuidedScopeRecord {
  let rec = guidedScopeHistory.get(scopeKey);
  if (!rec) {
    rec = { seenCount: 0, seenTokens: new Set(), skipped: false };
    guidedScopeHistory.set(scopeKey, rec);
  }
  return rec;
}

export type GuidedItemState = "waiting" | "active" | "done";

export interface GuidedStoryController {
  playing: boolean;
  activeIndex: number;
  beat: number;
  total: number;
  itemState: (index: number) => GuidedItemState;
  bindItem: (index: number) => (el: HTMLElement | null) => void;
  replay: () => void;
  skip: () => void;
}

/**
 * Incremental queue-based Guided Spotlight engine (Direction 1).
 *
 * - Never auto-plays on F5 or when revisiting a completed run (`isLive === false`).
 * - While playing live, new/changed items are appended to the tail of the queue — it NEVER
 *   resets back to item 0 mid-walkthrough when the agent commits new updates.
 * - After finishing, only newly added/changed items are spotlighted incrementally.
 * - Respects manual `skip()` ("Show all") for the rest of the scope unless user clicks `replay()`.
 */
export function useGuidedStory({
  scopeKey,
  total,
  beatsPerItem = 2,
  beatMs = 380,
  isLive = false,
  reducedMotion = false,
  signature,
  itemSignatures,
  scrollBlock = "center",
}: {
  scopeKey: string;
  total: number;
  beatsPerItem?: number;
  beatMs?: number;
  isLive?: boolean;
  reducedMotion?: boolean;
  signature?: string;
  itemSignatures?: readonly string[];
  scrollBlock?: ScrollLogicalPosition;
}): GuidedStoryController {
  const [playback, setPlayback] = useState<{ queue: number[]; beat: number }>({ queue: [], beat: 0 });
  const lastLiveAt = useRef<number>(-Infinity);
  const prevScopeRef = useRef<string>(scopeKey);
  const itemRefs = useRef<Map<number, HTMLElement>>(new Map());
  const userScrolledRef = useRef(false);
  const itemSigKey = itemSignatures ? itemSignatures.join("\u001f") : (signature ?? String(total));

  useEffect(() => {
    if (isLive) lastLiveAt.current = performance.now();
  }, [isLive]);

  // Reset only when switching run or phase scope
  useEffect(() => {
    if (prevScopeRef.current !== scopeKey) {
      prevScopeRef.current = scopeKey;
      itemRefs.current.clear();
      setPlayback({ queue: [], beat: 0 });
    }
  }, [scopeKey]);

  // Incrementally enqueue only newly arrived or changed items — NEVER restart from index 0
  useEffect(() => {
    void itemSigKey;
    if (reducedMotion || total <= 0) {
      setPlayback((cur) => (cur.queue.length > 0 ? { queue: [], beat: 0 } : cur));
      return;
    }

    const record = getScopeRecord(scopeKey);
    const recentlyLive = isLive ? true : performance.now() - lastLiveAt.current < 3500;
    const prefersReduced =
      typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

    const recordAllSeen = () => {
      record.seenCount = Math.max(record.seenCount, total);
      if (itemSignatures) {
        for (let i = 0; i < total; i += 1) {
          const token = itemSignatures[i];
          if (token) record.seenTokens.add(token);
        }
      }
    };

    if (!recentlyLive || prefersReduced || record.skipped) {
      recordAllSeen();
      return;
    }

    const newlyAdded: number[] = [];
    if (itemSignatures) {
      for (let i = 0; i < total; i += 1) {
        const token = itemSignatures[i] ?? "";
        if (token && !record.seenTokens.has(token)) {
          newlyAdded.push(i);
        }
      }
    } else if (total > record.seenCount) {
      for (let i = record.seenCount; i < total; i += 1) {
        newlyAdded.push(i);
      }
    }

    recordAllSeen();

    if (newlyAdded.length === 0) {
      // Clamp any out-of-range indices if the list shrank (e.g. filter applied) without resetting active progress.
      setPlayback((cur) => {
        if (cur.queue.length === 0) return cur;
        const clamped = cur.queue.filter((idx) => idx < total);
        return clamped.length === cur.queue.length ? cur : { queue: clamped, beat: clamped.length > 0 ? cur.beat : 0 };
      });
      return;
    }

    setPlayback((cur) => {
      const validExisting = cur.queue.filter((idx) => idx < total);
      const existingSet = new Set(validExisting);
      const toAppend = newlyAdded.filter((idx) => !existingSet.has(idx));
      if (toAppend.length === 0) {
        return validExisting.length === cur.queue.length ? cur : { queue: validExisting, beat: cur.beat };
      }
      if (validExisting.length === 0) {
        userScrolledRef.current = false;
        return { queue: toAppend, beat: 0 };
      }
      return { queue: [...validExisting, ...toAppend], beat: cur.beat };
    });
  }, [scopeKey, total, isLive, reducedMotion, itemSigKey, itemSignatures]);

  // Advance beat -> pop finished item -> next queued item
  useEffect(() => {
    if (playback.queue.length === 0) return;
    if (reducedMotion || total <= 0) {
      setPlayback({ queue: [], beat: 0 });
      return;
    }
    const id = window.setTimeout(() => {
      setPlayback((cur) => {
        if (cur.queue.length === 0) return cur;
        if (cur.beat + 1 < beatsPerItem) {
          return { queue: cur.queue, beat: cur.beat + 1 };
        }
        const rest = cur.queue.slice(1).filter((idx) => idx < total);
        return { queue: rest, beat: 0 };
      });
    }, beatMs);
    return () => window.clearTimeout(id);
  }, [playback, beatsPerItem, beatMs, total, reducedMotion]);

  const playing = playback.queue.length > 0 && total > 0 && !reducedMotion;
  const activeIndex = playing ? Math.min(playback.queue[0], total - 1) : -1;
  const beat = playing ? playback.beat : beatsPerItem;

  // Pause auto-scroll if the user scrolls manually during playback (never hijack user scroll)
  useEffect(() => {
    if (!playing) return;
    const onManualScroll = () => {
      userScrolledRef.current = true;
    };
    window.addEventListener("wheel", onManualScroll, { passive: true });
    window.addEventListener("touchstart", onManualScroll, { passive: true });
    return () => {
      window.removeEventListener("wheel", onManualScroll);
      window.removeEventListener("touchstart", onManualScroll);
    };
  }, [playing]);

  // Smoothly scroll each active spotlight element into view as the queue advances
  useEffect(() => {
    if (!playing || activeIndex < 0 || userScrolledRef.current || reducedMotion) return;
    const frame = requestAnimationFrame(() => {
      const target = itemRefs.current.get(activeIndex);
      target?.scrollIntoView({ behavior: "smooth", block: scrollBlock, inline: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, activeIndex, reducedMotion, scrollBlock]);

  const bindItem = useCallback(
    (index: number) => (el: HTMLElement | null) => {
      if (el) {
        itemRefs.current.set(index, el);
      } else {
        itemRefs.current.delete(index);
      }
    },
    [],
  );

  const replay = useCallback(() => {
    if (total <= 0 || reducedMotion) return;
    const record = getScopeRecord(scopeKey);
    record.skipped = false;
    record.seenCount = Math.max(record.seenCount, total);
    if (itemSignatures) {
      for (let i = 0; i < total; i += 1) {
        const token = itemSignatures[i];
        if (token) record.seenTokens.add(token);
      }
    }
    userScrolledRef.current = false;
    setPlayback({ queue: Array.from({ length: total }, (_, idx) => idx), beat: 0 });
  }, [scopeKey, total, reducedMotion, itemSignatures]);

  const skip = useCallback(() => {
    const record = getScopeRecord(scopeKey);
    record.skipped = true;
    record.seenCount = Math.max(record.seenCount, total);
    if (itemSignatures) {
      for (let i = 0; i < total; i += 1) {
        const token = itemSignatures[i];
        if (token) record.seenTokens.add(token);
      }
    }
    setPlayback({ queue: [], beat: 0 });
  }, [scopeKey, total, itemSignatures]);

  const itemState = useCallback(
    (index: number): GuidedItemState => {
      if (!playing) return "done";
      if (playback.queue[0] === index) return "active";
      if (playback.queue.includes(index)) return "waiting";
      return "done";
    },
    [playing, playback.queue],
  );

  return {
    playing,
    activeIndex,
    beat,
    total,
    itemState,
    bindItem,
    replay,
    skip,
  };
}

/**
 * Slim 1-line live narration strip shown above a table/matrix/pipeline while Guided Story is playing.
 */
export function StoryNarratorBar({
  story,
  children,
  className,
}: {
  story: GuidedStoryController;
  children: ReactNode;
  className?: string;
}) {
  if (!story.playing) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 border-border/70 border-b bg-sky-500/[0.06] px-4 py-2 text-xs dark:bg-sky-400/[0.08]",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <span className="relative flex size-2 shrink-0" aria-hidden>
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-sky-500/65 opacity-75" />
          <span className="relative inline-flex size-2 rounded-full bg-sky-600 dark:bg-sky-400" />
        </span>
        <span className="shrink-0 font-mono font-semibold text-[10.5px] text-sky-800 tabular-nums dark:text-sky-300">
          {story.activeIndex + 1}/{story.total}
        </span>
        <span className="min-w-0 truncate text-foreground/95">{children}</span>
      </div>
      <button
        type="button"
        onClick={story.skip}
        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-sky-500/35 bg-background/85 px-2 py-0.5 font-medium text-[11px] text-sky-800 transition-colors hover:bg-sky-500/10 dark:text-sky-200"
      >
        <FastForward className="size-3" aria-hidden />
        <span>Show all</span>
      </button>
    </div>
  );
}

/**
 * Compact header button to replay or skip the step's guided visual walkthrough.
 */
export function StoryReplayButton({
  story,
  label = "Replay",
  className,
}: {
  story: GuidedStoryController;
  label?: string;
  className?: string;
}) {
  if (story.total <= 1) return null;
  if (story.playing) {
    return (
      <button
        type="button"
        onClick={story.skip}
        className={cn(
          "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-sky-500/35 bg-sky-500/10 px-2.5 font-mono font-medium text-[11px] text-sky-800 transition-colors hover:bg-sky-500/15 dark:text-sky-200",
          className,
        )}
      >
        <span className="tabular-nums">
          {story.activeIndex + 1}/{story.total}
        </span>
        <FastForward className="size-3" aria-hidden />
        <span>Show all</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={story.replay}
      className={cn(
        "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border border-border/80 bg-background px-2.5 font-medium text-[11px] text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground",
        className,
      )}
    >
      <Play className="size-2.5" aria-hidden />
      <span>{label}</span>
    </button>
  );
}
