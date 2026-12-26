"use client";

import { useEffect, useRef, useState } from "react";

import { getApiBaseUrl } from "@/lib/api/config";
import type { StreamDelta, StudyRecordItem } from "@/lib/api/services/fetch-design";

export type StreamState = "connecting" | "live" | "reconnecting";

/** The history comes one event per record: records are shown together at this pace, not one render each. */
const HISTORY_MS = 200;
const LIVE_MS = 16;

/**
 * The Workspace's Study Record as it happens: every record once (by ``seq``), and the live text of
 * the answer being written. EventSource reconnects by itself with ``Last-Event-ID``, so nothing is
 * missed and nothing is shown twice.
 */
export function useWorkspaceStream(path: string | null, onRecord?: (record: StudyRecordItem) => void) {
  const [records, setRecords] = useState<StudyRecordItem[]>([]);
  const [live, setLive] = useState<Record<string, StreamDelta & { full: string }>>({});
  const [state, setState] = useState<StreamState>("connecting");
  const seen = useRef(new Set<number>());
  const callback = useRef(onRecord);
  callback.current = onRecord;

  useEffect(() => {
    if (!path) return;
    seen.current = new Set();
    setRecords([]);
    setLive({});
    let arrived: StudyRecordItem[] = [];
    let timer: number | null = null;
    let caughtUp = false;

    const show = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
      const batch = arrived;
      if (batch.length === 0) return;
      arrived = [];
      setRecords((list) => [...list, ...batch]);
      const ended = batch
        .filter((record) => record.kind === "message.done" || record.kind === "turn.finished")
        .map((record) => String(record.payload.turn_id ?? ""));
      // the answer leaves the live text in the same render that brings its record
      setLive((map) =>
        ended.some((turn) => turn in map)
          ? Object.fromEntries(Object.entries(map).filter(([turn]) => !ended.includes(turn)))
          : map,
      );
      for (const record of batch) callback.current?.(record);
    };

    const source = new EventSource(`${getApiBaseUrl()}${path}`, { withCredentials: true });
    source.onopen = () => setState("live");
    source.onerror = () => setState(source.readyState === EventSource.CLOSED ? "connecting" : "reconnecting");
    source.addEventListener("record", (event) => {
      const record = JSON.parse((event as MessageEvent<string>).data) as StudyRecordItem;
      if (seen.current.has(record.seq)) return;
      seen.current.add(record.seq);
      arrived.push(record);
      timer ??= window.setTimeout(show, caughtUp ? LIVE_MS : HISTORY_MS);
    });
    source.addEventListener("caught-up", () => {
      caughtUp = true;
      show();
    });
    source.addEventListener("delta", (event) => {
      const delta = JSON.parse((event as MessageEvent<string>).data) as StreamDelta;
      // a delta that follows a record must not be cleared by it
      show();
      setLive((map) => ({
        ...map,
        [delta.turn_id]: { ...delta, full: (map[delta.turn_id]?.full ?? "") + delta.text },
      }));
    });
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      source.close();
    };
  }, [path]);

  return { records, live, state };
}
