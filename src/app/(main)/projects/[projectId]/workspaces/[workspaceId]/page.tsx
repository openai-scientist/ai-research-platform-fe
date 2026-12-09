import { notFound, redirect } from "next/navigation";

import { getProjectAccess } from "@/lib/auth/project-access";
import { getAuthenticatedUser } from "@/server/auth";
import { getWorkspaceProject } from "@/server/projects";

import { WorkspaceStudio } from "../_components/workspace-studio";

export default async function Page({ params }: { params: Promise<{ projectId: string; workspaceId: string }> }) {
  const { projectId, workspaceId } = await params;
  const user = await getAuthenticatedUser(projectId);
  if (!user) redirect("/auth/login");
  const project = await getWorkspaceProject(projectId);
  if (!project) notFound();
  if (!getProjectAccess(project.my_role, project.status).canRead) redirect("/projects");

  return <WorkspaceStudio project={project} userId={user.id} workspaceId={workspaceId} />;
}
