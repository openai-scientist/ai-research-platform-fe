import { redirect } from "next/navigation";

import type { Metadata } from "next";

import { APP_CONFIG } from "@/config/app-config";
import { canCreateProject } from "@/lib/auth/auth-config";
import { getAuthenticatedUser, loginAddress } from "@/server/auth";

import { TopBarShell } from "../../_components/top-bar-shell";
import { GoogleConnectionFeedback } from "../_components/google-connection-feedback";
import { WorkspaceProjects } from "../_components/workspace-projects";

export const metadata: Metadata = {
  title: `Projects · ${APP_CONFIG.name}`,
  description: "Choose a research workspace to continue.",
};

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const params = await searchParams;
  const user = await getAuthenticatedUser();

  if (!user) {
    redirect(await loginAddress());
  }

  return (
    <TopBarShell homeUrl="/projects" user={user}>
      <GoogleConnectionFeedback />
      <WorkspaceProjects
        canCreate={canCreateProject(user.platform_role)}
        initialInvitationsOpen={params.tab === "invitations"}
      />
    </TopBarShell>
  );
}
