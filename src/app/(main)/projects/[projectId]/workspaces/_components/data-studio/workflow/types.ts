import type { WorkspaceDatasetInfo } from "@/hooks/use-data-studio";
import type {
  DataHandoffDocument,
  DataJob,
  DataProgressResponse,
  PhaseKey,
  ProgressExitCondition,
  ProgressPhaseItem,
  VersionSchema,
} from "@/lib/api/services/dsw";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";

import type { AddDataTab, LoadWorkspaceSelection } from "../add-data-dialog";

/** 1-indexed display ordinal for the 9 backend data-stage phases (`01` Choose through `09` Handoff). */
export type WorkflowPhaseNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

/** Exact 9 phase keys returned by backend `GET /data/progress` (`logos_data.handoff.PHASES`). */
export type WorkflowPhaseKey = PhaseKey;

export type WorkflowPhaseStatusKind = "done" | "in_progress" | "needs_you" | "not_started" | "blocked_by_seal";

export interface DerivedPhaseState {
  /** The step is under way but its agent stopped without a question: a person continues it. */
  paused?: boolean;
  /** 1-based ordinal (`phase + 1` from backend `GET /data/progress`). */
  phase: WorkflowPhaseNumber;
  key: WorkflowPhaseKey;
  /** English display title for this phase. */
  title: string;
  /** One-sentence phase goal from `/data/progress` (with local fallback). */
  goal: string;
  status: WorkflowPhaseStatusKind;
  /** Short one-line summary for the phase popover and scene header. */
  summary: string;
  /** True when the backend is waiting on a researcher decision in this phase. */
  needsYou: boolean;
  /** True when this is the workspace's active current phase. */
  isCurrent: boolean;
  /** Exit-condition completion share (0–100) for the thin step progress bar. */
  progressPercent: number;
  metExitCount: number;
  totalExitCount: number;
  /** All exit conditions reported by `/data/progress` with whether each holds. */
  exitConditions: ProgressExitCondition[];
  /** Human-readable text of exit conditions that do not yet hold ("what is left"). */
  unmetExits: string[];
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

export interface CatalogueCandidate {
  key: string;
  name: string;
  version: string | number | null;
  source: string | null;
  rows: number | null;
  columns: number | null;
  licence: string | null;
  url: string | null;
}

export interface CandidateSearchArtifact {
  id: string;
  seq: number;
  query: string;
  candidates: CatalogueCandidate[];
  createdAt: string;
}

export interface DatasetChoiceArtifact {
  id: string;
  seq: number;
  chosen: string;
  criteria: string[];
  scores: Record<string, Record<string, number | string>>;
  candidates: CatalogueCandidate[];
  reason: string | null;
  createdAt: string;
}

export interface ChooseArtifactsState {
  searches: CandidateSearchArtifact[];
  choices: DatasetChoiceArtifact[];
  hasPendingChoiceQuestion: boolean;
}

/**
 * Standard props passed by `DataStudio` to every registered phase component in `phases.ts`.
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
  onSelectPhase: (phase: WorkflowPhaseKey) => void;
  onOpenAddData: (tab?: AddDataTab) => void;
  onOpenSeal: () => void;
  onRunChecks: (selection: LoadWorkspaceSelection) => Promise<void>;
  checkingJob: DataJob | null;
  isChecking: boolean;
  /** Agent catalogue search & choice artifacts for Phase 01 (Choose). */
  chooseArtifacts?: ChooseArtifactsState;
  /** Sends a prompt to the data agent (used by Phase 01 "Describe what you need"). */
  onAskAgent?: (prompt: string) => void;
  /** Picks a ranked catalogue candidate (answers pending choice ask or instructs the agent). */
  onPickCandidate?: (candidateKey: string, candidateName: string) => void;
  agentBusy?: boolean;
}
