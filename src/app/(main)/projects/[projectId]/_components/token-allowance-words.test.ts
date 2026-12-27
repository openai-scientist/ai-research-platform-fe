import { describe, expect, it } from "vitest";

import { allowanceWords } from "./token-allowance-words";

const allowance = {
  month: "2026-12",
  resets_at: "2027-01-01T12:00:00Z",
  tokens_used: 750_000,
  token_limit: 1_000_000,
  remaining: 250_000,
  used_percent: 75,
  status: "within_budget",
  stops: true,
} as const;

describe("token allowance", () => {
  it("says what is left and when it starts again", () => {
    expect(allowanceWords(allowance)).toEqual({
      left: "250K left",
      detail: "250,000 of 1,000,000 tokens left. The agents stop at the limit.",
      percent: 75,
      resets: "Starts again 1 Jan",
    });
  });
  it("keeps the bar full when more was used than allowed", () => {
    expect(allowanceWords({ ...allowance, remaining: 0, used_percent: 125, status: "exceeded" })).toMatchObject({
      left: "None left",
      percent: 100,
    });
  });
  it("says nothing without a limit or a full count", () => {
    expect(allowanceWords({ ...allowance, token_limit: null, remaining: null, used_percent: null })).toBeNull();
    expect(allowanceWords({ ...allowance, remaining: null, used_percent: null, status: "unknown" })).toBeNull();
  });
});
