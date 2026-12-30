import type { DatasetItem, DatasetVersionItem } from "@/lib/api/services/fetch-datasets";
import type { ExploreSource } from "@/lib/api/services/fetch-explore";
import { projectRefOf } from "@/lib/projects/project-ref";
import { type ProjectRef, projectUrl } from "@/lib/projects/project-url";

import { formatSourceUnreadableReason, getSourceUnavailableReason, isSourceSelectable } from "./explore-model";

export interface ExploreLinkAction {
  href: string | null;
  disabledReason: string | null;
}

/** URL to the project's Explore page, optionally bootstrapping a new session with a dataset version (`?load=`). */
export function exploreUrl(project: ProjectRef, versionId?: string | null): string {
  const base = projectUrl(project, "/explore");
  if (!versionId) return base;
  const params = new URLSearchParams({ load: versionId });
  return `${base}?${params.toString()}`;
}

export function explorePaperUrl(project: ProjectRef, fileId: string): string {
  return projectUrl(project, `/explore?${new URLSearchParams({ paper: fileId })}`);
}

export function parseExploreBootstrapPaperId(query: Record<string, string | string[] | undefined>): string | null {
  const raw = Array.isArray(query.paper) ? query.paper[0] : query.paper;
  return raw?.trim() || null;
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
  url.searchParams.delete("paper");
  const search = url.searchParams.toString();
  return `${url.pathname}${search ? `?${search}` : ""}${url.hash}`;
}

const NO_DATASET_ACCESS_REASON = "You do not have access to read datasets in Explore.";
const LOCAL_STORAGE_REASON = "Only platform-stored dataset versions can be explored.";

/**
 * Resolves the "Open in Explore" link or disabled reason for a dataset (library row or detail header).
 * Picks the latest readable platform version from `GET /explore/sources` when available, and never
 * offers a version that the backend marked unreadable (via `readable: false` or a non-empty `reason`).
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
    const latestSelectable = datasetSources.find((source) => isSourceSelectable(source));
    if (latestSelectable) {
      return { href: exploreUrl(projectRefOf(input.projectId), latestSelectable.version_id), disabledReason: null };
    }
    const newest = datasetSources[0];
    return {
      href: null,
      disabledReason: getSourceUnavailableReason(newest) ?? formatSourceUnreadableReason(newest.reason),
    };
  }

  const latest = input.dataset.latest_version;
  if (!latest) {
    return { href: null, disabledReason: "This dataset has no versions yet." };
  }
  if (latest.storage === "local") {
    return { href: null, disabledReason: LOCAL_STORAGE_REASON };
  }

  return { href: exploreUrl(projectRefOf(input.projectId), latest.id), disabledReason: null };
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
  if (match && !isSourceSelectable(match)) {
    return {
      href: null,
      disabledReason: getSourceUnavailableReason(match) ?? formatSourceUnreadableReason(match.reason),
    };
  }

  return { href: exploreUrl(projectRefOf(input.projectId), input.version.id), disabledReason: null };
}
