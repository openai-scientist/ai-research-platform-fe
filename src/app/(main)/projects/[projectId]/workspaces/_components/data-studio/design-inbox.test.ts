import { describe, expect, it } from "vitest";

import type { Assignment, DesignReview } from "@/lib/api/services/fetch-design";

import { assignedInboxItem, designInboxItem } from "./design-inbox";

const review = (extra: Partial<DesignReview>): DesignReview => ({
  id: "d1",
  title: "Hours help",
  status: "proposed",
  run_id: "r1",
  run_number: 2,
  open: true,
  submitted_by: "ana",
  submitted_at: "2026-12-23T08:00:00Z",
  decided_by: null,
  decided_at: null,
  can_approve: false,
  ...extra,
});
const item = (extra: Partial<DesignReview>, who: string | null) => designInboxItem("p", "w", review(extra), who);

describe("a question given to a member", () => {
  const given: Assignment = {
    question_key: "q:1",
    assignee_user_id: "ana",
    due: "2027-01-05",
    by: "pm",
    seq: 4,
    question: "Does sleep help?",
    design_id: "d1",
    run_id: "r1",
    open: true,
  };

  it("waits for that member until they submit a design of it", () => {
    expect(assignedInboxItem("p", "w", given, "ana")).toMatchObject({
      title: "Design a question",
      detail: "Does sleep help? · due 2027-01-05",
      statusLabel: "Assigned to you",
      state: "pending",
      mine: true,
      href: "/projects/p/design/d1?runId=r1",
    });
    expect(assignedInboxItem("p", "w", given, "pm")).toMatchObject({ statusLabel: "Assigned", mine: false });
    expect(assignedInboxItem("p", "w", { ...given, open: false }, "ana")).toBeNull();
    expect(assignedInboxItem("p", "w", { ...given, design_id: null }, "ana")).toBeNull();
  });
});

describe("designs in Needs you", () => {
  it("asks who can approve a submitted design, and only shows it to the others", () => {
    expect(item({ can_approve: true }, "pm")).toMatchObject({
      title: "Review a design",
      detail: "Hours help",
      runTag: "#002",
      state: "pending",
      mine: true,
      href: "/projects/p/design/d1?runId=r1",
    });
    expect(item({}, "ana")).toMatchObject({ state: "pending", mine: false });
  });

  it("gives a returned design back to who submitted it", () => {
    const returned = { status: "rejected", decided_by: "pm" } as const;
    expect(item(returned, "ana")).toMatchObject({ title: "Revise a returned design", state: "pending", mine: true });
    expect(item(returned, "pm")).toMatchObject({ mine: false });
  });

  it("asks for a locked plan to be handed off, once for its run and when all of it is locked", () => {
    const first = review({ status: "committed", decided_by: "pm" });
    const second = review({ id: "d2", status: "committed", decided_by: "pm" });
    const due = (one: DesignReview, all: DesignReview[], who = "ana") => designInboxItem("p", "w", one, who, all);
    expect(due(first, [first, second])).toMatchObject({
      statusLabel: "Ready to hand off",
      state: "pending",
      mine: true,
    });
    expect(due(first, [first, second], "pm")).toMatchObject({ state: "pending", mine: false });
    expect(due(second, [first, second])).toMatchObject({ statusLabel: "Locked", state: "approved" });
    const waits = review({ id: "d2", status: "proposed" });
    expect(due(first, [first, waits])).toMatchObject({ statusLabel: "Locked", state: "approved" });
    const over = review({ status: "committed", open: false });
    expect(due(over, [over])).toMatchObject({ statusLabel: "Locked", state: "approved" });
  });

  it("asks nothing of a design whose run ended", () => {
    expect(item({ open: false, can_approve: false }, "pm")).toBeNull();
    expect(item({ status: "rejected", open: false }, "ana")).toMatchObject({ state: "rejected" });
  });

  it("keeps a locked design as resolved for who took part", () => {
    const locked = { status: "committed", open: false, decided_by: "pm" } as const;
    expect(item(locked, "pm")).toMatchObject({ state: "approved", mine: true });
    expect(item(locked, "ana")).toMatchObject({ mine: true });
    expect(item(locked, "bo")).toMatchObject({ mine: false });
    expect(item(locked, null)).toMatchObject({ mine: false });
  });
});
