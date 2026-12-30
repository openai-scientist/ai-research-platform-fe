import type { ImpactEvidenceRef, ImpactProvenance } from "../workflow/phase-5-treat/impact-view-helpers";
import type { FindingRef, ImpactSummary } from "../workflow/phase-5-treat/treat-model";

export type DecisionEvidenceItem = ImpactEvidenceRef;

export interface DecisionConsequenceForecast {
  resolved?: readonly FindingRef[];
  predictedNew?: readonly FindingRef[];
  limitations?: readonly string[];
  assumptionBased?: boolean;
  note?: string | null;
}

export interface DecisionGovernanceMeta {
  mode?: "guided" | "together" | "auto" | string;
  changeTier?: "format" | "value" | "rows" | "outcome" | string;
  disposition?: "open" | "treated_by" | "kept" | "signal" | "rejected" | "undecidable" | "consequence_of" | string;
  reversible?: boolean | null;
  actor?: string | null;
  requiresReason?: boolean;
}

export interface DecisionImpactMeta {
  beforeLabel?: string;
  afterLabel?: string;
  part?: "exploration" | "all";
  locality?: Record<string, unknown> | null;
  provenance?: ImpactProvenance | null;
}

export interface ClassifiedMetric {
  label: string;
  value: string;
  tone: "neutral" | "attention" | "complete";
  wide: boolean;
}

export interface MetricConsequenceCallout {
  id: string;
  text: string;
  tone: "attention" | "info";
}

function parseLeadingPositiveInt(value: string): number | null {
  const cleaned = value.trim().replaceAll(",", "");
  if (!/^\d+$/.test(cleaned)) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? num : null;
}

/** Classifies API preview metrics for semantic emphasis and responsive layout without fabricating values. */
export function classifyDecisionMetric(metric: { label: string; value: string }): ClassifiedMetric {
  const labelLower = metric.label.trim().toLowerCase();
  const valueLower = metric.value.trim().toLowerCase();
  const positiveCount = parseLeadingPositiveInt(metric.value);

  let tone: ClassifiedMetric["tone"] = "neutral";
  if (
    (labelLower.includes("rows dropped") ||
      labelLower.includes("new findings") ||
      labelLower.includes("cells to missing") ||
      labelLower.includes("became missing") ||
      labelLower.includes("unclassified")) &&
    positiveCount !== null
  ) {
    tone = "attention";
  } else if (labelLower.includes("learns from data")) {
    tone = valueLower.includes("yes") || valueLower.includes("in-fold") ? "attention" : "complete";
  } else if (labelLower.includes("findings resolved") && positiveCount !== null) {
    tone = "complete";
  }

  const wide = metric.value.trim().length > 18 || metric.value.includes(",");
  return {
    label: metric.label,
    value: metric.value,
    tone,
    wide,
  };
}

/** Extracts factual predicted-consequence callouts strictly from positive numbers already present in API metrics. */
export function deriveMetricConsequenceCallouts(
  metrics: readonly { label: string; value: string }[] | undefined,
): MetricConsequenceCallout[] {
  if (!metrics || metrics.length === 0) return [];
  const out: MetricConsequenceCallout[] = [];

  for (const metric of metrics) {
    const labelLower = metric.label.trim().toLowerCase();
    const valueLower = metric.value.trim().toLowerCase();
    const count = parseLeadingPositiveInt(metric.value);

    if (labelLower.includes("new findings") && count !== null) {
      out.push({
        id: "new-findings",
        tone: "attention",
        text: `Forecast predicts ${metric.value.trim()} new ${count === 1 ? "finding" : "findings"}; approving records ${count === 1 ? "it" : "them"} as an accepted consequence of this step.`,
      });
    } else if (labelLower.includes("rows dropped") && count !== null) {
      out.push({
        id: "rows-dropped",
        tone: "attention",
        text: `Drops ${metric.value.trim()} ${count === 1 ? "row" : "rows"} from the data you can see. Any rows kept aside go through the same step, so the final count can be higher.`,
      });
    } else if (
      labelLower.includes("learns from data") &&
      (valueLower.includes("yes") || valueLower.includes("in-fold"))
    ) {
      out.push({
        id: "learns-in-fold",
        tone: "info",
        text: "Learns from other rows — stays out of the clean table and is fitted inside each fold.",
      });
    }
  }

  return out;
}

export function formatDispositionLabel(disposition?: string): string | null {
  if (!disposition) return null;
  const normalized = disposition.trim().toLowerCase();
  if (!normalized) return null;
  const labels: Record<string, string> = {
    open: "Open",
    treated_by: "Treated by step",
    kept: "Kept (limitation)",
    signal: "Valid signal",
    rejected: "Rejected",
    undecidable: "Undecidable",
    consequence_of: "Predicted consequence",
  };
  return labels[normalized] ?? normalized.replaceAll("_", " ");
}

export function isCleaningReviewContext(input: {
  id: string;
  kicker?: string;
  counter?: string;
  impact?: ImpactSummary | null;
  governance?: DecisionGovernanceMeta | null;
  consequences?: DecisionConsequenceForecast | null;
}): boolean {
  if (input.impact || input.governance || input.consequences) return true;
  if (input.id.startsWith("treat-")) return true;
  const hay = `${input.kicker ?? ""} ${input.counter ?? ""}`.toLowerCase();
  return hay.includes("treat") || hay.includes("approve step") || hay.includes("propose step") || hay.includes("clean");
}

/** Decides whether an embedded ImpactView inside a narrow decision tray should start expanded. */
export function shouldExpandImpactByDefault(impact: ImpactSummary): boolean {
  return (
    impact.outcomeTouched ||
    impact.findingsNew.length > 0 ||
    (impact.distributions.length <= 2 && impact.cellsByColumn.length <= 4)
  );
}
