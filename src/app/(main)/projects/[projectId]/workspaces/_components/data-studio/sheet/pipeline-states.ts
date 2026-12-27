import type { LiveThinkingStep } from "../timeline-reducer";
import type { LivePipelineStage } from "./live-agent-choreography";

/**
 * The small steps shown while an agent works. A step is ticked only when the agent finished an action of that kind,
 * so a jump ahead does not tick what was never done.
 */
export function pipelineStates(
  blueprint: readonly { id: string; label: string; match: RegExp }[],
  activeIndex: number,
  liveSteps: readonly LiveThinkingStep[] = [],
): LivePipelineStage[] {
  const finished = liveSteps
    .filter((step) => step.status === "done" && step.kind !== "reasoning")
    .map((step) => `${step.label} ${step.detail ?? ""}`);
  return blueprint.map((step, index) => ({
    id: step.id,
    label: step.label,
    state:
      index === activeIndex
        ? "active"
        : activeIndex >= 0 && finished.some((text) => step.match.test(text))
          ? "done"
          : "pending",
  }));
}
