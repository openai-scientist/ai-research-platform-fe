import { describe, expect, it } from "vitest";

import type { UseGrantStatus } from "@/lib/api/services/fetch-datasets";

import { describeStanding } from "./data-use";

const grant = (over: Partial<UseGrantStatus>): UseGrantStatus => ({
  steward: { user_id: "s", display_name: "Sam" },
  is_steward: false,
  status: "none",
  request: null,
  pending_for_you: 0,
  ...over,
});

describe("describeStanding", () => {
  it("names the steward for someone who has not asked", () => {
    expect(describeStanding(grant({}))).toMatchObject({ label: "No request yet", tone: "neutral" });
    expect(describeStanding(grant({})).hint).toContain("Sam");
  });

  it("tells the steward they decide", () => {
    expect(describeStanding(grant({ is_steward: true }))).toMatchObject({ label: "You are the steward" });
  });

  it("says a steward's own request waits for a Project Manager", () => {
    expect(describeStanding(grant({ is_steward: true, status: "requested" })).hint).toContain("Project Manager");
  });

  it("shows the decision note of a rejection", () => {
    const request = { decision_note: "Too broad" } as UseGrantStatus["request"];
    expect(describeStanding(grant({ status: "rejected", request }))).toMatchObject({
      label: "Request rejected",
      hint: "Too broad",
      tone: "refused",
    });
  });

  it("marks an approval as granted", () => {
    expect(describeStanding(grant({ status: "approved" })).tone).toBe("granted");
  });
});
