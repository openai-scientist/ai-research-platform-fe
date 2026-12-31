import { describe, expect, it } from "vitest";

import type { StudyRecordItem } from "@/lib/api/services/fetch-design";

import { askedOfThePlan, mayChangeDesign, takeOverLine, undecidedCalls, waitsForLine } from "./design-access";

const given = { question_key: "q:1", assignee_user_id: "me", due: null, by: "pm", seq: 1 };
const base = { canManage: false, userId: "me", createdBy: "linh", questionKey: "q:1", assignments: [] };

describe("mayChangeDesign", () => {
  it("lets the creator, the assignee and a Project Manager change it", () => {
    expect(mayChangeDesign({ ...base, createdBy: "me", assignments: undefined })).toBe(true);
    expect(mayChangeDesign({ ...base, assignments: [given] })).toBe(true);
    expect(mayChangeDesign({ ...base, canManage: true, assignments: undefined })).toBe(true);
  });

  it("refuses anyone else, also for another question's assignment", () => {
    expect(mayChangeDesign(base)).toBe(false);
    expect(mayChangeDesign({ ...base, assignments: [{ ...given, question_key: "q:2" }] })).toBe(false);
  });

  it("does not know yet while the assignments load", () => {
    expect(mayChangeDesign({ ...base, assignments: undefined })).toBeUndefined();
  });
});

describe("waitsForLine", () => {
  it("names the people once", () => {
    expect(waitsForLine(["Linh Research", "Linh Research"])).toBe(
      "Only Linh Research or a Project Manager can change this design.",
    );
    expect(waitsForLine([])).toBe("Only a Project Manager can change this design.");
  });

  it("says how to take the design over", () => {
    expect(takeOverLine(["Minh PM"])).toContain("ask Minh PM to assign its question to you");
    expect(takeOverLine([])).toContain("ask a Project Manager to assign");
  });
});

describe("undecidedCalls", () => {
  const record = (kind: string, payload: object) => ({ kind, payload }) as unknown as StudyRecordItem;
  const asked = record("approval.requested", { call_id: "c", turn_id: "t" });
  const paused = record("turn.finished", { turn_id: "t", status: "waiting_approval" });

  it("waits while its turn is paused, and no more once decided or dismissed", () => {
    expect(undecidedCalls([asked, paused])).toHaveLength(1);
    expect(undecidedCalls([asked, paused, record("approval.decided", { call_id: "c" })])).toHaveLength(0);
    expect(
      undecidedCalls([asked, paused, record("turn.finished", { turn_id: "t", status: "cancelled" })]),
    ).toHaveLength(0);
  });
});

describe("askedOfThePlan", () => {
  const at = (seq: number, kind: string) => ({ seq, kind, payload: {} }) as unknown as StudyRecordItem;
  const before = at(3, "approval.requested");
  const after = at(9, "approval.requested");
  const sent = at(5, "object.proposed");

  it("drops a question from before the plan was sent for approval, until the plan is a draft again", () => {
    expect(askedOfThePlan([before, after], [before, sent, after], "proposed")).toEqual([after]);
    expect(askedOfThePlan([before], [before, sent], "committed")).toEqual([]);
    expect(askedOfThePlan([before], [before, sent], "rejected")).toEqual([before]);
    expect(askedOfThePlan([before], [before], "draft")).toEqual([before]);
  });
});
