import { ProjectStatus, RunStatus } from "@/types/enums";

export function isActiveRun(status: RunStatus) {
  return [RunStatus.Queued, RunStatus.Running, RunStatus.AwaitingReview, RunStatus.Paused].includes(status);
}

export function blocksNewRun(status: ProjectStatus) {
  return [
    ProjectStatus.Researching,
    ProjectStatus.NeedsReview,
    ProjectStatus.Completed,
    ProjectStatus.Archived,
  ].includes(status);
}
