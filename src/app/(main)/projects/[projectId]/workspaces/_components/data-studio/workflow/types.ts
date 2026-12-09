import type { WorkspaceDatasetInfo } from "@/hooks/use-data-studio";
import type {
  DataHandoffDocument,
  DataJob,
  DataProgressResponse,
  ProgressPhaseItem,
  VersionSchema,
} from "@/lib/api/services/dsw";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";

import type { AddDataTab, LoadWorkspaceSelection } from "../add-data-dialog";

export type StudioMode = "workflow" | "explore";

export type WorkflowPhaseNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export type WorkflowPhaseKey =
  | "intake"
  | "understand"
  | "survey"
  | "diagnose"
  | "treat"
  | "explore"
  | "verify"
  | "handoff";

export type WorkflowPhaseStatusKind = "done" | "in_progress" | "needs_you" | "not_started" | "blocked_by_seal";

export interface DerivedPhaseState {
  phase: WorkflowPhaseNumber;
  key: WorkflowPhaseKey;
  status: WorkflowPhaseStatusKind;
  /** Short one-line summary for the phase navigator and scene header. */
  summary: string;
  /** True when the backend is waiting on a researcher decision in this phase. */
  needsYou: boolean;
  /** True when the backend considers this the current active phase. */
  isCurrent: boolean;
  /** Exit-condition completion share (0–100) for the thin step progress bar. */
  progressPercent: number;
  metExitCount: number;
  totalExitCount: number;
}

export interface WorkflowPhaseMeta {
  number: WorkflowPhaseNumber;
  key: WorkflowPhaseKey;
  title: string;
  shortTitle: string;
  purpose: string;
  reads: string;
  writes: string;
  comingNextIntro?: string;
  comingNextItems?: readonly string[];
}

/**
 * Standard props passed by `WorkflowShell` to every registered phase component in `phases.ts`.
 * Later workers implementing phases 3–8 should accept `WorkflowPhaseProps`.
 */
export interface WorkflowPhaseProps {
  project: ProjectItem;
  workspace: ProjectWorkspace;
  canWrite: boolean;
  progress: DataProgressResponse;
  phaseItem: ProgressPhaseItem | null;
  phaseState: DerivedPhaseState;
  handoff: DataHandoffDocument | undefined;
  handoffLoading: boolean;
  datasetInfo: WorkspaceDatasetInfo | undefined;
  datasetInfoLoading: boolean;
  schema: VersionSchema | undefined;
  schemaLoading: boolean;
  onSelectPhase: (phase: WorkflowPhaseNumber) => void;
  onOpenAddData: (tab?: AddDataTab) => void;
  onOpenSeal: () => void;
  onRunChecks: (selection: LoadWorkspaceSelection) => Promise<void>;
  checkingJob: DataJob | null;
  isChecking: boolean;
}
