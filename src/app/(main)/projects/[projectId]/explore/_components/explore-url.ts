/** URL to the project's Explore page, optionally pre-selecting a dataset version for a new thread. */
export function exploreUrl(projectId: string, versionId?: string | null): string {
  const base = `/projects/${encodeURIComponent(projectId)}/explore`;
  if (!versionId) return base;
  const params = new URLSearchParams({ version: versionId });
  return `${base}?${params.toString()}`;
}
