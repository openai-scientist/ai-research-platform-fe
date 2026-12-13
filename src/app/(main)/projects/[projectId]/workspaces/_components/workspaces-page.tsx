"use client";

import { useState } from "react";

import Link from "next/link";

import { ChevronDown, Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useWorkspacesFileMissing } from "@/hooks/use-data-studio";
import { useWorkspacesQuery } from "@/hooks/use-workspaces-query";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import {
  isWorkspaceKind,
  type ProjectWorkspace,
  WORKSPACE_KIND_INFO,
  WORKSPACE_KINDS,
  type WorkspaceKind,
} from "@/lib/api/services/fetch-workspaces";

import { CreateWorkspaceDialog } from "./create-workspace-dialog";
import { groupDataRuns } from "./data-studio/data-runs";
import { useCanWrite } from "./use-can-write";
import { workspaceUrl } from "./workspace-links";

function WorkspaceCard({
  projectId,
  workspace,
  fileMissing,
}: {
  projectId: string;
  workspace: ProjectWorkspace;
  fileMissing: boolean;
}) {
  const info = isWorkspaceKind(workspace.kind) ? WORKSPACE_KIND_INFO[workspace.kind] : null;
  return (
    <Link
      href={workspaceUrl(projectId, workspace.id)}
      className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card p-4 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Badge variant="secondary">{info?.label ?? workspace.kind}</Badge>
          {fileMissing && <Badge variant="destructive">File missing</Badge>}
        </div>
        <span className="text-muted-foreground text-xs">{info?.stage}</span>
      </div>
      <p className="truncate font-medium">{workspace.name}</p>
    </Link>
  );
}

/** The project's workspaces, grouped by stage, with a filter and a menu to create one. */
export function WorkspacesPage({ project }: { project: ProjectItem }) {
  const canWrite = useCanWrite(project);
  const query = useWorkspacesQuery(project.id);
  const [filter, setFilter] = useState("");
  const [creating, setCreating] = useState<{ kind: WorkspaceKind | null } | null>(null);

  const needle = filter.trim().toLowerCase();
  const { visible: all } = groupDataRuns(query.data ?? []);
  const fileMissingIds = useWorkspacesFileMissing(project.id, all);
  const shown = all.filter((item) => item.name.toLowerCase().includes(needle));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="font-heading text-3xl tracking-tight">Workspaces</h1>
          <p className="max-w-3xl text-muted-foreground text-sm">
            Each stage of the study has its own workspaces: data, question, design and execution.
          </p>
        </div>
        {canWrite && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button>
                Create new
                <ChevronDown data-icon="inline-end" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-56">
              {WORKSPACE_KINDS.map((kind) => (
                <DropdownMenuItem key={kind} onSelect={() => setCreating({ kind })}>
                  {WORKSPACE_KIND_INFO[kind].label} workspace
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      <Input
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
        placeholder="Filter..."
        aria-label="Filter workspaces"
        className="max-w-sm"
      />
      {query.isPending ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : all.length === 0 ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <button
            type="button"
            disabled={!canWrite}
            onClick={() => setCreating({ kind: null })}
            className="flex h-32 flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-muted-foreground transition-colors enabled:hover:bg-accent enabled:hover:text-foreground disabled:cursor-default"
          >
            <Plus />
            <span className="text-sm">{canWrite ? "Create a new workspace" : "No workspaces yet"}</span>
          </button>
        </div>
      ) : shown.length === 0 ? (
        <p className="text-muted-foreground text-sm">No workspace matches “{filter.trim()}”.</p>
      ) : (
        WORKSPACE_KINDS.map((kind) => {
          const items = shown.filter((item) => item.kind === kind);
          if (items.length === 0) return null;
          return (
            <section
              key={kind}
              className="flex flex-col gap-3"
              aria-label={`${WORKSPACE_KIND_INFO[kind].label} workspaces`}
            >
              <h2 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
                {WORKSPACE_KIND_INFO[kind].label}
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {items.map((item) => (
                  <WorkspaceCard
                    key={item.id}
                    projectId={project.id}
                    workspace={item}
                    fileMissing={fileMissingIds.has(item.id)}
                  />
                ))}
              </div>
            </section>
          );
        })
      )}
      {creating && (
        <CreateWorkspaceDialog
          key={creating.kind ?? "any"}
          projectId={project.id}
          kind={creating.kind}
          open
          onOpenChange={(open) => !open && setCreating(null)}
        />
      )}
    </div>
  );
}
