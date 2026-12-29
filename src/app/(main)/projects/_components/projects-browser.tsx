import type { ReactNode } from "react";

import { FolderOpen } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import type { ProjectItem, ProjectProgress } from "@/lib/api/services/fetch-project";

import { ProjectActionsMenu } from "./project-actions-menu";
import { ProjectCard, ProjectRow, ProjectRowsHeading } from "./project-entry";
import type { ProjectsViewMode } from "./projects-toolbar";

function emptyText(filtersActive: boolean, canCreateProject: boolean) {
  if (filtersActive) return "No project matches the current search and filters. Clear them to see all projects.";
  if (canCreateProject) return "Create a research project to get started, or accept an invitation to join one.";
  return "You haven't joined any projects yet. Check your invitations or ask a project manager to invite you.";
}

/** The projects as folders or as a list. */
export function ProjectsBrowser({
  activeView,
  projects,
  progress,
  waiting,
  canCreateProject,
  filtersActive,
  onReset,
  onArchiveProject,
  onRestoreProject,
  busyProjectId,
  footer,
}: {
  readonly activeView: ProjectsViewMode;
  readonly projects: readonly ProjectItem[];
  /** How far each project is, by its id; undefined while it loads, null when it could not be read. */
  readonly progress: ReadonlyMap<string, ProjectProgress> | null | undefined;
  /** How many things wait for the person, by project. */
  readonly waiting: ReadonlyMap<string, number>;
  readonly canCreateProject: boolean;
  readonly filtersActive: boolean;
  readonly onReset: () => void;
  readonly onArchiveProject: (project: ProjectItem) => void;
  readonly onRestoreProject: (project: ProjectItem) => void;
  readonly busyProjectId: string | null;
  readonly footer?: ReactNode;
}) {
  const entry = (project: ProjectItem) => ({
    project,
    progress: progress ? (progress.get(project.id) ?? null) : progress,
    waiting: waiting.get(project.id) ?? 0,
    actions: (
      <ProjectActionsMenu
        project={project}
        busy={busyProjectId === project.id}
        onArchive={onArchiveProject}
        onRestore={onRestoreProject}
      />
    ),
  });

  if (projects.length === 0) {
    return (
      <Empty className="min-h-64 rounded-xl border-none" role="status">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FolderOpen aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>{filtersActive ? "No matching projects" : "No projects yet"}</EmptyTitle>
          <EmptyDescription>{emptyText(filtersActive, canCreateProject)}</EmptyDescription>
        </EmptyHeader>
        {filtersActive && (
          <Button type="button" variant="outline" size="sm" onClick={onReset}>
            Clear filters
          </Button>
        )}
      </Empty>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-6">
      {activeView === "list" ? (
        <div>
          <ProjectRowsHeading />
          <ul>
            {projects.map((project) => (
              <ProjectRow key={project.id} {...entry(project)} />
            ))}
          </ul>
        </div>
      ) : (
        <ul className="grid grid-cols-2 gap-x-5 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(13.5rem,1fr))] sm:gap-x-8">
          {projects.map((project) => (
            <ProjectCard key={project.id} {...entry(project)} />
          ))}
        </ul>
      )}
      {footer}
    </div>
  );
}
