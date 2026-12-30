import { describe, expect, it } from "vitest";

import { explorationNote, isExploratoryLook, outcomeIntent } from "./outcome-intent";

describe("DSW outcome intent", () => {
  it("records an explicit exploratory note when no expectation is given", () => {
    const intent = outcomeIntent(new Set(), "   ");
    expect(intent).toEqual({ exploratory: true, request: { expected: [], note: explorationNote } });
    expect(isExploratoryLook({ expected: [], note: explorationNote })).toBe(true);
    expect(isExploratoryLook(undefined)).toBe(false);
  });
  it("preserves either kind of prior prediction", () => {
    expect(outcomeIntent(new Set(["age"]), "")).toEqual({
      exploratory: false,
      request: { expected: ["age"], note: null },
    });
    expect(outcomeIntent(new Set(), "  Higher retention  ")).toEqual({
      exploratory: false,
      request: { expected: [], note: "Higher retention" },
    });
    expect(isExploratoryLook({ expected: ["age"], note: explorationNote })).toBe(false);
  });
});
