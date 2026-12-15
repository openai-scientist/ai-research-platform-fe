import { cn } from "cn";

import { Badge } from "@/components/ui/badge";

import { PulseDot } from "../../../_components/run-studio/run-bits";
import { STATUS_TONE } from "../../../_components/run-studio/run-meta";
import { dswTone } from "./studio-tone";
import { STATUS_LABEL, type WorkspaceStatus } from "./workspace-model";

const TONE = {
  needs_you: { dot: STATUS_TONE.waiting.dot, className: dswTone.attention },
  running: { dot: STATUS_TONE.running.dot, className: dswTone.analysis },
  ready: { dot: STATUS_TONE.completed.dot, className: dswTone.complete },
  setup: STATUS_TONE.paused,
} satisfies Record<WorkspaceStatus, { dot: string; className: string }>;

/** Keep status dots aligned with Run Studio. */
export function WorkspaceStatusBadge({ status, className }: { status: WorkspaceStatus; className?: string }) {
  const tone = TONE[status];
  return (
    <Badge variant="secondary" className={cn("h-6 gap-1.5 px-2.5", tone.className, className)}>
      <PulseDot className={tone.dot} pulse={status === "running" || status === "needs_you"} />
      {STATUS_LABEL[status]}
    </Badge>
  );
}
