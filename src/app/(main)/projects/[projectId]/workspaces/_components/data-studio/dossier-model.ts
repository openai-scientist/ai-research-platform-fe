import type { DataProgressResponse } from "@/lib/api/services/dsw";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";

import type { DerivedPhaseState } from "./workflow/types";

export type RunState = "unknown" | "done" | "waiting" | "active";

/** One run of the workspace with everything Home reads from its progress and handoff. */
export interface RunItem {
  run: ProjectWorkspace;
  /** "#001", or "Original" for work that predates Home. */
  tag: string;
  /** "Run #001", or "Original run". */
  title: string;
  legacy: boolean;
  state: RunState;
  loading: boolean;
  states: readonly DerivedPhaseState[];
  phase: DerivedPhaseState | undefined;
  /** "03 Understand", "Completed", or "" while unknown. */
  phaseText: string;
  action: string;
  progress: DataProgressResponse | undefined;
  handedOff: boolean;
  verified: boolean;
  sealed: boolean;
  /** What the current phase still waits for, as the backend words it. */
  open: string[];
  /** Dataset version the handoff names, once checks ran. */
  versionId: string | null | undefined;
  /** Dataset and version parsed from the run name Home gave it. */
  named: { datasetName: string; versionNumber: number } | null;
}

const runTitle = /^([\s\S]*) · v(\d+)$/;

/** Runs started from Home are named "<dataset> · v<N>"; that is the link to a dataset before checks have run. */
export function parseRunDataset(name: string): { datasetName: string; versionNumber: number } | null {
  const match = runTitle.exec(name);
  return match ? { datasetName: match[1], versionNumber: Number(match[2]) } : null;
}
