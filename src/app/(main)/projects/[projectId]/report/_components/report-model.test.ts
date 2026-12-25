import { describe, expect, it } from "vitest";

import type { HandoverRow, ResearchReport } from "@/lib/api/services/fetch-research";
import type { StageRun } from "@/lib/api/services/stage-runs";

import { changes, limitsByTheme, once, openStages, say, stageUse } from "./report-model";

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
  it("does not call a stage done while its newest run is open", () => {
    const run = (kind: string, started_at: string, finished_at: string | null) =>
      ({ workspace: { id: kind, kind, name: kind }, started_at, finished_at }) as unknown as StageRun;
    const open = openStages([
      run("data", "2026-12-25T01:00:00Z", null),
      run("execution", "2026-12-24T01:00:00Z", null),
      run("execution", "2026-12-24T09:00:00Z", "2026-12-24T10:00:00Z"),
    ]);
    expect([...open]).toEqual(["data"]);
    expect(stageUse("data", "exploration", open.has("data"))?.label).toBe("In progress");
    expect(stageUse("execution", "exploration", open.has("execution"))?.label).toBe("Lead, not proof");
  });
});

describe("the limits", () => {
  it("groups them by theme, once each", () => {
    const report = {
      limitations: {
        rows: [
          { source: "plan", text: "No copies. 4 rows look the same.", theme: "read it as written: no theme fits" },
          { source: "dry_run", text: "No copies.", theme: "the unit of observation and repeated rows" },
          {
            source: "plan",
            text: "The sealed rows were opened.",
            theme: "the sealed rows: exploration, not confirmation",
          },
          {
            source: "level",
            text: "The sealed rows were opened.",
            theme: "the sealed rows: exploration, not confirmation",
          },
        ],
      },
    } as unknown as ResearchReport;
    expect(limitsByTheme(report)).toEqual([
      { title: "Why this is a lead, not proof", items: ["The rows kept aside were opened."] },
      { title: "Other limits", items: ["4 rows look the same."] },
    ]);
  });
});
