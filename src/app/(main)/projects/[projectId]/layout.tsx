import type { ReactNode } from "react";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { cn } from "cn";

import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { canCreateProject } from "@/lib/auth/auth-config";
import { RememberProjectRefs } from "@/lib/projects/remember-project-refs";
import { getAuthenticatedUser, loginAddress } from "@/server/auth";
import { getWorkspaceProject, getWorkspaceProjects } from "@/server/projects";
import { getPreference } from "@/server/server-actions";

import { NotificationBell } from "../../_components/notifications/notification-bell";
import { AccountSwitcher } from "../../dashboard/_components/header/account-switcher";
import { LayoutControls } from "../../dashboard/_components/header/layout-controls";
import { ThemeSwitcher } from "../../dashboard/_components/header/theme-switcher";
import { ProjectSidebar } from "./_components/project-sidebar";
import { RememberLastProject } from "./_components/remember-last-project";
import { TokenLimitDialog } from "./_components/token-limit-dialog";

export default async function Layout({
  children,
  params,
}: Readonly<{ children: ReactNode; params: Promise<{ projectId: string }> }>) {
  const cookieStore = await cookies();
  const defaultOpen = cookieStore.get("sidebar_state")?.value !== "false";
  const { projectId } = await params;
  const [user, variant, collapsible] = await Promise.all([
    getAuthenticatedUser(),
    getPreference("sidebar_variant"),
    getPreference("sidebar_collapsible"),
  ]);

  if (!user) {
    redirect(await loginAddress());
  }

  const [project, projects] = await Promise.all([getWorkspaceProject(projectId), getWorkspaceProjects()]);

  return (
    <SidebarProvider
      defaultOpen={defaultOpen}
      style={
        {
          "--sidebar-width": "calc(var(--spacing) * 68)",
        } as React.CSSProperties
      }
    >
      <RememberProjectRefs projects={[project, ...projects].map(({ id, slug }) => ({ id, slug }))} />
      <RememberLastProject projectId={project.id} userId={user.id} />
      <TokenLimitDialog project={project} />
      <ProjectSidebar
        activeProject={project}
        canCreate={canCreateProject(user.platform_role)}
        projects={projects}
        user={user}
        variant={variant}
        collapsible={collapsible}
      />
      <SidebarInset className="min-w-0 overflow-x-clip [--dashboard-header-height:--spacing(12)] md:peer-data-[variant=inset]:border">
        <header
          className={cn(
            "flex h-12 w-full shrink-0 items-center gap-2 overflow-hidden rounded-t-[inherit] border-b transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12",
            "[html[data-navbar-style=sticky]_&]:sticky [html[data-navbar-style=sticky]_&]:top-0 [html[data-navbar-style=sticky]_&]:z-20 [html[data-navbar-style=sticky]_&]:bg-canvas/95 [html[data-navbar-style=sticky]_&]:backdrop-blur-md [html[data-navbar-style=sticky]_&]:supports-backdrop-filter:bg-canvas/80",
          )}
        >
          <div className="flex w-full items-center justify-between gap-2 px-4 lg:px-6 [html[data-content-layout=centered]_&]:mx-auto [html[data-content-layout=centered]_&]:max-w-screen-2xl">
            <div className="flex min-w-0 items-center gap-1 lg:gap-2">
              <SidebarTrigger className="-ml-1" />
              <Separator
                orientation="vertical"
                className="mx-2 data-[orientation=vertical]:h-4 data-[orientation=vertical]:self-center"
              />
              <span className="truncate font-medium text-sm">{project.name}</span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <NotificationBell />
              <LayoutControls />
              <ThemeSwitcher />
              <AccountSwitcher
                users={[{ id: user.email, name: user.name, email: user.email, avatar: "", role: user.platform_role }]}
              />
            </div>
          </div>
        </header>
        <div className="min-h-0 w-full min-w-0 flex-1 overflow-x-clip p-4 md:p-6 [html[data-content-layout=centered]_&]:mx-auto [html[data-content-layout=centered]_&]:max-w-screen-2xl">
          {children}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
