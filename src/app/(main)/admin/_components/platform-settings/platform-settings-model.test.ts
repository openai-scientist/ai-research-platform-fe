import { describe, expect, it } from "vitest";

import type { PlatformSettings } from "@/lib/api/services/fetch-admin";

import { isDirty, mergeForSave, normalizeDomain, parseWholeNumber, problemOf, toForm } from "./platform-settings-model";

const settings: PlatformSettings = {
  allowed_signup_domains: ["example.com"],
  credits_per_million_tokens: 1_000_000,
};

describe("platform settings form", () => {
  it("is dirty only on the screen whose field changed", () => {
    const saved = toForm(settings);
    const domains = { ...saved, domains: [] };
    const rate = { ...saved, creditRate: "2" };
    expect(isDirty(toForm(settings), saved, "sign-up")).toBe(false);
    expect(isDirty(domains, saved, "sign-up")).toBe(true);
    expect(isDirty(domains, saved, "credit-rate")).toBe(false);
    expect(isDirty(rate, saved, "credit-rate")).toBe(true);
    expect(isDirty(rate, saved, "sign-up")).toBe(false);
  });

  it("accepts the saved values and a rate of zero, and names a rate that is not a whole number", () => {
    const form = toForm(settings);
    expect(problemOf(form, "credit-rate")).toBeNull();
    expect(problemOf({ ...form, creditRate: "0" }, "credit-rate")).toBeNull();
    expect(problemOf({ ...form, creditRate: "" }, "credit-rate")).toMatch(/whole number/);
    expect(problemOf({ ...form, creditRate: "" }, "sign-up")).toBeNull();
  });

  it("parses whole numbers without float rounding or odd input", () => {
    expect(parseWholeNumber("1000000000")).toBe(1_000_000_000);
    expect(parseWholeNumber("007")).toBe(7);
    expect(parseWholeNumber("1.5")).toBeNull();
    expect(parseWholeNumber("-1")).toBeNull();
    expect(parseWholeNumber("12345678901234567890")).toBeNull();
  });

  it("normalizes sign-up domains", () => {
    expect(normalizeDomain(" @Example.COM ")).toBe("example.com");
    expect(normalizeDomain("a@b.com")).toBeNull();
    expect(normalizeDomain("localhost")).toBeNull();
  });

  it("saves from one screen without sending a stale value for the other screen's field", () => {
    const form = toForm(settings);
    const server: PlatformSettings = { allowed_signup_domains: ["new.example.com"], credits_per_million_tokens: 5 };
    expect(mergeForSave(server, { ...form, creditRate: "7" }, "credit-rate")).toEqual({
      allowed_signup_domains: ["new.example.com"],
      credits_per_million_tokens: 7,
    });
    expect(mergeForSave(server, { ...form, domains: [] }, "sign-up")).toEqual({
      allowed_signup_domains: [],
      credits_per_million_tokens: 5,
    });
  });
});
