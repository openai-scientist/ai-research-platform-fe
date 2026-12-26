import { describe, expect, it } from "vitest";

import { dataBrief, hypothesisBrief, objectionCount } from "./handoff-brief";

const base = {
  name: "sleep, clean version 2",
  rows: 480,
  rowsBefore: 484,
  columns: 7,
  outcome: "reaction_ms",
  noFinalCheck: false,
  keptAside: 97,
  blocked: ["person_id"],
  gaps: [],
  limitations: [],
};

describe("dataBrief", () => {
  it("does not promise a final check on rows a test read already", () => {
    const got = dataBrief({ ...base, keptAside: 96, keptIsClean: true, keptWasRead: true });
    expect(got.facts).toContain("96 rows kept aside.");
    expect(got.weak[0]).toContain("cannot be confirmed on them");
  });

  it("says what was changed and what is kept aside", () => {
    const got = dataBrief(base);
    expect(got.approves).toBe("sleep, clean version 2: 480 rows, 7 columns. The outcome is reaction_ms.");
    expect(got.facts).toEqual([
      "Cleaning removed 4 of 484 rows.",
      "97 rows kept aside for the final check, counted before cleaning.",
      "Not to be used as inputs: person_id.",
    ]);
    expect(got.weak).toEqual([]);
  });

  it("names the columns with empty cells, most first, and counts rows kept aside on the cleaned table", () => {
    const got = dataBrief({
      ...base,
      keptAside: 96,
      keptIsClean: true,
      missing: [
        { name: "screen_hours", cells: 9 },
        { name: "sleep_hours", cells: 14 },
      ],
    });
    expect(got.facts).toContain("96 rows kept aside for the final check.");
    expect(got.weak).toEqual(["Values are missing: sleep_hours in 14 rows and screen_hours in 9 rows."]);
  });

  it("puts a missing final check first and counts what does not fit", () => {
    const got = dataBrief({ ...base, noFinalCheck: true, limitations: ["a", "b", "c", "d"] });
    expect(got.weak[0]).toMatch(/^No rows are kept aside/);
    expect(got.weak).toHaveLength(4);
    expect(got.weak.at(-1)).toBe("2 more, listed below.");
  });
});

describe("hypothesisBrief", () => {
  it("does not count an answer without a fix as settled", () => {
    const got = hypothesisBrief({
      hypotheses: [{}, { rival: true }],
      objections: [{ outcome: "limitation" }, { outcome: "disagree" }, { outcome: null }],
      reviewStale: false,
      limitations: 1,
    });
    expect(got.weak).toEqual([
      "0 of 3 objections of the reviewer settled by a fix, 2 answered without a fix, 1 not answered.",
      "1 limitation is carried along, listed below.",
    ]);
    expect(got.facts).toEqual(["H1 can be tested.", "H2 is the other explanation."]);
  });

  it("has nothing to weigh when every objection is fixed", () => {
    expect(objectionCount([{ outcome: "fixed" }]).text).toBe("1 of 1 objection of the reviewer settled by a fix.");
  });
});
