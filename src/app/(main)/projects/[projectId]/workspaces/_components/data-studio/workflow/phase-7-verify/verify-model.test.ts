import { describe, expect, it } from "vitest";

import type { CompareVersionsResult } from "@/lib/api/services/dsw";

import {
  englishVerdict,
  limitsBesideVerification,
  plainVerdict,
  splitLabel,
  unlistedNotes,
  viewCompare,
  viewCondition,
  viewLimitations,
  viewVerification,
} from "./verify-model";

describe("viewCondition", () => {
  it("reads findings, steps, rebuild and rerun details", () => {
    const findings = viewCondition({
      name: "findings",
      holds: false,
      fixed: 2,
      signal: 1,
      rejected: 0,
      unknown: 3,
      errors_unfixed: ["f1"],
      not_rechecked: [],
    });
    expect(findings.facts.find((f) => f.label === "Fixed by a step")?.value).toBe("2");
    expect(findings.problems).toHaveLength(1);

    const steps = viewCondition({
      name: "steps",
      holds: false,
      steps: 2,
      failing: [{ step: "s2", reason: "no_locality_pass" }],
      changes: [
        { rows_dropped: 3, cells_changed: 10, columns_dropped: ["a"], columns_added: [] },
        { rows_dropped: 1, cells_changed: 5, columns_dropped: [], columns_added: [] },
      ],
    });
    expect(steps.facts.find((f) => f.label === "Rows dropped")?.value).toBe("4");
    expect(steps.problems[0]).toContain("no locality pass");

    const rebuild = viewCondition({
      name: "rebuild",
      holds: true,
      recorded_sha256: "a".repeat(64),
      rebuilt_sha256: "a".repeat(64),
      recipe_matches: true,
      tier1_matches: true,
    });
    expect(rebuild.facts.find((f) => f.label === "Output checksum matches record")?.value).toBe("Yes");

    const rerun = viewCondition({
      name: "rerun",
      holds: false,
      findings_tier2: 1,
      new_unhandled: [{ check: "missing", kind: "disguised_missing", columns: ["x"] }],
    });
    expect(rerun.problems[0]).toContain("on x");
  });

  it("keeps unknown condition names readable", () => {
    expect(viewCondition({ name: "new_rule", holds: true }).title).toBe("new rule");
  });
});

describe("verification", () => {
  it("states clean tone, failing conditions and limitation kinds", () => {
    const view = viewVerification({
      clean: false,
      label: "Chưa sạch v2: x; changed: 1 rows dropped",
      rebuilt_sha256: null,
      conditions: [
        { name: "rebuild", holds: false, error: "boom" },
        { name: "rerun", holds: true },
      ],
      limitations: [
        { kind: "coverage", error: "leakage", name: "Leakage" },
        { kind: "limitation", limitation: "code_step_rebuild_only", text: "Code step" },
        { kind: "finding", id: "f", check: "missing", finding: "x", columns: ["a"], note: "chưa kiểm lại" },
      ],
    });
    expect(view.tone).toBe("needs_you");
    expect(view.failing).toEqual(["Rebuilds from the source"]);
    expect(view.limitations.map((l) => l.kind)).toEqual(["coverage", "limitation", "finding"]);
    expect(viewLimitations([{ kind: "mystery" }])[0].kind).toBe("other");
  });

  it("names the issue that was kept and the step that was left open", () => {
    const [kept, open, bare] = viewLimitations([
      {
        kind: "limitation",
        limitation: "kept_as_is",
        text: "rows that repeat another row exactly in the table, kept as it is: They may be distinct records.",
      },
      {
        kind: "limitation",
        limitation: "phase_exit_unmet",
        text: "Intake: a seal over rows that change along the file keeps their order, or says why (not known yet: not settled: student_id) (not met when the study moved to Understand)",
      },
      { kind: "limitation", limitation: "phase_exit_unmet" },
    ]);
    expect(kept).toMatchObject({
      title: "Rows that repeat another row exactly: kept as found",
      reason: "They may be distinct records.",
    });
    expect(open.title).toBe(
      "The data changes along the file (student_id), so check that the rows kept aside are like the rest",
    );
    expect(bare.title).toBe("An earlier step was left with something open");
  });

  it("leaves out the notes the list of limitations says already", () => {
    const listed = [{ title: "Values far from all the others in sleep_hours: kept as found" }];
    expect(
      unlistedNotes(
        [
          { why: "values far from all the others in sleep_hours, kept as it is: Could be valid." },
          { why: "values far from all the others in absences, kept as it is: Could be valid." },
          { reason: "one row per student was not checked" },
          {},
        ],
        listed,
      ),
    ).toHaveLength(2);
  });

  it("splits the label tail", () => {
    expect(splitLabel("Sạch v1 theo bộ kiểm tra s, còn 2 giới hạn; changed: 0 rows dropped")).toEqual({
      headline: "Sạch v1 theo bộ kiểm tra s, còn 2 giới hạn",
      changed: "changed: 0 rows dropped",
    });
    expect(splitLabel("plain").changed).toBeNull();
  });
});

