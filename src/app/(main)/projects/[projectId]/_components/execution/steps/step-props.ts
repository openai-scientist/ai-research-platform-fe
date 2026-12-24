import type { ExecutionContents, ExecutionState } from "@/lib/api/services/fetch-execution";

/** What every step of the studio is given. */
export interface StepProps {
  projectId: string;
  workspaceId: string;
  runId: string;
  state: ExecutionState;
  contents: ExecutionContents | undefined;
  /** False on a finished run and for people who only read. */
  canWrite: boolean;
  refresh(): Promise<unknown>;
}
