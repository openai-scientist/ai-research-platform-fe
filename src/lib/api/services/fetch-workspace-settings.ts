import type { ApiResult, RequestParams } from "@/types/api";

import apiService from "../core";
import { projectPath, requestDownload } from "../request";
import type { FileDownload } from "../types";

export type ActivityCategory = "research" | "data" | "members" | "settings";
export interface ActivityParams extends RequestParams {
  category?: ActivityCategory;
  /** The user who did it. */
  actor?: string;
  /** An action code from `activityActions`. */
  action?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}
/** The filters of the activity feed as a query string; paging is left out, an export is not paged. */
export function activityQueryString(params: ActivityParams): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && key !== "limit" && key !== "offset") query.set(key, String(value));
  }
  return query.toString();
}
export interface ActivityAction {
  action: string;
  summary: string;
  category: ActivityCategory;
}
export interface ProjectActivity {
  id: string;
  project_id: string;
  category: ActivityCategory;
  action: string;
  actor: { user_id: string | null; display_name: string; avatar_url: string | null; type: "user" | "system" };
  /** `stage`, `workspace_id` and `run_id` come with a stage run, a handoff or a design. */
  resource: {
    type: string;
    id: string | null;
    stage?: string | null;
    workspace_id?: string | null;
    run_id?: string | null;
    display_name: string;
    available: boolean;
  };
  summary: string;
  changes: { field: string; before: unknown; after: unknown }[];
  created_at: string;
}
/** Usage is counted in tokens. Checked against the live `/spending/usage` response; fields marked optional were not seen. */
export interface SpendingUsage {
  project_id: string;
  month: string;
  timezone: string;
  unit: "tokens";
  start_at: string;
  end_at: string;
  as_of: string;
  coverage: { status: "complete" | "partial" | "unavailable"; from: string | null; reason_code: string | null };
  totals: {
    tokens: number | null;
    input_tokens: number | null;
    output_tokens: number | null;
  };
  budget: {
    /** The monthly limit in tokens, never above the ceiling. */
    token_limit: number;
    /** The most the limit can be; only an administrator changes it. */
    token_ceiling: number;
    /** Tokens left this month; null when coverage is partial. Only the null case was seen live. */
    remaining: number | null;
    used_percent: number | null;
    warning_percent: number;
    status: "within_budget" | "warning" | "exceeded" | "unknown";
    at_limit: "stop" | "pause" | "notify";
    /** Whether the agents stop at the limit; with `notify` they go on past it, up to the ceiling. */
    enforced: boolean;
    reason_code: string | null;
  } | null;
  by_model: {
    provider: string | null;
    model_id: string;
    display_name: string;
    input_tokens: number | null;
    output_tokens: number | null;
    tokens: number | null;
  }[];
  /** Who used the most comes first. */
  by_member: MemberUsage[];
}
export interface MemberUsage {
  /** Null for the tokens used before it was kept who used them. */
  user_id: string | null;
  /** "Unknown" without a user. */
  display_name: string;
  avatar_url: string | null;
  input_tokens: number;
  output_tokens: number;
  tokens: number;
}
/** This month's tokens against the project's limit, for every member. The numbers are null where they are not known. */
export interface TokenAllowance {
  month: string;
  resets_at: string;
  tokens_used: number | null;
  token_limit: number;
  /** The most the limit can be; only an administrator changes it. */
  token_ceiling: number;
  remaining: number | null;
  used_percent: number | null;
  status: "within_budget" | "warning" | "exceeded" | "unknown";
  /** Whether the agents stop at the limit. */
  stops: boolean;
}
/** A member's request for a higher monthly token limit, and its answer. */
export interface TokenRequest {
  id: string;
  status: "open" | "approved" | "rejected";
  requested_by_user_id: string;
  requested_by: string;
  message: string | null;
  created_at: string;
  /** When it was last sent. */
  asked_at: string;
  decided_by_user_id: string | null;
  decided_by: string | null;
  decided_at: string | null;
  /** Why it was turned down. */
  reason: string | null;
  /** The limit an approval set; null when the project now goes on past its limit. */
  token_limit: number | null;
}
export type TokenRequestDecision =
  | { decision: "approve"; token_limit: number }
  | { decision: "reject"; reason: string };
