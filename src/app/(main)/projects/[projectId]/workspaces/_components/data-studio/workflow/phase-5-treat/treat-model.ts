import type { CleanVersionItem, StepItem, StepPreviewResult, StepState } from "@/lib/api/services/dsw";
import { ApiError } from "@/types/api";

import { dswTone } from "../../studio-tone";

export type Tone = "done" | "working" | "needs_you" | "error" | "muted";

export const TONE_CLASS: Record<Tone, string> = {
  done: dswTone.complete,
  working: dswTone.analysis,
  needs_you: dswTone.attention,
  error: "bg-destructive/10 text-destructive",
  muted: "bg-muted text-muted-foreground",
};

export const STEP_STATE_META: Record<StepState, { label: string; tone: Tone }> = {
  proposed: { label: "Needs review", tone: "needs_you" },
  approved: { label: "Approved", tone: "done" },
  rejected: { label: "Rejected", tone: "error" },
  in_fold: { label: "Fitted in each fold", tone: "working" },
};

export const STEP_KIND_LABELS: Record<string, string> = {
  to_missing: "Mark values as missing",
  flag_value: "Flag a value",
  map_values: "Map values",
  cast: "Change type",
  normalize_text: "Normalise text",
  convert_units: "Convert units",
  clip: "Clip range",
  drop_duplicates: "Drop duplicate rows",
  structure_text: "Read text structure",
  fill_mean: "Fill with mean",
  standardize: "Standardise",
  frequency_encode: "Frequency-encode",
  code: "Custom code step",
};

export const STEP_CLASS_LABELS: Record<string, string> = {
  format: "Format",
  value: "Values",
  rows: "Rows",
  outcome: "Outcome",
};

export function stepKindLabel(kind: string): string {
  return STEP_KIND_LABELS[kind] ?? kind.replaceAll("_", " ");
}

/** Who proposed a step, in words: the record holds "agent:assistant" or a member's id. */
export function stepProposer(raw: string | null | undefined): string {
  return !raw || /^(agent|assistant)\b/i.test(raw) ? "the data agent" : "a researcher";
}

export function stepStateMeta(state: string): { label: string; tone: Tone } {
  return STEP_STATE_META[state as StepState] ?? { label: state, tone: "muted" };
}

export interface StepCounts {
  total: number;
  proposed: number;
  approved: number;
  rejected: number;
  inFold: number;
}

export function countSteps(steps: readonly StepItem[]): StepCounts {
  const counts: StepCounts = { total: steps.length, proposed: 0, approved: 0, rejected: 0, inFold: 0 };
  for (const step of steps) {
    if (step.state === "proposed") counts.proposed += 1;
    else if (step.state === "approved") counts.approved += 1;
    else if (step.state === "rejected") counts.rejected += 1;
    else if (step.state === "in_fold") counts.inFold += 1;
  }
  return counts;
}

/** Pending steps first, then the rest in the backend's order. */
export function sortSteps(steps: readonly StepItem[]): StepItem[] {
  return steps
    .map((step, index) => ({ step, index }))
    .sort((a, b) => Number(b.step.state === "proposed") - Number(a.step.state === "proposed") || a.index - b.index)
    .map(({ step }) => step);
}

export interface LocalitySummary {
  tone: Tone;
  title: string;
  detail: string | null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

/** Reads the row-locality signal of a step (or of a preview) into one plain-English line. */
export function summarizeLocality(
  locality: Record<string, unknown> | null | undefined,
  stepClass?: string,
): LocalitySummary {
  const local = locality?.local;
  if (!locality || Object.keys(locality).length === 0) {
    return {
      tone: "muted",
      title: "Row-local test not run yet",
      detail:
        stepClass === "rows"
          ? "A step that changes rows is measured by its impact instead."
          : "Preview the step to run it.",
    };
  }
  if (local === true) {
    const trials = asNumber(locality.trials);
    const rows = asNumber(locality.rows);
    return {
      tone: "done",
      title: "Row-local: each row gets the same result in any company",
      detail: trials !== null && rows !== null ? `${trials} random halves of ${rows} rows gave identical cells.` : null,
    };
  }
  if (local === null || local === undefined) {
    return {
      tone: "muted",
      title: "Adds or drops rows: measured by its impact",
      detail: asString(locality.reason)?.replaceAll("_", " ") ?? null,
    };
  }
  const reason = asString(locality.reason);
  if (reason === "learns_from_other_rows") {
    const column = asString(locality.column);
    const differing = asNumber(locality.rows_differing);
    return {
      tone: "needs_you",
      title: "Learns from other rows",
      detail: [
        column ? `Column ${column} changed with its company` : null,
        differing !== null ? `${differing} rows differ` : null,
        "It stays out of the table and is fitted inside each fold.",
      ]
        .filter(Boolean)
        .join(" · "),
    };
  }
  return {
    tone: "error",
    title: "Cannot be applied as asked",
    detail: asString(locality.message) ?? reason?.replaceAll("_", " ") ?? null,
  };
}

export interface ColumnSummary {
  n: number | null;
  missing: number | null;
  mean: number | null;
  sd: number | null;
  quantiles: number[] | null;
  distinct: number | null;
  top: Array<{ level: string; count: number }>;
}

function parseColumnSummary(value: unknown): ColumnSummary | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const quantiles = Array.isArray(raw.quantiles_0_25_50_75_100)
    ? raw.quantiles_0_25_50_75_100.filter((q): q is number => typeof q === "number")
    : null;
  const top =
    raw.top && typeof raw.top === "object"
      ? Object.entries(raw.top as Record<string, unknown>)
          .filter((entry): entry is [string, number] => typeof entry[1] === "number")
          .map(([level, count]) => ({ level, count }))
      : [];
  return {
    n: asNumber(raw.n),
    missing: asNumber(raw.missing),
    mean: asNumber(raw.mean),
    sd: asNumber(raw.sd),
    quantiles: quantiles && quantiles.length > 0 ? quantiles : null,
    distinct: asNumber(raw.distinct),
    top,
  };
}

