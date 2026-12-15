import type { DataProgressResponse } from "@/lib/api/services/dsw";
import { type DatasetItem, type DatasetVersionItem, datasetApproval } from "@/lib/api/services/fetch-datasets";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";

import type { LoadWorkspaceSelection } from "./add-data-dialog";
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
  /** Dataset version the handoff names, once the data has been chosen. */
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

export function runBelongsTo(run: RunItem, dataset: DatasetItem) {
  if (run.versionId && dataset.latest_version?.id === run.versionId) return true;
  return run.named?.datasetName === dataset.name;
}

/** The dataset a run worked on: the matched project dataset, else the name in the run's own name. */
export function runDatasetName(run: RunItem, datasets: readonly DatasetItem[]) {
  return datasets.find((dataset) => runBelongsTo(run, dataset))?.name ?? run.named?.datasetName ?? null;
}

/** "03 Understand · needs you": where the run is and what it waits for. */
export function runMeta(run: RunItem) {
  if (run.loading || run.state === "unknown") return "";
  if (run.state === "done") return run.handedOff ? "Handed off" : "Completed";
  return [run.phaseText, run.state === "waiting" ? "needs you" : "in progress"].filter(Boolean).join(" · ");
}

/** One line on what the run is doing now, from the backend's own words. */
export function runLine(run: RunItem) {
  if (run.state === "done") return run.progress?.label ?? null;
  const phase = run.phase;
  if (!phase) return null;
  return phase.needsYou ? (phase.unmetExits[0] ?? phase.summary) : phase.summary;
}

/** Why a dataset version cannot start a run, or null when it can. */
export function unavailable(item: DatasetItem, version?: DatasetVersionItem | null) {
  if (!version) return "No version";
  if (version.storage === "local") return "Local only";
  if (version.layout === "package") return "Package";
  const approval = datasetApproval(item).status;
  if (approval === "pending") return "Pending approval";
  if (approval === "rejected") return "Rejected";
  return null;
}

export function selectionOf(
  item: DatasetItem,
  version: DatasetVersionItem,
  columnCount: number,
): LoadWorkspaceSelection {
  return {
    datasetId: item.id,
    datasetName: item.name,
    versionId: version.id,
    versionNumber: version.version_number,
    rowCount: version.row_count,
    columnCount,
    sourceType: version.source_type,
    outcome: null,
  };
}

export function shapeOf(version: DatasetVersionItem | null | undefined) {
  return version ? version.row_count.toLocaleString() + " × " + version.column_names.length : null;
}
