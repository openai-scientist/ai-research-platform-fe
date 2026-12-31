import { describe, expect, it } from "vitest";

import type { WorkspaceLinkRecord } from "@/lib/api/services/hsw";

import { gateBesideReview, handedOnSays, handoffNext, handoffTurns, handoffVerb, lastGateSays } from "./handoff-next";

const researcher = { userId: "r", canManage: false, canWrite: true, otherManagers: true };
const manager = { userId: "m", canManage: true, canWrite: true, otherManagers: false };
const reader = { userId: "x", canManage: false, canWrite: false, otherManagers: true };
const link = (status: string, by = "r") => ({ status, requested_by: by }) as never;

describe("handoffNext", () => {
  it("names the next button for the person who sent it", () => {
    const label = (status?: string) => handoffNext(status ? link(status) : undefined, researcher, "Design")?.label;
    expect(label()).toBe("Hand off to Design");
    expect(label("changes_requested")).toBe("Change and send again");
    expect(label("approved")).toBe("Accept the handoff");
    expect(label("rejected")).toBe("Hand off to Design again");
    expect(label("accepted")).toBeUndefined();
  });

  it("sends the requester to the conditions before they accept", () => {
    const approved = { status: "approved", requested_by: "r", decision: { conditions: ["Only 2020"] } } as never;
    expect(handoffNext(approved, researcher, "Design")).toMatchObject({ label: "Read the conditions", waiting: false });
  });

  it("only shows where it stands while someone else decides", () => {
    expect(handoffNext(link("submitted"), researcher, "Design")?.waiting).toBe(true);
    expect(handoffNext(link("approved"), manager, "Design")?.waiting).toBe(true);
    expect(handoffNext(undefined, reader, "Design")).toBeNull();
  });

  it("asks the Project Manager to approve", () => {
    expect(handoffNext(link("submitted"), manager, "Design")).toMatchObject({
      label: "Review and approve",
      waiting: false,
    });
  });
});

describe("handoffVerb", () => {
  it("says what pressing the row's button is for", () => {
    expect(handoffVerb(link("submitted"), manager)).toEqual({ label: "Approve", acts: true });
    expect(handoffVerb(link("submitted"), researcher)).toEqual({ label: "View", acts: false });
    expect(handoffVerb(link("accepted"), researcher)).toEqual({ label: "View", acts: false });
    expect(handoffVerb(undefined, researcher).label).toBe("Request");
  });
});

describe("handoffTurns", () => {
  it("marks whose turn is next", () => {
    const sent = {
      requested_by: "res",
      requested_at: "2026-12-26T05:00:00Z",
      decision: { decision: "approve", by: "pm" },
    };
    const turns = handoffTurns("approved", sent as WorkspaceLinkRecord, (id) => (id === "pm" ? "Minh" : "Linh"));
    expect(turns?.map((t) => [t.done, t.now, t.detail])).toEqual([
      [true, false, "Linh · Dec 26, 2026"],
      [true, false, "Minh"],
      [false, true, "Waiting for Linh"],
    ]);
    expect(handoffTurns("rejected", {}, () => "")).toBeNull();
    const locked = { ...sent, decision: { ...sent.decision, with_lock: true, self_approved: true } };
    expect(handoffTurns("accepted", locked as WorkspaceLinkRecord, () => "Minh")?.[1].detail).toBe(
      "Minh, with the lock of the plan",
    );
  });
});

describe("the last gate of a run", () => {
  it("says that one click finishes the run and hands it off", () => {
    expect(lastGateSays("data_request_handoff", manager)).toBe("Finish this run and hand it off to Hypothesis");
    expect(lastGateSays("question_request_handoff", manager)).toBe("Finish this run and hand it off to Design");
  });

  it("names the Project Manager when someone else has to approve", () => {
    const asks = "Finish this run and ask the Project Manager to hand it off to Hypothesis";
    expect(lastGateSays("data_request_handoff", researcher)).toBe(asks);
    expect(lastGateSays("data_request_handoff", { ...manager, otherManagers: true })).toBe(asks);
    expect(lastGateSays("data_apply_step", manager)).toBeNull();
  });

  it("says where the completed run went", () => {
    const to = (status: string, kind: string) => handedOnSays({ status, target: { kind } } as never);
    expect(to("accepted", "question")).toBe("Hypothesis has it now.");
    expect(to("submitted", "design")).toBe("Waiting for the Project Manager to approve it for Design.");
    expect(handedOnSays(null)).toBeNull();
  });
});

describe("gateBesideReview", () => {
  const tool = "question_request_handoff";
  const card = (seq: number, state: string) => ({ kind: "approval_request", tool, seq, state });

  it("says why the last gate is asked twice when the review ended in between", () => {
    const first = card(10, "open");
    expect(gateBesideReview([first], first, null)).toBeNull();
    expect(gateBesideReview([first], first, 5)).toBeNull();
    expect(gateBesideReview([first], first, 15)?.approve).toContain("Bring the review in");
    const second = card(20, "open");
    expect(gateBesideReview([card(10, "approved"), second], second, 15)?.note).toContain("Asked once more");
    expect(gateBesideReview([card(10, "approved"), second], second, 5)).toBeNull();
    expect(gateBesideReview([card(10, "rejected"), second], second, 15)).toBeNull();
  });
});
