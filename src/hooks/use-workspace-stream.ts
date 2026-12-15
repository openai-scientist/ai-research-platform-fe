"use client";

import { useEffect, useRef, useState } from "react";

import { getApiBaseUrl } from "@/lib/api/config";
import type { StreamDelta, StudyRecordItem } from "@/lib/api/services/fetch-design";

export type StreamState = "connecting" | "live" | "reconnecting";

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
    const source = new EventSource(`${getApiBaseUrl()}${path}`, { withCredentials: true });
    source.onopen = () => setState("live");
    source.onerror = () => setState(source.readyState === EventSource.CLOSED ? "connecting" : "reconnecting");
    source.addEventListener("record", (event) => {
      const record = JSON.parse((event as MessageEvent<string>).data) as StudyRecordItem;
      if (seen.current.has(record.seq)) return;
      seen.current.add(record.seq);
      setRecords((list) => [...list, record]);
      if (record.kind === "message.done" || record.kind === "turn.finished") {
        const turn = String(record.payload.turn_id ?? "");
        setLive((map) => {
          const { [turn]: _done, ...rest } = map;
          return rest;
        });
      }
      callback.current?.(record);
    });
    source.addEventListener("delta", (event) => {
      const delta = JSON.parse((event as MessageEvent<string>).data) as StreamDelta;
      setLive((map) => ({
        ...map,
        [delta.turn_id]: { ...delta, full: (map[delta.turn_id]?.full ?? "") + delta.text },
      }));
    });
    return () => source.close();
  }, [path]);

  return { records, live, state };
}
