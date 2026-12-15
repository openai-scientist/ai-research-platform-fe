export const workspacesUrl = (projectId: string) => `/projects/${projectId}/workspaces`;
export const workspaceUrl = (projectId: string, workspaceId: string) => `${workspacesUrl(projectId)}/${workspaceId}`;
