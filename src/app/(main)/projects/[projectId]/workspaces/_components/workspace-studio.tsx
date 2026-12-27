"use client";

import Link from "next/link";

import { Hammer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useWorkspacesQuery } from "@/hooks/use-workspaces-query";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { isWorkspaceKind, WORKSPACE_KIND_INFO } from "@/lib/api/services/fetch-workspaces";

import { WorkspaceShell } from "./data-studio/workspace-shell";
import { QuestionStudio } from "./question-studio/question-studio";
import { useCanWrite } from "./use-can-write";
import { workspacesUrl } from "./workspace-links";
import { WritingStudio } from "./writing-studio/writing-studio";

/** A workspace route: Data workspaces open in the full-screen shell; the other modules have no studio yet. */
export function WorkspaceStudio({
  project,
  userId,
  workspaceId,
}: {
  project: ProjectItem;
  userId: string;
  workspaceId: string;
}) {
  const canWrite = useCanWrite(project);
  const query = useWorkspacesQuery(project.id);
  const workspace = query.data?.find((item) => item.id === workspaceId);
  const kind = workspace && isWorkspaceKind(workspace.kind) ? workspace.kind : null;

  // Run records are Data workspaces too; the shell resolves them to their workspace.
  if (query.isPending) {
    return <Skeleton className="m-4 h-64 rounded-xl" />;
  }
  if (!workspace || kind === "data") {
    return <WorkspaceShell project={project} userId={userId} canWrite={canWrite} workspaceId={workspaceId} />;
  }
  if (kind === "writing") {
    return <WritingStudio project={project} workspace={workspace} canWrite={canWrite} />;
  }
  if (kind === "question") {
    return <QuestionStudio project={project} userId={userId} canWrite={canWrite} workspace={workspace} />;
  }
  const info = kind ? WORKSPACE_KIND_INFO[kind] : null;
  return (
    <div className="flex min-h-[24rem] items-center justify-center">
      <Empty className="max-w-md border bg-card">
        <EmptyHeader>
          <Hammer className="size-8 text-muted-foreground" />
          <EmptyTitle>{workspace.name}</EmptyTitle>
          <EmptyDescription>
            {info ? `${info.stage}: ${info.description}` : "This stage has no studio yet."} The {info?.label ?? "this"}{" "}
            studio is not available yet.
          </EmptyDescription>
        </EmptyHeader>
        <Button asChild variant="outline">
          <Link href={`${workspacesUrl(project.id)}?module=${kind ?? "data"}`}>All workspaces</Link>
        </Button>
      </Empty>
    </div>
  );
}
