import { describe, expect, it } from "vitest";

import type { StudioSummaryDiagnose, StudioSummaryDiagnoseFinding } from "@/lib/api/services/dsw/studio-summary";

import { plainCheckName } from "./check-names";
import {
  countFacts,
  findingName,
  isTableWide,
  outcomeEvidence,
  outcomeHeadline,
  plainReason,
  problemSummary,
} from "./finding-summary";

describe("a finding in words", () => {
  it("prefers a known kind over the name the agent gave its check", () => {
    expect(findingName({ check: "agent:Feature label normalization check", kind: "label_error_screen" })).toBe(
      "Labels that may be wrong",
    );
    expect(findingName({ check: "agent:Repeated person identifiers", kind: "repeated_units" })).toBe(
      "Repeated person identifiers",
    );
  });

  it("tells a finding about the table from one about a few columns", () => {
    const six = ["a", "b", "c", "d", "e", "f"];
    expect(isTableWide({ check: "exact_duplicates", columns: ["a", "b"] }, 7)).toBe(true);
    expect(isTableWide({ check: "x", columns: six }, 7)).toBe(true);
    expect(isTableWide({ check: "x", columns: ["a", "b"] }, 3)).toBe(false);
    expect(isTableWide({ check: "x", columns: [] }, 7)).toBe(true);
  });

  it("names the counts it can and leaves the rest out", () => {
    expect(countFacts({ n_rows: 1484, n_duplicates: 4, n_only_in_copies: 4, levels: { a: 1 } })).toEqual([
      { label: "Duplicate rows", value: "4" },
      { label: "Rows checked", value: "1,484" },
    ]);
  });
});

const diagnose = (...items: StudioSummaryDiagnoseFinding[]): StudioSummaryDiagnose => ({
  groups: { labels: items.slice(0, 2), other: items },
  total: 0,
  classified: 0,
  open: 0,
  other_results: 0,
  signals: 0,
  treated: 0,
});

const relation = (column: string) => ({
  id: `rel-${column}`,
  check: "outcome_relation",
  kind: "outcome_association",
  columns: [column, "score"],
});
const reference = {
  id: "ref",
  check: "leakage",
  kind: "leakage_reference",
  columns: ["score"],
  statistics: {
    columns: {
      group: { values: { effect: "epsilon_squared", n: 256, p_adjusted: 0.36, value: -0.0007 } },
      hours: { values: { effect: "spearman_rho", n: 256, p_adjusted: 0.0001, value: -0.53 } },
      unread: { values: null },
    },
    skipped: [{ column: "student_id", reason: "identifier" }],
  },
};

describe("problemSummary", () => {
  it("counts only what needs a decision, once each", () => {
    const got = problemSummary(
      diagnose(
        { id: "a", check: "label_variants", kind: "label_variant", columns: ["group"] },
        { id: "b", check: "label_variants", kind: "clear", columns: ["student_id"] },
        { id: "c", check: "label_variants", kind: "label_variant", columns: ["group", "city"], source: "rejected" },
        { id: "d", check: "exact_duplicates", kind: "duplicate_rows", columns: ["student_id", "city", "group"] },
        relation("hours"),
        reference,
      ),
      6,
    );
    // the duplicate rows are one finding about the table, not one per column
    expect(got).toEqual({
      columns: 1,
      byCheck: [
        { name: "Different spellings of one label", count: 1 },
        { name: "Duplicate rows", count: 1 },
      ],
    });
  });
});

describe("outcomeEvidence", () => {
  it("reads every compared column, linked ones first", () => {
    const got = outcomeEvidence(diagnose(relation("hours"), reference), "score");
    expect(got?.rows).toBe(256);
    expect(got?.links.map((l) => [l.column, l.linked, l.strength])).toEqual([
      ["hours", true, "Strong"],
      ["group", false, "Very weak"],
    ]);
    expect(got?.notCompared).toEqual([{ column: "student_id", reason: "identifier" }]);
    expect(got && outcomeHeadline(got)).toBe("1 of 2 columns show a link with score");
  });

  it("leaves out a column that only names a record", () => {
    const got = outcomeEvidence(diagnose(relation("hours"), reference), "score", new Set(["group"]));
    expect(got && outcomeHeadline(got)).toBe("1 of 1 column shows a link with score");
    expect(got?.notCompared.map((item) => item.column)).toEqual(["student_id", "group"]);
  });

  it("says nothing when the run recorded no relation", () => {
    expect(outcomeEvidence(diagnose(relation("hours")), "score")).toBeNull();
    expect(outcomeEvidence(diagnose(reference), null)).toBeNull();
    expect(outcomeEvidence(null, "score")).toBeNull();
  });
});

describe("plain words", () => {
  it("drops who ran a check from its name and its reason", () => {
    expect(plainCheckName("agent:Text label normalization check")).toBe("Text label normalization check");
    expect(plainCheckName("exact_duplicates")).toBe("Duplicate rows");
    expect(plainReason("agent:assistant: Nothing merged.")).toBe("Nothing merged.");
  });
});
