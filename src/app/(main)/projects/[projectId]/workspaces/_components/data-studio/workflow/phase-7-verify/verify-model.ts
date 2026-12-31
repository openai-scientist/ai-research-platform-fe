import type { CompareVersionsResult, VerificationCondition, VerificationResult } from "@/lib/api/services/dsw";

import { findingWords } from "../../../../../_components/finding-words";
import { plainCheckName } from "../../sheet/check-names";
import { type FindingRef, type ImpactSummary, parseImpact, type Tone } from "../phase-5-treat/treat-model";

export const UNIT_UNKNOWN_TITLE = "What one row stands for is not settled";

export const CONDITION_META: Record<string, { title: string; question: string }> = {
  findings: {
    title: "Every finding has a treatment",
    question: "Fixed by a step, kept as a signal, rejected with evidence, or listed as a limitation.",
  },
  steps: {
    title: "No step learns from the data",
    question: "Each step is row-local or measured by its impact, and none touches the relation with the outcome.",
  },
  rebuild: {
    title: "Rebuilds from the source",
    question: "Layer 0 plus the recipe, built again in a clean process, gives the recorded hash.",
  },
  rerun: {
    title: "The check suite finds nothing new",
    question: "Run again on the clean table, no finding appears that was not already handled.",
  },
};