describe("viewCompare", () => {
  it("reads the four answers", () => {
    const result = {
      a: "a",
      b: "b",
      steps: { a: [], b: ["to_missing(age; {})"] },
      impact: { rows_dropped: 2, cells_changed: 4, findings: { gone: [], new: [] } },
      why: [
        {
          side: "b",
          step: "s1",
          reason: "codes",
          findings: [{ id: "f", check: "missing", kind: "disguised", columns: ["age"] }],
        },
      ],
      who: [{ side: "b", step: "s1", proposed_by: "agent", reviewer: "u1", review_reason: "ok" }],
      text: ["one", "two"],
    };
    const view = viewCompare(result as unknown as CompareVersionsResult);
    expect(view.onlyInB).toEqual(["to_missing(age; {})"]);
    expect(view.impact.rowsDropped).toBe(2);
    expect(view.why[0].findings[0].columns).toEqual(["age"]);
    expect(view.who[0].reviewer).toBe("u1");
    expect(view.text).toHaveLength(2);
  });
});

describe("englishVerdict", () => {
  it("renders both backend forms", () => {
    expect(englishVerdict("Sạch v3 theo bộ kiểm tra 1.2, còn 4 giới hạn; changed: x")).toBe(
      "Clean v3 by check suite 1.2, 4 limitations remain",
    );
    expect(englishVerdict("Sạch v1 theo bộ kiểm tra s, còn 1 giới hạn")).toContain("1 limitation remains");
    expect(englishVerdict("Chưa sạch v2: chưa đạt rebuild", ["a"])).toBe(
      "Checks still open on v2: 1 condition not met",
    );
    expect(englishVerdict("something else")).toBeNull();
  });

  it("does not call a version with open checks unclean", () => {
    expect(plainVerdict("Not clean v2: not met rerun (seed differs); changed: rows")).toBe(
      "Checks still open on v2: not met rerun (seed differs)",
    );
    expect(plainVerdict("Clean v3 by checks 1.2, 4 limitations left")).toBe(
      "Clean v3 by checks 1.2, 4 limitations left",
    );
  });
});

describe("limitsBesideVerification", () => {
  const exit = "Understand: where the data came from is settled (not known yet: not concluded on: domain)";
  const crossed = "rows of one case are both among the rows set aside and among the others";
  const verified = [
    { kind: "finding", id: "finding-1", finding: "exact_duplicates" },
    { kind: "coverage", error: "label_errors", name: "Label errors" },
    { kind: "limitation", id: "l-1", text: `${exit} (not met when the study moved to Survey)` },
    { kind: "limitation", id: "l-2", text: crossed },
  ];
  const published = [
    { code: "unknown_findings", text: "The cause of 1 finding is still unknown", findings: ["finding-1"] },
    { code: "phase_exit_unmet", text: `open when the study moved on (1): ${exit}`, conditions: [exit] },
    { code: "unchecked_errors", text: "1 kinds of error not checked (Label errors)", kinds: ["label_errors"] },
    { code: "recorded_limitation", text: crossed },
    { code: "level_held_back", text: `ready for analysis, not for confirmation: ${crossed}` },
    { code: "parent_superseded", text: "a newer version was published" },
    { code: "recorded_limitation", text: "Nobody said for sure when this was measured: class" },
  ];

  it("counts a limit told by both lists once", () => {
    expect(limitsBesideVerification(published, verified, true).map((l) => l.text)).toEqual([
      "Nobody said for sure when this was measured: class",
    ]);
    expect(limitsBesideVerification(published, verified).map((l) => l.text)).toContain("a newer version was published");
  });

  it("keeps a limit the verification does not hold", () => {
    expect(limitsBesideVerification(published, [], true)).toHaveLength(5);
  });
});
