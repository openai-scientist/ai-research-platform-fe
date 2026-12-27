"use client";

import { useReducedMotion } from "motion/react";

import type { PhaseKey } from "@/lib/api/services/fetch-execution";

import {
  FollowAgentBanner,
  LiveWorkstreamBanner,
} from "../../workspaces/_components/data-studio/sheet/live-agent-choreography";
import { STEP_COPY } from "./execution-model";
import type { LiveWork } from "./live-work";

/** The bar at the top of every step, as in Data and Hypothesis: who works now, at what and why. */
export function LiveBar({
  work,
  active,
  onFollow,
}: {
  work: LiveWork | null;
  active: PhaseKey;
  onFollow(step: PhaseKey): void;
}) {
  const still = useReducedMotion() ?? false;
  // what waits for the reader is said by the pill at the foot of the page
  if (!work) return null;
  const { home, also, choreography } = work;
  if (home === null || home === active || also.includes(active))
    return <LiveWorkstreamBanner choreography={choreography} reducedMotion={still} />;
  return (
    <FollowAgentBanner
      choreography={choreography}
      workingPhaseLabel={STEP_COPY[home].label}
      onFollow={() => onFollow(home)}
      reducedMotion={still}
    />
  );
}
