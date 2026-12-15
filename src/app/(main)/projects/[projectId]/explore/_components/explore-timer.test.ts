import { describe, expect, it, vi } from "vitest";

import { ApiError } from "@/types/api";

import { isRecoverableAskDrop } from "./explore-ask-recovery";
import {
  cancelAskWithFallback,
  formatDurationMmSs,
  formatStepTime,
  formatWorkedLabel,
  formatWorkingElapsed,
  generateAskRequestId,
  isAskCancelledError,
  isCancelUnavailableError,
} from "./explore-timer";

describe("explore-timer and cancel state", () => {
  it("formats duration_ms into m:ss and hides Worked label when duration_ms is null or absent", () => {
    expect(formatDurationMmSs(0)).toBe("0:00");
    expect(formatDurationMmSs(950)).toBe("0:00");
    expect(formatDurationMmSs(22_000)).toBe("0:22");
    expect(formatDurationMmSs(65_400)).toBe("1:05");
    expect(formatDurationMmSs(600_000)).toBe("10:00");

    expect(formatDurationMmSs(null)).toBeNull();
    expect(formatDurationMmSs(undefined)).toBeNull();
    expect(formatDurationMmSs(-500)).toBeNull();
    expect(formatDurationMmSs(Number.NaN)).toBeNull();

    expect(formatWorkedLabel(22_000)).toBe("Worked 0:22");
    expect(formatWorkedLabel(null)).toBeNull();
    expect(formatWorkedLabel(undefined)).toBeNull();

    expect(formatStepTime("2026-12-11T09:15:00Z")).toMatch(/\d{1,2}:\d{2}/);
    expect(formatStepTime(null)).toBeNull();
    expect(formatStepTime(undefined)).toBeNull();
    expect(formatStepTime("not-a-date")).toBeNull();
  });

  it("computes live elapsed time safely without negative drift", () => {
    expect(formatWorkingElapsed(10_000, 10_000)).toBe("0:00");
    expect(formatWorkingElapsed(10_000, 9_500)).toBe("0:00");
    expect(formatWorkingElapsed(10_000, 32_300)).toBe("0:22");
    expect(formatWorkingElapsed(10_000, 145_000)).toBe("2:15");
  });

  it("generates unique UUID-formatted request_ids", () => {
    const a = generateAskRequestId();
    const b = generateAskRequestId();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(a).not.toBe(b);
  });

  it("recognizes 409 ASK_CANCELLED as stopped and never treats it as a recoverable drop", () => {
    const cancelledErr = new ApiError(409, "ASK_CANCELLED", "Ask was cancelled.");
    expect(isAskCancelledError(cancelledErr)).toBe(true);
    expect(isRecoverableAskDrop(cancelledErr)).toBe(false);

    expect(isAskCancelledError(new ApiError(409, "SESSION_HAS_NO_DATA", "No data"))).toBe(false);
    expect(isAskCancelledError(new Error("network"))).toBe(false);

    expect(isCancelUnavailableError(new ApiError(404, "ASK_NOT_RUNNING", "Not running"))).toBe(true);
    expect(isCancelUnavailableError(new ApiError(404, "HTTP_ERROR", "Not found"))).toBe(true);
    expect(isCancelUnavailableError(new ApiError(500, "INTERNAL_ERROR", "Boom"))).toBe(false);
  });

  it("uses server cancellation when /cancel returns 202 { cancelled: true }", async () => {
    const abortClient = vi.fn();
    const result = await cancelAskWithFallback({
      cancelRequest: async () => ({ cancelled: true }),
      abortClient,
    });
    expect(result).toBe("server_cancelled");
    expect(abortClient).not.toHaveBeenCalled();
  });

  it("falls back to client-only abort when /cancel returns 404 or fails", async () => {
    const abortOn404 = vi.fn();
    const res404 = await cancelAskWithFallback({
      cancelRequest: async () => {
        throw new ApiError(404, "ASK_NOT_RUNNING", "Ask is not running.");
      },
      abortClient: abortOn404,
    });
    expect(res404).toBe("client_aborted");
    expect(abortOn404).toHaveBeenCalledTimes(1);

    const abortOnFalse = vi.fn();
    const resFalse = await cancelAskWithFallback({
      cancelRequest: async () => ({ cancelled: false }),
      abortClient: abortOnFalse,
    });
    expect(resFalse).toBe("client_aborted");
    expect(abortOnFalse).toHaveBeenCalledTimes(1);
  });
});
