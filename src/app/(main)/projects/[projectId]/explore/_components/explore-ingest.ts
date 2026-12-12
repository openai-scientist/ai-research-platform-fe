import type { ExploreSource } from "@/lib/api/services/fetch-explore";

import {
  countLoadedTables,
  formatLoadedConfirmation,
  getExploreSourceTableCount,
  getSourceUnavailableReason,
  isSourceSelectable,
  MAX_EXPLORE_SOURCES,
  MAX_EXPLORE_TABLES,
} from "./explore-model";

export type ExploreIngestPhase =
  | "uploading"
  | "waiting_version"
  | "loading"
  | "loaded"
  | "added_limit_reached"
  | "failed";

export interface ExploreIngestJob {
  id: string;
  kind: "upload" | "connection";
  fileName: string;
  file?: File;
  datasetId: string | null;
  datasetName: string;
  versionId: string | null;
  progress: number;
  phase: ExploreIngestPhase;
  message: string | null;
  loadedConfirmation: string | null;
}

export type ExploreIngestEvent =
  | { type: "UPLOAD_PROGRESS"; progress: number }
  | { type: "UPLOAD_SUCCEEDED"; datasetId: string; datasetName: string; versionId: string | null }
  | { type: "VERSION_READY"; source: ExploreSource }
  | { type: "LOAD_SUCCEEDED"; source: ExploreSource }
  | { type: "LIMIT_REACHED"; datasetName: string }
  | { type: "FAILED"; message: string }
  | { type: "RETRY" };

export function createUploadIngestJob(input: { id: string; file: File; datasetName: string }): ExploreIngestJob {
  return {
    id: input.id,
    kind: "upload",
    fileName: input.file.name,
    file: input.file,
    datasetId: null,
    datasetName: input.datasetName,
    versionId: null,
    progress: 0,
    phase: "uploading",
    message: null,
    loadedConfirmation: null,
  };
}

export function createConnectionIngestJob(input: {
  id: string;
  datasetId: string;
  datasetName: string;
  versionId: string | null;
}): ExploreIngestJob {
  return {
    id: input.id,
    kind: "connection",
    fileName: input.datasetName,
    datasetId: input.datasetId,
    datasetName: input.datasetName,
    versionId: input.versionId,
    progress: 100,
    phase: "waiting_version",
    message: null,
    loadedConfirmation: null,
  };
}

/** Pure state machine for file drop / upload / connection import -> wait for readable version -> load into session. */
export function transitionIngestJob(job: ExploreIngestJob, event: ExploreIngestEvent): ExploreIngestJob {
  switch (event.type) {
    case "UPLOAD_PROGRESS": {
      if (job.phase !== "uploading") return job;
      const clamped = Math.max(0, Math.min(100, Math.round(event.progress)));
      return { ...job, progress: clamped };
    }
    case "UPLOAD_SUCCEEDED":
      return {
        ...job,
        datasetId: event.datasetId,
        datasetName: event.datasetName,
        versionId: event.versionId,
        progress: 100,
        phase: "waiting_version",
        message: null,
      };
    case "VERSION_READY":
      return {
        ...job,
        datasetId: event.source.dataset_id,
        datasetName: event.source.dataset_name,
        versionId: event.source.version_id,
        phase: "loading",
        message: null,
      };
    case "LOAD_SUCCEEDED":
      return {
        ...job,
        datasetId: event.source.dataset_id,
        datasetName: event.source.dataset_name,
        versionId: event.source.version_id,
        progress: 100,
        phase: "loaded",
        message: null,
        loadedConfirmation: formatLoadedConfirmation(event.source),
      };
    case "LIMIT_REACHED":
      return {
        ...job,
        datasetName: event.datasetName,
        progress: 100,
        phase: "added_limit_reached",
        message: `Added ${event.datasetName} to this project, but this session can hold at most ${MAX_EXPLORE_SOURCES} versions and ${MAX_EXPLORE_TABLES} tables. Remove a source to load it.`,
        loadedConfirmation: null,
      };
    case "FAILED":
      return {
        ...job,
        phase: "failed",
        message: event.message.trim() || "Could not load this dataset. Please try again.",
      };
    case "RETRY":
      if (job.datasetId) {
        return {
          ...job,
          phase: "waiting_version",
          message: null,
        };
      }
      return {
        ...job,
        progress: 0,
        phase: "uploading",
        message: null,
      };
  }
}

