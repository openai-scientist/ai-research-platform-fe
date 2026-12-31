import { ProjectStatus } from "@/types/enums";

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  [ProjectStatus.Draft]: "Draft",
  [ProjectStatus.DataReady]: "Data ready",
  [ProjectStatus.Researching]: "Researching",
  [ProjectStatus.NeedsReview]: "Waiting for approval",
  [ProjectStatus.Completed]: "Completed",
  [ProjectStatus.Archived]: "Archived",
};
