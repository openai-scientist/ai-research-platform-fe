import { describe, expect, it, vi } from "vitest";

import { EXPLORE_ASK_TIMEOUT_MS, type ExploreSessionDetail, type ExploreStep } from "@/lib/api/services/fetch-explore";
import { ApiError } from "@/types/api";

import {
  describeExploreAskError,
  findRecoveredAskStep,
  isRecoverableAskDrop,
  recoverAskAfterDrop,
  retryReportSubmission,
} from "./explore-ask-recovery";

it("retries only transport errors with the identical report request", async () => {
  const payload = { question: "Average", request_id: "same-uuid" };
  const send = vi
    .fn()
    .mockRejectedValueOnce(new ApiError(0, "NETWORK_ERROR", "offline"))
    .mockResolvedValueOnce("step");
  expect(await retryReportSubmission(() => send(payload), new AbortController().signal)).toBe("step");
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[0][0]).toBe(send.mock.calls[1][0]);
  const conflict = vi.fn().mockRejectedValue(new ApiError(409, "REPORT_REQUEST_CONFLICT", "conflict"));
  await expect(retryReportSubmission(() => conflict(payload), new AbortController().signal)).rejects.toMatchObject({
    code: "REPORT_REQUEST_CONFLICT",
  });
  expect(conflict).toHaveBeenCalledTimes(1);
});

function makeStep(overrides: Partial<ExploreStep> = {}): ExploreStep {
  return {
    id: "step-1",
    session_id: "sess-1",
    parent_step_id: null,
    question: "What is the subscription rate by job?",
    status: "ok",
    message: null,
    code: null,
    rows: [],
    row_count: 0,
    columns: [],
    chart: null,
    explanation: null,
    refined_goal: null,
    df_version: null,
    created_at: "2026-12-09T10:00:00Z",
    created_by: "user-1",
    ...overrides,
  };
}

function makeDetail(steps: ExploreStep[]): ExploreSessionDetail {
  return {
    session: {
      id: "sess-1",
      title: "Bank Marketing",
      created_at: "2026-12-09T09:00:00Z",
      created_by: "user-1",
      last_activity_at: "2026-12-09T10:00:00Z",
      dataset_version_ids: ["v1"],
      step_count: steps.length,
    },
    steps,
  };
}

