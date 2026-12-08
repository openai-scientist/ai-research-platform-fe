"use client";

import { useApiMutation, useApiQuery } from "@/hooks/use-api";
import { workspacesKey } from "@/hooks/use-workspaces-query";
import { fetchDataAsk, parseDictionary, workspaceState } from "@/lib/api/services/fetch-data-ask";
import { fetchDataThreads } from "@/lib/api/services/fetch-data-threads";

export const dataProgressKey = (projectId: string, workspaceId: string) =>
  [...workspacesKey(projectId), workspaceId, "progress"] as const;
const dictionaryKey = (projectId: string, workspaceId: string) =>
  [...workspacesKey(projectId), workspaceId, "dictionary"] as const;
export const threadsKey = (projectId: string, workspaceId: string) =>
  [...workspacesKey(projectId), workspaceId, "threads"] as const;
export const threadKey = (projectId: string, workspaceId: string, threadId: string) =>
  [...threadsKey(projectId, workspaceId), threadId] as const;

/** Where a data workspace stands: whether checks ran, and whether it is sealed. */
export function useDataProgressQuery(projectId: string, workspaceId: string) {
  return useApiQuery(
    dataProgressKey(projectId, workspaceId),
    async (signal) => workspaceState((await fetchDataAsk.getProgress(projectId, workspaceId, signal)).data),
    { enabled: Boolean(projectId && workspaceId) },
  );
}

/** The column profile; read only once checks ran, as before there is no table. */
export function useDictionaryQuery(projectId: string, workspaceId: string, enabled: boolean) {
  return useApiQuery(
    dictionaryKey(projectId, workspaceId),
    async (signal) => parseDictionary((await fetchDataAsk.getDictionary(projectId, workspaceId, signal)).data),
    { enabled: enabled && Boolean(projectId && workspaceId), silentErrorCodes: ["DATA_REFUSED", "NOT_SEALED"] },
  );
}

export function useThreadsQuery(projectId: string, workspaceId: string) {
  return useApiQuery(
    threadsKey(projectId, workspaceId),
    async (signal) => (await fetchDataThreads.list(projectId, workspaceId, signal)).data,
    { enabled: Boolean(projectId && workspaceId) },
  );
}

export function useThreadQuery(projectId: string, workspaceId: string, threadId: string | null) {
  return useApiQuery(
    threadKey(projectId, workspaceId, threadId ?? ""),
    async (signal) => (await fetchDataThreads.get(projectId, workspaceId, threadId ?? "", signal)).data,
    { enabled: Boolean(projectId && workspaceId && threadId) },
  );
}

export function useCreateThreadMutation(projectId: string, workspaceId: string) {
  return useApiMutation(
    async (title?: string) => (await fetchDataThreads.create(projectId, workspaceId, title)).data,
    [threadsKey(projectId, workspaceId)],
  );
}

export function useRenameThreadMutation(projectId: string, workspaceId: string) {
  return useApiMutation(
    async (input: { threadId: string; title: string }) =>
      (await fetchDataThreads.rename(projectId, workspaceId, input.threadId, input.title)).data,
    [threadsKey(projectId, workspaceId)],
  );
}

export function useDeleteThreadMutation(projectId: string, workspaceId: string) {
  return useApiMutation(
    (threadId: string) => fetchDataThreads.remove(projectId, workspaceId, threadId),
    [threadsKey(projectId, workspaceId)],
  );
}
