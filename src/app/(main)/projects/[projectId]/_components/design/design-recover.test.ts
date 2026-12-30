import { describe, expect, it, vi } from "vitest";

import { ApiError } from "@/types/api";

import { savedDespiteLoss } from "./design-recover";

const lost = new ApiError(0, "TIMEOUT", "timed out");

function setup() {
  let time = 0;
  return {
    windowMs: 20,
    everyMs: 10,
    now: () => time,
    wait: async (ms: number) => {
      time += ms;
    },
    saved: (runs: number) => runs > 0,
  };
}

describe("a long call whose answer is lost", () => {
  it("reads until the result shows, without calling again", async () => {
    const call = vi.fn().mockRejectedValue(lost);
    const read = vi.fn().mockRejectedValueOnce(lost).mockResolvedValueOnce(0).mockResolvedValue(1);
    await expect(savedDespiteLoss({ ...setup(), call, read })).resolves.toBe(1);
    expect(call).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("gives the first error back when nothing is saved in time", async () => {
    const read = vi.fn().mockResolvedValue(0);
    await expect(savedDespiteLoss({ ...setup(), call: () => Promise.reject(lost), read })).rejects.toBe(lost);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("passes a refusal on at once", async () => {
    const refused = new ApiError(409, "CRITIQUE_BUDGET", "already ran");
    const read = vi.fn();
    await expect(savedDespiteLoss({ ...setup(), call: () => Promise.reject(refused), read })).rejects.toBe(refused);
    expect(read).not.toHaveBeenCalled();
  });
});
