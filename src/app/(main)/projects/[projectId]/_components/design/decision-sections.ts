import type { Decisions } from "@/lib/api/services/fetch-design";

export type SectionKey = "compared" | "matters" | "columns" | "known" | "checks" | "standard" | "missing" | "subgroups";

/** The decisions each section of the panel changes. "standard" saves its own changes, so it holds none. */
const FIELDS: Record<SectionKey, readonly (keyof Decisions)[]> = {
  compared: ["level", "population", "outcome", "primary_metric", "groups", "horizon", "target", "intercurrent"],
  matters: ["sesoi", "sesoi_unknown", "sesoi_basis", "sesoi_source", "forecast"],
  columns: ["variables", "features", "feature_sets", "full_against_baseline", "arms"],
  known: ["known_before"],
  checks: ["forks_off"],
  standard: [],
  missing: ["missing_mechanism", "missing_reason"],
  subgroups: ["subgroups"],
};

const KEYS = Object.keys(FIELDS) as SectionKey[];

/** The part of the plan on which each section is changed. Subgroups have their own button under the plan. */
export const PART_SECTION: Partial<Record<string, SectionKey>> = {
  inputs: "known",
  estimand: "compared",
  variables: "columns",
  missing: "missing",
  rows: "standard",
  rule: "matters",
  robustness: "checks",
};

/** Whether the section is saved with the plan; the standard's defaults are recorded one by one instead. */
export const savedWithPlan = (key: SectionKey) => FIELDS[key].length > 0;

/** The section that settles a decision the plan waits for; null when none does. */
export function sectionOf(field: string): SectionKey | null {
  if (field === "mechanism" || field === "missing") return "missing";
  return KEYS.find((key) => (FIELDS[key] as readonly string[]).includes(field)) ?? null;
}

const isEmpty = (v: unknown) => v == null || v === "" || v === false || (Array.isArray(v) && v.length === 0);

/** The sections whose decisions differ from the saved ones; an empty field and a missing one are the same. */
export function changedSections(saved: Decisions, now: Decisions): SectionKey[] {
  const same = (a: unknown, b: unknown) => (isEmpty(a) && isEmpty(b)) || JSON.stringify(a) === JSON.stringify(b);
  return KEYS.filter((key) => FIELDS[key].some((field) => !same(saved[field], now[field])));
}
