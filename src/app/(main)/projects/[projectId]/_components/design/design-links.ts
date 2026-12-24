/** What the address says for a design made outside any run. */
export const NO_RUN = "none";

/** A design is read inside the run it was made in, so its address names that run. */
export function designUrl(projectId: string, designId: string, runId: string | null | undefined): string {
  return `/projects/${projectId}/design/${encodeURIComponent(designId)}?runId=${encodeURIComponent(runId ?? NO_RUN)}`;
}
