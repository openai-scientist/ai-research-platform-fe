import { notFound, redirect } from "next/navigation";

import { getProjectAccess } from "@/lib/auth/project-access";
import { AddressScopeProvider } from "@/lib/projects/address-scope";
import { stageUrl } from "@/lib/projects/project-url";
import { getAuthenticatedUser } from "@/server/auth";
import { getWorkspaceProject } from "@/server/projects";
import { findRunByNumber } from "@/server/run-address";

import { WorkspaceStudio } from "../workspaces/_components/workspace-studio";

/** `/{stage}/runs/{number}`: the run of that number, as its Workspace shows it. */
export async function StageRunPage({
  kind,
  params,
}: {
  kind: "data" | "question" | "design" | "execution";
  params: Promise<{ projectId: string; number: string }>;
}) {
  const { projectId, number } = await params;
  const user = await getAuthenticatedUser();
  if (!user) redirect("/auth/login");
  const project = await getWorkspaceProject(projectId);
  if (!getProjectAccess(project.my_role, project.status).canRead) redirect("/projects");
  const run = await findRunByNumber(project.id, kind, number);
  if (!run) notFound();
  // what a Design run holds is its designs, listed on the stage page
  if (kind === "design") redirect(stageUrl(project, "design"));

  return (
    <AddressScopeProvider projectId={project.id} workspaceId={run.workspace.id} runId={run.id}>
      <WorkspaceStudio project={project} userId={user.id} workspaceId={run.workspace.id} />
    </AddressScopeProvider>
  );
}
