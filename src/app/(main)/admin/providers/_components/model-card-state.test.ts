import { describe, expect, it } from "vitest";

import type { ModelProfile } from "@/lib/api/services/fetch-admin";

import { deriveModelCardState, isModelProfileConfigured, modelProfileVersion } from "./model-card-state";

function makeProfile(overrides: Partial<ModelProfile> = {}): ModelProfile {
  return {
    provider: "openai_compatible",
    base_url: "https://api.example.com/v1",
    model: "gpt-4.1-mini",
    extra: {},
    has_api_key: true,
    updated_at: "2026-12-09T12:00:00Z",
    ...overrides,
  };
}

describe("model-card-state", () => {
  it("shows 'Not set · uses the Stage model' with a 'Set up' action when Explore model is not configured", () => {
    const state = deriveModelCardState("explore", null, undefined, false);
    expect(state.configured).toBe(false);
    expect(state.chips).toEqual([{ tone: "muted", label: "Not set · uses the Stage model" }]);
    expect(state.meta).toEqual({
      kind: "unconfigured",
      text: "Separate key for Explore & workspace answers",
      ctaLabel: "Set up",
    });
    expect(state.actionLabel).toBe("Set up the explore model");
  });

  it("shows configured Explore model with Key saved, model + host, and Connected test result", () => {
    const profile = makeProfile({ model: "gpt-4.1", base_url: "https://explore.example.com/v1" });
    const state = deriveModelCardState(
      "explore",
      profile,
      { ok: true, latency: 142, message: "OK", version: modelProfileVersion(profile) },
      false,
    );
    expect(state.configured).toBe(true);
    expect(state.chips).toEqual([
      { tone: "ok", label: "Key saved" },
      { tone: "ok", label: "Connected · 142 ms" },
    ]);
    expect(state.meta).toEqual({
      kind: "configured",
      model: "gpt-4.1",
      host: "explore.example.com",
    });
    expect(state.actionLabel).toBe("Edit the explore model");
  });

  it("shows 'No key' and 'Test failed' with tooltip message when a test fails", () => {
    const profile = makeProfile({ has_api_key: false });
    const state = deriveModelCardState(
      "explore",
      profile,
      { ok: false, latency: null, message: "401 Unauthorized", version: modelProfileVersion(profile) },
      false,
    );
    expect(state.configured).toBe(true);
    expect(state.chips).toEqual([
      { tone: "warn", label: "No key" },
      { tone: "error", label: "Test failed", tooltip: "401 Unauthorized" },
    ]);
  });

  it("drops stale test outcomes after the profile changes", () => {
    const profile = makeProfile({ updated_at: "2026-12-09T12:05:00Z" });
    const stale = {
      ok: false,
      latency: null,
      message: "Old failure",
      version: modelProfileVersion(makeProfile({ updated_at: "2026-12-09T12:00:00Z" })),
    };
    const state = deriveModelCardState("explore", profile, stale, false);
    expect(state.chips).toEqual([{ tone: "ok", label: "Key saved" }]);
  });

  it("excludes unconfigured roles from Test all targets via isModelProfileConfigured", () => {
    expect(isModelProfileConfigured(null)).toBe(false);
    expect(isModelProfileConfigured(makeProfile({ base_url: null }))).toBe(false);
    expect(isModelProfileConfigured(makeProfile())).toBe(true);
  });
});
