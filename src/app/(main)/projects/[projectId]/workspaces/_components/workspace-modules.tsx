"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

import { Database, FileText, Flag, Lightbulb, type LucideIcon, PencilRuler, Play } from "lucide-react";

import { SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { useWorkspacesQuery } from "@/hooks/use-workspaces-query";
import {
  isWorkspaceKind,
  WORKSPACE_KIND_INFO,
  WORKSPACE_KINDS,
  type WorkspaceKind,
} from "@/lib/api/services/fetch-workspaces";

import { useProjectInbox } from "./data-studio/use-project-inbox";
import { workspacesUrl } from "./workspace-links";

const ICONS: Record<WorkspaceKind, LucideIcon> = {
  data: Database,
  question: Lightbulb,
  design: PencilRuler,
  execution: Play,
  writing: FileText,
};

/** The research modules as plain links. A module's workspaces live on its own page, not in the sidebar. */
export function WorkspaceModules({ projectId }: { projectId: string }) {
  const pathname = usePathname();
  const module = useSearchParams().get("module");
  const { isMobile, setOpenMobile } = useSidebar();
  const base = workspacesUrl(projectId);
  const inWorkspaces = pathname === base || pathname.startsWith(`${base}/`);
  // inside one workspace the URL has no module: its own kind is the module the reader is in
  const workspaces = useWorkspacesQuery(projectId);
  const openId = pathname.startsWith(`${base}/`) ? pathname.slice(base.length + 1).split("/")[0] : null;
  const openKind = workspaces.data?.find((w) => w.id === openId)?.kind;
  const current = module ?? (openKind && isWorkspaceKind(openKind) ? openKind : "data");
  return (
    <>
      {WORKSPACE_KINDS.map((kind) => {
        const Icon = ICONS[kind];
        const label = WORKSPACE_KIND_INFO[kind].label;
        const active = inWorkspaces && current === kind;
        return (
          <SidebarMenuItem key={kind}>
            <SidebarMenuButton asChild tooltip={label} isActive={active}>
              <Link
                href={kind === "data" ? base : `${base}?module=${kind}`}
                prefetch={false}
                aria-current={active ? "page" : undefined}
                onClick={() => isMobile && setOpenMobile(false)}
              >
                <Icon />
                <span>{label}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        );
      })}
    </>
  );
}

/** Project-wide inbox: decisions and approvals waiting on the person, with their count. */
export function NeedsYouNavItem({ projectId }: { projectId: string }) {
  const pathname = usePathname();
  const { open } = useProjectInbox(projectId);
  const { isMobile, setOpenMobile } = useSidebar();
  const href = `/projects/${projectId}/needs-you`;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild tooltip="Needs you" isActive={pathname === href}>
        <Link href={href} prefetch={false} onClick={() => isMobile && setOpenMobile(false)}>
          <Flag />
          <span>Needs you</span>
        </Link>
      </SidebarMenuButton>
      {open.length > 0 && (
        <SidebarMenuBadge aria-label={`${open.length} waiting`} className="tabular-nums">
          {open.length}
        </SidebarMenuBadge>
      )}
    </SidebarMenuItem>
  );
}
