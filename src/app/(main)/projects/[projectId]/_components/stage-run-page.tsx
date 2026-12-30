import { notFound, redirect } from "next/navigation";

import { getProjectAccess } from "@/lib/auth/project-access";
import { AddressScopeProvider } from "@/lib/projects/address-scope";
import { designUrl, runDigits, stageRunUrl, stageUrl, withStageQuery } from "@/lib/projects/project-url";
import { getAuthenticatedUser, loginAddress } from "@/server/auth";
import { getWorkspaceProject } from "@/server/projects";
import { findRunByNumber, getRunDesigns, keptQuery, type SearchParams } from "@/server/run-address";

import { WorkspaceStudio } from "../workspaces/_components/workspace-studio";

export interface StageRunPageProps {
  params: Promise<{ projectId: string; number: string }>;
  searchParams: Promise<SearchParams>;
}

/** `/{stage}/runs/{number}`: the run of that number, as its Workspace shows it. */
export async function StageRunPage({
  kind,
  params,
  searchParams,
}: StageRunPageProps & { kind: "data" | "question" | "design" | "execution" }) {
  const { projectId, number } = await params;
  const user = await getAuthenticatedUser();
  if (!user) redirect(await loginAddress());
  const project = await getWorkspaceProject(projectId);
  if (!getProjectAccess(project.my_role, project.status).canRead) redirect("/projects");
  const run = await findRunByNumber(project.id, kind, number);
  if (!run) notFound();
  // a Design run is read in its designs: the locked one, else the first made
  if (kind === "design") {
    const designs = await getRunDesigns(project.id, run.workspace.id, run.id);
    const opened = designs.find((design) => design.locked_hash) ?? designs[0];
    redirect(
      opened
        ? designUrl(project, opened.id, run.id)
        : withStageQuery(stageUrl(project, "design"), {
            tab: "runs",
            find: `Run #${runDigits(run.number)}`,
          }),
    );
  }

  // an older address without the zeros
  if (number !== runDigits(run.number)) redirect(`${stageRunUrl(project, run)}${keptQuery(await searchParams)}`);

  return (
    <AddressScopeProvider projectId={project.id} workspaceId={run.workspace.id} runId={run.id}>
      <WorkspaceStudio project={project} userId={user.id} workspaceId={run.workspace.id} />
    </AddressScopeProvider>
  );
}
