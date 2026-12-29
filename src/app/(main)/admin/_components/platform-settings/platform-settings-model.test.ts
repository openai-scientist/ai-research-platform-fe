import { describe, expect, it } from "vitest";

import type { PlatformSettings } from "@/lib/api/services/fetch-admin";

import {
  isDirty,
  mergeForSave,
  normalizeDomain,
  parseCeiling,
  parsePrice,
  problemOf,
  toForm,
} from "./platform-settings-model";

const settings: PlatformSettings = {
  allowed_signup_domains: ["example.com"],
  credits_per_million_tokens: 1_000_000,
  project_token_ceiling: 300_000_000,
  usd_per_million_tokens: 2.5,
};

describe("platform settings form", () => {
  it("is dirty only in the form whose field changed", () => {
    const saved = toForm(settings);
    const domains = { ...saved, domains: [] };
    const price = { ...saved, price: "2" };
    expect(isDirty(toForm(settings), saved, "sign-up")).toBe(false);
    expect(isDirty(domains, saved, "sign-up")).toBe(true);
    expect(isDirty(domains, saved, "price")).toBe(false);
    expect(isDirty(price, saved, "price")).toBe(true);
    expect(isDirty(price, saved, "ceiling")).toBe(false);
  });

  it("accepts the saved values and names what cannot be saved", () => {
    const form = toForm(settings);
    expect(problemOf(form, "price")).toBeNull();
    expect(problemOf(form, "ceiling")).toBeNull();
    expect(problemOf({ ...form, price: "" }, "price")).toMatch(/price/);
    expect(problemOf({ ...form, ceiling: "0" }, "ceiling")).toMatch(/ceiling/);
    expect(problemOf({ ...form, price: "", ceiling: "" }, "sign-up")).toBeNull();
  });

  it("reads a price with cents and a ceiling a project can have", () => {
    expect(["0", "2.5", "2.", ".5", "1000"].map(parsePrice)).toEqual([0, 2.5, 2, 0.5, 1000]);
    expect(["", ".", "-1", "1.2.3", "1001"].map(parsePrice)).toEqual([null, null, null, null, null]);
    expect(["1", "1000000000"].map(parseCeiling)).toEqual([1, 1_000_000_000]);
    expect(["0", "1.5", "1000000001"].map(parseCeiling)).toEqual([null, null, null]);
  });

  it("normalizes sign-up domains", () => {
    expect(normalizeDomain(" @Example.COM ")).toBe("example.com");
    expect(normalizeDomain("a@b.com")).toBeNull();
    expect(normalizeDomain("localhost")).toBeNull();
  });

  it("saves one form without sending a stale value of another", () => {
    const form = { domains: [], price: "7", ceiling: "9" };
    const server = { ...settings, allowed_signup_domains: ["new.example.com"], usd_per_million_tokens: 5 };
    expect(mergeForSave(server, form, "price")).toEqual({ ...server, usd_per_million_tokens: 7 });
    expect(mergeForSave(server, form, "ceiling")).toEqual({ ...server, project_token_ceiling: 9 });
    expect(mergeForSave(server, form, "sign-up")).toEqual({ ...server, allowed_signup_domains: [] });
  });
});
