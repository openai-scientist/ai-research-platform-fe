import { describe, expect, it } from "vitest";

import { exploreStepSchema } from "@/lib/api/services/fetch-explore";

import { matchesClarificationSources } from "./explore-verification";

describe("clarification source snapshot", () => {
  const step = exploreStepSchema.parse({
    id: "s",
    session_id: "a",
    question: "profit",
    status: "ok",
    created_at: "now",
    created_by: "u",
    provenance: {
      selected_sources: [{ dataset_version_id: "v", resource_name: "sales" }],
      loaded_sources: [],
      used_sources: null,
      execution_source_evidence: "unavailable",
      constraints: {},
      df_version: null,
    },
  });
  it("allows only matching selected versions and explicit resources after reload", () => {
    expect(matchesClarificationSources(step, ["v"], { v: ["sales"] })).toBe(true);
    expect(matchesClarificationSources(step, ["v"], { v: ["other"] })).toBe(false);
    expect(matchesClarificationSources(step, ["v"], {})).toBe(false);
    expect(matchesClarificationSources(step, ["other"], {})).toBe(false);
    expect(matchesClarificationSources({ ...step, provenance: null }, ["v"], {})).toBe(false);
  });
  it("retains block checks on parsed reports", () => {
    const parsed = exploreStepSchema.parse({
      ...step,
      error_code: "REPORT_TIMEOUT",
      report: {
        title: "Report",
        summary: "",
        blocks: [
          {
            type: "table",
            evidence: { chart_unavailable: true },
            verification: {
              status: "unverified",
              reasons: [],
              checks: [
                { code: "output", status: "pass", reason: "matches" },
                { code: "source_usage", status: "unverified", reason: "unknown" },
              ],
            },
          },
        ],
      },
    });
    expect(parsed.report?.blocks[0].verification?.checks.map((check) => check.status)).toEqual(["pass", "unverified"]);
    expect(parsed.error_code).toBe("REPORT_TIMEOUT");
    const block = parsed.report?.blocks[0];
    expect(block?.type === "table" && block.evidence?.chart_unavailable).toBe(true);
  });
});
