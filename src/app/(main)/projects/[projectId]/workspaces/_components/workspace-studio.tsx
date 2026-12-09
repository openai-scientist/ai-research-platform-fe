"use client";

import { Suspense, useCallback, useEffect, useState } from "react";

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
import { readFullScreenPreference, writeFullScreenPreference } from "./data-studio/studio-model";
import { useCanWrite } from "./use-can-write";
import { workspacesUrl } from "./workspace-links";

/**
 * Renders a workspace studio inside the normal project layout by default, with a persisted
 * Full-screen toggle that switches to a `fixed inset-0 z-50` body portal (Esc exits).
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
  const [fullScreen, setFullScreen] = useState(false);
  const [creatingData, setCreatingData] = useState(false);

  useEffect(() => {
    setMounted(true);
    setFullScreen(readFullScreenPreference());
  }, []);

  const updateFullScreen = useCallback((next: boolean) => {
    setFullScreen(next);
    writeFullScreenPreference(next);
  }, []);

  const toggleFullScreen = useCallback(() => {
    setFullScreen((current) => {
      const next = !current;
      writeFullScreenPreference(next);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!fullScreen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const openOverlay = document.querySelector(
        '[role="dialog"], [data-slot="popover-content"], [data-slot="dropdown-menu-content"]',
      );
      if (openOverlay) return;
      updateFullScreen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [fullScreen, updateFullScreen]);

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
      <Suspense fallback={<DataStudioSkeleton />}>
        <DataStudio
          key={workspace.id}
          project={project}
          userId={userId}
          workspace={workspace}
          workspaces={workspaces}
          canWrite={canWrite}
          fullScreen={fullScreen}
          onToggleFullScreen={toggleFullScreen}
          onNewDataWorkspace={() => setCreatingData(true)}
        />
      </Suspense>
    );
  } else {
    body = (
      <div className="flex min-h-0 flex-1 flex-col">
        <StudioHeader
          projectId={project.id}
          workspace={workspace}
          workspaces={workspaces}
          canWrite={canWrite}
          fullScreen={fullScreen}
          onToggleFullScreen={toggleFullScreen}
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

  const shell = (
    <section
      aria-label={workspace ? `${workspace.name} workspace` : "Workspace studio"}
      data-workspace-studio=""
      className={
        fullScreen
          ? "fixed inset-0 z-50 flex min-h-0 flex-col overflow-hidden bg-background"
          : // Bleed over the layout's p-4/md:p-6 so the studio fills the content area under the h-12 top bar.
            "-m-4 flex min-h-[34rem] min-w-0 flex-col overflow-hidden bg-background md:-m-6 lg:h-[calc(100dvh-3rem)]"
      }
    >
      {body}

      {canWrite && (
        <CreateWorkspaceDialog projectId={project.id} kind="data" open={creatingData} onOpenChange={setCreatingData} />
      )}
    </section>
  );

  if (fullScreen && mounted) {
    return createPortal(shell, document.body);
  }

  return shell;
}
