"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { Flag } from "lucide-react";

import { SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { projectRefOf } from "@/lib/projects/project-ref";
import { projectUrl } from "@/lib/projects/project-url";

import { useProjectInbox } from "./data-studio/use-project-inbox";

/** Project-wide inbox: decisions and approvals waiting on the person, with their count. */
export function NeedsYouNavItem({ projectId }: { projectId: string }) {
  const pathname = usePathname();
  const { open } = useProjectInbox(projectId);
  const { isMobile, setOpenMobile } = useSidebar();
  const href = projectUrl(projectRefOf(projectId), "/needs-you");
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
