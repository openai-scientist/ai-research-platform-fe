import { cn } from "cn";

import { Badge } from "@/components/ui/badge";

import { PulseDot } from "../../../_components/run-studio/run-bits";
import { STATUS_TONE } from "../../../_components/run-studio/run-meta";
import { STATUS_LABEL, type WorkspaceStatus } from "./workspace-model";

const TONE: Record<WorkspaceStatus, (typeof STATUS_TONE)[keyof typeof STATUS_TONE]> = {
  needs_you: STATUS_TONE.waiting,
  running: STATUS_TONE.running,
  ready: STATUS_TONE.completed,
  setup: STATUS_TONE.paused,
};

/** A workspace's state in words and colour; the colour tones come from `STATUS_TONE`. */
export function WorkspaceStatusBadge({ status, className }: { status: WorkspaceStatus; className?: string }) {
  const tone = TONE[status];
  return (
    <Badge variant="secondary" className={cn("h-6 gap-1.5 px-2.5", tone.className, className)}>
      <PulseDot className={tone.dot} pulse={status === "running" || status === "needs_you"} />
      {STATUS_LABEL[status]}
    </Badge>
  );
}
