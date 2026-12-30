import type { ProjectProgress, StageProgress } from "@/lib/api/services/fetch-project";

export type StageKind = StageProgress["kind"];

export const STAGE_NAMES: Record<StageKind, string> = {
  data: "Data",
  question: "Hypothesis",
  design: "Design",
  execution: "Execution",
};

/** How far a stage of a project is. One finished run is enough: the stage has a result to go on with. */
export type StageState = "done" | "working" | "started";

export interface ReachedStage {
  kind: StageKind;
  state: StageState;
}

const STATE_WORDS: Record<StageState, string> = { done: "done", working: "running now", started: "in progress" };

function stateOf(stage: StageProgress): StageState | null {
  if (stage.completed > 0) return "done";
  if (stage.working > 0) return "working";
  return stage.open > 0 ? "started" : null;
}

/** The stages there is work in, in their order. A stage whose runs all ended early has nothing to show. */
export function reachedStages({ stages }: ProjectProgress): ReachedStage[] {
  return stages.flatMap((stage) => {
    const state = stateOf(stage);
    return state ? [{ kind: stage.kind, state }] : [];
  });
}

export const stageWords = ({ kind, state }: ReachedStage) => `${STAGE_NAMES[kind]} ${STATE_WORDS[state]}`;

/** Where a project stands: its furthest stage. */
export function standing(reached: readonly ReachedStage[]): string {
  const furthest = reached.at(-1);
  return furthest ? stageWords(furthest) : "Not started";
}
