"use client";

import { useQuery } from "@tanstack/react-query";

import { fetchDesign, type StudyRecordItem } from "@/lib/api/services/fetch-design";

import { undecidedCalls } from "./design-access";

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
  });
  if (!enabled) return pending;
  const turns = new Set(sessions.data?.map((s) => s.turn_id));
  return pending.filter((r) => turns.has(String(r.payload.turn_id)));
}
