"use client";

import { useApiMutation, useApiQuery } from "@/hooks/use-api";
import { projectKeys } from "@/lib/api/query-keys";
import {
  type CreateExploreThreadInput,
  fetchExplore,
  type UpdateExploreThreadInput,
} from "@/lib/api/services/fetch-explore";

export const exploreKeys = {
  all: (projectId: string) => [...projectKeys.detail(projectId), "explore"] as const,
  sources: (projectId: string) => [...projectKeys.detail(projectId), "explore", "sources"] as const,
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
