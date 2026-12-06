import { resolveExecutionStepStates } from "./execution-activity";
import type { ExecutionModel, ExecutionView } from "./execution-model";
import { StageViewTrack } from "./stage-view-track";

export function ExecutionTrack({
  model,
  view,
  live,
  onView,
}: {
  model: ExecutionModel;
  view: ExecutionView;
  live: boolean;
  onView: (view: ExecutionView) => void;
}) {
  const { steps } = resolveExecutionStepStates(model, live);
  return (
    <StageViewTrack
      id="execution-steps"
      label="Steps of the Execution stage"
      contentId="execution-step-content"
      selected={view}
      stageNumber={4}
      steps={steps}
      onSelect={(key) => onView(key as ExecutionView)}
    />
  );
}
