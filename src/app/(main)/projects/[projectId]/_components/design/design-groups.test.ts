import { describe, expect, it } from "vitest";

import { groupsMissingColumn, patchSide, sideColumns } from "./design-groups";

describe("the columns of the two groups", () => {
  it("shows the column a side holds, even one not offered for a new choice", () => {
    expect(sideColumns(["hours", "score"], "group")).toEqual(["group", "hours", "score"]);
    expect(sideColumns(["hours", "score"], "hours")).toEqual(["hours", "score"]);
    expect(sideColumns(["hours"], "")).toEqual(["hours"]);
  });

  it("chooses no column for the person", () => {
    const named = patchSide(null, "a", {}, "Working");
    expect([named.a[0].column, named.b[0].column, named.a_label]).toEqual(["", "", "Working"]);
    expect(groupsMissingColumn(named)).toBe(true);
    const chosen = patchSide(patchSide(named, "a", { column: "work" }), "b", { column: "work" });
    expect(groupsMissingColumn(chosen)).toBe(false);
    expect(chosen.a_label).toBe("Working");
  });

  it("keeps the further filters of a side", () => {
    const groups = patchSide(null, "a", { column: "work" });
    groups.a.push({ column: "year", op: ">", value: 2 });
    expect(patchSide(groups, "a", { value: 1 }).a).toHaveLength(2);
    expect(groupsMissingColumn(undefined)).toBe(false);
  });
});
