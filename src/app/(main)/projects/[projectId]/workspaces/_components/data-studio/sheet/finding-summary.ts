import {
  isActionableDiagnoseFinding,
  type StudioSummaryDiagnose,
  type StudioSummaryDiagnoseFinding,
} from "@/lib/api/services/dsw/studio-summary";

import { stripInternalIdsFromCopy } from "../timeline-reducer";

/** Every recorded check result once: a result can sit in more than one group of the summary. */
function recordedResults(diagnose: StudioSummaryDiagnose | null | undefined): StudioSummaryDiagnoseFinding[] {
  const seen = new Set<string>();
  return Object.values(diagnose?.groups ?? {})
    .flat()
    .filter((item) => {
      const key = item.id ?? `${item.check}:${item.kind}:${(item.columns ?? []).join(",")}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** What the checks found that needs a decision, apart from what they only recorded about the outcome or found clear. */
export function problemSummary(diagnose: StudioSummaryDiagnose | null | undefined) {
  const problems = recordedResults(diagnose).filter(isActionableDiagnoseFinding);
  const checks = new Map<string, number>();
  for (const item of problems) {
    const key = item.check || item.kind || "other";
    checks.set(key, (checks.get(key) ?? 0) + 1);
  }
  return {
    columns: new Set(problems.flatMap((item) => item.columns ?? [])).size,
    byCheck: [...checks].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count),
  };
}

export interface OutcomeLink {
  column: string;
  measure: "rho" | "epsilon" | "v" | "other";
  value: number;
  /** Above what chance alone gives, as the run recorded it. */
  linked: boolean;
  strength: "Very weak" | "Weak" | "Moderate" | "Strong" | null;
}

export interface OutcomeEvidence {
  outcome: string;
  /** Rows the relations were read on. */
  rows: number | null;
  links: OutcomeLink[];
  notCompared: { column: string; reason: string }[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const LIMITS = { rho: [0.1, 0.3, 0.5], v: [0.1, 0.3, 0.5], epsilon: [0.01, 0.06, 0.14] } as const;
const STRENGTHS = ["Very weak", "Weak", "Moderate", "Strong"] as const;

function measureOf(effect: unknown): OutcomeLink["measure"] {
  const name = String(effect);
  if (/spearman|pearson|rho/.test(name)) return "rho";
  if (/epsilon/.test(name)) return "epsilon";
  if (/cramer/.test(name)) return "v";
  return "other";
}

/** How each column relates to the outcome, read from what the run itself recorded on the exploration rows. */
export function outcomeEvidence(
  diagnose: StudioSummaryDiagnose | null | undefined,
  outcome: string | null | undefined,
): OutcomeEvidence | null {
  if (!outcome) return null;
  const results = recordedResults(diagnose).filter((item) => item.columns?.includes(outcome));
  const reference = results.findLast((item) => item.kind === "leakage_reference");
  const columns = reference?.statistics?.columns;
  if (!isRecord(columns)) return null;

  const above = new Set(
    results
      .filter((item) => item.kind === "outcome_association")
      .flatMap((item) => item.columns ?? [])
      .filter((column) => column !== outcome),
  );
  const compared = results.some((item) => item.check === "outcome_relation");

  let rows: number | null = null;
  const links: OutcomeLink[] = [];
  for (const [column, entry] of Object.entries(columns)) {
    const test = isRecord(entry) ? entry.values : null;
    if (!isRecord(test) || typeof test.value !== "number") continue;
    if (typeof test.n === "number") rows = Math.max(rows ?? 0, test.n);
    const measure = measureOf(test.effect);
    const size = Math.abs(test.value);
    links.push({
      column,
      measure,
      value: test.value,
      linked: compared ? above.has(column) : typeof test.p_adjusted === "number" && test.p_adjusted < 0.05,
      strength: measure === "other" ? null : STRENGTHS[LIMITS[measure].filter((limit) => size >= limit).length],
    });
  }
  if (links.length === 0) return null;
  links.sort((a, b) => Number(b.linked) - Number(a.linked) || Math.abs(b.value) - Math.abs(a.value));

  const skipped = Array.isArray(reference?.statistics?.skipped) ? reference.statistics.skipped : [];
  return {
    outcome,
    rows,
    links,
    notCompared: skipped
      .filter(isRecord)
      .map((item) => ({ column: String(item.column ?? ""), reason: String(item.reason ?? "").replaceAll("_", " ") }))
      .filter((item) => item.column),
  };
}

/** "3 of 4 columns move with final_score" */
export function outcomeHeadline({ outcome, links }: OutcomeEvidence): string {
  const linked = links.filter((link) => link.linked).length;
  if (linked === 0) return `No column shows a clear link with ${outcome}`;
  return `${linked} of ${links.length} ${links.length === 1 ? "column shows" : "columns show"} a link with ${outcome}`;
}

const CHECK_NAMES: Record<string, string> = {
  mcd: "Unusual rows across several columns",
  isolation_forest: "Unusual rows",
  sorted_by_outcome: "Rows sorted by the outcome",
  key_candidates: "Columns that identify a record",
  structured_text: "Text with a fixed pattern",
  label_variants: "Different spellings of one label",
  exact_duplicates: "Duplicate rows",
  change_points: "Sudden change along the rows",
  out_of_range: "Values out of range",
  missing_word: "Words that stand for a missing value",
  outcome_relation: "Relation to the outcome",
  outcome_association: "Relation to the outcome",
  outcome_profile: "Distribution of the outcome",
  leakage: "Columns that give the outcome away",
};

/** A check's name in words, without who ran it. */
export function plainCheckName(raw: string | null | undefined): string {
  const name = (raw ?? "").replace(/^agent:\s*/i, "").trim();
  if (!name) return "Check result";
  return CHECK_NAMES[name] ?? name.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());
}

/** A recorded reason without the "agent:assistant:" it is filed under. */
export function plainReason(text: string): string {
  return stripInternalIdsFromCopy(text.replace(/^(?:agent:)?(?:assistant|critic|data agent):\s*/i, ""));
}
