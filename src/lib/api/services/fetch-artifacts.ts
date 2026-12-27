import type { ApiResult } from "@/types/api";
import type { ArtifactKind } from "@/types/enums";

import apiService from "../core";
import { downloadUrl, requestDownload, runPath } from "../request";
import type { FileDownload } from "../types";

export { ArtifactKind } from "@/types/enums";

export interface RunArtifactItem {
  id: string;
  run_id: string;
  kind: ArtifactKind;
  filename: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  created_at: string;
  // Pipeline runs: the stage that made it, its contract schema, and the review round it belongs to.
  stage_run_id?: string | null;
  schema_id?: string | null;
  version?: number | null;
  primary?: boolean;
  review_round?: number | null;
}

export type ArtifactListResponse = ApiResult<RunArtifactItem[]>;

const artifactDownloadPath = (projectId: string, runId: string, artifactId: string) =>
  `${runPath(projectId, runId)}/artifacts/${encodeURIComponent(artifactId)}/download`;
export const fetchArtifacts = {
  /** A known JSON contract artifact, read through the authorized download route. */
  readJson: async (projectId: string, runId: string, artifactId: string, signal?: AbortSignal): Promise<unknown> => {
    const response = await apiService.get<unknown>(artifactDownloadPath(projectId, runId, artifactId), undefined, {
      responseType: "json",
      signal,
    });
    return response.data;
  },
  /** A published text artifact, such as the statistical analysis plan. */
  readText: async (projectId: string, runId: string, artifactId: string, signal?: AbortSignal): Promise<string> => {
    const response = await apiService.get<string>(artifactDownloadPath(projectId, runId, artifactId), undefined, {
      responseType: "text",
      signal,
    });
    return response.data;
  },
  /** A Writing Workspace's text files with their contents, in one answer: the newest of each, every version of the
   * names in `every`. Only a writing read through its Workspace has it (404 otherwise). */
  bundle: async (projectId: string, runId: string, every: string[], signal?: AbortSignal) => {
    const response = await apiService.get<ApiResult<(RunArtifactItem & { content: string })[]>>(
      `${runPath(projectId, runId)}/artifacts/bundle`,
      { every: every.join(",") },
      { signal },
    );
    return response.data;
  },
  getList: async (projectId: string, runId: string, signal?: AbortSignal): Promise<ArtifactListResponse> => {
    const response = await apiService.get<ArtifactListResponse>(`${runPath(projectId, runId)}/artifacts`, undefined, {
      signal,
    });
    return response.data;
  },
  /** A pipeline run's files of one contract schema, such as `revision.response/v1`. */
  getBySchema: async (
    projectId: string,
    runId: string,
    schema: string,
    signal?: AbortSignal,
  ): Promise<ArtifactListResponse> => {
    const response = await apiService.get<ArtifactListResponse>(
      `${runPath(projectId, runId)}/artifacts`,
      { schema },
      { signal },
    );
    return response.data;
  },
  download: (projectId: string, runId: string, artifactId: string, signal?: AbortSignal): Promise<FileDownload> =>
    requestDownload(artifactDownloadPath(projectId, runId, artifactId), signal),
  getDownloadUrl: (projectId: string, runId: string, artifactId: string): string =>
    downloadUrl(artifactDownloadPath(projectId, runId, artifactId)),
};
