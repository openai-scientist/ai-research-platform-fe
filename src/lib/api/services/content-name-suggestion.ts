import apiService from "@/lib/api/core";
import { projectPath } from "@/lib/api/request";

// Avoid duplicate generation calls in the same browser session, including failed requests.
const requested = new Set<string>();

export async function requestContentName(
  projectId: string,
  kind: "dataset" | "paper",
  sourceId: string,
  datasetId?: string,
) {
  if (!projectId || !sourceId || (kind === "dataset" && !datasetId)) return false;
  const path =
    kind === "dataset"
      ? `${projectPath(projectId)}/datasets/${encodeURIComponent(datasetId ?? "")}/versions/${encodeURIComponent(sourceId)}/name-suggestion`
      : `${projectPath(projectId)}/papers/${encodeURIComponent(sourceId)}/name-suggestion`;
  if (requested.has(path)) return false;
  requested.add(path);
  try {
    await apiService.post(path);
    return true;
  } catch {
    return false;
  }
}