export interface FindingRef {
  check: string;
  kind: string;
  columns: string[];
}

function parseFindingRefs(value: unknown): FindingRef[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const raw = item as Record<string, unknown>;
    const check = asString(raw.check);
    const kind = asString(raw.kind);
    if (!check || !kind) return [];
    const columns = Array.isArray(raw.columns) ? raw.columns.filter((c): c is string => typeof c === "string") : [];
    return [{ check, kind, columns }];
  });
}

export interface ColumnDistribution {
  column: string;
  before: ColumnSummary | null;
  after: ColumnSummary | null;
}

export interface ImpactSummary {
  rowsBefore: number | null;
  rowsAfter: number | null;
  rowsDropped: number;
  rowsAdded: number;
  rowsChanged: number;
  cellsChanged: number;
  cellsToMissing: number;
  cellsByColumn: Array<{ column: string; cells: number }>;
  columnsAdded: string[];
  columnsRemoved: string[];
  outcomeTouched: boolean;
  distributions: ColumnDistribution[];
  findingsGone: FindingRef[];
  findingsNew: FindingRef[];
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/** Reads the counts-only impact fields shared by a step preview and a version comparison. */
export function parseImpact(raw: Record<string, unknown>): ImpactSummary {
  const byColumn =
    raw.cells_by_column && typeof raw.cells_by_column === "object"
      ? Object.entries(raw.cells_by_column as Record<string, unknown>)
          .filter((entry): entry is [string, number] => typeof entry[1] === "number")
          .map(([column, cells]) => ({ column, cells }))
          .sort((a, b) => b.cells - a.cells)
      : [];
  const distributions =
    raw.distributions && typeof raw.distributions === "object"
      ? Object.entries(raw.distributions as Record<string, unknown>).map(([column, value]) => {
          const pair = (value ?? {}) as Record<string, unknown>;
          return { column, before: parseColumnSummary(pair.before), after: parseColumnSummary(pair.after) };
        })
      : [];
  const findings = (raw.findings && typeof raw.findings === "object" ? raw.findings : {}) as Record<string, unknown>;
  return {
    rowsBefore: asNumber(raw.rows_before),
    rowsAfter: asNumber(raw.rows_after),
    rowsDropped: asNumber(raw.rows_dropped) ?? 0,
    rowsAdded: asNumber(raw.rows_added) ?? 0,
    rowsChanged: asNumber(raw.rows_changed) ?? 0,
    cellsChanged: asNumber(raw.cells_changed) ?? 0,
    cellsToMissing: asNumber(raw.cells_to_missing) ?? 0,
    cellsByColumn: byColumn,
    columnsAdded: strings(raw.columns_added),
    columnsRemoved: strings(raw.columns_removed ?? raw.columns_dropped),
    outcomeTouched: raw.outcome_touched === true,
    distributions,
    findingsGone: parseFindingRefs(findings.gone),
    findingsNew: parseFindingRefs(findings.new),
  };
}

export interface PreviewSummary {
  stepId: string;
  part: "exploration" | "all";
  locality: Record<string, unknown>;
  impact: ImpactSummary;
}

export function parsePreview(result: StepPreviewResult): PreviewSummary {
  return {
    stepId: result.step,
    part: result.part === "exploration" ? "exploration" : "all",
    locality: result.locality ?? {},
    impact: parseImpact(result as Record<string, unknown>),
  };
}

export function impactIsEmpty(impact: ImpactSummary): boolean {
  return (
    impact.rowsDropped === 0 &&
    impact.rowsAdded === 0 &&
    impact.cellsChanged === 0 &&
    impact.columnsAdded.length === 0 &&
    impact.columnsRemoved.length === 0
  );
}

export function formatNumber(value: number | null | undefined, digits = 4): string {
  if (value === null || value === undefined) return "—";
  if (Number.isInteger(value)) return value.toLocaleString("en-US");
  return Number(value.toPrecision(digits)).toLocaleString("en-US", { maximumFractionDigits: 6 });
}

export function shortHash(value: string | null | undefined, length = 10): string {
  if (!value) return "—";
  return value.length > length ? value.slice(0, length) : value;
}

/** Human summary of a step's params without dumping large mappings. */
export function describeParams(params: Record<string, unknown>): string[] {
  return Object.entries(params).map(([key, value]) => {
    if (Array.isArray(value)) return `${key}: ${value.length} value${value.length === 1 ? "" : "s"}`;
    if (value && typeof value === "object") return `${key}: ${Object.keys(value).length} entries`;
    return `${key}: ${String(value)}`;
  });
}

// ---- version tree -------------------------------------------------------------------------

export interface VersionNode {
  version: CleanVersionItem;
  parentId: string | null;
  depth: number;
  stepIds: string[];
  stale: boolean;
  staleReasons: string[];
  isCurrent: boolean;
}

function recipeStepIds(version: CleanVersionItem): string[] {
  return version.recipe.flatMap((entry) => (typeof entry.step === "string" ? [entry.step] : []));
}

function isPrefix(shorter: readonly string[], longer: readonly string[]): boolean {
  return shorter.length < longer.length && shorter.every((id, index) => longer[index] === id);
}

/**
 * Orders clean versions as a compact vertical tree. A version's parent is the version whose recipe is
 * the longest strict prefix of its own (same branch of steps); a version is stale when its recipe holds
 * a step the Working Revision no longer approves.
 */
export function buildVersionTree(
  versions: readonly CleanVersionItem[],
  steps: readonly StepItem[],
  currentVersionId: string | null,
): VersionNode[] {
  const approved = new Set(steps.filter((s) => s.state === "approved").map((s) => s.id));
  const known = new Set(steps.map((s) => s.id));
  const ordered = [...versions].sort((a, b) => a.number - b.number || a.branch.localeCompare(b.branch));
  const parents = new Map<string, string | null>();
  for (const version of ordered) {
    const mine = recipeStepIds(version);
    let best: CleanVersionItem | null = null;
    for (const other of ordered) {
      if (other.id === version.id) continue;
      const theirs = recipeStepIds(other);
      if (isPrefix(theirs, mine) && (best === null || theirs.length > recipeStepIds(best).length)) best = other;
    }
    parents.set(version.id, best?.id ?? null);
  }
  const byId = new Map(ordered.map((v) => [v.id, v]));
  const children = new Map<string | null, CleanVersionItem[]>();
  for (const version of ordered) {
    const parent = parents.get(version.id) ?? null;
    children.set(parent, [...(children.get(parent) ?? []), version]);
  }
  const out: VersionNode[] = [];
  const visit = (parentId: string | null, depth: number) => {
    for (const version of children.get(parentId) ?? []) {
      const ids = recipeStepIds(version);
      const staleReasons = ids.filter((id) => known.size > 0 && !approved.has(id));
      out.push({
        version,
        parentId,
        depth,
        stepIds: ids,
        stale: staleReasons.length > 0,
        staleReasons,
        isCurrent: version.id === currentVersionId,
      });
      visit(version.id, depth + 1);
    }
  };
  visit(null, 0);
  // Versions whose parent id was not resolvable above never appear twice; any left over are appended.
  const seen = new Set(out.map((n) => n.version.id));
  for (const version of ordered) {
    if (!seen.has(version.id) && byId.has(version.id)) {
      out.push({
        version,
        parentId: null,
        depth: 0,
        stepIds: recipeStepIds(version),
        stale: false,
        staleReasons: [],
        isCurrent: version.id === currentVersionId,
      });
    }
  }
  return out;
}

/** The version the workspace is on: the backend's `clean_version` when it names one, else the newest. */
export function currentVersionId(versions: readonly CleanVersionItem[], fromProgress: string | null): string | null {
  if (fromProgress && versions.some((v) => v.id === fromProgress)) return fromProgress;
  const newest = [...versions].sort((a, b) => b.number - a.number)[0];
  return newest?.id ?? null;
}

export function versionLabel(version: Pick<CleanVersionItem, "number" | "branch">): string {
  return version.branch && version.branch !== "main" ? `v${version.number} (${version.branch})` : `v${version.number}`;
}

// ---- working revision number ---------------------------------------------------------------

const LATEST_REVISION = /\((\d+)\)/;

/** Reads the latest revision number out of a `REVISION_NOT_LATEST` refusal, or null for any other error. */
export function latestRevisionFromError(error: unknown): number | null {
  if (!(error instanceof ApiError) || error.code !== "REVISION_NOT_LATEST") return null;
  const match = LATEST_REVISION.exec(error.message);
  return match ? Number(match[1]) : null;
}

/**
 * Runs a step write against the Working Revision. The API has no read of the latest revision number, so
 * the call starts from the last number seen and retries once with the number the backend names when it
 * refuses with `REVISION_NOT_LATEST` (that refusal changes nothing).
 */
export async function withLatestRevision<T extends { number: number }>(
  known: number,
  write: (revision: number) => Promise<T>,
): Promise<T> {
  try {
    return await write(known);
  } catch (error) {
    const latest = latestRevisionFromError(error);
    if (latest === null || latest === known) throw error;
    return write(latest);
  }
}