export function conditionMeta(name: string): { title: string; question: string } {
  return CONDITION_META[name] ?? { title: name.replaceAll("_", " "), question: "" };
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export interface ConditionFact {
  label: string;
  value: string;
  mono?: boolean;
}

export interface ConditionView {
  name: string;
  title: string;
  question: string;
  holds: boolean;
  facts: ConditionFact[];
  problems: string[];
}

const pluralize = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Reads one backend condition into labelled facts and plain-language problems. */
export function viewCondition(condition: VerificationCondition): ConditionView {
  const meta = conditionMeta(condition.name);
  const facts: ConditionFact[] = [];
  const problems: string[] = [];

  if (condition.name === "findings") {
    for (const [key, label] of [
      ["fixed", "Fixed by a step"],
      ["signal", "Kept as signal"],
      ["rejected", "Rejected with evidence"],
      ["unknown", "Unknown, listed as limit"],
    ] as const) {
      const n = num(condition[key]);
      if (n !== null) facts.push({ label, value: String(n) });
    }
    const unfixed = list(condition.errors_unfixed).length;
    if (unfixed > 0)
      problems.push(`${pluralize(unfixed, "finding")} classified as an error with no step that fixes it.`);
    const unseen = list(condition.not_rechecked).length;
    if (unseen > 0)
      problems.push(`${pluralize(unseen, "fixed finding")} cannot be re-checked here (outcome or agent check).`);
  } else if (condition.name === "steps") {
    const total = num(condition.steps);
    if (total !== null) facts.push({ label: "Steps in recipe", value: String(total) });
    const changes = list(condition.changes) as Array<Record<string, unknown>>;
    const sum = (key: string) => changes.reduce((acc, c) => acc + (num(c[key]) ?? 0), 0);
    if (changes.length > 0) {
      facts.push({ label: "Rows dropped", value: sum("rows_dropped").toLocaleString("en-US") });
      facts.push({ label: "Cells changed", value: sum("cells_changed").toLocaleString("en-US") });
      facts.push({
        label: "Columns dropped",
        value: changes.reduce((acc, c) => acc + list(c.columns_dropped).length, 0).toString(),
      });
    }
    for (const failing of list(condition.failing) as Array<Record<string, unknown>>) {
      const reason = (str(failing.reason) ?? "refused").replaceAll("_", " ");
      const rawStep = str(failing.step);
      const stepLabel =
        rawStep && !/^[a-z_]+[-:][a-f0-9]{8,}|^[a-f0-9-]{16,}$/i.test(rawStep) ? `Step ${rawStep}` : "Treatment step";
      problems.push(`${stepLabel}: ${reason}.`);
    }
  } else if (condition.name === "rebuild") {
    if (str(condition.error)) {
      problems.push(String(condition.error));
    }
    const recorded = str(condition.recorded_sha256);
    const rebuilt = str(condition.rebuilt_sha256);
    if (recorded && rebuilt) {
      facts.push({ label: "Output checksum matches record", value: recorded === rebuilt ? "Yes" : "Mismatch" });
    } else if (recorded || rebuilt) {
      facts.push({ label: "Output checksum", value: "Recorded" });
    }
    if (typeof condition.recipe_matches === "boolean") {
      facts.push({ label: "Recipe matches record", value: condition.recipe_matches ? "Yes" : "No" });
    }
    if (typeof condition.tier1_matches === "boolean") {
      facts.push({ label: "Layer 1 matches record", value: condition.tier1_matches ? "Yes" : "No" });
    }
    const code = num(condition.code_steps);
    if (code) {
      facts.push({ label: "Code steps", value: `${code} (rebuilt in sandbox)` });
    }
  } else if (condition.name === "rerun") {
    const n = num(condition.findings_tier2);
    if (n !== null) facts.push({ label: "Findings on clean table", value: String(n) });
    for (const found of list(condition.new_unhandled) as Array<Record<string, unknown>>) {
      const columns = list(found.columns).join(", ");
      problems.push(
        `New finding ${str(found.kind) ?? ""} (${str(found.check) ?? "check"})${columns ? ` on ${columns}` : ""}.`,
      );
    }
  }
  return { name: condition.name, title: meta.title, question: meta.question, holds: condition.holds, facts, problems };
}

export interface LimitationView {
  key: string;
  kind: "finding" | "coverage" | "limitation" | "other";
  title: string;
  detail: string | null;
  /** The code of a recorded limitation. */
  code?: string | null;
  /** Why an issue was kept as found, when it was said. */
  reason?: string | null;
}

const LIMITATION_NAMES: Record<string, string> = {
  unit_unknown: UNIT_UNKNOWN_TITLE,
  phase_exit_unmet: "An earlier step was left with something open",
  findings_open: "Some findings were left open",
  timing_open: "It is not settled which columns exist at prediction time",
  code_meaning_unknown: "The meaning of some codes is not known",
  treated_on_assumption: "Some cleaning rests on an assumption",
  seal_mixes_periods: "The split mixes earlier and later rows",
  random_seal_splits_units: "Rows of one case may be on both sides of the split",
  seal_not_stratified: "The rows kept aside may not have the same mix as the rest",
  outcome_read_before_declared: "The outcome was read before it was named",
  late_outcome: "The outcome was looked at late",
  no_outcome: "No outcome column is named",
  code_step_rebuild_only: "A cleaning step written as code was only checked by running it again",
};

const LEFT_AS_FOUND = "An issue was kept as found";

const started = (text: string) => text.replace(/^\s*[a-z]/, (c) => c.toUpperCase());

function limitationTitle(name: string | null, text: string | null): string {
  if (name === "kept_as_is") {
    const check = /^(\w+) on .+? kept as it is\b/.exec(text ?? "")?.[1];
    if (check) return `${plainCheckName(check)} kept as found`;
    const issue = /^(.+?), kept as it is(?=[:.\s]|$)/.exec(text ?? "")?.[1];
    return issue ? `${started(findingWords(issue).replace(/ in the table$/, ""))}: kept as found` : LEFT_AS_FOUND;
  }
  if (name === "phase_exit_unmet" && text) {
    return started(
      findingWords(text)
        .replace(/^Left open when the run moved on: /, "")
        .replace(/\.$/, ""),
    );
  }
  return (name ? LIMITATION_NAMES[name] : undefined) ?? (name ?? "limitation").replaceAll("_", " ");
}

/** Why an issue was kept: what its record says after the issue itself. */
function keptReason(text: string | null): string | null {
  const why = /, kept as it is: ([\s\S]+)$/.exec(text ?? "")?.[1]?.trim();
  return why ? started(why) : null;
}

/** The readiness notes that the list of limitations does not say already. */
export function unlistedNotes(notes: readonly Record<string, unknown>[], listed: readonly { title: string }[]) {
  const same = (title: string) => title.replaceAll("_", " ").toLowerCase();
  const titles = new Set(listed.map((item) => same(item.title)));
  return notes.flatMap((note) => {
    const text = str(note.why) ?? str(note.reason) ?? str(note.text) ?? str(note.name);
    if (!text) return [];
    const title = limitationTitle("kept_as_is", text);
    return title !== LEFT_AS_FOUND && titles.has(same(title)) ? [] : [started(findingWords(text))];
  });
}

/** Plain-language limits from the verification: findings left unknown, error kinds not checked, recorded limits. */
export function viewLimitations(limitations: readonly Record<string, unknown>[]): LimitationView[] {
  return limitations.map((raw, index) => {
    const kind = str(raw.kind);
    const columns = list(raw.columns).join(", ");
    if (kind === "finding") {
      return {
        key: `${str(raw.id) ?? index}`,
        kind,
        title: `${str(raw.finding) ?? "finding"} left unresolved`,
        detail: [str(raw.check), columns ? `columns ${columns}` : null, str(raw.note) ? "not re-checked" : null]
          .filter(Boolean)
          .join(" · "),
      };
    }
    if (kind === "coverage") {
      return {
        key: `coverage:${str(raw.error)}:${str(raw.name)}:${index}`,
        kind,
        title: `${str(raw.name) ?? str(raw.error) ?? "Error kind"} not checked`,
        detail: str(raw.error) ? `Kind of error: ${String(raw.error).replaceAll("_", " ")}` : null,
      };
    }
    if (kind === "limitation") {
      return {
        key: `${str(raw.id) ?? index}`,
        kind,
        title: limitationTitle(str(raw.limitation), str(raw.text)),
        detail: str(raw.text),
        code: str(raw.limitation),
        reason: str(raw.limitation) === "kept_as_is" ? keptReason(str(raw.text)) : null,
      };
    }
    return { key: `other:${index}`, kind: "other", title: kind ?? "limitation", detail: null };
  });
}

/**
 * The limits a publication names that the verification does not list already. Both lists tell some of the same
 * limits, each in its own way: counted together, one limit was counted two or three times.
 */
export function limitsBesideVerification(
  published: readonly { code: string; text: string; [field: string]: unknown }[],
  verified: readonly Record<string, unknown>[],
  handedOn = false,
): { key: string; text: string }[] {
  const told = verified.flatMap((raw) => [str(raw.text), str(raw.message)].filter((text): text is string => !!text));
  const findings = new Set(verified.map((raw) => str(raw.id)));
  const errors = new Set(verified.map((raw) => str(raw.error)));
  const all = (names: unknown[], known: Set<string | null>) =>
    names.length > 0 && names.every((n) => known.has(String(n)));
  const others = [...told, ...published.filter((l) => l.code === "recorded_limitation").map((l) => l.text)];
  const seen = new Set(told);
  return published.flatMap((lim) => {
    const text = (lim.text || lim.code).trim();
    // a published run replaced the data it read itself, so this says nothing about the package
    if (lim.code === "parent_superseded" && handedOn) return [];
    if (seen.has(text)) return [];
    if (lim.code === "unknown_findings" && all(list(lim.findings), findings)) return [];
    if (lim.code === "unchecked_errors" && all(list(lim.kinds), errors)) return [];
    if (lim.code === "phase_exit_unmet") {
      const left = list(lim.conditions);
      if (left.length > 0 && left.every((c) => others.some((other) => other.startsWith(String(c))))) return [];
    }
    // the level names the limit that holds it back
    if (lim.code === "level_held_back" && others.some((other) => text.includes(other))) return [];
    seen.add(text);
    return [{ key: `pub:${lim.code}:${text}`, text }];
  });
}

export function groupLimitations(items: readonly LimitationView[]): Record<LimitationView["kind"], number> {
  const out = { finding: 0, coverage: 0, limitation: 0, other: 0 };
  for (const item of items) out[item.kind] += 1;
  return out;
}

export interface VerificationView {
  clean: boolean;
  label: string;
  tone: Tone;
  conditions: ConditionView[];
  failing: string[];
  limitations: LimitationView[];
  rebuiltSha256: string | null;
}

export function viewVerification(
  result: Pick<VerificationResult, "clean" | "label" | "conditions" | "limitations" | "rebuilt_sha256">,
): VerificationView {
  const conditions = result.conditions.map(viewCondition);
  return {
    clean: result.clean,
    label: result.label,
    tone: result.clean ? "done" : "needs_you",
    conditions,
    failing: conditions.filter((c) => !c.holds).map((c) => c.title),
    limitations: viewLimitations(result.limitations),
    rebuiltSha256: result.rebuilt_sha256,
  };
}

/** Splits the backend label into its headline and the "changed: …" tail. */
export function splitLabel(label: string): { headline: string; changed: string | null } {
  const index = label.indexOf("; changed:");
  if (index < 0) return { headline: label, changed: null };
  return { headline: label.slice(0, index), changed: label.slice(index + 2) };
}

// ---- compare ---------------------------------------------------------------------------------

export interface CompareWhy {
  side: string;
  step: string;
  reason: string;
  findings: FindingRef[];
}

export interface CompareWho {
  side: string;
  step: string;
  proposedBy: string | null;
  reviewer: string | null;
  reviewReason: string | null;
}

export interface CompareView {
  onlyInA: string[];
  onlyInB: string[];
  impact: ImpactSummary;
  why: CompareWhy[];
  who: CompareWho[];
  text: string[];
}

function strings(value: unknown): string[] {
  return list(value).filter((v): v is string => typeof v === "string");
}

function describeStep(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const raw = value as Record<string, unknown>;
    const kind = str(raw.kind) ?? "step";
    const columns = strings(raw.columns).join(", ");
    return columns ? `${kind}(${columns})` : kind;
  }
  return "step";
}

