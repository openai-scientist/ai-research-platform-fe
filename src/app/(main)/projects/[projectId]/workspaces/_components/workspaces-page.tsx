"use client";

import { useState } from "react";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { useWorkspacesQuery } from "@/hooks/use-workspaces-query";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import {
  isWorkspaceKind,
  type ProjectWorkspace,
  WORKSPACE_KIND_INFO,
  type WorkspaceKind,
} from "@/lib/api/services/fetch-workspaces";

import { CreateWorkspaceDialog } from "./create-workspace-dialog";
import { useDataWorkspaces } from "./data-studio/use-data-workspaces";
import { WorkspacesGalleryView } from "./data-studio/workspaces-gallery";
import { QuestionWorkspacesGallery } from "./question-studio/question-workspaces-gallery";
import { useCanManage, useCanWrite } from "./use-can-write";
import { workspaceUrl } from "./workspace-links";
import { WritingGallery } from "./writing-studio/writing-gallery";

function DataGallery({ project }: { project: ProjectItem }) {
  const canWrite = useCanWrite(project);
  const canManage = useCanManage(project);
  const { summaries, isPending } = useDataWorkspaces(project.id);
  const [creating, setCreating] = useState(false);
  return (
    <>
      <WorkspacesGalleryView
        projectId={project.id}
        summaries={summaries}
        loading={isPending}
        canWrite={canWrite}
        canManage={canManage}
        onCreate={() => setCreating(true)}
      />
      {canWrite && (
        <CreateWorkspaceDialog projectId={project.id} kind="data" open={creating} onOpenChange={setCreating} />
      )}
    </>
  );
}

function OtherModule({ project, kind }: { project: ProjectItem; kind: WorkspaceKind }) {
  const canWrite = useCanWrite(project);
  const query = useWorkspacesQuery(project.id);
  const [creating, setCreating] = useState(false);
  const info = WORKSPACE_KIND_INFO[kind];
  const items: ProjectWorkspace[] = (query.data ?? []).filter((item) => item.kind === kind);
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="font-heading text-3xl tracking-tight">{info.label} workspaces</h1>
          <p className="text-muted-foreground text-sm">{info.description}</p>
        </div>
        {canWrite && (
          <Button onClick={() => setCreating(true)}>
            <Plus data-icon="inline-start" />
            New workspace
          </Button>
        )}
      </header>
      {items.length === 0 && !query.isPending ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No {info.label.toLowerCase()} workspaces yet</EmptyTitle>
            <EmptyDescription>Create one to start this stage.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((item) => (
            <Link
              key={item.id}
              href={workspaceUrl(project.id, item.id)}
              className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card p-4 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <Badge variant="secondary" className="w-fit">
                {info.label}
              </Badge>
              <p className="truncate font-medium">{item.name}</p>
            </Link>
          ))}
        </div>
      )}
      {canWrite && (
        <CreateWorkspaceDialog projectId={project.id} kind={kind} open={creating} onOpenChange={setCreating} />
      )}
    </div>
  );
}

function QuestionGallery({ project }: { project: ProjectItem }) {
  const canWrite = useCanWrite(project);
  const query = useWorkspacesQuery(project.id);
  const [creating, setCreating] = useState(false);
  const items: ProjectWorkspace[] = (query.data ?? []).filter((item) => item.kind === "question");
  return (
    <>
      <QuestionWorkspacesGallery
        projectId={project.id}
        workspaces={items}
        loading={query.isPending}
        canWrite={canWrite}
        onCreate={() => setCreating(true)}
      />
      {canWrite && (
        <CreateWorkspaceDialog projectId={project.id} kind="question" open={creating} onOpenChange={setCreating} />
      )}
    </>
  );
}

/** The project's module page: the Data or Question gallery, or the plain list of another module's workspaces. */
export function WorkspacesPage({ project }: { project: ProjectItem }) {
  const module = useSearchParams().get("module");
  if (module === "question") return <QuestionGallery project={project} />;
  if (module === "writing") return <WritingGallery project={project} />;
  if (module && isWorkspaceKind(module) && module !== "data") return <OtherModule project={project} kind={module} />;
  return <DataGallery project={project} />;
}
