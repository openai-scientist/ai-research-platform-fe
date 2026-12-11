"use client";

import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { projectKeys } from "@/lib/api/query-keys";
import {
  type DocumentClassification,
  type DocumentClassificationType,
  fetchProjectFiles,
  isClassifiableDocumentKind,
  isClassificationInProgress,
  type ProjectFileItem,
  type ProjectFileListParams,
} from "@/lib/api/services/fetch-project-files";
import { ApiError } from "@/types/api";

import { useApiMutation, useApiQuery } from "./use-api";
import { type InfiniteFilters, type InfiniteQueryOptions, useInfinityScroll } from "./use-infinity-scroll";
import { paperKeys } from "./use-papers";

export const DOCUMENT_CLASSIFICATION_POLL_MS = 2_500;

export function projectFileClassificationKey(projectId: string, fileId: string) {
  return [...projectKeys.detail(projectId), "files", fileId, "classification"] as const;
}

export interface DocumentClassificationQueryResult {
  classification: DocumentClassification | null;
  unsupported: boolean;
}

function isClassificationEndpointUnsupported(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 404 || error.status === 501 || error.code === "NOT_FOUND" || error.code === "NOT_IMPLEMENTED")
  );
}

export function useInfiniteProjectFiles(
  projectId: string,
  filters?: InfiniteFilters<ProjectFileListParams>,
  options?: InfiniteQueryOptions<ProjectFileItem>,
) {
  const query = useInfinityScroll<ProjectFileItem, ProjectFileListParams>({
    ...options,
    queryKey: projectKeys.fileLists(projectId),
    filters,
    fetchPage: (params, signal) => fetchProjectFiles.getList(projectId, params, signal),
    enabled: Boolean(projectId) && (options?.enabled ?? true),
  });
  return { ...query, files: query.items };
}

/** Lists classifiable project documents (`pdf`, `docx`, `text`) from the canonical Documents repository. */
export function useProjectDocumentsQuery(projectId: string, enabled = true) {
  return useApiQuery<ProjectFileItem[]>(
    [...projectKeys.fileLists(projectId), { documentation_only: true, limit: 100 }],
    async (signal) => {
      const res = await fetchProjectFiles.getList(projectId, { documentation_only: true, limit: 100 }, signal);
      return res.data.filter((file) => isClassifiableDocumentKind(file.kind));
    },
    {
      enabled: enabled && Boolean(projectId),
      silentErrorCodes: ["FORBIDDEN", "NOT_FOUND"],
      refetchOnWindowFocus: false,
      staleTime: 30_000,
      placeholderData: (prev) => prev,
      refetchInterval: (query) => {
        const items = query.state.data;
        if (items?.some((item) => isClassificationInProgress(item.classification))) {
          return DOCUMENT_CLASSIFICATION_POLL_MS;
        }
        return false;
      },
    },
  );
}

/** Fetches per-file AI classification state on demand, degrading gracefully if the proposed endpoint is not yet deployed. */
export function useDocumentClassificationQuery(
  projectId: string,
  fileId: string,
  options?: { enabled?: boolean; initialClassification?: DocumentClassification | null },
) {
  return useApiQuery<DocumentClassificationQueryResult>(
    projectFileClassificationKey(projectId, fileId),
    async (signal) => {
      try {
        const res = await fetchProjectFiles.getClassification(projectId, fileId, signal);
        return { classification: res.data, unsupported: false };
      } catch (error) {
        if (isClassificationEndpointUnsupported(error)) {
          return { classification: options?.initialClassification ?? null, unsupported: true };
        }
        throw error;
      }
    },
    {
      enabled: Boolean(projectId && fileId) && (options?.enabled ?? true),
      silentErrorCodes: ["NOT_FOUND", "NOT_IMPLEMENTED", "FORBIDDEN"],
      refetchOnWindowFocus: false,
      refetchInterval: (query) => {
        const state = query.state.data;
        if (!state?.unsupported && isClassificationInProgress(state?.classification)) {
          return DOCUMENT_CLASSIFICATION_POLL_MS;
        }
        return false;
      },
    },
  );
}

export function useRequestDocumentClassificationMutation(projectId: string) {
  const queryClient = useQueryClient();
  return useApiMutation<DocumentClassification | null, { fileId: string; filename?: string }>(
    async ({ fileId, filename }) => {
      const updated = (await fetchProjectFiles.requestClassification(projectId, fileId)).data;
      if (updated) {
        queryClient.setQueryData<DocumentClassificationQueryResult>(projectFileClassificationKey(projectId, fileId), {
          classification: updated,
          unsupported: false,
        });
      }
      toast.success("Document type check queued", filename ? { description: filename } : undefined);
      return updated;
    },
    [projectKeys.fileLists(projectId), paperKeys.all(projectId)],
  );
}

export function useConfirmDocumentClassificationMutation(projectId: string) {
  const queryClient = useQueryClient();
  return useApiMutation<
    DocumentClassification | null,
    { fileId: string; type: DocumentClassificationType; filename?: string; papersEnabled?: boolean }
  >(
    async ({ fileId, type, filename, papersEnabled = true }) => {
      const updated = (await fetchProjectFiles.confirmClassification(projectId, fileId, type)).data;
      if (updated) {
        queryClient.setQueryData<DocumentClassificationQueryResult>(projectFileClassificationKey(projectId, fileId), {
          classification: updated,
          unsupported: false,
        });
      }
      if (type === "paper") {
        toast.success(
          papersEnabled
            ? "Confirmed as research paper"
            : "Confirmed as research paper (queues when indexing is online)",
          filename ? { description: filename } : undefined,
        );
      } else {
        toast.success("Marked as other document", filename ? { description: filename } : undefined);
      }
      return updated;
    },
    [projectKeys.fileLists(projectId), paperKeys.all(projectId)],
  );
}

export function useUploadProjectFileMutation(projectId: string) {
  return useApiMutation((file: File) => fetchProjectFiles.upload(projectId, file), [projectKeys.fileLists(projectId)]);
}

export function useDeleteProjectFileMutation(projectId: string) {
  return useApiMutation(
    (fileId: string) => fetchProjectFiles.delete(projectId, fileId),
    [projectKeys.fileLists(projectId)],
  );
}

export function useDownloadProjectFileMutation(projectId: string) {
  return useApiMutation((fileId: string) => fetchProjectFiles.download(projectId, fileId));
}
