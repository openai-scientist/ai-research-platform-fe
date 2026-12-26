import { cache } from "react";

import { redirect } from "next/navigation";

import type { DesignListItem } from "@/lib/api/services/fetch-design";
import type { StageRun } from "@/lib/api/services/stage-runs";
import { designSegments, NO_RUN, type ProjectRef, shortDesignUrl, stageRunUrl } from "@/lib/projects/project-url";
import { ApiError } from "@/types/api";

import { readProjectApi } from "./projects";

export type SearchParams = Record<string, string | string[] | undefined>;

const apiProject = (projectId: string) => `/projects/${encodeURIComponent(projectId)}`;

/** Every run of the project: its id, number and Workspace (the brief form names the Workspace there only). */
const getProjectRuns = cache(
  async (projectId: string) =>
    (
      await readProjectApi<Pick<StageRun, "id" | "number" | "workspace">[]>(
        `${apiProject(projectId)}/history?brief=true`,
      )
    ).data,
);

/** The run a short address names ("003", or "3" as it was once written); numbers are read in the stage's first Workspace only. */
export async function findRunByNumber(projectId: string, kind: string, number: string) {
  if (!/^0*[1-9]\d*$/.test(number)) return undefined;
  const runs = await getProjectRuns(projectId);
  return runs.find((run) => run.workspace.kind === kind && run.workspace.primary && run.number === Number(number));
}

/** The designs of one run (`NO_RUN`: those outside any run), in the order they were made. */
export const getRunDesigns = cache(
  async (projectId: string, workspaceId: string, runId: string) =>
    (
      await readProjectApi<DesignListItem[]>(
        `${apiProject(projectId)}/workspaces/${encodeURIComponent(workspaceId)}/design/designs?run_id=${encodeURIComponent(runId)}`,
      )
    ).data,
);

/** The stage's first Workspace, where the designs outside any run are read. */
export async function findStageWorkspaceId(projectId: string, kind: string) {
  const rows = (await readProjectApi<{ id: string; kind: string }[]>(`${apiProject(projectId)}/workspaces`)).data;
  return rows.find((row) => row.kind === kind)?.id;
}

/** The query of the long address, less what the short one says by itself. */
export function keptQuery(search: SearchParams): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (key === "runId" || value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) query.append(key, item);
  }
  return query.size > 0 ? `?${query}` : "";
}

/**
 * Where a long address moves to, or null to stay on it. A lookup that fails keeps the long address,
 * which the page reads by itself.
 */
async function shortened(find: () => Promise<string | null>) {
  try {
    return await find();
  } catch (error) {
    if (error instanceof ApiError || error instanceof TypeError) return null;
    throw error;
  }
}

/** `/workspaces/{id}?runId=` → `/{stage}/runs/{number}`, where the number names the run. */
export async function redirectToRunAddress(
  project: ProjectRef,
  workspaceId: string,
  runId: string,
  search: SearchParams,
) {
  const to = await shortened(async () => {
    const run = (await getProjectRuns(project.id)).find((r) => r.id === runId && r.workspace.id === workspaceId);
    return run?.workspace.primary ? stageRunUrl(project, run) : null;
  });
  if (to) redirect(`${to}${keptQuery(search)}`);
}

/** `/design/{designId}?runId=` → `/design/runs/{number}/{hypothesis}`. */
export async function redirectToDesignAddress(
  project: ProjectRef,
  designId: string,
  runId: string,
  search: SearchParams,
) {
  const to = await shortened(async () => {
    const runs = await getProjectRuns(project.id);
    const run = runId === NO_RUN ? null : runs.find((r) => r.id === runId && r.workspace.kind === "design");
    if (run === undefined) return null;
    const workspaceId = run ? run.workspace.id : await findStageWorkspaceId(project.id, "design");
    if (!workspaceId || (run && !run.workspace.primary)) return null;
    const designs = await getRunDesigns(project.id, workspaceId, runId);
    if (designs.some((design) => design.hypothesis === undefined)) return null;
    const segment = designSegments(designs).get(designId);
    return segment
      ? shortDesignUrl(project, run && { number: run.number, primary: run.workspace.primary }, segment)
      : null;
  });
  if (to) redirect(`${to}${keptQuery(search)}`);
}