/** Reads the four comparison answers: what differs, impact, why, who approved. */
export function viewCompare(result: CompareVersionsResult): CompareView {
  const why = (result.why ?? []).map((entry) => {
    const findings = list(entry.findings).flatMap((f) => {
      if (!f || typeof f !== "object") return [];
      const raw = f as Record<string, unknown>;
      const check = str(raw.check);
      const kind = str(raw.kind);
      return check && kind ? [{ check, kind, columns: strings(raw.columns) }] : [];
    });
    return { side: str(entry.side) ?? "a", step: str(entry.step) ?? "?", reason: str(entry.reason) ?? "", findings };
  });
  const who = (result.who ?? []).map((entry) => ({
    side: str(entry.side) ?? "a",
    step: str(entry.step) ?? "?",
    proposedBy: str(entry.proposed_by),
    reviewer: str(entry.reviewer),
    reviewReason: str(entry.review_reason),
  }));
  const rawText: unknown = result.text;
  let text: string[] = [];
  if (Array.isArray(rawText)) text = strings(rawText);
  else if (typeof rawText === "string" && rawText) text = [rawText];
  return {
    onlyInA: list(result.steps?.a).map(describeStep),
    onlyInB: list(result.steps?.b).map(describeStep),
    impact: parseImpact((result.impact ?? {}) as Record<string, unknown>),
    why,
    who,
    text,
  };
}

