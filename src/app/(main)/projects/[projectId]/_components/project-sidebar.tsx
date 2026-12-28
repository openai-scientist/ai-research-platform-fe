"use client";

import type { ComponentProps } from "react";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { AppSidebar } from "@/app/(main)/dashboard/_components/sidebar/app-sidebar";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarSeparator, useSidebar } from "@/components/ui/sidebar";
import { useProjectAccess } from "@/hooks/use-project-access";
import { useProjectDetailQuery } from "@/hooks/use-projects-query";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { AuthUser } from "@/lib/auth/auth-config";
import type { ProjectSummary } from "@/lib/projects/project-data";
import { getProjectFooterItems, getProjectSidebarItems } from "@/navigation/sidebar/project-sidebar-items";
import type { NavMainLinkItem } from "@/navigation/sidebar/sidebar-items";
import { ApiError } from "@/types/api";

import { NeedsYouNavItem } from "../workspaces/_components/workspace-modules";
import { ProjectSwitcher } from "./project-switcher";
import { TokenAllowance } from "./token-allowance";

function ProjectSidebarFooter({ items }: { readonly items: readonly NavMainLinkItem[] }) {
  const pathname = usePathname();
  const { isMobile, setOpenMobile } = useSidebar();

  if (items.length === 0) return null;

  return (
    <>
      <SidebarSeparator className="mx-0" />
      <SidebarMenu>
        {items.map((item) => {
          const Icon = item.icon;
          const isActive =
            pathname === item.url || (item.activeMatch === "prefix" && pathname.startsWith(`${item.url}/`));

          return (
            <SidebarMenuItem key={item.id}>
              <SidebarMenuButton asChild tooltip={item.title} isActive={isActive}>
                <Link
                  href={item.url}
                  prefetch={false}
                  onClick={() => {
                    if (isMobile) setOpenMobile(false);
                  }}
                >
                  {Icon && <Icon />}
                  <span>{item.title}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          );
        })}
      </SidebarMenu>
    </>
  );
}

export function ProjectSidebar({
  activeProject,
  canCreate,
  collapsible,
  projects,
  user,
  variant,
}: {
  readonly activeProject: Pick<ProjectItem, "id" | "name" | "status" | "my_role">;
  readonly canCreate: boolean;
  readonly collapsible: ComponentProps<typeof AppSidebar>["collapsible"];
  readonly projects: readonly ProjectSummary[];
  readonly user: AuthUser;
  readonly variant: ComponentProps<typeof AppSidebar>["variant"];
}) {
  const access = useProjectAccess(activeProject.id);
  const projectQuery = useProjectDetailQuery(activeProject.id);
  // Read again after an upload or a run, so the name and status here change with the page.
  const current = projectQuery.data?.data ?? activeProject;
  const currentRole = projectQuery.isError ? null : current.my_role;
  // Only the server's word hides Datasets: not a read still under way, nor one that failed on the way.
  const barred =
    access.data?.data.permissions.can_read_raw_datasets === false ||
    (access.error instanceof ApiError && [403, 404].includes(access.error.status));
  const items = getProjectSidebarItems(activeProject.id).map((group) => ({
    ...group,
    items: group.items.filter((item) => item.id !== "project-datasets" || !barred),
  }));
  const footerItems = getProjectFooterItems(activeProject.id, currentRole);

  return (
    <AppSidebar
      header={<ProjectSwitcher activeProject={current} canCreate={canCreate} projects={projects} />}
      items={items}
      groupMenuAfter={{
        1: <NeedsYouNavItem projectId={activeProject.id} />,
      }}
      footer={
        <>
          <TokenAllowance projectId={activeProject.id} />
          <ProjectSidebarFooter items={footerItems} />
        </>
      }
      showQuickCreate={false}
      user={{ ...user, avatar: "" }}
      variant={variant}
      collapsible={collapsible}
    />
  );
}
