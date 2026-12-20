import type { WorkspaceKind } from "@/lib/api/services/fetch-workspaces";

export const workspacesUrl = (projectId: string) => `/projects/${projectId}/workspaces`;
export const workspaceUrl = (projectId: string, workspaceId: string) => `${workspacesUrl(projectId)}/${workspaceId}`;

/** Canonical project-level URL for a research stage hub. */
export function stageUrl(projectId: string, kind?: WorkspaceKind | string | null): string {
  switch (kind) {
    case "question":
      return `/projects/${projectId}/hypothesis`;
    case "design":
      return `/projects/${projectId}/design`;
    case "execution":
      return `/projects/${projectId}/execution`;
    default:
      return `/projects/${projectId}/dataset`;
  }
}

/** Append query parameters to a stage URL regardless of whether it already has a query string. */
export function withStageQuery(baseHref: string, params: Record<string, string | null | undefined>): string {
  const entries = Object.entries(params).filter(([, value]): value is string => Boolean(value));
  if (entries.length === 0) return baseHref;
  const [pathname, existingQuery = ""] = baseHref.split("?");
  const search = new URLSearchParams(existingQuery);
  for (const [key, value] of entries) {
    search.set(key, value);
  }
  const query = search.toString();
  return query ? `${pathname}?${query}` : pathname;
}
