import { describe, expect, it } from "vitest";

import type { InboxItem } from "@/lib/api/services/fetch-inbox";

import { inboxCountLabel, kindOf } from "./inbox-kinds";

const item = (over: Partial<InboxItem>): InboxItem => ({
  kind: "x",
  id: "1",
  created_at: "2026-12-01T00:00:00Z",
  project_id: "p1",
  project_name: "Project",
  title: "Something",
  summary: null,
  data: {},
  ...over,
});

describe("inbox kinds", () => {
  it("opens a data-use request on its dataset", () => {
    const entry = kindOf("data_use_request");
    expect(entry.label).toBe("Data use");
    expect(entry.href(item({ kind: "data_use_request", data: { dataset_id: "d9" } }))).toBe("/projects/p1/datasets/d9");
  });

  it("answers an invitation in the list, with nowhere to open", () => {
    expect(kindOf("project_invitation").href(item({ kind: "project_invitation" }))).toBeNull();
  });

  it("lists a kind it does not know, linking to its project", () => {
    const entry = kindOf("run_gate");
    expect(entry.label).toBe("Request");
    expect(entry.href(item({ kind: "run_gate" }))).toBe("/projects/p1");
    expect(entry.href(item({ kind: "run_gate", project_id: null }))).toBeNull();
  });

  it("words the count for assistive technology", () => {
    expect(inboxCountLabel(0)).toBe("Inbox, nothing waiting");
    expect(inboxCountLabel(3)).toBe("Inbox, 3 waiting");
  });
});
