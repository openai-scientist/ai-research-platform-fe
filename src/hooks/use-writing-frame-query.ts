"use client";

import { writingFrameKeys } from "@/lib/api/query-keys";
import { WRITING_BANK_ERRORS } from "@/lib/api/services/fetch-writing-bank";
import { type ConfirmFrameBody, fetchWritingFrame } from "@/lib/api/services/fetch-writing-frame";

import { useApiMutation, useApiQuery } from "./use-api";

/** The chooser says these itself, so they raise no toast. */
const EXPLAINED = [WRITING_BANK_ERRORS.notConfigured, WRITING_BANK_ERRORS.unavailable];
/** A context's blueprint is about 1 MB: keep it for a while. */
const CONTENT_STALE_MS = 5 * 60 * 1000;

export function useOfferedJournalsQuery(enabled: boolean) {
  return useApiQuery(writingFrameKeys.offered(), async (signal) => (await fetchWritingFrame.getOffered(signal)).data, {
    enabled,
    silentErrorCodes: EXPLAINED,
  });
}

export function useOfferedContextQuery(journalId: string | null, contextId: string | null) {
  return useApiQuery(
    writingFrameKeys.context(journalId ?? "", contextId ?? ""),
    async (signal) => (await fetchWritingFrame.getContext(journalId ?? "", contextId ?? "", signal)).data,
    { enabled: Boolean(journalId && contextId), silentErrorCodes: EXPLAINED, staleTime: CONTENT_STALE_MS },
  );
}

export function useRunFrameQuery(projectId: string, runId: string, enabled: boolean) {
  return useApiQuery(
    writingFrameKeys.run(projectId, runId),
    async (signal) => (await fetchWritingFrame.getRunFrame(projectId, runId, signal)).data,
    { enabled: enabled && Boolean(projectId && runId) },
  );
}

export function useConfirmFrameMutation(projectId: string, runId: string) {
  return useApiMutation(
    async (body: ConfirmFrameBody) => (await fetchWritingFrame.confirm(projectId, runId, body)).data,
    [writingFrameKeys.run(projectId, runId)],
  );
}
