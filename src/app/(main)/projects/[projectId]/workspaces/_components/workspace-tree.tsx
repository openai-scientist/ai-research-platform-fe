"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "cn";
import { ChevronRight, Database, Layers, Lightbulb, type LucideIcon, PencilRuler, Play, Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useWorkspacesFileMissing } from "@/hooks/use-data-studio";
import { useWorkspacesQuery } from "@/hooks/use-workspaces-query";
import {
  type ProjectWorkspace,
  WORKSPACE_KIND_INFO,
  WORKSPACE_KINDS,
  type WorkspaceKind,
} from "@/lib/api/services/fetch-workspaces";

import { CreateWorkspaceDialog } from "./create-workspace-dialog";
import { groupDataRuns } from "./data-studio/data-runs";
import { workspacesUrl, workspaceUrl } from "./workspace-links";
import {
  formatStageTooltip,
  groupWorkspacesByKind,
  isWorkspacePathActive,
  readWorkspaceTreeOpenState,
  resolveOpenGroups,
  type WorkspaceTreeOpenOverrides,
  writeWorkspaceTreeOpenState,
} from "./workspace-tree-state";

const WORKSPACE_KIND_ICONS: Record<WorkspaceKind, LucideIcon> = {
  data: Database,
  question: Lightbulb,
  design: PencilRuler,
  execution: Play,
};

function WorkspaceSubItem({
  href,
  isActive,
  name,
  fileMissing,
  onNavigate,
}: {
  readonly href: string;
  readonly isActive: boolean;
  readonly name: string;
  readonly fileMissing: boolean;
  readonly onNavigate: () => void;
}) {
  const labelRef = useRef<HTMLSpanElement>(null);
  const [truncated, setTruncated] = useState(false);

  const checkTruncation = () => {
    const element = labelRef.current;
    setTruncated(Boolean(element && element.scrollWidth > element.clientWidth));
  };

  return (
    <SidebarMenuSubItem>
      <Tooltip>
        <TooltipTrigger asChild>
          <SidebarMenuSubButton asChild isActive={isActive} className="data-[active=true]:font-medium">
            <Link
              href={href}
              prefetch={false}
              onClick={onNavigate}
              onPointerEnter={checkTruncation}
              onFocus={checkTruncation}
            >
              <span ref={labelRef} className="min-w-0 flex-1 truncate">
                {name}
              </span>
              {fileMissing && (
                <Badge variant="destructive" className="h-4 shrink-0 px-1.5 text-[10px]">
                  File missing
                </Badge>
              )}
            </Link>
          </SidebarMenuSubButton>
        </TooltipTrigger>
        <TooltipContent side="right" align="center" hidden={!truncated}>
          {name}
        </TooltipContent>
      </Tooltip>
    </SidebarMenuSubItem>
  );
}

function CollapsedStageMenuItems({
  items,
  isPending,
  projectId,
  pathname,
  fileMissingIds,
}: {
  readonly items: readonly ProjectWorkspace[];
  readonly isPending: boolean;
  readonly projectId: string;
  readonly pathname: string;
  readonly fileMissingIds: ReadonlySet<string>;
}) {
  if (isPending) {
    return <DropdownMenuItem disabled>Loading workspaces...</DropdownMenuItem>;
  }
  if (items.length === 0) {
    return <DropdownMenuItem disabled>No workspaces yet</DropdownMenuItem>;
  }

  return (
    <>
      {items.map((workspace) => {
        const url = workspaceUrl(projectId, workspace.id);
        const active = isWorkspacePathActive(pathname, projectId, workspace.id);
        const fileMissing = fileMissingIds.has(workspace.id);
        return (
          <DropdownMenuItem key={workspace.id} asChild>
            <Link
              href={url}
              prefetch={false}
              aria-current={active ? "page" : undefined}
              className={cn("flex items-center gap-2", active && "bg-accent font-medium")}
            >
              <span className="min-w-0 flex-1 truncate">{workspace.name}</span>
              {fileMissing && (
                <Badge variant="destructive" className="h-4 shrink-0 px-1.5 text-[10px]">
                  File missing
                </Badge>
              )}
            </Link>
          </DropdownMenuItem>
        );
      })}
    </>
  );
}

