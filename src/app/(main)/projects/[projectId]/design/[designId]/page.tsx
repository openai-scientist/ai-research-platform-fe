import { redirect } from "next/navigation";

import { AddressScopeProvider } from "@/lib/projects/address-scope";
import { getAuthenticatedUser, loginAddress } from "@/server/auth";
import { getWorkspaceProject } from "@/server/projects";
import { redirectToDesignAddress, type SearchParams } from "@/server/run-address";

import { WorkspaceSection } from "../../_components/workspace-section";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string; designId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { projectId, designId } = await params;
  const search = await searchParams;
  const user = await getAuthenticatedUser();
  if (!user) redirect(await loginAddress());
  const project = await getWorkspaceProject(projectId);
  // without a run the page finds it, then comes back here with it
  if (typeof search.runId === "string") await redirectToDesignAddress(project, designId, search.runId, search);

  return (
    <AddressScopeProvider projectId={project.id} workspaceId={null}>
      <WorkspaceSection project={project} section="design-detail" designId={designId} userId={user.id} />
    </AddressScopeProvider>
  );
}
