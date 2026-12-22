import { describe, expect, it } from "vitest";

import { fitTabs } from "./fit-tabs";

describe("fitTabs", () => {
  it("draws every tab when they fit, without keeping room for the button", () => {
    expect(fitTabs([100, 100, 100], 300, 40, 0)).toEqual([0, 1, 2]);
  });

  it("draws the first ones that fit beside the button", () => {
    expect(fitTabs([100, 100, 100, 100], 350, 40, 0)).toEqual([0, 1, 2]);
    expect(fitTabs([100, 100, 100, 100], 330, 40, 0)).toEqual([0, 1]);
  });

  it("keeps the active tab in the row", () => {
    expect(fitTabs([100, 100, 100, 100], 330, 40, 3)).toEqual([0, 3]);
    expect(fitTabs([100, 300, 100], 200, 40, 1)).toEqual([1]);
  });
});
