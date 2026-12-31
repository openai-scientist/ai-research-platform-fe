import { describe, expect, it } from "vitest";

import type { BriefLine } from "../decision-summary";
import { dataBrief, good, hypothesisBrief, objectionCount, warn } from "./handoff-brief";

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

const text = (line: BriefLine) => (typeof line === "string" ? line : line.text);
const says = (brief: ReturnType<typeof dataBrief>, ask: string) => {
  const answer = brief.answers.find((a) => a.ask === ask);
  return answer && { ...answer, says: answer.says.map(text) };
};
const TRUST = "How far can we trust it?";
const OPEN = "What is still open?";

describe("dataBrief", () => {
  it("does not promise a final check on rows a test read already", () => {
    const got = dataBrief({ ...base, keptAside: 96, keptIsClean: true, keptWasRead: true });
    expect(says(got, TRUST)?.says).toEqual(["For a first look only. The rows kept aside were already looked at."]);
  });

  it("says what is handed over, what it explains and what is kept aside", () => {
    const got = dataBrief(base);
    expect(got.answers).toEqual([
      {
        ask: "What is handed over?",
        says: ["sleep, clean version 2: 480 rows, 7 columns.", "Cleaning removed 4 rows."],
      },
      {
        ask: "What will it explain?",
        says: ["reaction_ms."],
        note: "Not to be used as inputs: person_id.",
      },
      {
        ask: TRUST,
        says: [good("A result can be confirmed once, on 97 rows kept aside.")],
        note: "Those rows were counted before cleaning.",
      },
      { ask: OPEN, says: [good("Nothing was recorded.")] },
    ]);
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
    expect(says(got, TRUST)).toMatchObject({ says: ["A result can be confirmed once, on 96 rows kept aside."] });
    expect(says(got, TRUST)?.note).toBeUndefined();
    expect(says(got, OPEN)?.says).toEqual(["Values are missing in sleep_hours (14 rows) and screen_hours (9 rows)."]);
  });

  it("says a missing final check and counts every known limit", () => {
    const got = dataBrief({ ...base, noFinalCheck: true, gaps: ["g"], limitations: ["a", "b", "c", "d"] });
    expect(says(got, TRUST)?.says[0]).toMatch(/^For a first look only\. No rows/);
    expect(got.answers.at(-1)?.says).toEqual([warn("1 check not passed."), "4 known limits."]);
  });
});

describe("hypothesisBrief", () => {
  it("does not count an answer without a fix as settled", () => {
    const got = hypothesisBrief({
      question: "Does sleep help?",
      hypotheses: [{ sesoi: { value: 1, metric: "points" } }, { rival: true }],
      objections: [{ outcome: "limitation" }, { outcome: "disagree" }, { outcome: null }],
      reviewStale: false,
      limitations: 1,
    });
    expect(says(got, OPEN)?.says).toEqual([
      "1 reviewer objection not answered, 2 answered without a fix.",
      "1 known limit.",
    ]);
    expect(got.answers[0]).toEqual({
      ask: "What will be tested?",
      says: ["Does sleep help?"],
      note: "H1, against H2 as the other explanation.",
    });
    expect(got.answers[1].says).toEqual(["An effect of at least 1 point."]);
  });

  it("still tests the only hypothesis when it is called a rival", () => {
    const got = hypothesisBrief({
      question: "Does study time help?",
      hypotheses: [{ rival: true, sesoi: { value: 1, metric: "points" } }],
      objections: [],
      reviewStale: false,
      limitations: 0,
    });
    expect(got.answers[0].note).toBe("H1.");
    expect(got.answers[1].says).toEqual(["An effect of at least 1 point."]);
  });

  it("says what was answered when no objection is left open", () => {
    const got = hypothesisBrief({
      question: null,
      hypotheses: [{}],
      objections: [{ outcome: "limitation" }],
      reviewStale: false,
      limitations: 0,
    });
    expect(says(got, OPEN)?.says).toEqual(["1 reviewer objection answered without a fix."]);
  });

  it("has nothing open when every objection is fixed", () => {
    const got = hypothesisBrief({
      question: null,
      hypotheses: [{}],
      objections: [{ outcome: "fixed" }],
      reviewStale: true,
      limitations: 0,
    });
    expect(objectionCount([{ outcome: "fixed" }]).text).toBe("The reviewer raised 1 objection: 1 settled by a fix.");
    expect(says(got, OPEN)?.says).toEqual(["Nothing was recorded."]);
    expect(says(got, TRUST)?.says).toContain("The reviewer has not read the last changes.");
  });
});

describe("what the data can confirm", () => {
  it("promises no confirmation on data that is not ready for one", () => {
    const crossed = dataBrief({ ...base, confirms: false, splitsCases: true });
    expect(says(crossed, TRUST)?.says).toEqual([
      "For a first look only. Rows that belong together are on both sides of the split.",
    ]);
    expect(says(crossed, TRUST)?.note).toContain("keep whole cases aside");
    expect(says(dataBrief({ ...base, confirms: false }), TRUST)?.says[0]).toEqual(
      "For a first look only. The data does not pass every check a confirmation needs.",
    );
    // rows already read are the plainer reason
    expect(says(dataBrief({ ...base, confirms: false, keptWasRead: true }), TRUST)?.says[0]).toEqual(
      "For a first look only. The rows kept aside were already looked at.",
    );
  });
});
