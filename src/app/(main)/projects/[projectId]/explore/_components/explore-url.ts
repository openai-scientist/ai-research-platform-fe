import type { DatasetItem, DatasetVersionItem } from "@/lib/api/services/fetch-datasets";
import type { ExploreSource } from "@/lib/api/services/fetch-explore";

import { formatSourceUnreadableReason, getSourceSealInfo, isSourceSelectable } from "./explore-model";

export interface ExploreLinkAction {
  href: string | null;
  disabledReason: string | null;
}

/** URL to the project's Explore page, optionally bootstrapping a new session with a dataset version (`?load=`). */
export function exploreUrl(projectId: string, versionId?: string | null): string {
  const base = `/projects/${encodeURIComponent(projectId)}/explore`;
  if (!versionId) return base;
  const params = new URLSearchParams({ load: versionId });
  return `${base}?${params.toString()}`;
}

/** Reads `?load=<version_id>` (or legacy `?version=<version_id>`) from Next.js searchParams. */
export function parseExploreBootstrapVersionId(query: Record<string, string | string[] | undefined>): string | null {
  const candidate = query.load ?? query.version;
  const raw = Array.isArray(candidate) ? candidate[0] : candidate;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Removes one-shot `?load` and legacy `?version` params from the current URL while keeping other params and hash. */
export function stripExploreBootstrapQuery(href: string): string {
  const url = new URL(href, "http://localhost");
  url.searchParams.delete("load");
  url.searchParams.delete("version");
  const search = url.searchParams.toString();
  return `${url.pathname}${search ? `?${search}` : ""}${url.hash}`;
}

const NO_DATASET_ACCESS_REASON = "You do not have access to read datasets in Explore.";
const LOCAL_STORAGE_REASON = "Only platform-stored dataset versions can be explored.";

/**
 * Resolves the "Open in Explore" link or disabled reason for a dataset (library row or detail header).
 * Picks the latest readable platform version from `GET /explore/sources` when available.
 */
export function resolveDatasetExploreAction(input: {
  projectId: string;
  dataset: Pick<DatasetItem, "id" | "latest_version">;
  sources?: readonly ExploreSource[];
  canReadDatasets: boolean;
}): ExploreLinkAction {
  if (!input.canReadDatasets) {
    return { href: null, disabledReason: NO_DATASET_ACCESS_REASON };
  }

  const datasetSources = input.sources?.filter((source) => source.dataset_id === input.dataset.id) ?? [];
  if (datasetSources.length > 0) {
    const latestReadable = datasetSources.find((source) => isSourceSelectable(source));
    if (latestReadable) {
      return { href: exploreUrl(input.projectId, latestReadable.version_id), disabledReason: null };
    }
    const newest = datasetSources[0];
    if (!newest.readable) {
      return { href: null, disabledReason: formatSourceUnreadableReason(newest.reason) };
    }
    const sealInfo = getSourceSealInfo(newest);
    if (sealInfo.kind === "sealed_several") {
      return { href: null, disabledReason: sealInfo.explanation };
    }
  }

  const latest = input.dataset.latest_version;
  if (!latest) {
    return { href: null, disabledReason: "This dataset has no versions yet." };
  }
  if (latest.storage === "local") {
    return { href: null, disabledReason: LOCAL_STORAGE_REASON };
  }

  return { href: exploreUrl(input.projectId, latest.id), disabledReason: null };
}

/**
 * Resolves the "Explore this version" link or disabled reason for a specific dataset version row.
 */
export function resolveVersionExploreAction(input: {
  projectId: string;
  version: Pick<DatasetVersionItem, "id" | "storage"> | null | undefined;
  sources?: readonly ExploreSource[];
  canReadDatasets: boolean;
}): ExploreLinkAction {
  if (!input.canReadDatasets) {
    return { href: null, disabledReason: NO_DATASET_ACCESS_REASON };
  }
  if (!input.version) {
    return { href: null, disabledReason: "No dataset version available." };
  }
  if (input.version.storage === "local") {
    return { href: null, disabledReason: LOCAL_STORAGE_REASON };
  }

  const match = input.sources?.find((source) => source.version_id === input.version?.id);
  if (match) {
    if (!match.readable) {
      return { href: null, disabledReason: formatSourceUnreadableReason(match.reason) };
    }
    const sealInfo = getSourceSealInfo(match);
    if (sealInfo.kind === "sealed_several") {
      return { href: null, disabledReason: sealInfo.explanation };
    }
  }

  return { href: exploreUrl(input.projectId, input.version.id), disabledReason: null };
}
