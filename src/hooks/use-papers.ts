"use client";

import { useEffect, useRef } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useApiMutation, useApiQuery } from "@/hooks/use-api";
import { exploreKeys, patchExploreStepCitationConfirmedInDetail } from "@/hooks/use-explore";
import { projectKeys } from "@/lib/api/query-keys";
import type { ExploreSessionDetail } from "@/lib/api/services/fetch-explore";
import { fetchPapers, type PaperEvidenceItem, type PapersListResponse } from "@/lib/api/services/fetch-papers";
import { fetchProjectFiles } from "@/lib/api/services/fetch-project-files";
import { ApiError } from "@/types/api";

export const PAPERS_POLL_INTERVAL_MS = 2_500;

export const paperKeys = {
  all: (projectId: string) => [...projectKeys.detail(projectId), "papers"] as const,
  indexableFiles: (projectId: string) => [...projectKeys.detail(projectId), "files", "indexable-papers"] as const,
};

const SILENT_PAPER_QUERY_CODES = ["PAPERS_OFF", "FORBIDDEN", "NOT_FOUND"] as const;

export function useProjectPapersQuery(projectId: string, enabled = true) {
  return useApiQuery<PapersListResponse>(
    paperKeys.all(projectId),
    async (signal) => (await fetchPapers.list(projectId, signal)).data,
    {
      enabled: enabled && Boolean(projectId),
      silentErrorCodes: SILENT_PAPER_QUERY_CODES,
      refetchOnWindowFocus: false,
      retry: (count, error) => {
        if (error instanceof ApiError && (error.status === 503 || error.code === "PAPERS_OFF")) {
          return false;
        }
        return count < 1 && !(error instanceof ApiError && error.status >= 400 && error.status < 500);
      },
    },
  );
}

/** Fetches project files for the "Index a document" picker (only when opened). */
export function useIndexableProjectFilesQuery(projectId: string, enabled = false) {
  return useApiQuery(
    paperKeys.indexableFiles(projectId),
    async (signal) => (await fetchProjectFiles.getList(projectId, { limit: 100 }, signal)).data,
    {
      enabled: enabled && Boolean(projectId),
      refetchOnWindowFocus: false,
    },
  );
}

/**
 * Polls `GET /projects/{p}/papers` while any indexed paper is `queued` or `parsing`:
 * - Pauses when tab is hidden, resumes on visibility/focus
 * - Stops cleanly on unmount, 503 `PAPERS_OFF`, or when no papers remain in progress
 */
export function usePapersStatusPolling(options: {
  projectId: string;
  enabled: boolean;
  onPapersDisabled?: () => void;
}) {
  const { projectId, enabled, onPapersDisabled } = options;
  const queryClient = useQueryClient();
  const onDisabledRef = useRef(onPapersDisabled);
  onDisabledRef.current = onPapersDisabled;

  useEffect(() => {
    if (!enabled || !projectId) return;

    let disposed = false;
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let controller: AbortController | null = null;

    const isHidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const scheduleNext = () => {
      if (disposed || isHidden()) return;
      clearTimer();
      timer = setTimeout(() => {
        timer = null;
        void runPoll();
      }, PAPERS_POLL_INTERVAL_MS);
    };

    const runPoll = async () => {
      if (disposed || isHidden() || inFlight) return;
      clearTimer();
      const nextController = new AbortController();
      controller = nextController;
      inFlight = true;

      try {
        const response = (await fetchPapers.list(projectId, nextController.signal)).data;
        if (disposed || nextController.signal.aborted) return;
        inFlight = false;
        controller = null;

        queryClient.setQueryData<PapersListResponse>(paperKeys.all(projectId), response);

        if (!response.enabled) {
          disposed = true;
          clearTimer();
          onDisabledRef.current?.();
          return;
        }

        const stillParsing = response.items.some((paper) => paper.status === "queued" || paper.status === "parsing");
        if (stillParsing) {
          scheduleNext();
        }
      } catch (error) {
        if (disposed || nextController.signal.aborted) return;
        inFlight = false;
        controller = null;

        if (error instanceof ApiError && (error.status === 503 || error.code === "PAPERS_OFF")) {
          disposed = true;
          clearTimer();
          onDisabledRef.current?.();
          return;
        }
        scheduleNext();
      }
    };

    scheduleNext();

    const handleVisibility = () => {
      if (isHidden()) {
        clearTimer();
        controller?.abort();
        controller = null;
        inFlight = false;
      } else {
        void runPoll();
      }
    };

    const handleFocus = () => {
      if (!isHidden()) void runPoll();
    };

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibility);
    }
    if (typeof window !== "undefined") {
      window.addEventListener("focus", handleFocus);
    }

    return () => {
      disposed = true;
      clearTimer();
      controller?.abort();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibility);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("focus", handleFocus);
      }
    };
  }, [enabled, projectId, queryClient]);
}

export function useIndexPaperMutation(projectId: string) {
  return useApiMutation(
    async (projectFileId: string) => (await fetchPapers.index(projectId, { project_file_id: projectFileId })).data,
    [paperKeys.all(projectId)],
  );
}

export function useReindexPaperMutation(projectId: string) {
  return useApiMutation(
    async (paperId: string) => (await fetchPapers.reindex(projectId, paperId)).data,
    [paperKeys.all(projectId)],
  );
}

export function useRemovePaperMutation(projectId: string) {
  return useApiMutation(
    async (paperId: string) => {
      await fetchPapers.remove(projectId, paperId);
    },
    [paperKeys.all(projectId)],
  );
}

export function useConfirmCitationEvidenceMutation(projectId: string) {
  const queryClient = useQueryClient();
  return useApiMutation<PaperEvidenceItem, { sessionId: string; stepId: string; n: number }>(
    async ({ sessionId, stepId, n }) => {
      const evidence = (await fetchPapers.confirmCitation(projectId, sessionId, stepId, n)).data;
      queryClient.setQueryData<ExploreSessionDetail>(exploreKeys.session(projectId, sessionId), (prev) =>
        patchExploreStepCitationConfirmedInDetail(prev, stepId, n, evidence.id),
      );
      toast.success("Added to evidence");
      return evidence;
    },
    [],
  );
}