describe("explore-ask-recovery", () => {
  it("keeps the client /ask timeout at or above 180 seconds", () => {
    expect(EXPLORE_ASK_TIMEOUT_MS).toBeGreaterThanOrEqual(180_000);
  });

  describe("isRecoverableAskDrop", () => {
    it("treats proxy 500/502/504 HTTP_ERROR and NETWORK_ERROR as recoverable drops", () => {
      expect(isRecoverableAskDrop(new ApiError(500, "HTTP_ERROR", "The server encountered an error."))).toBe(true);
      expect(isRecoverableAskDrop(new ApiError(504, "HTTP_ERROR", "Gateway timeout"))).toBe(true);
      expect(isRecoverableAskDrop(new ApiError(0, "NETWORK_ERROR", "Unable to connect"))).toBe(true);
      expect(isRecoverableAskDrop(new ApiError(0, "ASK_STREAM_TIMEOUT", "Timed out"))).toBe(true);
      expect(isRecoverableAskDrop(new Error("socket hang up"))).toBe(true);
    });

    it("does NOT treat genuine backend API errors or user aborts as recoverable drops", () => {
      expect(isRecoverableAskDrop(new ApiError(429, "RATE_LIMITED", "Too many requests"))).toBe(false);
      expect(isRecoverableAskDrop(new ApiError(409, "SESSION_HAS_NO_DATA", "No datasets loaded"))).toBe(false);
      expect(isRecoverableAskDrop(new ApiError(503, "FORMULATOR_OFF", "Formulator disabled"))).toBe(false);
      expect(isRecoverableAskDrop(new ApiError(500, "INTERNAL_ERROR", "Backend crash"))).toBe(false);

      const abortErr = new DOMException("Aborted", "AbortError");
      expect(isRecoverableAskDrop(abortErr)).toBe(false);
    });
  });

  describe("findRecoveredAskStep", () => {
    it("finds a newly created step matching the asked question and ignores known steps", () => {
      const oldStep = makeStep({ id: "step-old", question: "Show subscription rate" });
      const newStep = makeStep({
        id: "step-new",
        question: "  Show   subscription rate ",
        created_at: "2026-12-09T10:01:00Z",
      });
      const found = findRecoveredAskStep([oldStep, newStep], {
        knownStepIds: new Set(["step-old"]),
        question: "show subscription rate",
        parentStepId: null,
      });
      expect(found?.id).toBe("step-new");
    });

    it("prefers matching parent_step_id when multiple new steps share the question", () => {
      const rootStep = makeStep({ id: "step-a", parent_step_id: null, question: "Break down by month" });
      const childStep = makeStep({ id: "step-b", parent_step_id: "step-1", question: "Break down by month" });
      const found = findRecoveredAskStep([rootStep, childStep], {
        knownStepIds: new Set(["step-1"]),
        question: "Break down by month",
        parentStepId: "step-1",
      });
      expect(found?.id).toBe("step-b");
    });

    it("returns null when no new matching step appeared", () => {
      const oldStep = makeStep({ id: "step-1", question: "Show subscription rate" });
      const found = findRecoveredAskStep([oldStep], {
        knownStepIds: new Set(["step-1"]),
        question: "Show subscription rate",
        parentStepId: null,
      });
      expect(found).toBeNull();
    });
  });

  describe("recoverAskAfterDrop", () => {
    it("recovers the step on a follow-up refetch when the backend finishes after a proxy timeout", async () => {
      const existing = makeStep({ id: "step-1", question: "First question" });
      const landed = makeStep({ id: "step-2", question: "Second slow question", created_at: "2026-12-09T10:02:00Z" });
      const fetchSession = vi
        .fn()
        .mockResolvedValueOnce(makeDetail([existing]))
        .mockResolvedValueOnce(makeDetail([existing, landed]));

      const result = await recoverAskAfterDrop({
        fetchSession,
        knownStepIds: new Set(["step-1"]),
        question: "Second slow question",
        parentStepId: null,
        maxAttempts: 3,
        delayMs: 0,
      });

      expect(fetchSession).toHaveBeenCalledTimes(2);
      expect(result?.step.id).toBe("step-2");
    });

    it("returns null after all attempts when no step appears", async () => {
      const fetchSession = vi.fn().mockResolvedValue(makeDetail([]));
      const result = await recoverAskAfterDrop({
        fetchSession,
        knownStepIds: new Set(),
        question: "Missing question",
        parentStepId: null,
        maxAttempts: 2,
        delayMs: 0,
      });

      expect(fetchSession).toHaveBeenCalledTimes(2);
      expect(result).toBeNull();
    });

    it("stops immediately when aborted", async () => {
      const controller = new AbortController();
      controller.abort();
      const fetchSession = vi.fn();

      const result = await recoverAskAfterDrop({
        fetchSession,
        knownStepIds: new Set(),
        question: "Aborted question",
        parentStepId: null,
        signal: controller.signal,
        maxAttempts: 3,
        delayMs: 0,
      });

      expect(fetchSession).not.toHaveBeenCalled();
      expect(result).toBeNull();
    });
  });

  describe("describeExploreAskError", () => {
    it("preserves the backend code and message for real server errors", () => {
      const err = new ApiError(429, "RATE_LIMITED", "Model gateway rate limit reached. Retry in 20s.");
      const inline = describeExploreAskError(err, { phase: "ask", projectId: "proj-1" });
      expect(inline.code).toBe("RATE_LIMITED");
      expect(inline.message).toBe("Model gateway rate limit reached. Retry in 20s.");
    });

    it("never shows HTTP_ERROR as the error badge for proxy timeouts", () => {
      const err = new ApiError(524, "HTTP_ERROR", "Gateway timeout");
      const inline = describeExploreAskError(err, { phase: "ask", projectId: "proj-1" });
      expect(inline.code).toBeNull();
      expect(inline.title).toBe("Question timed out");
      expect(inline.actions.some((a) => a.label === "Try again")).toBe(true);
    });

    it("does not mislabel a service failure as a timeout", () => {
      for (const status of [500, 502, 503]) {
        const inline = describeExploreAskError(new ApiError(status, "HTTP_ERROR", "Unavailable"), {
          phase: "ask",
          projectId: "proj-1",
        });
        expect(inline.title).toBe("Service unavailable");
        expect(inline.actions.some((action) => action.kind === "retry")).toBe(true);
      }
    });

    it("distinguishes a client stream timeout from a dropped connection", () => {
      const context = { phase: "ask" as const, projectId: "proj-1" };
      expect(describeExploreAskError(new ApiError(0, "ASK_STREAM_TIMEOUT", "Timed out"), context).title).toBe(
        "Question timed out",
      );
      expect(describeExploreAskError(new ApiError(0, "NETWORK_ERROR", "Disconnected"), context).title).toBe(
        "Connection interrupted",
      );
    });

    it("uses the backend reason to distinguish paper timeouts without guessing from messages", () => {
      const context = { phase: "ask" as const, projectId: "proj-1" };
      for (const reason of ["provider_timeout", "request_timeout"]) {
        const error = new ApiError(502, "PAPER_MODEL_ERROR", "Backend detail", [], null, null, reason);
        expect(describeExploreAskError(error, context)).toMatchObject({
          code: "PAPER_MODEL_ERROR",
          title: "Question timed out",
          message: "Backend detail",
        });
      }
      for (const reason of [null, "unknown"]) {
        const error = new ApiError(502, "PAPER_MODEL_ERROR", "Backend detail", [], null, null, reason);
        expect(describeExploreAskError(error, context).title).not.toBe("Question timed out");
      }
    });
  });
});
