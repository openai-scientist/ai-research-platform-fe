"use client";

import { useEffect, useState } from "react";

import type { WorkspaceStreamStatus } from "@/lib/api/services/dsw";

/** How long the studio waits for the run's history before it shows what it has. */
const HISTORY_WAIT_MS = 8000;

/**
 * Whether a studio is still learning where its run stands. Until the record of the run is read, its counts are
 * zero and nothing seems to run, which would invite the researcher to start an agent that is already at work.
 * A stream that cannot open does not hold the page back.
 */
export function useStudioLoading(
  phasesPending: boolean,
  agent: { isReplaying: boolean; streamStatus: WorkspaceStreamStatus },
): boolean {
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setWaited(true), HISTORY_WAIT_MS);
    return () => clearTimeout(id);
  }, []);
  const unreachable = agent.streamStatus === "reconnecting" || agent.streamStatus === "closed";
  return phasesPending || (agent.isReplaying && !unreachable && !waited);
}
