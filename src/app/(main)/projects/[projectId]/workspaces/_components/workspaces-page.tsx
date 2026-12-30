"use client";

import { useSearchParams } from "next/navigation";

import { Skeleton } from "@/components/ui/skeleton";
import { useWorkspacesQuery } from "@/hooks/use-workspaces-query";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { isWorkspaceKind, type WorkspaceKind } from "@/lib/api/services/fetch-workspaces";

import { StageHub } from "./stage-hub";

export function WorkspacesPage({
  project,
  userId,
  defaultKind,
}: {
  project: ProjectItem;
  userId: string;
  defaultKind?: WorkspaceKind;
}) {
  const module = useSearchParams().get("module");
  const kind = defaultKind ?? (module && isWorkspaceKind(module) ? module : "data");
  const query = useWorkspacesQuery(project.id);
  if (query.isPending) {
    return (
      <div className="flex flex-col gap-5" role="status" aria-label="Loading stage">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-2">
            <Skeleton className="h-8 w-44 rounded-lg" />
            <Skeleton className="h-4 w-80 max-w-full rounded-md" />
          </div>
          <Skeleton className="h-9 w-28 rounded-lg" />
        </div>
        <Skeleton className="h-9 w-72 rounded-lg" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3].map((item) => (
            <Skeleton key={item} className="h-48 w-full rounded-xl" />
          ))}
        </div>
      </div>
    );
  }
  return <StageHub key={kind} project={project} userId={userId} kind={kind} workspaces={query.data ?? []} />;
}
