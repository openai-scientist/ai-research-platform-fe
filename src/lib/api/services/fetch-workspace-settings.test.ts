import { describe, expect, it } from "vitest";

import { activityQueryString } from "./fetch-workspace-settings";

describe("activityQueryString", () => {
  it("carries the person, the action and the dates", () => {
    expect(activityQueryString({ actor: "u1", action: "dataset.created", from: "2026-01-01T00:00:00+07:00" })).toBe(
      "actor=u1&action=dataset.created&from=2026-01-01T00%3A00%3A00%2B07%3A00",
    );
  });

  it("leaves out paging and empty filters", () => {
    expect(activityQueryString({ limit: 50, offset: 100, actor: undefined })).toBe("");
  });
});
