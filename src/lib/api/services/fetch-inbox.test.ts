import { describe, expect, it } from "vitest";

import { type PlatformInboxItem, waitingProjects } from "./fetch-inbox";

const item = (kind: string, project: string, title: string): PlatformInboxItem => ({
  kind,
  id: title,
  created_at: "2026-12-25T00:00:00Z",
  project_id: project,
  project_name: `Project ${project}`,
  title,
  summary: null,
  data: { project_slug: `slug-${project}` },
});

describe("waitingProjects", () => {
  it("names the one thing a project waits for, counts more, and leaves invitations out", () => {
    const found = waitingProjects([
      item("stage_run", "a", "Execution run #001"),
      item("project_invitation", "c", "Invitation to C"),
      item("design", "b", "Hours help"),
      item("handoff", "a", "Handoff from Data run #002 to Hypothesis"),
    ]);
    expect(found).toEqual([
      { id: "a", slug: "slug-a", name: "Project a", note: "2 things wait for you", count: 2 },
      { id: "b", slug: "slug-b", name: "Project b", note: "Design to review: Hours help", count: 1 },
    ]);
  });

  it("says what a design asks for", () => {
    const note = (step: string) => waitingProjects([{ ...item("design", "a", "Hours help"), data: { step } }])[0]?.note;
    expect(["decide", "revise", "hand_on", "assigned"].map(note)).toEqual([
      "Design to review: Hours help",
      "Design to change: Hours help",
      "Design to hand off: Hours help",
      "Question to design: Hours help",
    ]);
  });
});
