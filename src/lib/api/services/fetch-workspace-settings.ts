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
    run_count: number | null;
    average_tokens_per_run: number | null;
    input_tokens: number | null;
    output_tokens: number | null;
  };
  budget: {
    capped: boolean;
    /** The monthly limit in tokens. */
    token_limit?: number | null;
    /** Tokens left this month; null when coverage is partial. Only the null case was seen live. */
    remaining: number | null;
    used_percent: number | null;
    warning_percent: number;
    status: "within_budget" | "warning" | "exceeded" | "uncapped" | "unknown";
    at_limit: "stop" | "pause" | "notify";
    enforced: boolean;
    reason_code: string | null;
  } | null;
  by_model: {
    provider: string | null;
    model_id: string;
    display_name: string;
    run_count: number;
    input_tokens: number | null;
    output_tokens: number | null;
    tokens: number | null;
  }[];
}
/** The Platform's limits that hold this project's runs, in tokens (input and output). Read-only, for any member. */
export interface PlatformLimits {
  /** The Platform settings version these values come from; 0 while the Platform runs on its defaults. */
  /** Only a server whose Platform settings are versioned sends it. */
  version?: number;
  /** The budget a new run starts with when it names none. */
  run_default_token_budget: number;
  /** The most a run may have; a project setting above it is cut to it. */
  run_max_token_budget: number;
  /** Runs in progress one user may have at once. */
  max_active_runs_per_user: number;
  /** Tokens one user's runs may use in a calendar month (UTC), over all projects. */
  user_monthly_token_limit: number;
}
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
  platformLimits: async (projectId: string, signal?: AbortSignal) => {
    const response = await apiService.get<ApiResult<PlatformLimits>>(
      `${projectPath(projectId)}/platform-limits`,
      undefined,
      { signal },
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
