import { notFound, redirect } from "next/navigation";

import { getProjectAccess } from "@/lib/auth/project-access";
import { getAuthenticatedUser, loginAddress } from "@/server/auth";
import { getWorkspaceProject } from "@/server/projects";

import { NeedsYouPage } from "../workspaces/_components/data-studio/needs-you-page";

export default async function Page({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const user = await getAuthenticatedUser(projectId);
  if (!user) redirect(await loginAddress());
  const project = await getWorkspaceProject(projectId);
  if (!project) notFound();
  if (!getProjectAccess(project.my_role, project.status).canRead) redirect("/projects");

  return <NeedsYouPage project={project} />;
}
