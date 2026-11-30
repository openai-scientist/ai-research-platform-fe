"use client";

import { inboxKeys } from "@/lib/api/query-keys";
import { fetchInbox } from "@/lib/api/services/fetch-inbox";

import { useApiQuery } from "./use-api";

/** What is waiting for the signed-in user. Checked again every minute and when the window is focused. */
export function useInboxQuery(options?: { enabled?: boolean }) {
  return useApiQuery([...inboxKeys.all, "list"], (signal) => fetchInbox.getList(signal), {
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    enabled: options?.enabled ?? true,
    // A server without an inbox answers 404; the header stays quiet and the page offers a reload.
    silentErrorCodes: ["NOT_FOUND"],
  });
}
