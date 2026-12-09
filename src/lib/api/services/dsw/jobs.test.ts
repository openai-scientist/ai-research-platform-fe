import { describe, expect, it, vi } from "vitest";

import {
  type DataJob,
  formatJobErrorMessage,
  initialJobPollerState,
  isBareExceptionName,
  jobErrorCode,
  pollJobUntilSettled,
  reduceJobUpdate,
} from "./jobs";

describe("DSW job poller logic", () => {
  it("transitions cleanly from idle -> queued -> finished", () => {
    expect(initialJobPollerState()).toEqual({
      phase: "idle",
      job: null,
      result: null,
      errorMessage: null,
      errorCode: null,
    });

    const queued: DataJob<{ findings: number }> = { id: "j1", kind: "checks", status: "queued" };
    expect(reduceJobUpdate(queued, "Checks")).toMatchObject({
      phase: "queued",
      job: queued,
      result: null,
      errorMessage: null,
    });

    const finished: DataJob<{ findings: number }> = {
      id: "j1",
      kind: "checks",
      status: "finished",
      result: { findings: 12 },
    };
    expect(reduceJobUpdate(finished, "Checks")).toEqual({
      phase: "finished",
      job: finished,
      result: { findings: 12 },
      errorMessage: null,
      errorCode: null,
    });
  });

  it("formats failed job errors for plain messages, structured error objects, and bare exception names", () => {
    expect(isBareExceptionName("ValueError")).toBe(true);
    expect(isBareExceptionName("The file is missing.")).toBe(false);

    const bareFailed: DataJob = { id: "j2", kind: "verify", status: "failed", error: "RuntimeError" };
    expect(formatJobErrorMessage(bareFailed, "Verify")).toBe("Verify failed: RuntimeError");
    expect(reduceJobUpdate(bareFailed, "Verify")).toMatchObject({
      phase: "failed",
      errorMessage: "Verify failed: RuntimeError",
      errorCode: null,
    });

    const structuredFailed: DataJob = {
      id: "j3",
      kind: "seal",
      status: "failed",
      error: { code: "DATA_REFUSED", message: "Already sealed for this content." },
    };
    expect(jobErrorCode(structuredFailed)).toBe("DATA_REFUSED");
    expect(reduceJobUpdate(structuredFailed, "Seal")).toMatchObject({
      phase: "failed",
      errorCode: "DATA_REFUSED",
      errorMessage: "Already sealed for this content.",
    });
  });

  it("polls until finished and notifies onUpdate on every poll", async () => {
    const sequence: DataJob<{ ok: boolean }>[] = [
      { id: "j1", kind: "eda", status: "queued" },
      { id: "j1", kind: "eda", status: "queued" },
      { id: "j1", kind: "eda", status: "finished", result: { ok: true } },
    ];
    let index = 0;
    const seen: string[] = [];
    const delay = vi.fn().mockResolvedValue(undefined);

    const settled = await pollJobUntilSettled(async () => sequence[index++], {
      pollMs: 10,
      delay,
      onUpdate: (job) => seen.push(job.status),
    });

    expect(settled.status).toBe("finished");
    expect(settled.result).toEqual({ ok: true });
    expect(seen).toEqual(["queued", "queued", "finished"]);
    expect(delay).toHaveBeenCalledTimes(2);
  });

  it("stops polling immediately on failed status", async () => {
    const delay = vi.fn().mockResolvedValue(undefined);
    const settled = await pollJobUntilSettled(
      async () => ({ id: "j4", kind: "checks", status: "failed", error: "No rows" }),
      { delay },
    );

    expect(settled.status).toBe("failed");
    expect(delay).not.toHaveBeenCalled();
  });

  it("aborts cleanly when signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchOnce = vi.fn();

    await expect(pollJobUntilSettled(fetchOnce, { signal: controller.signal })).rejects.toThrow("Aborted");
    expect(fetchOnce).not.toHaveBeenCalled();
  });
});
