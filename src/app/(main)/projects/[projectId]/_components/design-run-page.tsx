import { notFound, redirect } from "next/navigation";

import { AddressScopeProvider } from "@/lib/projects/address-scope";
import { designSegments, NO_RUN, runDigits, shortDesignUrl } from "@/lib/projects/project-url";
import { getAuthenticatedUser, loginAddress } from "@/server/auth";
import { getWorkspaceProject } from "@/server/projects";
import {
  findRunByNumber,
  findStageWorkspaceId,
  getRunDesigns,
  keptQuery,
  type SearchParams,
} from "@/server/run-address";

import { WorkspaceSection } from "./workspace-section";

/** One design by its short address: in run `number`, or outside any run when there is none. */
export async function DesignRunPage({
  projectId,
  number,
  segment,
  searchParams,
}: {
  projectId: string;
  number: string | null;
  segment: string;
  searchParams: Promise<SearchParams>;
}) {
  const user = await getAuthenticatedUser();
  if (!user) redirect(await loginAddress());
  const project = await getWorkspaceProject(projectId);
  const run = number === null ? null : await findRunByNumber(project.id, "design", number);
  if (run === undefined) notFound();
  const workspaceId = run ? run.workspace.id : await findStageWorkspaceId(project.id, "design");
  if (!workspaceId) notFound();
  const runId = run?.id ?? NO_RUN;
  const segments = designSegments(await getRunDesigns(project.id, workspaceId, runId));
  const designId = [...segments].find(([, name]) => name === segment)?.[0];
  if (!designId) notFound();
  // an older address without the zeros
  if (run && number !== runDigits(run.number)) {
    const to = shortDesignUrl(project, { number: run.number, primary: run.workspace.primary }, segment);
    if (to) redirect(`${to}${keptQuery(await searchParams)}`);
  }

  return (
    <AddressScopeProvider projectId={project.id} workspaceId={null} runId={runId}>
      <WorkspaceSection project={project} section="design-detail" designId={designId} userId={user.id} />
    </AddressScopeProvider>
  );
}
