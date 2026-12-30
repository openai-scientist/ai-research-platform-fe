import {
  isActionableDiagnoseFinding,
  type StudioSummaryDiagnose,
  type StudioSummaryDiagnoseFinding,
} from "@/lib/api/services/dsw/studio-summary";

import { stripInternalIdsFromCopy } from "../timeline-reducer";
import { plainCheckName } from "./check-names";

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
export function problemSummary(diagnose: StudioSummaryDiagnose | null | undefined, totalColumns: number) {
  const problems = recordedResults(diagnose).filter(isActionableDiagnoseFinding);
  const checks = new Map<string, number>();
  for (const item of problems) {
    const name = findingName(item);
    checks.set(name, (checks.get(name) ?? 0) + 1);
  }
  return {
    columns: new Set(problems.flatMap((item) => (isTableWide(item, totalColumns) ? [] : (item.columns ?? [])))).size,
    byCheck: [...checks].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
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
  /** Columns that only name a record: they are no candidate for a link, even where one was computed. */
  identifiers: ReadonlySet<string> = new Set(),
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
    if (!isRecord(test) || typeof test.value !== "number" || identifiers.has(column)) continue;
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
    notCompared: [
      ...skipped
        .filter(isRecord)
        .map((item) => ({ column: String(item.column ?? ""), reason: String(item.reason ?? "").replaceAll("_", " ") }))
        .filter((item) => item.column),
      ...Object.keys(columns)
        .filter((column) => identifiers.has(column))
        .map((column) => ({ column, reason: "identifier" })),
    ],
  };
}

/** "3 of 4 columns move with final_score" */
export function outcomeHeadline({ outcome, links }: OutcomeEvidence): string {
  const linked = links.filter((link) => link.linked).length;
  if (linked === 0) return `No column shows a clear link with ${outcome}`;
  return `${linked} of ${links.length} ${links.length === 1 ? "column shows" : "columns show"} a link with ${outcome}`;
}

/** The agent names its own checks; where the kind of finding is a known one, that says it better. */
const KIND_NAMES: Record<string, string> = {
  label_error_screen: "Labels that may be wrong",
};

/** What a finding is about, in words. */
export function findingName(item: { check?: string | null; kind?: string | null }): string {
  return (item.kind ? KIND_NAMES[item.kind] : undefined) ?? plainCheckName(item.check ?? item.kind);
}

const ROW_CHECKS = new Set(["exact_duplicates"]);

/** A finding about whole rows, or one that names nearly every column, is one finding about the table. */
export function isTableWide(
  item: { check?: string | null; columns?: readonly string[] | null },
  totalColumns: number,
): boolean {
  const named = item.columns?.length ?? 0;
  return named === 0 || ROW_CHECKS.has(item.check ?? "") || (named >= 4 && named >= totalColumns - 1);
}

const COUNT_NAMES: Record<string, string> = {
  n_rows: "Rows checked",
  n_filled: "Rows with a value",
  n_duplicates: "Duplicate rows",
  n_flagged: "Rows flagged",
  n_minority: "Values of the other type",
  n_missing: "Missing values",
  n_zero: "Zeros",
  n_levels: "Distinct values",
  n_apart: "Values far from the rest",
  n_beyond: "Values out of range",
  n_doubtful: "Doubtful values",
  n_gaps: "Gaps",
  n_units: "Cases",
  n_breaks: "Sudden changes",
  n_invalid: "Values not allowed",
  n_negative: "Negative values",
};

/** The recorded counts a reader can place, the found ones before the rows they were found in. */
export function countFacts(counts: Record<string, unknown> | null | undefined): { label: string; value: string }[] {
  return Object.entries(counts ?? {})
    .flatMap(([key, value]) => {
      const label = COUNT_NAMES[key];
      return label && typeof value === "number" ? [{ key, label, value: value.toLocaleString("en-US") }] : [];
    })
    .sort((a, b) => Number(a.key === "n_rows") - Number(b.key === "n_rows"))
    .map(({ label, value }) => ({ label, value }));
}

/** A recorded reason without the "agent:assistant:" it is filed under. */
export function plainReason(text: string): string {
  return stripInternalIdsFromCopy(
    text.replace(/^(?:agent:)?(?:assistant|critic|data agent):\s*/i, "").replace(/^\s*sourced:\s*/i, ""),
  );
}
