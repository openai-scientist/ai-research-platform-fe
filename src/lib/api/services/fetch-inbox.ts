import type { ApiResult } from "@/types/api";

import apiService from "../core";

/** One thing that waits for the signed-in person, in whichever project it is. */
export interface PlatformInboxItem {
  /** `project_invitation`, `stage_run`, `handoff`, `design`, or a kind added later. */
  kind: string;
  id: string;
  created_at: string;
  project_id: string | null;
  project_name: string | null;
  title: string;
  summary: string | null;
  data: { project_slug?: string | null; step?: string; [key: string]: unknown };
}

export interface WaitingProject {
  id: string;
  slug: string | null;
  name: string;
  /** The one thing that waits, or how many do. */
  note: string;
  count: number;
}

/** A design is titled by its research question alone, so its stage is said first. */
const DESIGN_STEPS: Record<string, string> = {
  assigned: "Question to design",
  revise: "Design to change",
  hand_on: "Design to hand off",
};
const noteOf = ({ kind, title, data }: PlatformInboxItem) =>
  kind === "design" ? `${DESIGN_STEPS[data.step ?? ""] ?? "Design to review"}: ${title}` : title;

/** What waits, by project, the project with the newest item first. Invitations have their own row. */
export function waitingProjects(items: readonly PlatformInboxItem[]): WaitingProject[] {
  const found = new Map<string, PlatformInboxItem[]>();
  for (const item of items) {
    if (!item.project_id || item.kind === "project_invitation") continue;
    found.set(item.project_id, [...(found.get(item.project_id) ?? []), item]);
  }
  return [...found].map(([id, waiting]) => ({
    id,
    slug: waiting[0].data.project_slug ?? null,
    name: waiting[0].project_name ?? "Project",
    note: waiting.length === 1 ? noteOf(waiting[0]) : `${waiting.length} things wait for you`,
    count: waiting.length,
  }));
}

export const fetchInbox = {
  getList: async (signal?: AbortSignal): Promise<ApiResult<PlatformInboxItem[]>> => {
    const response = await apiService.get<ApiResult<PlatformInboxItem[]>>("/inbox/platform", undefined, { signal });
    return response.data;
  },
};
