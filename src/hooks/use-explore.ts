"use client";

import { useApiMutation, useApiQuery } from "@/hooks/use-api";
import { projectKeys } from "@/lib/api/query-keys";
import {
  type CreateExploreSessionInput,
  type CreateExploreThreadInput,
  type CreateSessionThreadInput,
  type ExploreSession,
  type ExploreThread,
  fetchExplore,
  type UpdateExploreSessionInput,
  type UpdateExploreThreadInput,
} from "@/lib/api/services/fetch-explore";
import { ApiError } from "@/types/api";

export const exploreKeys = {
  all: (projectId: string) => [...projectKeys.detail(projectId), "explore"] as const,
  sources: (projectId: string) => [...projectKeys.detail(projectId), "explore", "sources"] as const,
  sessions: (projectId: string) => [...projectKeys.detail(projectId), "explore", "sessions"] as const,
  session: (projectId: string, sessionId: string) =>
    [...projectKeys.detail(projectId), "explore", "sessions", sessionId] as const,
  threads: (projectId: string) => [...projectKeys.detail(projectId), "explore", "threads"] as const,
  thread: (projectId: string, threadId: string) =>
    [...projectKeys.detail(projectId), "explore", "threads", threadId] as const,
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

export interface ExploreSessionsQueryResult {
  sessions: ExploreSession[];
  compatMode: boolean;
  compatThreads: ExploreThread[];
}

export function isSessionsEndpointUnavailable(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.status === 405);
}

/** Synthesizes a legacy ExploreThread into an ExploreSession when `/explore/sessions` is not yet deployed. */
export function legacyThreadToSession(thread: ExploreThread): ExploreSession {
  return {
    id: thread.id,
    title: thread.title,
    created_at: thread.created_at,
    created_by: thread.created_by,
    last_activity_at: thread.last_step_at ?? thread.created_at,
    dataset_version_ids: thread.dataset_version_ids ?? [],
    thread_count: 1,
    step_count: thread.step_count,
  };
}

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
  return useApiQuery<ExploreSessionsQueryResult>(
    exploreKeys.sessions(projectId),
    async (signal) => {
      try {
        const sessions = (await fetchExplore.listSessions(projectId, signal)).data;
        return { sessions, compatMode: false, compatThreads: [] };
      } catch (error) {
        if (isSessionsEndpointUnavailable(error)) {
          const threads = (await fetchExplore.listThreads(projectId, signal)).data;
          return {
            sessions: threads.map(legacyThreadToSession),
            compatMode: true,
            compatThreads: threads,
          };
        }
        throw error;
      }
    },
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

export function useCreateExploreSessionThreadMutation(projectId: string) {
  return useApiMutation(
    async (input: { sessionId: string; body?: CreateSessionThreadInput }) =>
      (await fetchExplore.createSessionThread(projectId, input.sessionId, input.body)).data,
    [exploreKeys.sessions(projectId)],
  );
}

export function useExploreThreadsQuery(projectId: string, enabled = true) {
  return useApiQuery(
    exploreKeys.threads(projectId),
    async (signal) => (await fetchExplore.listThreads(projectId, signal)).data,
    {
      enabled: enabled && Boolean(projectId),
      silentErrorCodes: SILENT_EXPLORE_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

export function useExploreThreadQuery(projectId: string, threadId: string | null, enabled = true) {
  return useApiQuery(
    exploreKeys.thread(projectId, threadId ?? ""),
    async (signal) => (await fetchExplore.getThread(projectId, threadId ?? "", signal)).data,
    {
      enabled: enabled && Boolean(projectId && threadId),
      silentErrorCodes: SILENT_EXPLORE_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

export function useCreateExploreThreadMutation(projectId: string) {
  return useApiMutation(
    async (input: CreateExploreThreadInput) => (await fetchExplore.createThread(projectId, input)).data,
    [exploreKeys.threads(projectId)],
  );
}

export function useUpdateExploreThreadMutation(projectId: string) {
  return useApiMutation(
    async (input: { threadId: string; patch: UpdateExploreThreadInput }) =>
      (await fetchExplore.updateThread(projectId, input.threadId, input.patch)).data,
    [exploreKeys.threads(projectId)],
  );
}

export function useDeleteExploreThreadMutation(projectId: string) {
  return useApiMutation(
    (threadId: string) => fetchExplore.deleteThread(projectId, threadId),
    [exploreKeys.threads(projectId)],
  );
}
