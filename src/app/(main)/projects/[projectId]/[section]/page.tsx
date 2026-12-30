import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { Lock } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { getProjectAccess } from "@/lib/auth/project-access";
import { projectUrl } from "@/lib/projects/project-url";
import { getAuthenticatedUser, loginAddress } from "@/server/auth";
import { getWorkspaceProject } from "@/server/projects";

import { WorkspaceSection } from "../_components/workspace-section";
import { SectionHeader, WORKSPACE_SECTIONS } from "../_components/workspace-sections";

export default async function Page({ params }: { params: Promise<{ projectId: string; section: string }> }) {
  const { projectId, section } = await params;
  const user = await getAuthenticatedUser(projectId);

  if (!user) {
    redirect(await loginAddress());
  }

  const project = await getWorkspaceProject(projectId);
  const config = Object.hasOwn(WORKSPACE_SECTIONS, section) ? WORKSPACE_SECTIONS[section] : undefined;

  if (!project || !config) {
    notFound();
  }

  const access = getProjectAccess(project.my_role, project.status);

  if (config.managerOnly && !access.canAccessSettings) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Lock aria-hidden />
          </EmptyMedia>
          <EmptyTitle>Settings are for Project Managers</EmptyTitle>
          <EmptyDescription>
            Ask a Project Manager of this project to change something here. You can see who they are under Members.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <div className="flex flex-wrap justify-center gap-2">
            <Button asChild size="sm">
              <Link href={projectUrl(project)}>Back to the overview</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href={projectUrl(project, "/members")}>See members</Link>
            </Button>
          </div>
        </EmptyContent>
      </Empty>
    );
  }

  if (section === "activity" && !access.canViewActivity) {
    redirect(projectUrl(project));
  }

  // A Project Manager reads the full log inside Settings.
  if (section === "activity" && access.canAccessSettings) {
    redirect(projectUrl(project, "/settings?tab=activity"));
  }

  if (section === "members" && access.canAccessSettings) {
    redirect(projectUrl(project, "/settings?tab=access"));
  }

  const readOnly = !access.canWrite;
  const header = <SectionHeader section={section} readOnly={readOnly} />;

  return (
    <div className="flex flex-col gap-6">
      {!["members", "connections", "files", "settings", "design"].includes(section) && header}
      <WorkspaceSection
        project={project}
        section={section}
        userId={user.id}
        membersHeader={section === "members" ? header : undefined}
        connectionsHeader={section === "connections" ? header : undefined}
        filesHeader={section === "files" ? header : undefined}
      />
    </div>
  );
}
