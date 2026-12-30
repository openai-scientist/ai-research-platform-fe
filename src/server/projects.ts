import { cache } from "react";

import { cookies, headers } from "next/headers";
import { notFound, permanentRedirect, redirect } from "next/navigation";

import { getServerApiBaseUrl } from "@/lib/api/server-config";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { AUTH_COOKIE_NAME, REQUEST_PATH_HEADER } from "@/lib/auth/auth-config";
import { projectUrl } from "@/lib/projects/project-url";
import { ApiError, type ApiResponse } from "@/types/api";

export async function readProjectApi<T>(path: string) {
  const session = (await cookies()).get(AUTH_COOKIE_NAME)?.value;
  const response = await fetch(`${getServerApiBaseUrl()}${path}`, {
    headers: { Cookie: `${AUTH_COOKIE_NAME}=${session ?? ""}` },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  const body: ApiResponse<T> = await response.json();
  if (!body.success) {
    throw new ApiError(response.status, body.error.code, body.message, body.error.details, body.meta.request_id);
  }
  return body;
}

export const getWorkspaceProjects = cache(async () => {
  const projects: ProjectItem[] = [];
  let offset = 0;
  let total = 0;
  do {
    const result = await readProjectApi<ProjectItem[]>(`/projects?include_archived=true&limit=100&offset=${offset}`);
    projects.push(...result.data.filter((project) => project.my_role !== null));
    offset += result.data.length;
    total = result.meta.pagination?.total ?? offset;
    if (!result.data.length) break;
  } while (offset < total);
  return projects;
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An address naming the project by id (an old email, notification or bookmark) moves to its slug. */
async function toSlugAddress(id: string, project: ProjectItem) {
  if (!project.slug) return;
  const [path, ...query] = ((await headers()).get(REQUEST_PATH_HEADER) ?? "").split("?");
  const [, projects, named, ...rest] = path.split("/");
  if (projects !== "projects" || named !== id) return;
  const search = new URLSearchParams(query.join("?"));
  search.delete("_rsc");
  const tail = rest.map((part) => `/${part}`).join("");
  permanentRedirect(projectUrl(project, `${tail}${search.size > 0 ? `?${search}` : ""}`));
}

/** The project an address names, by slug or by id; its API calls use `project.id`. */
export const getWorkspaceProject = cache(async (address: string) => {
  const byId = UUID.test(address);
  let project: ProjectItem;
  try {
    const path = byId ? encodeURIComponent(address) : `by-slug/${encodeURIComponent(address)}`;
    project = (await readProjectApi<ProjectItem>(`/projects/${path}`)).data;
  } catch (error) {
    if (error instanceof ApiError && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  if (!project.my_role) redirect("/projects");
  if (byId) await toSlugAddress(address, project);
  return project;
});
