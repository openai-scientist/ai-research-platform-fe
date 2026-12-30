"use client";

import { useRouter } from "next/navigation";

import {
  Archive,
  Copy,
  Database,
  ExternalLink,
  FlaskConical,
  Lightbulb,
  MoreVertical,
  Play,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { getProjectAccess } from "@/lib/auth/project-access";
import { projectUrl } from "@/lib/projects/project-url";
import { ProjectRole, ProjectStatus } from "@/types/enums";

/** What can be done with a project without opening it. */
export function ProjectActionsMenu({
  project,
  busy,
  onArchive,
  onRestore,
}: {
  readonly project: ProjectItem;
  readonly busy: boolean;
  readonly onArchive?: (project: ProjectItem) => void;
  readonly onRestore?: (project: ProjectItem) => void;
}) {
  const router = useRouter();
  const access = getProjectAccess(project.my_role, project.status);
  const canArchive = access.canManage && project.status !== ProjectStatus.Archived && Boolean(onArchive);
  const canRestore =
    project.status === ProjectStatus.Archived && project.my_role === ProjectRole.ProjectManager && Boolean(onRestore);

  async function copyLink() {
    const url = `${window.location.origin}${projectUrl(project)}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Project link copied", { description: project.name });
    } catch {
      toast.error("Could not copy project link.");
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          disabled={busy}
          aria-label={`Actions for ${project.name}`}
          onClick={(event) => event.stopPropagation()}
          className="text-muted-foreground hover:text-foreground"
        >
          <MoreVertical className="size-3.5" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48" onClick={(event) => event.stopPropagation()}>
        <DropdownMenuItem onSelect={() => router.push(projectUrl(project))}>
          <ExternalLink aria-hidden="true" />
          Open project
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => router.push(projectUrl(project, "/dataset"))}>
          <Database aria-hidden="true" />
          Data preparation
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => router.push(projectUrl(project, "/hypothesis"))}>
          <Lightbulb aria-hidden="true" />
          Hypothesis
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => router.push(projectUrl(project, "/design"))}>
          <FlaskConical aria-hidden="true" />
          Design
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => router.push(projectUrl(project, "/execution"))}>
          <Play aria-hidden="true" />
          Execution
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void copyLink()}>
          <Copy aria-hidden="true" />
          Copy project link
        </DropdownMenuItem>
        {canArchive && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => onArchive?.(project)}>
              <Archive aria-hidden="true" />
              Archive project
            </DropdownMenuItem>
          </>
        )}
        {canRestore && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onRestore?.(project)}>
              <RotateCcw aria-hidden="true" />
              Restore project
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
