import { notFound, redirect } from "next/navigation";

import { getProjectAccess } from "@/lib/auth/project-access";
import { getAuthenticatedUser, loginAddress } from "@/server/auth";
import { getWorkspaceProject } from "@/server/projects";

import { ExploreStudio } from "./_components/explore-studio";
import { parseExploreBootstrapPaperId, parseExploreBootstrapVersionId } from "./_components/explore-url";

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
  if (!user) redirect(await loginAddress());
  const project = await getWorkspaceProject(projectId);
  if (!project) notFound();
  if (!getProjectAccess(project.my_role, project.status).canRead) redirect("/projects");

  const initialVersionId = parseExploreBootstrapVersionId(query);

  return (
    <ExploreStudio
      project={project}
      userId={user.id}
      initialVersionId={initialVersionId}
      initialPaperId={parseExploreBootstrapPaperId(query)}
    />
  );
}
