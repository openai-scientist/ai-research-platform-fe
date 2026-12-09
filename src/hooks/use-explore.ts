"use client";

import { useApiMutation, useApiQuery } from "@/hooks/use-api";
import { projectKeys } from "@/lib/api/query-keys";
import {
  type CreateExploreSessionInput,
  type ExploreSessionDataTable,
  fetchExplore,
  type UpdateExploreSessionInput,
} from "@/lib/api/services/fetch-explore";
import { ApiError } from "@/types/api";

export const exploreKeys = {
  all: (projectId: string) => [...projectKeys.detail(projectId), "explore"] as const,
  sources: (projectId: string) => [...projectKeys.detail(projectId), "explore", "sources"] as const,
  sessions: (projectId: string) => [...projectKeys.detail(projectId), "explore", "sessions"] as const,
  session: (projectId: string, sessionId: string) =>
    [...projectKeys.detail(projectId), "explore", "sessions", sessionId] as const,
  sessionData: (projectId: string, sessionId: string) =>
    [...projectKeys.detail(projectId), "explore", "sessions", sessionId, "data"] as const,
};

export interface ExploreSessionDataState {
  status: "ready" | "unavailable";
  tables: ExploreSessionDataTable[];
}

const SILENT_EXPLORE_CODES = [
  "DATASET_ACCESS_DENIED",
  "FORBIDDEN",
  "NOT_FOUND",
  "DATASET_FILE_MISSING",
  "PARENT_UNREADABLE",
  "SEALED_IN_SEVERAL",
  "PARENT_NOT_ANSWERED",
  "SESSION_HAS_NO_DATA",
  "FORMULATOR_OFF",
  "ASK_CANCELLED",
  "ASK_NOT_RUNNING",
] as const;

export function useExploreSourcesQuery(projectId: string, enabled = true) {
  return useApiQuery(
    exploreKeys.sources(projectId),
    async (signal) => (await fetchExplore.listSources(projectId, signal)).data,
    {
      enabled: enabled && Boolean(projectId),
      silentErrorCodes: SILENT_EXPLORE_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

export function useExploreSessionsQuery(projectId: string, enabled = true) {
  return useApiQuery(
    exploreKeys.sessions(projectId),
    async (signal) => (await fetchExplore.listSessions(projectId, signal)).data,
    {
      enabled: enabled && Boolean(projectId),
      silentErrorCodes: SILENT_EXPLORE_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

export function useExploreSessionQuery(projectId: string, sessionId: string | null, enabled = true) {
  return useApiQuery(
    exploreKeys.session(projectId, sessionId ?? ""),
    async (signal) => (await fetchExplore.getSession(projectId, sessionId ?? "", signal)).data,
    {
      enabled: enabled && Boolean(projectId && sessionId),
      silentErrorCodes: SILENT_EXPLORE_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

/**
 * Loads the session's tables and previews from `GET /sessions/{id}/data`.
 * Treats 404 defensively as `"unavailable"` so the UI shows "not available yet"
 * while the backend route is rolling out, without popping an error toast.
 */
export function useExploreSessionDataQuery(projectId: string, sessionId: string | null, enabled = true) {
  return useApiQuery<ExploreSessionDataState>(
    exploreKeys.sessionData(projectId, sessionId ?? ""),
    async (signal) => {
      try {
        const res = await fetchExplore.getSessionData(projectId, sessionId ?? "", signal);
        return { status: "ready", tables: res.data };
      } catch (error) {
        if (error instanceof ApiError && (error.status === 404 || error.code === "NOT_FOUND")) {
          return { status: "unavailable", tables: [] };
        }
        throw error;
      }
    },
    {
      enabled: enabled && Boolean(projectId && sessionId),
      silentErrorCodes: SILENT_EXPLORE_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

export function useCreateExploreSessionMutation(projectId: string) {
  return useApiMutation(
    async (input: CreateExploreSessionInput) => (await fetchExplore.createSession(projectId, input)).data,
    [exploreKeys.sessions(projectId)],
  );
}

export function useUpdateExploreSessionMutation(projectId: string) {
  return useApiMutation(
    async (input: { sessionId: string; patch: UpdateExploreSessionInput }) =>
      (await fetchExplore.updateSession(projectId, input.sessionId, input.patch)).data,
    [exploreKeys.sessions(projectId)],
  );
}

export function useDeleteExploreSessionMutation(projectId: string) {
  return useApiMutation(
    (sessionId: string) => fetchExplore.deleteSession(projectId, sessionId),
    [exploreKeys.sessions(projectId)],
  );
}
