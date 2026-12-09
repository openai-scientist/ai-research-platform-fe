"use client";

import { useApiMutation, useApiQuery } from "@/hooks/use-api";
import { projectKeys } from "@/lib/api/query-keys";
import {
  type CreateExploreSessionInput,
  fetchExplore,
  type UpdateExploreSessionInput,
} from "@/lib/api/services/fetch-explore";

export const exploreKeys = {
  all: (projectId: string) => [...projectKeys.detail(projectId), "explore"] as const,
  sources: (projectId: string) => [...projectKeys.detail(projectId), "explore", "sources"] as const,
  sessions: (projectId: string) => [...projectKeys.detail(projectId), "explore", "sessions"] as const,
  session: (projectId: string, sessionId: string) =>
    [...projectKeys.detail(projectId), "explore", "sessions", sessionId] as const,
};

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
