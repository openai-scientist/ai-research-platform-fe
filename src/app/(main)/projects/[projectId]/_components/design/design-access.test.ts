import { describe, expect, it } from "vitest";

import { mayChangeDesign, waitsForLine } from "./design-access";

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
});