function ExpandedStageSubItems({
  kind,
  items,
  isPending,
  projectId,
  pathname,
  canWrite,
  fileMissingIds,
  onCreate,
  onNavigate,
}: {
  readonly kind: WorkspaceKind;
  readonly items: readonly ProjectWorkspace[];
  readonly isPending: boolean;
  readonly projectId: string;
  readonly pathname: string;
  readonly canWrite: boolean;
  readonly fileMissingIds: ReadonlySet<string>;
  readonly onCreate: (kind: WorkspaceKind) => void;
  readonly onNavigate: () => void;
}) {
  if (isPending) {
    return (
      <SidebarMenuSubItem>
        <SidebarMenuSkeleton className="h-7 px-2" />
      </SidebarMenuSubItem>
    );
  }

  if (items.length === 0) {
    return (
      <SidebarMenuSubItem>
        <div className="flex items-center justify-between gap-2 px-2 py-1 text-muted-foreground text-xs">
          <span>No workspaces yet</span>
          {canWrite && (
            <button
              type="button"
              onClick={() => onCreate(kind)}
              className="shrink-0 font-medium text-sidebar-foreground/80 underline-offset-2 hover:text-sidebar-foreground hover:underline focus-visible:rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
            >
              New
            </button>
          )}
        </div>
      </SidebarMenuSubItem>
    );
  }

  return (
    <>
      {items.map((workspace) => (
        <WorkspaceSubItem
          key={workspace.id}
          href={workspaceUrl(projectId, workspace.id)}
          isActive={isWorkspacePathActive(pathname, projectId, workspace.id)}
          name={workspace.name}
          fileMissing={fileMissingIds.has(workspace.id)}
          onNavigate={onNavigate}
        />
      ))}
    </>
  );
}

