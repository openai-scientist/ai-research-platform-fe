import apiService from "@/lib/api/core";
import { projectPath } from "@/lib/api/request";

// Avoid duplicate generation calls in the same browser session, including failed requests.
const requested = new Set<string>();

export async function requestContentName(
  projectId: string,
  kind: "dataset" | "paper",
  sourceId: string,
  datasetId?: string,
  options?: { refresh?: boolean },
) {
  if (!projectId || !sourceId || (kind === "dataset" && !datasetId)) return false;
  const path =
    kind === "dataset"
      ? `${projectPath(projectId)}/datasets/${encodeURIComponent(datasetId ?? "")}/versions/${encodeURIComponent(sourceId)}/name-suggestion`
      : `${projectPath(projectId)}/papers/${encodeURIComponent(sourceId)}/name-suggestion`;
  if (!options?.refresh && requested.has(path)) return false;
  if (!options?.refresh) requested.add(path);
  try {
    const response = await apiService.post<{ data?: { status?: string } }>(
      options?.refresh ? `${path}?refresh=true` : path,
    );
    if (options?.refresh && response.data?.data?.status === "unavailable") return false;
    return true;
  } catch {
    return false;
  }
}
