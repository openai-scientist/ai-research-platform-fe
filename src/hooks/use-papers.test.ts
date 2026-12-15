import { describe, expect, it } from "vitest";

import { ApiError } from "@/types/api";

import { PAPERS_POLL_INTERVAL_MS, paperPollRetryDelay } from "./use-papers";

describe("paper status polling", () => {
  it("retries transient failures and respects Retry-After", () => {
    expect(paperPollRetryDelay(new Error("network"))).toBe(PAPERS_POLL_INTERVAL_MS);
    expect(paperPollRetryDelay(new ApiError(503, "PAPERS_OFF", "Unavailable"))).toBe(PAPERS_POLL_INTERVAL_MS);
    expect(paperPollRetryDelay(new ApiError(429, "RATE_LIMITED", "Slow down", [], null, 12))).toBe(12_000);
  });
});
