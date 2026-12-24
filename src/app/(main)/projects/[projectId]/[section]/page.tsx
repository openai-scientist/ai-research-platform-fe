import { notFound, redirect } from "next/navigation";

import { getProjectAccess } from "@/lib/auth/project-access";
import { projectUrl } from "@/lib/projects/project-url";
import { getAuthenticatedUser } from "@/server/auth";
import { getWorkspaceProject } from "@/server/projects";

import { WorkspaceSection } from "../_components/workspace-section";
import { SectionHeader, WORKSPACE_SECTIONS } from "../_components/workspace-sections";

export default async function Page({ params }: { params: Promise<{ projectId: string; section: string }> }) {
  const { projectId, section } = await params;
  const user = await getAuthenticatedUser(projectId);

  if (!user) {
    redirect("/auth/login");
  }

  const project = await getWorkspaceProject(projectId);
  const config = Object.hasOwn(WORKSPACE_SECTIONS, section) ? WORKSPACE_SECTIONS[section] : undefined;

  if (!project || !config) {
    notFound();
  }

  const access = getProjectAccess(project.my_role, project.status);

  if (config.managerOnly && !access.canAccessSettings) {
    redirect(projectUrl(project));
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