const CLEAN_LABEL = /^Sạch v(\d+) theo bộ kiểm tra (.+?), còn (\d+) giới hạn/u;
const NOT_CLEAN_LABEL = /^Chưa sạch v(\d+)/u;

/** "Not clean v2: not met rerun (why); changed: …" as "Checks still open on v2: not met rerun (why)": a
 * published version can have open checks, and "not clean" beside "Published" reads as a contradiction. */
export function plainVerdict(label: string): string {
  const open = /^not clean v(\d+)/i.exec(label);
  if (!open) return label;
  return `Checks still open on v${open[1]}${label
    .slice(open[0].length)
    .split(/;\s*changed:/i)[0]
    .trimEnd()}`;
}

/** English reading of the backend's verdict ("Sạch vN theo bộ kiểm tra X, còn K giới hạn"); null when the label is not one of its two forms. */
export function englishVerdict(label: string, failing: readonly string[] = []): string | null {
  const clean = CLEAN_LABEL.exec(label);
  if (clean) {
    const limits = Number(clean[3]);
    return `Clean v${clean[1]} by check suite ${clean[2]}, ${limits} ${limits === 1 ? "limitation remains" : "limitations remain"}`;
  }
  const notClean = NOT_CLEAN_LABEL.exec(label);
  if (notClean) {
    return failing.length > 0
      ? `Checks still open on v${notClean[1]}: ${failing.length} ${failing.length === 1 ? "condition" : "conditions"} not met`
      : `Checks still open on v${notClean[1]}`;
  }
  return null;
}
