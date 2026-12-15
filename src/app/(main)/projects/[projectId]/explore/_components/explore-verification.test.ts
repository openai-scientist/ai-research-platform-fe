import { describe, expect, it } from "vitest";

import { exploreStepSchema } from "@/lib/api/services/fetch-explore";

import { isAuthorizedMetricSelection, matchesClarificationSources } from "./explore-verification";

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
  const provenance = step.provenance;
  if (!provenance) throw new Error("Expected source snapshot");
  it("allows only matching selected versions and explicit resources after reload", () => {
    expect(matchesClarificationSources(step, ["v"], { v: ["sales"] })).toBe(true);
    expect(matchesClarificationSources(step, ["v"], { v: ["other"] })).toBe(false);
    expect(matchesClarificationSources(step, ["v"], {})).toBe(false);
    expect(matchesClarificationSources(step, ["other"], {})).toBe(false);
    expect(matchesClarificationSources({ ...step, provenance: null }, ["v"], {})).toBe(false);
  });
  it("fails closed for a matching implicit package because current resource hashes and scope are unavailable", () => {
    const implicit = {
      ...step,
      provenance: {
        ...provenance,
        selected_sources: [
          { dataset_version_id: "v", resource_name: "sales", sha256: "hash-1" },
          { dataset_version_id: "v", resource_name: "customers", sha256: "hash-2" },
        ],
      },
    };
    expect(matchesClarificationSources(implicit, ["v"], {})).toBe(false);
    expect(matchesClarificationSources(implicit, ["v"], { v: ["sales"] })).toBe(false);
  });
  it("only accepts a column listed for the exact authorized loaded source", () => {
    const withLoaded = {
      ...step,
      provenance: { ...provenance, loaded_sources: [{ source_id: "v:sales", columns: ["value_usd"] }] },
    };
    expect(isAuthorizedMetricSelection(withLoaded, "v:sales", "value_usd")).toBe(true);
    expect(isAuthorizedMetricSelection(withLoaded, "v:sales", "private_column")).toBe(false);
    expect(isAuthorizedMetricSelection(withLoaded, "v:other", "value_usd")).toBe(false);
    expect(isAuthorizedMetricSelection({ ...step, provenance: null }, "v:sales", "value_usd")).toBe(false);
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
