import { describe, expect, it } from "vitest";

import type { DesignReview } from "@/lib/api/services/fetch-design";

import { designInboxItem } from "./design-inbox";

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

  it("asks nothing of a design whose run ended", () => {
    expect(item({ open: false, can_approve: false }, "pm")).toBeNull();
    expect(item({ status: "rejected", open: false }, "ana")).toMatchObject({ state: "rejected" });
  });

  it("keeps a locked design as resolved for who took part", () => {
    const locked = { status: "committed", decided_by: "pm" } as const;
    expect(item(locked, "pm")).toMatchObject({ state: "approved", mine: true });
    expect(item(locked, "ana")).toMatchObject({ mine: true });
    expect(item(locked, "bo")).toMatchObject({ mine: false });
    expect(item(locked, null)).toMatchObject({ mine: false });
  });
});
