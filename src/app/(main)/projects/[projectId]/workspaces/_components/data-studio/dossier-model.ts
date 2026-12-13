import type { DataProgressResponse } from "@/lib/api/services/dsw";
import type { DatasetItem, DatasetVersionItem } from "@/lib/api/services/fetch-datasets";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";

import type { LoadWorkspaceSelection } from "./add-data-dialog";
import type { DerivedPhaseState } from "./workflow/types";

export type RunState = "unknown" | "done" | "waiting" | "active";
export type Readiness = "raw" | "in_progress" | "verified" | "handed_off";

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

export function runBelongsTo(run: RunItem, dataset: DatasetItem, versions?: readonly DatasetVersionItem[]) {
  if (run.versionId) {
    if (dataset.latest_version?.id === run.versionId) return true;
    if (versions?.some((version) => version.id === run.versionId)) return true;
  }
  return run.named?.datasetName === dataset.name;
}

/** Honest readiness from the runs that used the dataset. */
export function readinessOf(runs: readonly RunItem[]): Readiness {
  if (!runs.length) return "raw";
  if (runs.some((run) => run.handedOff)) return "handed_off";
  if (runs.some((run) => run.verified)) return "verified";
  return "in_progress";
}

export const READINESS_LABEL: Record<Readiness, string> = {
  raw: "Raw",
  in_progress: "In progress",
  verified: "Verified",
  handed_off: "Handed off",
};

/** The run to resume: unfinished, newest first. */
export function unfinishedRun(runs: readonly RunItem[]) {
  return runs.find((run) => run.state === "active" || run.state === "waiting");
}

export function datasetSource(version: DatasetVersionItem | null | undefined) {
  if (!version) return null;
  if (version.source_type === "connection") return "Connection " + version.source.connection_name;
  if (version.source_type === "public") return "Public data · " + version.source.source;
  return version.storage === "local" ? "Local file" : "Uploaded file";
}

export function shapeOf(version: DatasetVersionItem | null | undefined) {
  return version ? version.row_count.toLocaleString() + " × " + version.column_names.length : null;
}

/** Counts of column types for the quick read, e.g. "6 numeric, 3 text". */
export function typeSummary(columns: readonly { type: string | null }[]) {
  const label: Record<string, string> = {
    integer: "numeric",
    number: "numeric",
    boolean: "yes/no",
    datetime: "date",
    text: "text",
  };
  const counts = new Map<string, number>();
  for (const column of columns) {
    const key = label[column.type ?? ""] ?? "other";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Array.from(counts, ([key, n]) => n + " " + key).join(", ");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;

/** A reviewer or proposer worth showing: not a bare user id. */
export function actorName(actor: string | null | undefined) {
  if (!actor || UUID.test(actor)) return null;
  return actor.charAt(0).toUpperCase() + actor.slice(1);
}

/** What the dossier views can do; Home owns the logic behind each. */
export interface HomeActions {
  canWrite: boolean;
  busy: boolean;
  /** Starts a run on a dataset version. */
  onStart: (selection: LoadWorkspaceSelection) => void;
  /** Opens the row preview of a dataset (optionally at one version). */
  onPreview: (dataset: DatasetItem, versionId?: string) => void;
  onUpload: () => void;
  onProjectDatasets: () => void;
  onAskSteward: () => void;
}

export interface DatasetEntry {
  item: DatasetItem;
  /** Runs that used this dataset, newest first. */
  runs: RunItem[];
  readiness: Readiness;
  unfinished: RunItem | undefined;
}

export interface Reading {
  tone: "warn" | "ok" | "plain";
  text: string;
}

/** A short reading of where a dataset stands, from what the runs reported. Nothing is written here that the backend did not say. */
export function readDataset(entry: DatasetEntry): { intro: string | null; points: Reading[] } {
  const { runs, unfinished, readiness } = entry;
  const points: Reading[] = [];
  let intro: string | null = null;
  if (readiness === "raw") return { intro: "No run has used this data yet.", points };
  if (unfinished) {
    intro = unfinished.title + " is at " + (unfinished.phaseText || "the first step") + ".";
    for (const text of unfinished.open.slice(0, 3)) points.push({ tone: "warn", text });
  } else {
    const done = runs.find((run) => run.handedOff) ?? runs.find((run) => run.verified) ?? runs[0];
    intro = done.handedOff ? "Handed off from " + done.title + "." : done.title + " finished.";
    const label = done.progress?.label;
    if (label) points.push({ tone: "ok", text: label });
  }
  const source = unfinished ?? runs[0];
  for (const text of (source.progress?.critique_limitations ?? []).slice(0, 2)) points.push({ tone: "warn", text });
  points.push({ tone: "plain", text: runs.length + (runs.length === 1 ? " run" : " runs") + " on this data" });
  return { intro, points: points.slice(0, 4) };
}
