import type { PlatformRole } from "@/lib/auth/types";
import { ApiError, type ApiResult } from "@/types/api";
import type { UserStatus } from "@/types/enums";

import apiService from "../core";
import type { ListParams, TimeRangeParams } from "../types";
import type { TokenAllowance } from "./fetch-workspace-settings";

export { UserStatus } from "@/types/enums";

export interface UserAdminItem {
  id: string;
  email: string;
  display_name: string | null;
  status: UserStatus;
  platform_role: PlatformRole;
  avatar_url: string | null;
  email_verified: boolean;
  invite_sent_at: string | null;
  last_login_at: string | null;
  created_by_user_id: string | null;
  created_at: string;
}

export interface AuditItem {
  id: string;
  actor_user_id: string | null;
  action: string;
  resource_type: string;
  resource_id: string;
  project_id: string | null;
  request_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface ProjectUsageItem {
  project_id: string;
  project_name: string;
  archived: boolean;
  /** Model tokens (input and output) the project used in the window. */
  tokens_used: number;
  last_used_at: string | null;
  /** The most tokens the project may use in a month. */
  token_ceiling: number;
  /** Null while the project follows the platform's default. */
  own_token_ceiling: number | null;
  /** The active Project Managers, the owner first. Absent from a backend that does not send them yet. */
  managers?: ProjectManagerRef[];
}

/** Who runs a project: operational metadata an admin may see. */
export interface ProjectManagerRef {
  user_id: string;
  display_name: string;
  avatar_url: string | null;
}

/** How one project is run, in counts and dates: never its research. */
export interface AdminProjectDetails {
  project_id: string;
  project_name: string;
  status: string;
  created_at: string;
  last_activity_at: string | null;
  owner: ProjectManagerRef & { email: string /** False when the account is suspended or deleted. */; active: boolean };
  managers: number;
  researchers: number;
  invited: number;
  datasets: number;
  runs: number;
  storage_bytes: number;
  tokens: TokenAllowance;
  token_ceiling: number;
  /** Null while the project follows the platform's default. */
  own_token_ceiling: number | null;
}

/** `q` searches project names; `from` and `to` choose which usage is counted. */
export interface ProjectUsageParams extends TimeRangeParams {
  q?: string;
}

/**
 * The platform's settings (`PlatformSettings` in the management service). A save sends the whole object: the backend
 * refuses unknown keys.
 */
export interface PlatformSettings {
  allowed_signup_domains: string[];
  /** What the budget accounts of the research engine count in. No screen edits it. */
  credits_per_million_tokens: number;
  /** The most tokens a project may use in a month, unless it has its own ceiling. */
  project_token_ceiling: number;
  /** The average price in US dollars, for the estimated cost only. 0 when nobody entered one. */
  usd_per_million_tokens: number;
}

/** The JSON schema of the settings and the defaults the backend fills in. */
export interface PlatformSettingsSchema {
  schema: Record<string, unknown>;
  defaults: PlatformSettings;
}

/** What "sign out everywhere" did: how many sessions of the user it ended. */
export interface SessionsRevoked {
  sessions: number;
}

export interface UserListParams extends ListParams {
  q?: string;
  status?: UserStatus;
  platform_role?: PlatformRole;
  email_verified?: boolean;
}
export interface CreateUserRequest {
  email: string;
  display_name?: string;
  send_email?: boolean;
}
export interface UserCreated extends UserAdminItem {
  invite_email_sent: boolean;
}

export interface AuditListParams extends TimeRangeParams {
  project_id?: string;
  action?: string;
  /** Actions to leave out. */
  exclude_action?: string[];
}

export interface UpdateUserStatusRequest {
  status: UserStatus;
}

export interface UpdatePlatformRoleRequest {
  role: PlatformRole;
}

export type UserListResponse = ApiResult<UserAdminItem[]>;
export type UserDetailResponse = ApiResult<UserAdminItem>;
export type AuditListResponse = ApiResult<AuditItem[]>;
export type ProjectUsageListResponse = ApiResult<ProjectUsageItem[]>;

/** The model a run uses for one role. The API key never comes back; `has_api_key` says whether one is saved. */
export interface ModelProfile {
  provider: string;
  base_url: string | null;
  model: string;
  extra: Record<string, unknown>;
  has_api_key: boolean;
  updated_at: string;
}

export type ModelRole = "stage" | "review" | "explore";

/** `null` for a role that has no model yet. */
export type ModelProfiles = Record<ModelRole, ModelProfile | null>;

interface ProviderRequestBucket {
  start: string;
  requests: number;
}

export interface ProviderRequestBreakdown {
  label: string;
  requests: number;
}

export interface ProviderMetrics {
  observed_from: string | null;
  through: string;
  requests_today: number | null;
  average_latency_ms: number | null;
  failure_rate: number | null;
  reliability: (ProviderRequestBucket & { successful_requests: number })[];
  recent_requests: ProviderRequestBucket[];
  by_provider: ProviderRequestBreakdown[];
  by_model: ProviderRequestBreakdown[];
  by_capability: ProviderRequestBreakdown[];
  /** Totals of the last 14 days. Absent from a backend that does not send them yet. */
  window?: {
    requests: number;
    failed: number;
    average_latency_ms: number | null;
    by_model: ProviderRequestBreakdown[];
  };
}

export interface SaveModelRequest {
  provider: "openai_compatible";
  base_url: string | null;
  model: string;
  /** Left out to keep the saved key. */
  api_key?: string;
  /** Replaces the saved settings (timeout, reasoning effort); send the saved ones back to keep them. */
  extra?: Record<string, unknown>;
}

/** One version of a role's API key: when it was saved and what ended it. The value never comes back. */
export interface ModelCredential {
  version: number;
  state: "active" | "superseded" | "revoked";
  created_by_user_id: string | null;
  created_at: string;
  superseded_at: string | null;
  revoked_at: string | null;
  revoked_by_user_id: string | null;
}

/** What a connection test sends: the form's values; a field left out is taken from the saved profile. */
export interface TestModelRequest {
  base_url?: string;
  model?: string;
  api_key?: string;
}

export interface ModelTestResult {
  ok: boolean;
  latency_ms: number | null;
  message: string;
}

/** A key an engine uses (a literature source, a decision provider). Its value never comes back. */
export interface IntegrationItem {
  name: string;
  configured: boolean;
  /** Saved, but the platform can no longer open it: it has to be saved again. */
  unreadable?: boolean;
  updated_at: string | null;
}

export type EmbeddingProviderId = "huggingface" | "openai" | "gemini" | "jina" | "openai_compatible";

export interface EmbeddingProvider {
  id: EmbeddingProviderId;
  label: string;
  /** Models known to give 384 dimensions. */
  models: string[];
  needs_key: boolean;
  needs_base_url: boolean;
  key_link: string | null;
  /** Hugging Face's key is the platform's integration key, which research runs use too. */
  shared_key: boolean;
  key_configured: boolean;
  /** A key is saved, but the platform can no longer open it: it has to be pasted again. */
  key_unreadable?: boolean;
  key_updated_at: string | null;
}

/** Documents are embedded on a remote provider; the store keeps 384 dimensions. */
export interface EmbeddingSettings {
  provider: EmbeddingProviderId;
  /** null until an admin saves one; Papers then uses default_model. */
  model: string | null;
  base_url: string | null;
  default_provider: EmbeddingProviderId;
  default_model: string;
  version: number;
  dimensions: number;
  providers: EmbeddingProvider[];
}

export interface EmbeddingChoice {
  provider: EmbeddingProviderId;
  model: string;
  base_url?: string;
  api_key?: string;
}

export interface EmbeddingTestResult {
  latency_ms: number;
  model: string;
}

/** Drops empty optional fields so the server keeps its saved values. */
function embeddingBody(choice: EmbeddingChoice) {
  return {
    provider: choice.provider,
    model: choice.model,
    ...(choice.base_url ? { base_url: choice.base_url } : {}),
    ...(choice.api_key ? { api_key: choice.api_key } : {}),
  };
}

export const fetchAdmin = {
  getEmbedding: async (signal?: AbortSignal) =>
    (await apiService.get<ApiResult<EmbeddingSettings>>("/admin/embedding", undefined, { signal })).data.data,
  testEmbedding: async (choice: EmbeddingChoice) =>
    (
      await apiService.post<ApiResult<EmbeddingTestResult>>("/admin/embedding/test", embeddingBody(choice), {
        timeout: 65000,
      })
    ).data.data,
  saveEmbedding: async (choice: EmbeddingChoice, version: number) =>
    (
      await apiService.put<
        ApiResult<{
          latency_ms: number;
          version: number;
          provider: EmbeddingProviderId;
          model: string;
          reindexing: number;
        }>
      >("/admin/embedding", { ...embeddingBody(choice), version }, { timeout: 65000 })
    ).data.data,
  createUser: async (data: CreateUserRequest): Promise<ApiResult<UserCreated>> => {
    const response = await apiService.post<ApiResult<UserCreated>>("/users", data);
    return response.data;
  },
  inviteUser: async (userId: string): Promise<ApiResult<UserCreated>> => {
    const response = await apiService.post<ApiResult<UserCreated>>(`/users/${encodeURIComponent(userId)}/invite`);
    return response.data;
  },
  updateUserProfile: async (userId: string, data: { display_name: string }): Promise<UserDetailResponse> => {
    const response = await apiService.patch<UserDetailResponse>(`/users/${encodeURIComponent(userId)}`, data);
    return response.data;
  },
  uploadUserAvatar: async (userId: string, file: File): Promise<UserDetailResponse> => {
    const body = new FormData();
    body.append("file", file);
    const response = await apiService.upload<UserDetailResponse>(`/users/${encodeURIComponent(userId)}/avatar`, body);
    return response.data;
  },
  removeUserAvatar: async (userId: string): Promise<UserDetailResponse> => {
    const response = await apiService.delete<UserDetailResponse>(`/users/${encodeURIComponent(userId)}/avatar`);
    return response.data;
  },
  getUsers: async (params?: UserListParams, signal?: AbortSignal): Promise<UserListResponse> => {
    const response = await apiService.get<UserListResponse>("/users", params, { signal });
    return response.data;
  },
  updateUserStatus: async (userId: string, data: UpdateUserStatusRequest): Promise<UserDetailResponse> => {
    const response = await apiService.patch<UserDetailResponse>(`/users/${encodeURIComponent(userId)}/status`, data);
    return response.data;
  },
  updatePlatformRole: async (userId: string, data: UpdatePlatformRoleRequest): Promise<UserDetailResponse> => {
    const response = await apiService.put<UserDetailResponse>(
      `/users/${encodeURIComponent(userId)}/platform-role`,
      data,
    );
    return response.data;
  },
  /** Ends every session of a user. It does not suspend the account: they can sign in again. */
  revokeUserSessions: async (userId: string): Promise<ApiResult<SessionsRevoked>> => {
    const response = await apiService.post<ApiResult<SessionsRevoked>>(
      `/admin/users/${encodeURIComponent(userId)}/sessions/revoke`,
    );
    return response.data;
  },
  getAudit: async (params?: AuditListParams, signal?: AbortSignal): Promise<AuditListResponse> => {
    const response = await apiService.get<AuditListResponse>("/audit", params, {
      signal,
      // the backend reads a list as the same name repeated
      paramsSerializer: { indexes: null },
    });
    return response.data;
  },
  getModels: async (signal?: AbortSignal): Promise<ApiResult<ModelProfiles>> => {
    const response = await apiService.get<ApiResult<Partial<ModelProfiles>>>("/admin/models", undefined, { signal });
    const raw = response.data.data;
    return {
      ...response.data,
      data: {
        stage: raw.stage ?? null,
        review: raw.review ?? null,
        explore: raw.explore ?? null,
      },
    };
  },
  getProviderMetrics: async (signal?: AbortSignal): Promise<ProviderMetrics | null> => {
    try {
      const response = await apiService.get<ApiResult<ProviderMetrics>>("/admin/providers/metrics", undefined, {
        signal,
      });
      return response.data.data;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  },
  saveModel: async (role: ModelRole, data: SaveModelRequest): Promise<ApiResult<ModelProfile>> => {
    const response = await apiService.put<ApiResult<ModelProfile>>(`/admin/models/${role}`, data);
    return response.data;
  },
  testModel: async (role: ModelRole, data: TestModelRequest): Promise<ApiResult<ModelTestResult>> => {
    const response = await apiService.post<ApiResult<ModelTestResult>>(`/admin/models/${role}/test`, data);
    return response.data;
  },
  /** Every key version of the role, newest first. */
  getModelCredentials: async (role: ModelRole, signal?: AbortSignal): Promise<ApiResult<ModelCredential[]>> => {
    const response = await apiService.get<ApiResult<ModelCredential[]>>(
      `/admin/models/${role}/credentials`,
      undefined,
      {
        signal,
      },
    );
    return response.data;
  },
  /** Wipes the key in force at once: nothing starts with this role until a new one is saved. */
  revokeModelCredential: async (role: ModelRole): Promise<ApiResult<ModelCredential>> => {
    const response = await apiService.post<ApiResult<ModelCredential>>(`/admin/models/${role}/credentials/revoke`);
    return response.data;
  },
  getIntegrations: async (signal?: AbortSignal): Promise<ApiResult<IntegrationItem[]>> => {
    const response = await apiService.get<ApiResult<IntegrationItem[]>>("/admin/integrations", undefined, { signal });
    return response.data;
  },
  saveIntegration: async (name: string, value: string): Promise<ApiResult<IntegrationItem>> => {
    const response = await apiService.put<ApiResult<IntegrationItem>>(
      `/admin/integrations/${encodeURIComponent(name)}`,
      {
        value,
      },
    );
    return response.data;
  },
  deleteIntegration: async (name: string): Promise<ApiResult<IntegrationItem>> => {
    const response = await apiService.delete<ApiResult<IntegrationItem>>(
      `/admin/integrations/${encodeURIComponent(name)}`,
    );
    return response.data;
  },
  getSettings: async (signal?: AbortSignal): Promise<ApiResult<PlatformSettings>> => {
    const response = await apiService.get<ApiResult<PlatformSettings>>("/admin/settings", undefined, { signal });
    return response.data;
  },
  getSettingsSchema: async (signal?: AbortSignal): Promise<ApiResult<PlatformSettingsSchema>> => {
    const response = await apiService.get<ApiResult<PlatformSettingsSchema>>("/admin/settings/schema", undefined, {
      signal,
    });
    return response.data;
  },
  /** Publishes a new settings version. Takes the whole object; the saved one comes back. */
  saveSettings: async (data: PlatformSettings): Promise<ApiResult<PlatformSettings>> => {
    const response = await apiService.put<ApiResult<PlatformSettings>>("/admin/settings", data);
    return response.data;
  },
  getProjectDetails: async (projectId: string, signal?: AbortSignal): Promise<AdminProjectDetails> => {
    const path = `/admin/projects/${encodeURIComponent(projectId)}`;
    return (await apiService.get<ApiResult<AdminProjectDetails>>(path, undefined, { signal })).data.data;
  },
  /** For a project whose owner left. The admin still cannot open the project. */
  giveProjectOwner: async (projectId: string, userId: string): Promise<void> => {
    await apiService.post<ApiResult<null>>(`/admin/projects/${encodeURIComponent(projectId)}/owner`, {
      user_id: userId,
    });
  },
  /** The most tokens the project may use in a month; null puts it back on the platform's default. */
  setTokenCeiling: async (projectId: string, tokenCeiling: number | null): Promise<void> => {
    await apiService.put<ApiResult<unknown>>(`/admin/projects/${encodeURIComponent(projectId)}/token-ceiling`, {
      token_ceiling: tokenCeiling,
    });
  },
  getProjectUsage: async (params?: ProjectUsageParams, signal?: AbortSignal): Promise<ProjectUsageListResponse> => {
    const response = await apiService.get<ProjectUsageListResponse>("/admin/usage/projects", params, { signal });
    return response.data;
  },
};
