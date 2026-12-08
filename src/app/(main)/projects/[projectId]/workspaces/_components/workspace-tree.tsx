"use client";

import { useState } from "react";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { ChevronRight, Plus } from "lucide-react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "@/components/ui/sidebar";
import { useWorkspacesQuery } from "@/hooks/use-workspaces-query";
import { WORKSPACE_KIND_INFO, WORKSPACE_KINDS, type WorkspaceKind } from "@/lib/api/services/fetch-workspaces";

import { CreateWorkspaceDialog } from "./create-workspace-dialog";
import { workspacesUrl, workspaceUrl } from "./workspace-links";

/** The sidebar's Workspaces area: one collapsible folder per stage, each listing its workspaces. */
export function WorkspaceTree({ projectId, canWrite }: { projectId: string; canWrite: boolean }) {
  const pathname = usePathname();
  const query = useWorkspacesQuery(projectId);
  const [creating, setCreating] = useState<WorkspaceKind | null>(null);
  const workspaces = query.data ?? [];

  return (
    <SidebarGroup>
      <SidebarGroupLabel asChild>
        <Link href={workspacesUrl(projectId)} prefetch={false}>
          Workspaces
        </Link>
      </SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {WORKSPACE_KINDS.map((kind) => {
            const items = workspaces.filter((workspace) => workspace.kind === kind);
            const label = WORKSPACE_KIND_INFO[kind].label;
            return (
              <Collapsible key={kind} defaultOpen={kind === "data"} className="group/folder" asChild>
                <SidebarMenuItem>
                  <CollapsibleTrigger asChild>
                    <SidebarMenuButton tooltip={label}>
                      <ChevronRight className="transition-transform group-data-[state=open]/folder:rotate-90" />
                      <span>{label}</span>
                    </SidebarMenuButton>
                  </CollapsibleTrigger>
                  {canWrite && (
                    <SidebarGroupAction
                      title={`New ${label} workspace`}
                      aria-label={`New ${label} workspace`}
                      className="top-1.5 right-1"
                      onClick={() => setCreating(kind)}
                    >
                      <Plus />
                    </SidebarGroupAction>
                  )}
                  <CollapsibleContent>
                    <SidebarMenuSub>
                      {items.length === 0 ? (
                        <SidebarMenuSubItem>
                          <span className="px-2 py-1 text-muted-foreground text-xs">Folder empty</span>
                        </SidebarMenuSubItem>
                      ) : (
                        items.map((workspace) => (
                          <SidebarMenuSubItem key={workspace.id}>
                            <SidebarMenuSubButton asChild isActive={pathname === workspaceUrl(projectId, workspace.id)}>
                              <Link href={workspaceUrl(projectId, workspace.id)} prefetch={false}>
                                <span className="truncate">{workspace.name}</span>
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))
                      )}
                    </SidebarMenuSub>
                  </CollapsibleContent>
                </SidebarMenuItem>
              </Collapsible>
            );
          })}
        </SidebarMenu>
      </SidebarGroupContent>
      {creating && (
        <CreateWorkspaceDialog
          key={creating}
          projectId={projectId}
          kind={creating}
          open
          onOpenChange={(open) => !open && setCreating(null)}
        />
      )}
    </SidebarGroup>
  );
}
