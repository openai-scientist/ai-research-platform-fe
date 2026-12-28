import type { ApiResult } from "@/types/api";

import apiService from "../core";

/** One thing that waits for the signed-in person, in whichever project it is. */
export interface PlatformInboxItem {
  /** `project_invitation`, `stage_run`, `handoff`, `design`, `token_request`, or a kind added later. */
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
  /** When the oldest approval this person owes someone was asked for; null when nobody waits for one. */
  since: string | null;
}

/** A design is titled by its research question alone, so its stage is said first. */
const DESIGN_STEPS: Record<string, string> = {
  assigned: "Question to design",
  revise: "Design to change",
  hand_on: "Design to hand off",
};
const noteOf = ({ kind, title, data }: PlatformInboxItem) =>
  kind === "design" ? `${DESIGN_STEPS[data.step ?? ""] ?? "Design to review"}: ${title}` : title;

/** Someone else cannot go on until this person approves it. */
const isApproval = (item: PlatformInboxItem) =>
  ["handoff", "design", "token_request"].includes(item.kind) && item.data.step === "decide";

function noteOfAll(waiting: readonly PlatformInboxItem[], approvals: number) {
  if (waiting.length === 1) return noteOf(waiting[0]);
  const rest = waiting.length - approvals;
  if (approvals === 0) return `${rest} things wait for you`;
  return rest === 0 ? `${approvals} wait for your approval` : `${approvals} to approve, ${rest} more`;
}

/**
 * What waits, by project. First the projects where someone waits for an approval, the longest wait on top; then
 * the project with the newest item. Invitations have their own row.
 */
export function waitingProjects(items: readonly PlatformInboxItem[]): WaitingProject[] {
  const found = new Map<string, PlatformInboxItem[]>();
  for (const item of items) {
    if (!item.project_id || item.kind === "project_invitation") continue;
    found.set(item.project_id, [...(found.get(item.project_id) ?? []), item]);
  }
  const projects = [...found].map(([id, waiting]) => {
    const asked = waiting.filter(isApproval).map((item) => item.created_at);
    return {
      id,
      slug: waiting[0].data.project_slug ?? null,
      name: waiting[0].project_name ?? "Project",
      note: noteOfAll(waiting, asked.length),
      count: waiting.length,
      since: asked.sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null,
    };
  });
  const rank = (project: WaitingProject) => (project.since ? Date.parse(project.since) : Number.POSITIVE_INFINITY);
  return projects.sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)));
}

export const fetchInbox = {
  getList: async (signal?: AbortSignal): Promise<ApiResult<PlatformInboxItem[]>> => {
    const response = await apiService.get<ApiResult<PlatformInboxItem[]>>("/inbox/platform", undefined, { signal });
    return response.data;
  },
};
