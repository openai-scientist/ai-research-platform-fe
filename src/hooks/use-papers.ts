"use client";

import { useEffect, useRef } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useApiMutation, useApiQuery } from "@/hooks/use-api";
import { exploreKeys, patchExploreStepCitationConfirmedInDetail } from "@/hooks/use-explore";
import { isNamePending, usePendingNameRefresh } from "@/hooks/use-pending-name-refresh";
import { projectKeys } from "@/lib/api/query-keys";
import type { ExploreSessionDetail } from "@/lib/api/services/fetch-explore";
import {
  fetchPapers,
  type PaperEvidenceItem,
  type PaperIndexItem,
  type PaperProfileRecord,
  type PapersListResponse,
  type UpdatePaperProfileInput,
} from "@/lib/api/services/fetch-papers";
import { ApiError } from "@/types/api";

export const PAPERS_POLL_INTERVAL_MS = 2_500;

export function paperPollRetryDelay(error: unknown): number {
  if (error instanceof ApiError && error.status === 429 && error.retryAfter !== null) {
    return Math.max(PAPERS_POLL_INTERVAL_MS, error.retryAfter * 1000);
  }
  return PAPERS_POLL_INTERVAL_MS;
}

export const paperKeys = {
  all: (projectId: string) => [...projectKeys.detail(projectId), "papers"] as const,
  profile: (projectId: string, paperId: string) =>
    [...projectKeys.detail(projectId), "papers", paperId, "profile"] as const,
};

function isPaperPollingStatus(paper: Pick<PaperIndexItem, "status" | "profile_error">): boolean {
  if (
    paper.status === "queued" ||
    paper.status === "parsing" ||
    paper.status === "embedding" ||
    paper.status === "profiling"
  ) {
    return true;
  }
  return paper.status === "searchable" && !paper.profile_error;
}

const SILENT_PAPER_QUERY_CODES = ["PAPERS_OFF", "FORBIDDEN", "NOT_FOUND"] as const;

export function useProjectPapersQuery(projectId: string, enabled = true) {
  const query = useApiQuery<PapersListResponse>(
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
  usePendingNameRefresh(
    projectId,
    enabled
      ? (query.data?.items ?? [])
          .filter((paper) => isNamePending(paper.name_suggestion))
          .map((paper) => paper.project_file_id)
      : [],
    paperKeys.all(projectId),
  );
  return query;
}

/** Fetches a paper's structured research profile (`GET /projects/{p}/papers/{id}/profile`), tolerating 404 while pending. */
export function usePaperProfileQuery(projectId: string, paperId: string | null, enabled = true) {
  return useApiQuery<PaperProfileRecord | null>(
    paperKeys.profile(projectId, paperId ?? ""),
    async (signal) => {
      try {
        return (await fetchPapers.getProfile(projectId, paperId ?? "", signal)).data;
      } catch (error) {
        if (error instanceof ApiError && (error.status === 404 || error.code === "NOT_FOUND")) {
          return null;
        }
        throw error;
      }
    },
    {
      enabled: enabled && Boolean(projectId && paperId),
      silentErrorCodes: SILENT_PAPER_QUERY_CODES,
      refetchOnWindowFocus: false,
    },
  );
}

/** Updates a paper's research profile (`PATCH /projects/{p}/papers/{id}/profile`) and refreshes the papers list. */
export function useUpdatePaperProfileMutation(projectId: string, paperId: string) {
  const queryClient = useQueryClient();
  return useApiMutation<PaperProfileRecord | null, UpdatePaperProfileInput>(
    async (input) => {
      const updated = (await fetchPapers.updateProfile(projectId, paperId, input)).data;
      if (updated) {
        queryClient.setQueryData<PaperProfileRecord | null>(paperKeys.profile(projectId, paperId), updated);
      }
      toast.success("Source guide updated");
      return updated;
    },
    [paperKeys.all(projectId)],
  );
}

/**
 * Polls `GET /projects/{p}/papers` while any indexed paper is `queued` or `parsing`:
 * - Pauses when tab is hidden, resumes on visibility/focus
 * - Retries failed status requests and stops on unmount, explicit disablement, or completion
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
    let retryNotBefore = 0;

    const isHidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const scheduleNext = (delay = PAPERS_POLL_INTERVAL_MS) => {
      if (disposed || isHidden()) return;
      clearTimer();
      timer = setTimeout(() => {
        timer = null;
        void runPoll();
      }, delay);
    };

    const runPoll = async () => {
      if (disposed || isHidden() || inFlight) return;
      if (Date.now() < retryNotBefore) {
        scheduleNext(retryNotBefore - Date.now());
        return;
      }
      clearTimer();
      const nextController = new AbortController();
      controller = nextController;
      inFlight = true;

      try {
        const response = (await fetchPapers.list(projectId, nextController.signal)).data;
        if (disposed || nextController.signal.aborted) return;
        inFlight = false;
        controller = null;
        toast.dismiss(`paper-status-poll:${projectId}`);

        queryClient.setQueryData<PapersListResponse>(paperKeys.all(projectId), response);

        if (!response.enabled) {
          disposed = true;
          clearTimer();
          onDisabledRef.current?.();
          return;
        }

        const stillInProgress = response.items.some((paper) => isPaperPollingStatus(paper));
        if (stillInProgress) {
          scheduleNext();
        }
      } catch (error) {
        if (disposed || nextController.signal.aborted) return;
        inFlight = false;
        controller = null;

        toast.warning("Paper status could not be refreshed. Retrying…", {
          id: `paper-status-poll:${projectId}`,
          position: "bottom-right",
        });
        const delay = paperPollRetryDelay(error);
        retryNotBefore = error instanceof ApiError && error.status === 429 ? Date.now() + delay : 0;
        scheduleNext(delay);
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
      toast.dismiss(`paper-status-poll:${projectId}`);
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
