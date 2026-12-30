"use client";

import { useEffect, useRef, useState } from "react";

import { getApiBaseUrl } from "@/lib/api/config";
import type { StreamDelta, StudyRecordItem } from "@/lib/api/services/fetch-design";

export type StreamState = "connecting" | "live" | "reconnecting";

/** The history comes one event per record: records are shown together at this pace, not one render each. */
const HISTORY_MS = 200;
const LIVE_MS = 16;
/** How long to wait before each new try once the browser has given the stream up. */
const RETRY_MS = [1_000, 2_000, 5_000, 10_000, 30_000] as const;

/**
 * The Workspace's Study Record as it happens: every record once (by ``seq``), and the live text of
 * the answer being written. EventSource reconnects by itself with ``Last-Event-ID`` when the line drops,
 * but gives up for good when the server answers with an error (a restart behind the proxy does): the
 * stream is then opened again here. Its history comes again and ``seen`` drops what is already shown.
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
    let source: EventSource | null = null;
    let retry: number | null = null;
    let tries = 0;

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

    const connect = () => {
      const stream = new EventSource(`${getApiBaseUrl()}${path}`, { withCredentials: true });
      source = stream;
      stream.onopen = () => {
        tries = 0;
        setState("live");
      };
      stream.onerror = () => {
        setState("reconnecting");
        if (stream.readyState !== EventSource.CLOSED) return;
        stream.close();
        retry = window.setTimeout(connect, RETRY_MS[Math.min(tries, RETRY_MS.length - 1)]);
        tries += 1;
      };
      stream.addEventListener("record", (event) => {
        const record = JSON.parse((event as MessageEvent<string>).data) as StudyRecordItem;
        if (seen.current.has(record.seq)) return;
        seen.current.add(record.seq);
        arrived.push(record);
        timer ??= window.setTimeout(show, caughtUp ? LIVE_MS : HISTORY_MS);
      });
      stream.addEventListener("caught-up", () => {
        caughtUp = true;
        show();
      });
      stream.addEventListener("delta", (event) => {
        const delta = JSON.parse((event as MessageEvent<string>).data) as StreamDelta;
        // a delta that follows a record must not be cleared by it
        show();
        setLive((map) => ({
          ...map,
          [delta.turn_id]: { ...delta, full: (map[delta.turn_id]?.full ?? "") + delta.text },
        }));
      });
    };
    connect();
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      if (retry !== null) window.clearTimeout(retry);
      source?.close();
    };
  }, [path]);

  return { records, live, state };
}
