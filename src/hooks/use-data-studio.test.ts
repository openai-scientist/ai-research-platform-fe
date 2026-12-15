import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchDataAsk } from "@/lib/api/services/fetch-data-ask";
import { ApiError } from "@/types/api";

import {
  buildWorkspaceProgressPollOptions,
  isDatasetFileMissingError,
  shouldRetryProgressQuery,
  WORKSPACE_PROGRESS_POLL_MS,
  workspaceProgressRefetchInterval,
} from "./use-data-studio";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("workspace progress 409 DATASET_FILE_MISSING helpers", () => {
  const missingError = new ApiError(
    409,
    "DATASET_FILE_MISSING",
    "The file of this dataset version is no longer in storage; upload it again.",
  );

  it("detects DATASET_FILE_MISSING only by error.code", () => {
    expect(isDatasetFileMissingError(missingError)).toBe(true);
    expect(isDatasetFileMissingError(new ApiError(409, "DATA_REFUSED", "Not ready"))).toBe(false);
    expect(isDatasetFileMissingError(new ApiError(500, "INTERNAL_ERROR", "DATASET_FILE_MISSING"))).toBe(false);
    expect(isDatasetFileMissingError(new Error("DATASET_FILE_MISSING"))).toBe(false);
    expect(isDatasetFileMissingError(null)).toBe(false);
  });

  it("disables retries and stops polling on 409 DATASET_FILE_MISSING", () => {
    expect(shouldRetryProgressQuery(0, missingError)).toBe(false);
    expect(shouldRetryProgressQuery(0, new ApiError(500, "INTERNAL_ERROR", "boom"))).toBe(true);
    expect(shouldRetryProgressQuery(1, new ApiError(500, "INTERNAL_ERROR", "boom"))).toBe(false);

    expect(workspaceProgressRefetchInterval(missingError)).toBe(false);
    expect(workspaceProgressRefetchInterval(new ApiError(404, "NOT_FOUND", "missing"))).toBe(false);
    expect(workspaceProgressRefetchInterval(null)).toBe(WORKSPACE_PROGRESS_POLL_MS);
    expect(workspaceProgressRefetchInterval(null, false)).toBe(false);
  });

  it("does not retry and turns off polling and reconnect refetch after 409 DATASET_FILE_MISSING", async () => {
    const getProgress = vi.spyOn(fetchDataAsk, "getProgress").mockRejectedValue(missingError);

    const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } });
    const options = { ...buildWorkspaceProgressPollOptions("proj-1", "ws-1"), enabled: true };
    const observer = new QueryObserver(client, options);

    try {
      const result = await observer.refetch();
      expect(getProgress).toHaveBeenCalledTimes(1);
      expect(isDatasetFileMissingError(result.error)).toBe(true);

      const query = client.getQueryCache().find({ queryKey: options.queryKey });
      expect(query).toBeDefined();
      expect(options.refetchInterval({ state: { error: query?.state.error ?? null } })).toBe(false);
      expect(options.refetchOnReconnect({ state: { error: query?.state.error ?? null } })).toBe(false);
    } finally {
      client.clear();
    }
  });

  it("keeps polling enabled on healthy progress responses", async () => {
    const getProgress = vi.spyOn(fetchDataAsk, "getProgress").mockResolvedValue({
      success: true,
      message: "",
      meta: { request_id: "1", pagination: null },
      data: { phases: [], clean_version: "cv-1" },
    });

    const client = new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } });
    const options = { ...buildWorkspaceProgressPollOptions("proj-1", "ws-2"), enabled: true };
    const observer = new QueryObserver(client, options);

    try {
      const result = await observer.refetch();
      expect(getProgress).toHaveBeenCalledTimes(1);
      expect(result.data?.checked).toBe(true);

      const query = client.getQueryCache().find({ queryKey: options.queryKey });
      expect(query).toBeDefined();
      expect(options.refetchInterval({ state: { error: query?.state.error ?? null } })).toBe(
        WORKSPACE_PROGRESS_POLL_MS,
      );
      expect(options.refetchOnReconnect({ state: { error: query?.state.error ?? null } })).toBe(true);
    } finally {
      client.clear();
    }
  });
});
