import type { StudyRecordItem } from "@/lib/api/services/fetch-design";
import type { ExecutionContents, ExecutionState } from "@/lib/api/services/fetch-execution";

import type { LiveWork } from "../live-work";

/** What every step of the studio is given. */
export interface StepProps {
  projectId: string;
  workspaceId: string;
  runId: string;
  state: ExecutionState;
  contents: ExecutionContents | undefined;
  /** The study record of the run, as it is written. */
  records: readonly StudyRecordItem[];
  /** False on a finished run and for people who only read. */
  canWrite: boolean;
  refresh(): Promise<unknown>;
  /** Who works right now: the blocks they will fill stand as blueprints. */
  work: LiveWork | null;
}
