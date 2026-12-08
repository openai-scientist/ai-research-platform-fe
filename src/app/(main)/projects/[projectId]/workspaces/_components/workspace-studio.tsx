"use client";

import Link from "next/link";

import { Compass, Database, Hammer, HelpCircle, Play } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useWorkspacesQuery } from "@/hooks/use-workspaces-query";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { isWorkspaceKind, WORKSPACE_KIND_INFO, type WorkspaceKind } from "@/lib/api/services/fetch-workspaces";

import { DataStudio, DataStudioSkeleton } from "./data-studio/data-studio";
import { useCanWrite } from "./use-can-write";
import { workspacesUrl } from "./workspace-links";

const KIND_ICONS: Record<WorkspaceKind, typeof Database> = {
  data: Database,
  question: HelpCircle,
  design: Compass,
  execution: Play,
};

/** A workspace opened full width: header with breadcrumb and kind badge, then the stage's studio. */
export function WorkspaceStudio({ project, workspaceId }: { project: ProjectItem; workspaceId: string }) {
  const canWrite = useCanWrite(project);
  const query = useWorkspacesQuery(project.id);
  const workspace = query.data?.find((item) => item.id === workspaceId);
  const kind = workspace && isWorkspaceKind(workspace.kind) ? workspace.kind : null;
  const info = kind ? WORKSPACE_KIND_INFO[kind] : null;
  const KindIcon = kind ? KIND_ICONS[kind] : null;

  if (query.isPending) {
    return (
      <div role="status" className="flex min-w-0 flex-col gap-4" aria-label="Loading workspace">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-4 w-48" />
          <div className="flex items-center gap-2">
            <Skeleton className="h-7 w-56" />
            <Skeleton className="h-5 w-16 rounded-full" />
          </div>
        </div>
        <DataStudioSkeleton />
      </div>
    );
  }

  if (!workspace) {
    return (
      <Empty className="border bg-card">
        <EmptyHeader>
          <EmptyTitle>Workspace not found</EmptyTitle>
          <EmptyDescription>It may have been removed, or it belongs to another project.</EmptyDescription>
        </EmptyHeader>
        <Button asChild variant="outline">
          <Link href={workspacesUrl(project.id)}>All workspaces</Link>
        </Button>
      </Empty>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <header className="flex min-w-0 flex-col gap-1.5">
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink asChild>
                <Link href={`/projects/${project.id}`}>{project.name}</Link>
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbLink asChild>
                <Link href={workspacesUrl(project.id)}>Workspaces</Link>
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>{workspace.name}</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h1 className="min-w-0 truncate font-heading font-semibold text-lg tracking-tight sm:text-xl">
            {workspace.name}
          </h1>
          <Badge variant="secondary">
            {KindIcon && <KindIcon data-icon="inline-start" />}
            {info?.label ?? workspace.kind}
          </Badge>
          {info && <span className="hidden text-muted-foreground text-xs sm:inline">· {info.stage} stage</span>}
        </div>
      </header>

      {workspace.kind === "data" ? (
        <DataStudio key={workspace.id} projectId={project.id} workspace={workspace} canWrite={canWrite} />
      ) : (
        <Empty className="border bg-card">
          <EmptyHeader>
            <Hammer className="size-8 text-muted-foreground" />
            <EmptyTitle>Studio coming soon</EmptyTitle>
            <EmptyDescription>
              {info ? `${info.stage}: ${info.description}` : "This stage has no studio yet."} The{" "}
              {info?.label ?? "this"} studio is not available yet.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </div>
  );
}