export type NotificationEventKey = "review" | "finished" | "comments" | "members" | "budget" | "integrations";
export type NotificationChannels = { in_app: boolean; email: boolean };
type Capability = { supported: boolean; reason_code: string | null };
export interface NotificationPreferences {
  project_id: string;
  version: number;
  updated_at: string | null;
  events: ({
    key: NotificationEventKey;
    label: string;
    supported: NotificationChannels;
    reason_codes: { in_app: string | null; email: string | null };
  } & NotificationChannels)[];
  digest: { frequency: "off" | "daily" | "weekly"; timezone: string; send_at: string; weekday: number };
  quiet_hours: { enabled: boolean; timezone: string; start: string; end: string };
  capabilities: Record<string, Capability>;
}
export interface NotificationPreferencesPatch {
  version: number;
  events?: Partial<Record<NotificationEventKey, Partial<Pick<NotificationChannels, "in_app">>>>;
  digest?: Partial<NotificationPreferences["digest"]>;
  quiet_hours?: Partial<NotificationPreferences["quiet_hours"]>;
}

export const fetchWorkspaceSettings = {
  activity: async (projectId: string, params: ActivityParams, signal?: AbortSignal) => {
    const response = await apiService.get<ApiResult<ProjectActivity[]>>(`${projectPath(projectId)}/activity`, params, {
      signal,
    });
    return response.data;
  },
  activityActions: async (projectId: string, signal?: AbortSignal) => {
    const response = await apiService.get<ApiResult<ActivityAction[]>>(
      `${projectPath(projectId)}/activity/actions`,
      undefined,
      { signal },
    );
    return response.data;
  },
  /** The filtered activity as a CSV file. */
  exportActivity: (projectId: string, params: ActivityParams = {}, signal?: AbortSignal): Promise<FileDownload> => {
    const text = activityQueryString(params);
    return requestDownload(`${projectPath(projectId)}/activity/export${text ? `?${text}` : ""}`, signal);
  },
  usage: async (projectId: string, month?: string, signal?: AbortSignal) => {
    const response = await apiService.get<ApiResult<SpendingUsage>>(
      `${projectPath(projectId)}/spending/usage`,
      { month },
      { signal },
    );
    return response.data;
  },
  allowance: async (projectId: string, signal?: AbortSignal) =>
    (
      await apiService.get<ApiResult<TokenAllowance>>(`${projectPath(projectId)}/spending/allowance`, undefined, {
        signal,
      })
    ).data.data,
  /** Asks the Project Managers for a higher monthly token limit; the message is optional. */
  requestTokens: async (projectId: string, message: string) => {
    const response = await apiService.post<ApiResult<null>>(`${projectPath(projectId)}/spending/requests`, { message });
    return response.data;
  },
  /** Every request for a Project Manager; for another member, their own. The latest first. */
  tokenRequests: async (projectId: string, signal?: AbortSignal) =>
    (
      await apiService.get<ApiResult<TokenRequest[]>>(`${projectPath(projectId)}/spending/requests`, undefined, {
        signal,
      })
    ).data.data,
  /** Raising the limit answers every open request of the project. */
  decideTokenRequest: async (projectId: string, requestId: string, body: TokenRequestDecision) => {
    const response = await apiService.post<ApiResult<null>>(
      `${projectPath(projectId)}/spending/requests/${encodeURIComponent(requestId)}/decision`,
      body,
    );
    return response.data;
  },
  preferences: async (projectId: string, signal?: AbortSignal) => {
    const response = await apiService.get<ApiResult<NotificationPreferences>>(
      `${projectPath(projectId)}/notification-preferences/me`,
      undefined,
      { signal },
    );
    return response.data;
  },
  updatePreferences: async (projectId: string, body: NotificationPreferencesPatch) => {
    const response = await apiService.patch<ApiResult<NotificationPreferences>>(
      `${projectPath(projectId)}/notification-preferences/me`,
      body,
    );
    return response.data;
  },
};