function CollapsedStageItem({
  kind,
  stageIndex,
  items,
  projectId,
  pathname,
  canWrite,
  isPending,
  fileMissingIds,
  onCreate,
}: {
  readonly kind: WorkspaceKind;
  readonly stageIndex: number;
  readonly items: readonly ProjectWorkspace[];
  readonly projectId: string;
  readonly pathname: string;
  readonly canWrite: boolean;
  readonly isPending: boolean;
  readonly fileMissingIds: ReadonlySet<string>;
  readonly onCreate: (kind: WorkspaceKind) => void;
}) {
  const Icon = WORKSPACE_KIND_ICONS[kind];
  const info = WORKSPACE_KIND_INFO[kind];
  const hasActiveWorkspace = items.some((workspace) => isWorkspacePathActive(pathname, projectId, workspace.id));
  const tooltip = formatStageTooltip(kind, stageIndex, isPending ? null : items.length);

  return (
    <SidebarMenuItem>
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <SidebarMenuButton isActive={hasActiveWorkspace} aria-label={info.label}>
                <Icon />
                <span>{info.label}</span>
              </SidebarMenuButton>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="right" align="center">
            {tooltip}
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent side="right" align="start" sideOffset={12} className="w-56">
          <DropdownMenuLabel className="flex items-center justify-between gap-2 font-normal">
            <span className="font-medium text-xs">{`${stageIndex + 1}. ${info.label}`}</span>
            {!isPending && <span className="text-muted-foreground text-xs tabular-nums">{items.length}</span>}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <CollapsedStageMenuItems
              items={items}
              isPending={isPending}
              projectId={projectId}
              pathname={pathname}
              fileMissingIds={fileMissingIds}
            />
          </DropdownMenuGroup>
          {canWrite && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem onSelect={() => onCreate(kind)}>
                  <Plus />
                  {`New ${info.label} workspace`}
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );
}

function ExpandedStageItem({
  kind,
  items,
  isOpen,
  projectId,
  pathname,
  canWrite,
  isPending,
  fileMissingIds,
  onOpenChange,
  onCreate,
  onNavigate,
}: {
  readonly kind: WorkspaceKind;
  readonly items: readonly ProjectWorkspace[];
  readonly isOpen: boolean;
  readonly projectId: string;
  readonly pathname: string;
  readonly canWrite: boolean;
  readonly isPending: boolean;
  readonly fileMissingIds: ReadonlySet<string>;
  readonly onOpenChange: (kind: WorkspaceKind, open: boolean) => void;
  readonly onCreate: (kind: WorkspaceKind) => void;
  readonly onNavigate: () => void;
}) {
  const Icon = WORKSPACE_KIND_ICONS[kind];
  const info = WORKSPACE_KIND_INFO[kind];
  const hasActiveWorkspace = items.some((workspace) => isWorkspacePathActive(pathname, projectId, workspace.id));

  return (
    <Collapsible
      open={isOpen}
      onOpenChange={(nextOpen) => onOpenChange(kind, nextOpen)}
      className="group/stage"
      asChild
    >
      <SidebarMenuItem>
        <CollapsibleTrigger asChild>
          <SidebarMenuButton isActive={hasActiveWorkspace && !isOpen}>
            <Icon />
            <span className="truncate">{info.label}</span>
            {!isPending && (
              <Badge
                variant="outline"
                className="ml-auto h-4.5 min-w-5 border-sidebar-border px-1.5 font-normal text-[11px] text-muted-foreground tabular-nums group-data-[collapsible=icon]:hidden"
              >
                {items.length}
              </Badge>
            )}
            <ChevronRight
              className={cn(
                "text-muted-foreground transition-transform duration-200 group-data-[collapsible=icon]:hidden group-data-[state=open]/stage:rotate-90",
                isPending && "ml-auto",
              )}
            />
          </SidebarMenuButton>
        </CollapsibleTrigger>
        {canWrite && (
          <Tooltip>
            <TooltipTrigger asChild>
              <SidebarMenuAction showOnHover aria-label={`New ${info.label} workspace`} onClick={() => onCreate(kind)}>
                <Plus />
              </SidebarMenuAction>
            </TooltipTrigger>
            <TooltipContent side="right" align="center">
              {`New ${info.label} workspace`}
            </TooltipContent>
          </Tooltip>
        )}
        <CollapsibleContent>
          <SidebarMenuSub>
            <ExpandedStageSubItems
              kind={kind}
              items={items}
              isPending={isPending}
              projectId={projectId}
              pathname={pathname}
              canWrite={canWrite}
              fileMissingIds={fileMissingIds}
              onCreate={onCreate}
              onNavigate={onNavigate}
            />
          </SidebarMenuSub>
        </CollapsibleContent>
      </SidebarMenuItem>
    </Collapsible>
  );
}

/** Research stage workspace groups rendered inside the RESEARCH sidebar menu. */
export function WorkspaceTree({ projectId, canWrite }: { projectId: string; canWrite: boolean }) {
  const currentPath = usePathname();
  const { state, isMobile, setOpenMobile } = useSidebar();
  const isCollapsedDesktop = state === "collapsed" && !isMobile;
  const query = useWorkspacesQuery(projectId);
  const { visible: workspaces, parents } = useMemo(() => groupDataRuns(query.data ?? []), [query.data]);
  const parentId = parents.get(currentPath.split("/").at(-1) ?? "");
  const pathname = parentId ? workspaceUrl(projectId, parentId) : currentPath;
  const fileMissingIds = useWorkspacesFileMissing(projectId, workspaces);
  const [creating, setCreating] = useState<WorkspaceKind | null>(null);
  const [openOverrides, setOpenOverrides] = useState<WorkspaceTreeOpenOverrides>({});

  useEffect(() => {
    setOpenOverrides(readWorkspaceTreeOpenState(projectId));
  }, [projectId]);

  const grouped = useMemo(() => groupWorkspacesByKind(workspaces), [workspaces]);
  const openGroups = useMemo(() => resolveOpenGroups(grouped, openOverrides), [grouped, openOverrides]);

  const handleOpenChange = (kind: WorkspaceKind, nextOpen: boolean) => {
    setOpenOverrides((prev) => {
      const next = { ...prev, [kind]: nextOpen };
      writeWorkspaceTreeOpenState(projectId, next);
      return next;
    });
  };

  const handleNavigate = () => {
    if (isMobile) setOpenMobile(false);
  };

  const allWorkspacesHref = workspacesUrl(projectId);

  return (
    <>
      {WORKSPACE_KINDS.map((kind, stageIndex) =>
        isCollapsedDesktop ? (
          <CollapsedStageItem
            key={kind}
            kind={kind}
            stageIndex={stageIndex}
            items={grouped[kind]}
            projectId={projectId}
            pathname={pathname}
            canWrite={canWrite}
            isPending={query.isPending}
            fileMissingIds={fileMissingIds}
            onCreate={setCreating}
          />
        ) : (
          <ExpandedStageItem
            key={kind}
            kind={kind}
            items={grouped[kind]}
            isOpen={openGroups[kind]}
            projectId={projectId}
            pathname={pathname}
            canWrite={canWrite}
            isPending={query.isPending}
            fileMissingIds={fileMissingIds}
            onOpenChange={handleOpenChange}
            onCreate={setCreating}
            onNavigate={handleNavigate}
          />
        ),
      )}
      <SidebarMenuItem>
        <SidebarMenuButton asChild tooltip="All workspaces" isActive={pathname === allWorkspacesHref}>
          <Link href={allWorkspacesHref} prefetch={false} onClick={handleNavigate}>
            <Layers />
            <span>All workspaces</span>
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>
      {creating && (
        <CreateWorkspaceDialog
          key={creating}
          projectId={projectId}
          kind={creating}
          open
          onOpenChange={(open) => !open && setCreating(null)}
          onCreated={() => handleOpenChange(creating, true)}
        />
      )}
    </>
  );
}
