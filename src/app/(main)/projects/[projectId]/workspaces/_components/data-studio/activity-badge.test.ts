import { describe, expect, it } from "vitest";

import { activityBadge } from "./activity-badge";

describe("activityBadge", () => {
  it("calls the handoff a handoff in both studios", () => {
    expect(activityBadge("Preview the handoff", "Preview the handoff", true)).toBe("Handoff");
    expect(activityBadge("Preview the handoff", "Preview the handoff · check the package", false)).toBe("Handoff");
  });

  it("keeps the data badges for a Data run only", () => {
    expect(activityBadge("Preview a recipe", "Preview a recipe", false)).toBe("Cleaning");
    expect(activityBadge("Preview a recipe", "Preview a recipe", true)).toBeNull();
    expect(activityBadge("Profile the columns", "Profile the columns", true)).toBeNull();
  });

  it("does not take any step for cleaning", () => {
    expect(activityBadge("Next step", "Next step", false)).toBeNull();
  });
});
