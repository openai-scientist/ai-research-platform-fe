import { notFound, redirect } from "next/navigation";

import { getProjectAccess } from "@/lib/auth/project-access";
import { getAuthenticatedUser } from "@/server/auth";
import { getWorkspaceProject } from "@/server/projects";

import { ExploreStudio } from "./_components/explore-studio";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { projectId } = await params;
  const query = await searchParams;
  const user = await getAuthenticatedUser(projectId);
  if (!user) redirect("/auth/login");
  const project = await getWorkspaceProject(projectId);
  if (!project) notFound();
  if (!getProjectAccess(project.my_role, project.status).canRead) redirect("/projects");

  const rawVersion = query.version;
  const initialVersionId = typeof rawVersion === "string" && rawVersion.trim().length > 0 ? rawVersion.trim() : null;

  return <ExploreStudio project={project} userId={user.id} initialVersionId={initialVersionId} />;
}
