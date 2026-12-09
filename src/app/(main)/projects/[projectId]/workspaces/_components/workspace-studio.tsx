"use client";

import { useEffect, useState } from "react";

import Link from "next/link";

import { Hammer } from "lucide-react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { useWorkspacesQuery } from "@/hooks/use-workspaces-query";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { isWorkspaceKind, WORKSPACE_KIND_INFO } from "@/lib/api/services/fetch-workspaces";

import { CreateWorkspaceDialog } from "./create-workspace-dialog";
import { DataStudio, DataStudioSkeleton } from "./data-studio/data-studio";
import { StudioHeader } from "./data-studio/studio-header";
import { useCanWrite } from "./use-can-write";
import { workspacesUrl } from "./workspace-links";

/**
 * Opens a workspace full-screen over the project sidebar via a body portal, matching the
 * Research run workspace (`fixed inset-0 z-50`).
 */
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
  const [mounted, setMounted] = useState(false);
  const [creatingData, setCreatingData] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const workspaces = query.data ?? [];
  const workspace = workspaces.find((item) => item.id === workspaceId);
  const kind = workspace && isWorkspaceKind(workspace.kind) ? workspace.kind : null;
  const info = kind ? WORKSPACE_KIND_INFO[kind] : null;

  let body: React.ReactNode;
  if (query.isPending) {
    body = <DataStudioSkeleton />;
  } else if (!workspace) {
    body = (
      <div className="flex flex-1 items-center justify-center p-6">
        <Empty className="max-w-md border bg-card">
          <EmptyHeader>
            <EmptyTitle>Workspace not found</EmptyTitle>
            <EmptyDescription>It may have been removed, or it belongs to another project.</EmptyDescription>
          </EmptyHeader>
          <Button asChild variant="outline">
            <Link href={workspacesUrl(project.id)}>All workspaces</Link>
          </Button>
        </Empty>
      </div>
    );
  } else if (workspace.kind === "data") {
    body = (
      <DataStudio
        key={workspace.id}
        project={project}
        userId={userId}
        workspace={workspace}
        workspaces={workspaces}
        canWrite={canWrite}
        onNewDataWorkspace={() => setCreatingData(true)}
      />
    );
  } else {
    body = (
      <div className="flex min-h-0 flex-1 flex-col">
        <StudioHeader
          projectId={project.id}
          workspace={workspace}
          workspaces={workspaces}
          canWrite={canWrite}
          showAsideToggle={false}
          onNewDataWorkspace={() => setCreatingData(true)}
        />
        <div className="flex flex-1 items-center justify-center p-6">
          <Empty className="max-w-md border bg-card">
            <EmptyHeader>
              <Hammer className="size-8 text-muted-foreground" />
              <EmptyTitle>Studio coming soon</EmptyTitle>
              <EmptyDescription>
                {info ? `${info.stage}: ${info.description}` : "This stage has no studio yet."} The{" "}
                {info?.label ?? "this"} studio is not available yet.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </div>
      </div>
    );
  }

  const content = (
    <section
      aria-label={workspace ? `${workspace.name} workspace` : "Workspace studio"}
      data-workspace-studio=""
      className="fixed inset-0 z-50 flex min-h-0 flex-col overflow-hidden bg-background"
    >
      {body}

      {canWrite && (
        <CreateWorkspaceDialog projectId={project.id} kind="data" open={creatingData} onOpenChange={setCreatingData} />
      )}
    </section>
  );

  if (!mounted) {
    return <DataStudioSkeleton />;
  }

  return createPortal(content, document.body);
}
