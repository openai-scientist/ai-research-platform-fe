"use client";

import { useMemo } from "react";

import { useMembersQuery } from "@/hooks/use-members-query";
import type { WorkspaceRunRecord } from "@/lib/api/services/hsw";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectAuth } from "@/lib/redux/slices/auth-slice";

import { starterName } from "../../_components/run-starter-name";
import type { PauseExplanation } from "./data-studio/timeline-reducer";

// The API's largest page, as for the name of the person who started a run.
const MEMBERS = { limit: 100, status: "active" } as const;

/** What the studio says of a run somebody ended early: who ended it and the reason they gave; null for any other. */
export function useEndedRun(
  projectId: string,
  run: Pick<WorkspaceRunRecord, "status" | "finished_by" | "reason">,
): PauseExplanation | null {
  const { user } = useAppSelector(selectAuth);
  const ended = run.status === "stopped" || run.status === "abandoned";
  const members = useMembersQuery(projectId, MEMBERS, { enabled: ended && Boolean(run.finished_by) });
  const list = members.data?.data;
  const name = starterName({
    starterId: run.finished_by,
    currentUserId: user?.id,
    members: list,
    complete: Boolean(list) && (list?.length ?? 0) < MEMBERS.limit,
  });
  const { reason } = run;
  return useMemo(() => {
    if (!ended) return null;
    let title = "Run ended";
    if (name) title = name === "You" ? "Ended by you" : `Ended by ${name}`;
    return {
      kind: "ended",
      tone: "neutral",
      title,
      reason: reason?.trim() ? `Reason: ${reason.trim()}` : "No reason was given. The run is read-only.",
    };
  }, [ended, name, reason]);
}
