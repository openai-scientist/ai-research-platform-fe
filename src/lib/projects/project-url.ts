/**
 * Every address of a project's pages is built here. A page address names the project by its slug;
 * API paths keep the project's id (`projectPath` in `lib/api/request.ts`).
 */

import type { WorkspaceKind } from "@/lib/api/services/fetch-workspaces";

/** What a link needs of a project. Without a slug the id stands in, and the server moves the address on. */
export interface ProjectRef {
  id: string;
  slug?: string | null;
}

/** `path` starts with "/", "?" or "#", or is empty for the project's overview. */
export function projectUrl(project: ProjectRef, path = ""): string {
  return `/projects/${encodeURIComponent(project.slug ?? project.id)}${path}`;
}

/** The stages that have pages of their own, as their address names them. */
export const STAGE_SEGMENTS = {
  data: "dataset",
  question: "hypothesis",
  design: "design",
  execution: "execution",
} as const satisfies Record<WorkspaceKind, string>;

const isStageKind = (kind: string): kind is WorkspaceKind => Object.hasOwn(STAGE_SEGMENTS, kind);

/** The stage hub. */
export function stageUrl(project: ProjectRef, kind?: WorkspaceKind | string | null): string {
  return projectUrl(project, `/${STAGE_SEGMENTS[kind && isStageKind(kind) ? kind : "data"]}`);
}

export const workspacesUrl = (project: ProjectRef) => projectUrl(project, "/workspaces");
export const workspaceUrl = (project: ProjectRef, workspaceId: string) =>
  `${workspacesUrl(project)}/${encodeURIComponent(workspaceId)}`;

export interface RunAddress {
  id: string;
  workspaceId: string;
  kind?: string | null;
  number?: number | null;
  /** The run is in its stage's first Workspace: only there does a number name one run. */
  primary?: boolean;
}

/**
 * `/{stage}/runs/{number}`, or the run's Workspace with `?runId=` when the number cannot name it.
 * The server moves the second form to the first where it can.
 */
export function runUrl(project: ProjectRef, run: RunAddress): string {
  if (run.primary && run.number && run.kind && isStageKind(run.kind)) {
    return projectUrl(project, `/${STAGE_SEGMENTS[run.kind]}/runs/${run.number}`);
  }
  return `${workspaceUrl(project, run.workspaceId)}?runId=${encodeURIComponent(run.id)}`;
}

/** `runUrl` of a run as the project's history lists it. */
export function stageRunUrl(
  project: ProjectRef,
  run: { id: string; number: number; workspace: { id: string; kind: string | null; primary?: boolean } },
): string {
  return runUrl(project, {
    id: run.id,
    workspaceId: run.workspace.id,
    number: run.number,
    kind: run.workspace.kind,
    primary: run.workspace.primary,
  });
}

/** What an address says for a design made outside any run. */
export const NO_RUN = "none";

/** A design is read inside the run it was made in. This form names both by id; the server shortens it. */
export function designUrl(project: ProjectRef, designId: string, runId: string | null | undefined): string {
  return projectUrl(project, `/design/${encodeURIComponent(designId)}?runId=${encodeURIComponent(runId ?? NO_RUN)}`);
}

/**
 * The name of each design of one run (or of those outside any run) in its address, given in the order
 * they were made: the hypothesis ("h1"), then "h1-2" for a second design of it. A design typed in
 * without a hypothesis is "d1", "d2"...
 */
export function designSegments(designs: readonly { id: string; hypothesis?: string | null }[]): Map<string, string> {
  const segments = new Map<string, string>();
  const used = new Set<string>();
  let unnamed = 0;
  for (const design of designs) {
    const name = design.hypothesis?.toLowerCase().replace(/[^a-z0-9]+/g, "") ?? "";
    let segment = name || `d${++unnamed}`;
    for (let copy = 2; used.has(segment); copy++) segment = `${name || `d${unnamed}`}-${copy}`;
    used.add(segment);
    segments.set(design.id, segment);
  }
  return segments;
}

/** `/design/runs/{number}/{segment}`, `/design/outside/{segment}`; null when the run cannot be named. */
export function shortDesignUrl(
  project: ProjectRef,
  run: { number: number; primary?: boolean } | null,
  segment: string,
): string | null {
  if (run && !run.primary) return null;
  const scope = run ? `runs/${run.number}` : "outside";
  return projectUrl(project, `/design/${scope}/${segment}`);
}

/** The short address of one of the listed designs, else the long one. */
export function listedDesignUrl(
  project: ProjectRef,
  design: { id: string; run: { id: string; number: number; workspace: { primary?: boolean } } | null },
  designs: readonly { id: string; hypothesis?: string | null; run: { id: string } | null }[],
): string {
  const run = design.run;
  const siblings = designs.filter((d) => (d.run?.id ?? NO_RUN) === (run?.id ?? NO_RUN));
  // a list from a backend that does not name hypotheses cannot name a design
  const listed = siblings.every((d) => d.hypothesis !== undefined);
  const segment = listed ? designSegments(siblings).get(design.id) : undefined;
  const short = segment
    ? shortDesignUrl(project, run && { number: run.number, primary: run.workspace.primary }, segment)
    : null;
  return short ?? designUrl(project, design.id, run?.id);
}

/** A research run opens in its workspace in the research flow. */
export function researchRunUrl(project: ProjectRef, runId: string): string {
  return projectUrl(project, `/experiments?run=${encodeURIComponent(runId)}`);
}

/** Append query parameters to an address whether or not it already has a query string. */
export function withStageQuery(baseHref: string, params: Record<string, string | null | undefined>): string {
  const entries = Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1]));
  if (entries.length === 0) return baseHref;
  const [pathname, existingQuery = ""] = baseHref.split("?");
  const search = new URLSearchParams(existingQuery);
  for (const [key, value] of entries) {
    search.set(key, value);
  }
  const query = search.toString();
  return query ? `${pathname}?${query}` : pathname;
}
