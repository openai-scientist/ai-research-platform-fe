import { redirect } from "next/navigation";

import { getProjectAccess } from "@/lib/auth/project-access";
import { AddressScopeProvider } from "@/lib/projects/address-scope";
import { getAuthenticatedUser, loginAddress } from "@/server/auth";
import { getWorkspaceProject } from "@/server/projects";
import { redirectToRunAddress, type SearchParams } from "@/server/run-address";

import { WorkspaceStudio } from "../_components/workspace-studio";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string; workspaceId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { projectId, workspaceId } = await params;
  const search = await searchParams;
  const user = await getAuthenticatedUser();
  if (!user) redirect(await loginAddress());
  const project = await getWorkspaceProject(projectId);
  if (!getProjectAccess(project.my_role, project.status).canRead) redirect("/projects");
  if (typeof search.runId === "string") await redirectToRunAddress(project, workspaceId, search.runId, search);

  return (
    <AddressScopeProvider projectId={project.id} workspaceId={workspaceId}>
      <WorkspaceStudio project={project} userId={user.id} workspaceId={workspaceId} />
    </AddressScopeProvider>
  );
}
