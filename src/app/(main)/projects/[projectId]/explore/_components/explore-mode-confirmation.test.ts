import { describe, expect, it } from "vitest";

import { requiresExploreModeConfirmation } from "./explore-mode-confirmation";

describe("source mode confirmation", () => {
  it("confirms both switching directions when the current mode has sources", () => {
    expect(requiresExploreModeConfirmation("data", "papers", true, false)).toBe(true);
    expect(requiresExploreModeConfirmation("papers", "data", false, true)).toBe(true);
  });
  it("does not prompt for an empty current mode or the same mode", () => {
    expect(requiresExploreModeConfirmation("data", "papers", false, true)).toBe(false);
    expect(requiresExploreModeConfirmation("papers", "data", true, false)).toBe(false);
    expect(requiresExploreModeConfirmation("data", "data", true, true)).toBe(false);
    expect(requiresExploreModeConfirmation("papers", "papers", true, true)).toBe(false);
  });
});
