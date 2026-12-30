import { describe, expect, it } from "vitest";

import type { HandoverRow, ResearchReport } from "@/lib/api/services/fetch-research";

import { chancesOnce, changes, executionUse, limitsByStage, once, say, stageUse } from "./report-model";

describe("the words of the report", () => {
  it("leaves out codes and names of fields", () => {
    expect(say("The interval excludes zero. The rule reads: better_size_unclear (level: exploration).")).toBe(
      "The interval excludes zero. The rule reads: better · size unclear.",
    );
    expect(say("Question → Design: smallest difference that matters: dropped (by code)")).toBe(
      "Hypothesis → Design: smallest difference that matters: dropped",
    );
    expect(say("The question changed its meaning (done_when, refs) from version 1 to 2.")).toBe(
      "The question changed its meaning from version 1 to 2.",
    );
    expect(say("The sealed rows were already opened (EX-ED-07).")).toBe(
      "The rows kept aside were already opened in earlier work.",
    );
    expect(say("The 64 sealed rows were never opened.")).toBe("The 64 rows kept aside were not used in this run.");
    expect(say("2 papers rest on their abstract (p-1e291fb031ac, p-302f0b581358): read them.")).toBe(
      "2 papers rest on their abstract: read them.",
    );
    expect(say("design names it (in review (code:rival:threat-3)) and tests nothing.. Try it...")).toBe(
      "Design names it (in review) and tests nothing. Try it...",
    );
    expect(say("doi:10.1109/x: supports it")).toBe("doi:10.1109/x: supports it");
  });

  it("gives the chance to find a difference in plain words, once", () => {
    expect(
      say(
        "Power to find 1: 18% (11% if the sealed rows are noisier), against a target of 80%: the design is not adequate; the smallest effect it finds 80% of the time is 2.18.",
      ),
    ).toBe(
      "The test finds a difference of 1 about 18 times in 100; the aim was 80. Only a difference of about 2.18 or more is found that often.",
    );
    const line = (power: number) => ({
      text: `The plan expected a standard error of 0.6739 and power 18% at 1; the results measured a standard error of 0.5 and power ${power}% (normal approximation); a result that passed would exaggerate the size 1.4 times (normal approximation).`,
    });
    expect(chancesOnce([line(64.1), { text: "Other." }, line(42)]).map((x) => x.text)).toEqual([
      "The chance to find a difference of 1, worked out again from the results, is about 42 to 64 in 100, depending on the comparison. The plan expected 18.",
      "Other.",
    ]);
  });

  it("says once what two designs share, under both tags", () => {
    expect(
      once([
        { text: "H1: Study of sleep: The plan may not fit it." },
        { text: "H2: Study of sleep: The plan may not fit it." },
        { text: "The study changed.", unsourced: true },
      ]).map((s) => [s.tags, s.text, s.unsourced]),
    ).toEqual([
      [["H1", "H2"], "The plan may not fit it.", false],
      [[], "The study changed.", true],
    ]);
  });
});

describe("between two stages", () => {
  it("counts what was kept and lists the rest, the changes first", () => {
    const row = (state: string, what: string, extra: Partial<HandoverRow> = {}): HandoverRow => ({
      kind: "field",
      what,
      given: null,
      received: null,
      state,
      why: null,
      ...extra,
    });
    const found = changes([
      row("kept", "outcome"),
      row("check passed", "age is known"),
      row("dropped", "action if the answer is A", { given: "Include it.", why: "by code" }),
      row("dropped", "action if the answer is A", { given: "Include it." }),
      row("changed", "direction", { given: "> 0", received: "increase", why: "Design recorded the value as x" }),
      row("unclear", "outcome: score", { received: "read in look-5c25" }),
    ]);
    expect(found.kept).toBe(2);
    expect(found.changed.map((c) => [c.label, c.what, c.given, c.received, c.why])).toEqual([
      ["Changed", "Direction", "> 0", "increase", null],
      ["Dropped", "What to do if the answer is yes", "Include it.", null, null],
      ["Check it", "Outcome: score", null, null, null],
    ]);
  });
});

describe("the stages", () => {
  it("says what a stage is worth, or that it is still open", () => {
    expect(stageUse("data", "exploration", true)?.label).toBe("In progress");
    expect(stageUse("execution", "exploration", false)?.label).toBe("Lead, not proof");
    expect(stageUse("execution", "not_usable", false)?.label).toBe("No conclusion");
  });
});

describe("the limits", () => {
  it("groups them by the stage that wrote them down, once each, the nearest to the answer first", () => {
    const report = {
      limitations: {
        rows: [
          { source: "plan", text: "No copies. 4 rows look the same.", born: "data" },
          { source: "dry_run", text: "No copies.", born: "design" },
          { source: "plan", text: "The sealed rows were opened.", born: "design" },
          { source: "level", text: "The sealed rows were opened.", born: "question" },
          {
            source: "question",
            text: "Challenge point 0 on, not resolved: The margin is too strong.",
            born: "question",
          },
        ],
      },
      first_screen: { answer: [], stages: [{ kind: "execution", made: true, usable_for: "exploration" }] },
    } as unknown as ResearchReport;
    expect(executionUse(report)).toBe("exploration");
    expect(limitsByStage(report)).toEqual([
      { title: "From the plan", items: ["The rows kept aside were opened."] },
      {
        title: "From the question and the papers read",
        items: ["A reviewer's point is still open: The margin is too strong."],
      },
      { title: "From the data", items: ["4 rows look the same."] },
    ]);
    // a confirmed answer is no lead, whatever the development rows are worth
    report.first_screen.answer = [{ answer: "holds", level: "confirmation" }] as never;
    expect(executionUse(report)).toBe("confirmation");
  });
});
