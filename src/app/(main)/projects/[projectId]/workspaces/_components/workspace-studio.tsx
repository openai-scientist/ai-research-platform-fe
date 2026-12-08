"use client";

import Link from "next/link";

import { Hammer } from "lucide-react";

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
import { isWorkspaceKind, WORKSPACE_KIND_INFO } from "@/lib/api/services/fetch-workspaces";

import { DataStudio } from "./data-studio/data-studio";
import { useCanWrite } from "./use-can-write";
import { workspacesUrl } from "./workspace-links";

/** A workspace opened full width: the Data studio for a data workspace, a placeholder for the other stages. */
export function WorkspaceStudio({ project, workspaceId }: { project: ProjectItem; workspaceId: string }) {
  const canWrite = useCanWrite(project);
  const query = useWorkspacesQuery(project.id);
  const workspace = query.data?.find((item) => item.id === workspaceId);
  const info = workspace && isWorkspaceKind(workspace.kind) ? WORKSPACE_KIND_INFO[workspace.kind] : null;

  if (query.isPending) return <Skeleton className="h-96 w-full" aria-label="Loading workspace" />;
  if (!workspace)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>Workspace not found</EmptyTitle>
          <EmptyDescription>It may have been removed, or it belongs to another project.</EmptyDescription>
        </EmptyHeader>
        <Button asChild variant="outline">
          <Link href={workspacesUrl(project.id)}>All workspaces</Link>
        </Button>
      </Empty>
    );

  return (
    <div className="flex min-w-0 flex-col gap-3">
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
              <Link href={workspacesUrl(project.id)}>{info?.label ?? workspace.kind}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{workspace.name}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      {workspace.kind === "data" ? (
        <DataStudio key={workspace.id} projectId={project.id} workspace={workspace} canWrite={canWrite} />
      ) : (
        <Empty className="border">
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
