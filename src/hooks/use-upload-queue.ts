"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

import { type UploadHandlers, type UploadQueue, uploadQueue } from "@/lib/uploads/upload-queue";

const EMPTY = { entries: [], paused: false } as const;

/**
 * The files being sent under a name, shared by every page that shows them. Leaving the page does not stop them.
 * `onArrival` hears of each file sent while this page is open.
 */
export function useUploadQueue<R>(name: string, handlers: () => UploadHandlers<R>, onArrival?: (result: R) => void) {
  const queue: UploadQueue<R> = uploadQueue(name, handlers);
  const state = useSyncExternalStore(queue.subscribe, queue.getState, () => EMPTY);
  const arrival = useRef(onArrival);
  useEffect(() => {
    arrival.current = onArrival;
  });
  useEffect(() => queue.onArrival((result) => arrival.current?.(result)), [queue]);
  return { ...state, add: queue.add, cancel: queue.cancel, retry: queue.retry, remove: queue.remove };
}
