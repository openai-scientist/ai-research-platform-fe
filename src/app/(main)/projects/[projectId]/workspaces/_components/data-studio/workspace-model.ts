import type { ColumnProfile } from "@/lib/api/services/fetch-data-ask";
import { type DataProgress, workspaceState } from "@/lib/api/services/fetch-data-ask";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";

import type { RunItem } from "./dossier-model";
import type { DerivedPhaseState, WorkflowPhaseKey } from "./workflow/types";

/** A run has seven phases. Choose and Intake belong to workspace setup and are not shown inside a run. */
export const RUN_PHASE_KEYS = [
  "understand",
  "survey",
  "diagnose",
  "treat",
  "explore",
  "verify",
  "handoff",
] as const satisfies readonly WorkflowPhaseKey[];
export const RUN_PHASE_LABELS: Record<(typeof RUN_PHASE_KEYS)[number], string> = {
  understand: "Understand",
  survey: "Survey",
  diagnose: "Diagnose",
  treat: "Treat",
  explore: "Explore",
  verify: "Validate",
  handoff: "Handoff",
};
export const SETUP_PHASE_KEYS: readonly WorkflowPhaseKey[] = ["choose", "intake"];

export const isRunPhase = (key: WorkflowPhaseKey) => (RUN_PHASE_KEYS as readonly string[]).includes(key);
export const runPhaseStates = (states: readonly DerivedPhaseState[]) => states.filter((state) => isRunPhase(state.key));

export type WorkspaceStatus = "needs_you" | "running" | "ready" | "setup";
export type GalleryFilter = "all" | "active" | "needs_you" | "drafts";

export interface WorkspaceSummary {
  home: ProjectWorkspace;
  name: string;
  /** Real runs, newest first, numbered #001… from the oldest. */
  runs: RunItem[];
  /** Setup (Choose, Intake, Seal) has finished once. */
  setupDone: boolean;
  checked: boolean;
  sealed: boolean;
  status: WorkspaceStatus;
  /** Dataset version the workspace studies, as the platform names it. */
  versionId: string | null;
  rows: number | null;
  columns: number | null;
  /** Name of the workspace whose seal this one inherits (adapter), or null. */
  inheritedFrom: string | null;
  /** Purpose line from the newest run that states one (the backend progress label). */
  description: string | null;
  /** "published v2" or "intake v1": the newest stage of the lineage known from existing endpoints. */
  versionChip: string | null;
  /** Column profile used to draw the cover; null when no profile is available yet. */
  profile: readonly ColumnProfile[] | null;
  loading: boolean;
  /** What the runs of the stage say of the data they read and published; missing where no run list was read. */
  story?: DataStory;
}

/** One dataset version a run of the stage published. */
export interface PublishedVersion {
  versionId: string;
  number: number;
  rows: number | null;
  /** "#001". */
  tag: string;
  title: string;
  usedBy: readonly string[];
}

export interface DataStory {
  /** Oldest first. */
  published: readonly PublishedVersion[];
  /** The runs that read the uploaded data itself, not a cleaned version. */
  readRaw: readonly string[];
}

/** Real work happened in a record (not only Choose and Intake). */
export function hasRunWork(item: RunItem) {
  return item.states.some((state) => !SETUP_PHASE_KEYS.includes(state.key) && state.status !== "not_started");
}

export function statusOf(setupDone: boolean, runs: readonly RunItem[]): WorkspaceStatus {
  if (!setupDone) return "setup";
  if (runs.some((run) => run.state === "waiting")) return "needs_you";
  if (runs.some((run) => run.state === "active")) return "running";
  return "ready";
}

export const STATUS_LABEL: Record<WorkspaceStatus, string> = {
  needs_you: "Needs you",
  running: "Running",
  ready: "Ready",
  setup: "Setup required",
};

export function matchesFilter(summary: WorkspaceSummary, filter: GalleryFilter) {
  if (filter === "active") return summary.status === "running" || summary.status === "needs_you";
  if (filter === "needs_you") return summary.status === "needs_you";
  if (filter === "drafts") return summary.status === "setup";
  return true;
}

export function filterCounts(summaries: readonly WorkspaceSummary[]): Record<GalleryFilter, number> {
  return {
    all: summaries.length,
    active: summaries.filter((s) => matchesFilter(s, "active")).length,
    needs_you: summaries.filter((s) => matchesFilter(s, "needs_you")).length,
    drafts: summaries.filter((s) => matchesFilter(s, "drafts")).length,
  };
}

/** The workspace that most needs attention: a decision waiting, else a running run. */
export function mostUrgent(summaries: readonly WorkspaceSummary[]) {
  for (const status of ["needs_you", "running"] as const) {
    for (const summary of summaries) {
      if (summary.status !== status) continue;
      const run = summary.runs.find((item) => item.state === (status === "needs_you" ? "waiting" : "active"));
      if (run) return { summary, run, waiting: status === "needs_you" };
    }
  }
  return null;
}

/** The run a workspace opens on: the active one, else the newest. */
export function landingRun(runs: readonly RunItem[]) {
  return runs.find((run) => run.state === "waiting" || run.state === "active") ?? runs[0] ?? null;
}

/** "Understand · 1 of 7": where a run stands among the seven phases. */
export function runPosition(run: RunItem) {
  const states = runPhaseStates(run.states);
  const index = run.phase ? states.findIndex((state) => state.key === run.phase?.key) : -1;
  const label = run.phase ? (RUN_PHASE_LABELS[run.phase.key as keyof typeof RUN_PHASE_LABELS] ?? run.phase.title) : "";
  return { label, number: index + 1, total: states.length || RUN_PHASE_KEYS.length };
}

export type RunDisplay = "running" | "waiting" | "completed" | "paused" | "stopped" | "failed";
export function displayOf(run: RunItem): RunDisplay {
  if (run.state === "waiting") return "waiting";
  if (run.state === "done") return "completed";
  if (run.state === "active") return "running";
  return "paused";
}

export function numberRuns(items: readonly RunItem[]): RunItem[] {
  // `items` is newest first; the oldest is #001.
  const total = items.length;
  return items.map((item, index) => ({
    ...item,
    tag: "#" + String(total - index).padStart(3, "0"),
    title: item.legacy ? "Initial data preparation" : item.run.name,
  }));
}

export function runUrl(base: string, run: Pick<RunItem, "run" | "legacy">, homeId: string) {
  return run.legacy ? `${base}/${homeId}?view=run` : `${base}/${run.run.id}`;
}

export function formatCount(value: number | null | undefined) {
  return typeof value === "number" ? value.toLocaleString("en-US") : "—";
}

/** What a run is doing or waiting for, in the backend's own words. */
export function runLine(run: RunItem) {
  if (run.state === "done") return run.progress?.label ?? null;
  const phase = run.phase;
  if (!phase) return null;
  return phase.needsYou ? (phase.unmetExits[0] ?? phase.summary) : phase.summary;
}

/** Whether a record's checks ran and its seal was decided, read from its progress. */
export function setupStateOf(progress: RunItem["progress"]) {
  return workspaceState(progress as unknown as DataProgress | undefined);
}
