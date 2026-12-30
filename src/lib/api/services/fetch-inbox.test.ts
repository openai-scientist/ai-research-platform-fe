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
      { id: "a", slug: "slug-a", name: "Project a", note: "2 things wait for you", count: 2, since: null },
      { id: "b", slug: "slug-b", name: "Project b", note: "Design to review: Hours help", count: 1, since: null },
    ]);
  });

  it("puts the approval that waits longest first, before what only this person goes on with", () => {
    const asked = (kind: string, project: string, step: string, day: string) => ({
      ...item(kind, project, `${project}-${day}`),
      created_at: `2026-12-${day}T00:00:00Z`,
      data: { step },
    });
    const found = waitingProjects([
      asked("stage_run", "own", "continue", "27"),
      asked("handoff", "new", "decide", "26"),
      asked("handoff", "old", "decide", "25"),
      asked("design", "old", "decide", "20"),
      asked("design", "old", "revise", "10"),
    ]);
    expect(found.map((p) => [p.id, p.note, p.since?.slice(0, 10)])).toEqual([
      ["old", "2 to approve, 1 more", "2026-12-20"],
      ["new", "new-26", "2026-12-26"],
      ["own", "own-27", undefined],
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
