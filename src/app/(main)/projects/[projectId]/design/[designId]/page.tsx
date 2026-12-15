import { notFound, redirect } from "next/navigation";

import { getAuthenticatedUser } from "@/server/auth";
import { getWorkspaceProject } from "@/server/projects";

import { WorkspaceSection } from "../../_components/workspace-section";

export default async function Page({ params }: { params: Promise<{ projectId: string; designId: string }> }) {
  const { projectId, designId } = await params;
  const user = await getAuthenticatedUser(projectId);
  if (!user) redirect("/auth/login");
  const project = await getWorkspaceProject(projectId);
  if (!project) notFound();

  return <WorkspaceSection project={project} section="design-detail" designId={designId} userId={user.id} />;
}
