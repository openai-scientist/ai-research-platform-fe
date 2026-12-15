import { createElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ExploreComposer } from "./explore-composer";
import { readExploreIdeasPreference, writeExploreIdeasPreference } from "./explore-ideas-preference";

describe("Explore suggested questions preference", () => {
  it("defaults to hidden and restores explicit choices", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
    };
    expect(readExploreIdeasPreference(storage)).toBe(false);
    writeExploreIdeasPreference(true, storage);
    expect(readExploreIdeasPreference(storage)).toBe(true);
    writeExploreIdeasPreference(false, storage);
    expect(readExploreIdeasPreference(storage)).toBe(false);
  });

  it("survives unavailable storage and ignores invalid values", () => {
    expect(readExploreIdeasPreference({ getItem: () => "invalid" })).toBe(false);
    expect(
      readExploreIdeasPreference({
        getItem: () => {
          throw new Error("denied");
        },
      }),
    ).toBe(false);
    expect(() =>
      writeExploreIdeasPreference(true, {
        setItem: vi.fn(() => {
          throw new Error("denied");
        }),
      }),
    ).not.toThrow();
  });
});

describe("conversation suggestions", () => {
  const base = {
    contextLabel: "Sources",
    hasSelectedStep: false,
    selectedStepNumber: null,
    followUps: ["Starter question"],
    showFollowUps: false,
    onHideFollowUps: vi.fn(),
    running: false,
    reason: null,
    error: null,
    suggestions: [{ text: "Suggested question" }],
    onClearContext: vi.fn(),
    onErrorAction: vi.fn(),
    onIdeaClick: vi.fn(),
    onSubmit: vi.fn(),
    onStop: vi.fn(),
  };
  for (const askScope of ["data", "papers"] as const) {
    it(`hides and shows suggestions in ${askScope} mode`, () => {
      const hidden = renderToStaticMarkup(
        createElement(ExploreComposer, { ...base, askScope, showSuggestions: false }),
      );
      expect(hidden).not.toContain("Suggested question</span>");
      expect(hidden).toContain('aria-expanded="false"');
      const shown = renderToStaticMarkup(
        createElement(ExploreComposer, { ...base, askScope, showSuggestions: true, ideaActive: true }),
      );
      expect(shown).toContain("Suggested question</span>");
      expect(shown).toContain('aria-expanded="true"');
      expect(shown).toContain('aria-label="Hide suggested questions"');
    });
  }
  it("shows fallback follow-ups and does not claim an empty panel is open", () => {
    const fallback = renderToStaticMarkup(
      createElement(ExploreComposer, { ...base, suggestions: [], showFollowUps: true, ideaActive: true }),
    );
    expect(fallback).toContain("Starter question");
    expect(fallback).toContain('aria-expanded="true"');
    const empty = renderToStaticMarkup(
      createElement(ExploreComposer, {
        ...base,
        suggestions: [],
        followUps: [],
        showFollowUps: true,
        ideaActive: true,
      }),
    );
    expect(empty).toContain('aria-expanded="false"');
  });
});