export type IngestSourceMatch =
  | { kind: "ready"; source: ExploreSource }
  | { kind: "unreadable"; reason: string }
  | { kind: "pending" };

/**
 * Finds the newly uploaded or imported dataset's readable Explore source:
 * prefers an exact `versionId` match if selectable, else the newest selectable version of `datasetId`.
 */
export function findReadableSourceForIngest(
  sources: readonly ExploreSource[],
  target: { datasetId: string; versionId: string | null },
): IngestSourceMatch {
  if (target.versionId) {
    const exact = sources.find((src) => src.version_id === target.versionId);
    if (exact && isSourceSelectable(exact)) {
      return { kind: "ready", source: exact };
    }
  }

  const sameDataset = sources.filter((src) => src.dataset_id === target.datasetId);
  const readableMatch = sameDataset.find((src) => isSourceSelectable(src));
  if (readableMatch) {
    return { kind: "ready", source: readableMatch };
  }

  if (sameDataset.length > 0) {
    const latest = sameDataset[0];
    const unavailable = getSourceUnavailableReason(latest);
    if (unavailable) {
      return { kind: "unreadable", reason: unavailable };
    }
  }

  return { kind: "pending" };
}

export type IngestSessionCapacity =
  | { kind: "load"; nextVersionIds: string[] }
  | { kind: "already_loaded"; nextVersionIds: string[] }
  | { kind: "limit_reached"; nextVersionIds: string[] };

/** Enforces the 10-table session limit when auto-loading an uploaded or imported version. */
export function resolveIngestSessionCapacity(
  currentVersionIds: readonly string[],
  versionId: string,
  sources: readonly ExploreSource[] | ReadonlyMap<string, ExploreSource> = [],
  incomingSource?: Partial<Pick<ExploreSource, "layout" | "resources">>,
): IngestSessionCapacity {
  if (currentVersionIds.includes(versionId)) {
    return { kind: "already_loaded", nextVersionIds: [...currentVersionIds] };
  }
  const currentTables = countLoadedTables(currentVersionIds, sources);
  const resolvedIncoming =
    incomingSource ??
    (Array.isArray(sources)
      ? sources.find((src) => src.version_id === versionId)
      : (sources as ReadonlyMap<string, ExploreSource>).get(versionId));
  const incomingTables = getExploreSourceTableCount(resolvedIncoming);
  if (currentVersionIds.length >= MAX_EXPLORE_SOURCES || currentTables + incomingTables > MAX_EXPLORE_TABLES) {
    return { kind: "limit_reached", nextVersionIds: [...currentVersionIds] };
  }
  return { kind: "load", nextVersionIds: [...currentVersionIds, versionId] };
}

const defaultWait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });

/**
 * Polls `fetchSources` until a selectable version appears for the uploaded/imported dataset,
 * returning `{ kind: "ready", source }`, `{ kind: "failed", message }`, or `{ kind: "aborted" }`.
 */
export async function pollReadableExploreSource({
  fetchSources,
  datasetId,
  versionId,
  maxAttempts = 16,
  intervalMs = 750,
  signal,
  wait = defaultWait,
}: {
  fetchSources: (signal?: AbortSignal) => Promise<readonly ExploreSource[]>;
  datasetId: string;
  versionId: string | null;
  maxAttempts?: number;
  intervalMs?: number;
  signal?: AbortSignal;
  wait?: (ms: number, signal?: AbortSignal) => Promise<void>;
}): Promise<{ kind: "ready"; source: ExploreSource } | { kind: "failed"; message: string } | { kind: "aborted" }> {
  let lastUnreadableReason: string | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (signal?.aborted) return { kind: "aborted" };
    const sources = await fetchSources(signal);
    if (signal?.aborted) return { kind: "aborted" };

    const match = findReadableSourceForIngest(sources, { datasetId, versionId });
    if (match.kind === "ready") {
      return { kind: "ready", source: match.source };
    }
    if (match.kind === "unreadable") {
      lastUnreadableReason = match.reason;
    }

    if (attempt < maxAttempts - 1) {
      await wait(intervalMs, signal);
    }
  }

  return {
    kind: "failed",
    message:
      lastUnreadableReason ??
      "The dataset was added to this project, but its readable version did not appear in time. Try again in a moment.",
  };
}
