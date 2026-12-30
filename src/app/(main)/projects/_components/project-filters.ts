import type { ProjectItem, ProjectProgress } from "@/lib/api/services/fetch-project";
import { ProjectStatus } from "@/types/enums";

import { reachedStages } from "./project-progress";

export interface ProjectFilters {
  /** `all`, `waiting`, `shared` or `archived`. */
  show: string;
  /** `all`, `none` or the furthest stage. */
  stage: string;
  tag: string;
  /** `waiting`, `activity` or `name`. */
  sort: string;
}

export const NO_FILTERS: ProjectFilters = { show: "all", stage: "all", tag: "all", sort: "waiting" };

/** The projects the filters leave, in the order asked for. */
export function filterProjects(
  projects: readonly ProjectItem[],
  { show, stage, tag, sort }: ProjectFilters,
  {
    waiting,
    progress,
    userId,
  }: {
    waiting: ReadonlyMap<string, number>;
    progress: ReadonlyMap<string, ProjectProgress> | null | undefined;
    userId: string | undefined;
  },
): ProjectItem[] {
  const waits = (project: ProjectItem) => (waiting.get(project.id) ?? 0) > 0;
  const furthest = (project: ProjectItem) => {
    const found = progress?.get(project.id);
    return found && (reachedStages(found).at(-1)?.kind ?? "none");
  };
  return projects
    .filter((project) => show !== "waiting" || waits(project))
    .filter((project) => show !== "shared" || (userId !== undefined && project.owner_user_id !== userId))
    .filter((project) => show !== "archived" || project.status === ProjectStatus.Archived)
    .filter((project) => stage === "all" || furthest(project) === stage)
    .filter((project) => tag === "all" || project.tags.includes(tag))
    .sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      const first = sort === "waiting" ? Number(waits(b)) - Number(waits(a)) : 0;
      return first || Date.parse(b.updated_at) - Date.parse(a.updated_at);
    });
}
