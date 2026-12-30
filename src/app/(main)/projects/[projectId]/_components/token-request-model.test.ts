import { describe, expect, it } from "vitest";

import type { TokenRequest } from "@/lib/api/services/fetch-workspace-settings";

import { askAgainAt, higherLimits } from "./token-request-model";

describe("higherLimits", () => {
  it("offers readable limits above the current one", () => {
    expect(higherLimits(100_000_000, 300_000_000).map((step) => step.value)).toEqual([
      125_000_000, 150_000_000, 200_000_000,
    ]);
    expect(higherLimits(1_234_567, 300_000_000).map((step) => step.value)).toEqual([1_550_000, 1_860_000, 2_470_000]);
  });

  it("stops at the ceiling of the administrator", () => {
    expect(higherLimits(200_000_000, 300_000_000)).toEqual([
      { label: "+25%", value: 250_000_000 },
      { label: "Highest", value: 300_000_000 },
    ]);
    expect(higherLimits(300_000_000, 300_000_000)).toEqual([]);
  });
});

describe("askAgainAt", () => {
  const now = new Date("2026-12-28T10:00:00Z").getTime();
  const last = (status: TokenRequest["status"], asked_at: string) => ({ status, asked_at }) as TokenRequest;

  it("waits eight hours after a request that was not granted", () => {
    expect(askAgainAt(last("open", "2026-12-28T09:00:00Z"), now)?.toISOString()).toBe("2026-12-28T17:00:00.000Z");
    expect(askAgainAt(last("rejected", "2026-12-28T01:00:00Z"), now)).toBeNull();
  });

  it("does not wait after an approval or without a request", () => {
    expect(askAgainAt(last("approved", "2026-12-28T09:59:00Z"), now)).toBeNull();
    expect(askAgainAt(undefined, now)).toBeNull();
  });
});
