import type { ProjectRef } from "./project-url";

/** Ids are unique and a slug never changes, so what was seen once stays true. */
const slugs = new Map<string, string>();

export function rememberProjectRefs(projects: readonly ProjectRef[]): void {
  for (const project of projects) if (project.slug) slugs.set(project.id, project.slug);
}

/** The project to link to where only its id is at hand; one never seen is linked by id and moved on. */
export function projectRefOf(projectId: string): ProjectRef {
  return { id: projectId, slug: slugs.get(projectId) };
}
