"use client";

import { useQuery } from "@tanstack/react-query";

import { fetchDesign, type StudyRecordItem } from "@/lib/api/services/fetch-design";

import { undecidedCalls } from "./design-access";

/** How often the sessions are read again for a call they do not show yet, and how many times. */
const AGAIN_MS = 2_000;
const TIMES = 10;

/**
 * The waiting calls this person may answer. The backend lists only their own assistant conversations
 * and the workspace's shared ones, so a call of someone else's conversation is left out. None until known.
 */
export function useMyApprovals(projectId: string, workspaceId: string, records: StudyRecordItem[], enabled = true) {
  const pending = undecidedCalls(records);
  const sessions = useQuery({
    queryKey: ["design-waiting-sessions", projectId, workspaceId, pending.map((r) => String(r.payload.call_id))],
    queryFn: () => fetchDesign.waitingSessions(projectId, workspaceId),
    enabled: enabled && pending.length > 0,
    // the record of a call comes before its session is marked as waiting: read once, it could be missed for good
    refetchInterval: ({ state }) => {
      const known = new Set(state.data?.map((s) => s.turn_id));
      const missing = pending.some((r) => !known.has(String(r.payload.turn_id)));
      return missing && state.dataUpdateCount < TIMES ? AGAIN_MS : false;
    },
  });
  if (!enabled) return pending;
  const turns = new Set(sessions.data?.map((s) => s.turn_id));
  return pending.filter((r) => turns.has(String(r.payload.turn_id)));
}
