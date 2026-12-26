import { createElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { parseImpact } from "../workflow/phase-5-treat/treat-model";
import {
  classifyDecisionMetric,
  deriveMetricConsequenceCallouts,
  formatDispositionLabel,
  isCleaningReviewContext,
  shouldExpandImpactByDefault,
} from "./decision-review-helpers";
import { type DockedDecisionSpec, SheetDecisionPanel, SheetGateBody } from "./sheet-decision-panel";

describe("decision-review helpers", () => {
  it("classifies preview metrics semantically and flags long column lists as wide", () => {
    expect(classifyDecisionMetric({ label: "Rows dropped", value: "12" })).toMatchObject({
      tone: "attention",
      wide: false,
    });
    expect(classifyDecisionMetric({ label: "Rows dropped", value: "0" })).toMatchObject({
      tone: "neutral",
      wide: false,
    });
    expect(classifyDecisionMetric({ label: "Findings resolved", value: "2" })).toMatchObject({
      tone: "complete",
    });
    expect(classifyDecisionMetric({ label: "New findings", value: "1" })).toMatchObject({
      tone: "attention",
    });
    expect(classifyDecisionMetric({ label: "Learns from data", value: "Yes (in-fold only)" })).toMatchObject({
      tone: "attention",
    });
    expect(classifyDecisionMetric({ label: "Columns", value: "pdays, campaign, previous" })).toMatchObject({
      wide: true,
    });
  });

  it("derives factual consequence callouts only for positive API counts", () => {
    const none = deriveMetricConsequenceCallouts([
      { label: "Rows dropped", value: "0" },
      { label: "New findings", value: "0" },
    ]);
    expect(none).toHaveLength(0);

    const callouts = deriveMetricConsequenceCallouts([
      { label: "Rows dropped", value: "14" },
      { label: "New findings", value: "2" },
      { label: "Learns from data", value: "Yes (in-fold only)" },
    ]);
    expect(callouts.map((c) => c.id)).toEqual(["rows-dropped", "new-findings", "learns-in-fold"]);
  });

  it("formats disposition labels and detects cleaning review contexts", () => {
    expect(formatDispositionLabel("consequence_of")).toBe("Predicted consequence");
    expect(formatDispositionLabel("undecidable")).toBe("Undecidable");
    expect(isCleaningReviewContext({ id: "treat-step-1" })).toBe(true);
    expect(isCleaningReviewContext({ id: "intake-seal-decision", kicker: "Steward · Intake" })).toBe(false);
  });

  it("expands compact impact by default when outcome is touched or new findings are predicted", () => {
    const withNew = parseImpact({
      findings: { new: [{ check: "missing", kind: "missing", columns: ["pdays"] }] },
      distributions: {
        a: { before: { n: 10 }, after: { n: 10 } },
        b: { before: { n: 10 }, after: { n: 10 } },
        c: { before: { n: 10 }, after: { n: 10 } },
      },
    });
    expect(shouldExpandImpactByDefault(withNew)).toBe(true);
  });
});

describe("SheetDecisionPanel and SheetGateBody cleaning review rendering", () => {
  const noop = () => undefined;

  it("renders structured evidence, Before/After impact, governance, and separation note when API data is present", () => {
    const impact = parseImpact({
      rows_before: 100,
      rows_after: 100,
      rows_changed: 40,
      cells_changed: 40,
      cells_to_missing: 40,
      cells_by_column: { pdays: 40 },
      distributions: {
        pdays: {
          before: { n: 100, missing: 0, mean: 400, sd: 480 },
          after: { n: 100, missing: 40, mean: 6.2, sd: 2.5 },
        },
      },
      findings: {
        gone: [{ check: "sentinel", kind: "end_code", columns: ["pdays"] }],
        new: [{ check: "missing", kind: "missing", columns: ["pdays"] }],
      },
    });

    const decision: DockedDecisionSpec = {
      id: "treat-step-1",
      kicker: "Data agent asks you · Treat",
      counter: "1 of 2",
      question: "Convert sentinel 999 in pdays to missing?",
      context: "Codebook defines 999 as not previously contacted.",
      governance: {
        mode: "guided",
        changeTier: "value",
        disposition: "treated_by",
        reversible: true,
        actor: "agent",
      },
      evidence: [
        {
          evidenceType: "documented",
          source: "bank-codebook.txt",
          summary: "999 means client was not previously contacted.",
        },
      ],
      impact,
      impactMeta: { part: "exploration" },
      consequences: {
        limitations: ["Missingness rate on pdays increases to 40%."],
      },
      options: [
        {
          id: "treat-approve",
          label: "Approve step",
          consequence: "Apply to working revision",
          recommended: true,
          onPick: noop,
        },
        { id: "treat-reject", label: "Reject step", consequence: "Leave unchanged", tone: "destructive", onPick: noop },
      ],
    };

    const html = renderToStaticMarkup(
      createElement(SheetGateBody, {
        header: createElement("h3", { id: "sheet-decision-title" }, decision.question),
        decision,
        canWrite: true,
        onHoverPreview: noop,
      }),
    );

    expect(html).toContain("Mode: Guided");
    expect(html).toContain("Tier: Value");
    expect(html).toContain("bank-codebook.txt");
    expect(html).toContain("Before / After impact");
    expect(html).toContain("missing +40");
    expect(html).toContain("Predicted new findings");
    expect(html).toContain("Missingness rate on pdays increases to 40%.");
    expect(html).toContain("Approval records authorization; it does not replace scientific evidence.");
    expect(html).toContain("Confirm selection");
  });

  it("preserves read-only restrictions and backward compatibility for metrics-only decisions", () => {
    const decision: DockedDecisionSpec = {
      id: "treat-step-2",
      kicker: "Data agent asks you · Treat",
      counter: "1 of 1",
      question: "Drop 5 duplicate rows?",
      metrics: [
        { label: "Rows dropped", value: "5" },
        { label: "Findings resolved", value: "1" },
      ],
      options: [
        { id: "approve", label: "Approve step", recommended: true, onPick: noop },
        { id: "reject", label: "Reject step", tone: "destructive", onPick: noop },
      ],
    };

    const gateHtml = renderToStaticMarkup(
      createElement(SheetGateBody, {
        header: createElement("h3", { id: "sheet-decision-title" }, decision.question),
        decision,
        canWrite: false,
        onHoverPreview: noop,
      }),
    );

    expect(gateHtml).toContain("Only the person who started this run or a Project Manager can confirm this decision.");
    expect(gateHtml).toContain("Drops 5 rows from the working revision.");
    expect(gateHtml).not.toContain("Evidence");

    const panelHtml = renderToStaticMarkup(
      createElement(SheetDecisionPanel, {
        decision,
        canWrite: false,
        onHoverPreview: noop,
      }),
    );

    expect(panelHtml).toContain("Only the person who started this run or a Project Manager can make this decision.");
    expect(panelHtml).toContain("Drop 5 duplicate rows?");
  });
});
