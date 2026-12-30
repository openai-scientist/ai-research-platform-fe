import type { HandoverRow, ReportSection, ResearchReport } from "@/lib/api/services/fetch-research";
import type { WorkspaceKind } from "@/lib/api/services/fetch-workspaces";

import { limitText } from "../../_components/execution/evidence";
import { itemText } from "../../_components/execution/execution-model";
import { type ChipTone, verdictMeta } from "../../_components/execution/step-parts";
import { findingWords } from "../../_components/finding-words";

/* The backend writes the report for a careful reader and repeats itself once per hypothesis and stage.
   Here each thing is said once, in the words of the screens. */

/** What the backend wrote, without ids, codes and field names. */
function words(text: string): string {
  return (
    itemText(findingWords(text), [])
      // what the code says beside a point of the review is for whoever checks the plan
      .replace(/ \(Code's own check: [\s\S]*?\.\)/g, "")
      .replace(/\.; /g, "; ")
      // the ids of papers, alone in brackets or in a list
      .replace(/ ?\((?:p-[0-9a-f]{6,}(?:, )?)+\)/g, "")
      // two facts that read as a contradiction: one is of earlier work, the other of this run
      .replace(/\brows kept aside were already opened\b/g, "rows kept aside were already opened in earlier work")
      .replace(/\brows kept aside were never opened\b/g, "rows kept aside were not used in this run")
      .replace(/\b(better_meaningful|better_size_unclear|worse|equivalent|inconclusive)\b/g, (code) =>
        verdictMeta(code).label.toLowerCase(),
      )
      .replace(
        /\bPower to find ([\d.]+): ([\d.]+)%(?: \([^)]*\))?, against a target of ([\d.]+)%: the design is (?:not )?adequate; the smallest effect it finds [\d.]+% of the time is (\d+(?:\.\d+)?)/g,
        "The test finds a difference of $1 about $2 times in 100; the aim was $3. Only a difference of about $4 or more is found that often",
      )
      .replace(/\bunder the corrected_resampled_t with\b/g, "under a t-test corrected for the reused rows, with")
      .replace(/\bcorrected_resampled_t\b/g, "a t-test corrected for the reused rows")
      .replace(/\bsealed rows\b/g, "rows kept aside")
      .replace(/\b(\d+) sealed\b/g, "$1 kept-aside")
      .replace(/(changed its meaning) \([^)]*\)/, "$1")
      .replace(/ ?\(level: \w+\)/g, "")
      .replace(/ ?\([A-Z]{2}-[A-Z]{2}-\d+\)/g, "")
      .replace(/ \(by code\)$/, "")
      .replace(/\bnot_testable_on_these_data\b/g, "these data cannot test it")
      // the records behind a sentence, and the full stop doubled where two were joined
      .replace(/ \((?:code:[\w:.-]+|run-[0-9a-f]{8,})\)/g, "")
      .replace(/(?<!\.)\.\.(?!\.)/g, ".")
      .replace(/^((?:Dataset|Question|Design) → \w+: .+?: (?:dropped|changed|unclear|added)) \([\s\S]*$/, "$1")
      .replace(/\bDataset(?= →)/g, "Data preparation")
      .replace(/\bQuestion(?= →)|(?<=→ )Question\b/g, "Hypothesis")
      .replace(/\baction if the answer is A\b/, "what to do if the answer is yes")
      .replace(/\baction if the answer is B\b/, "what to do if the answer is no")
      .trim()
  );
}

/** One sentence of the backend, as a sentence of the page. */
export function say(text: string): string {
  const said = words(text);
  // "doi:10.1109/…" and the name of a column are written as they are
  return /^(?:doi:|[a-z]+_)/.test(said) ? said : said.charAt(0).toUpperCase() + said.slice(1);
}

export interface Said {
  text: string;
  why: string | null;
  /** "H1": the hypotheses it is about, when the backend names them. */
  tags: string[];
  stage: WorkspaceKind | null;
  unsourced: boolean;
}

/** Each sentence once: one said of two designs in the same words carries both tags. */
export function once(
  items: readonly { text: string; why?: string | null; stage?: WorkspaceKind | null; unsourced?: boolean }[],
): Said[] {
  const found = new Map<string, Said>();
  for (const item of items) {
    // a design's title is its tag and a name: "H1: Study of reaction_ms: ..."
    const named = item.text.match(/^(H\d+): [^:]{1,120}: ([\s\S]+)$/);
    const text = say(named?.[2] ?? item.text);
    const entry = found.get(text) ?? {
      text,
      why: item.why ? say(item.why) : null,
      tags: [],
      stage: item.stage ?? null,
      unsourced: Boolean(item.unsourced),
    };
    if (named && !entry.tags.includes(named[1])) entry.tags.push(named[1]);
    found.set(text, entry);
  }
  // a reason shared by several of them is given once, under the first
  const reasons = new Set<string>();
  return [...found.values()].map((entry) => {
    if (!entry.why || !reasons.has(entry.why)) {
      if (entry.why) reasons.add(entry.why);
      return entry;
    }
    return { ...entry, why: null };
  });
}

/** How exact the results came out beside the plan: one line of the backend for each comparison. */
const MEASURED =
  /^((?:H\d+: [^:]{1,120}: )?)The plan expected a standard error of [\d.]+ and power ([\d.]+)% at ([\d.]+); the results measured a standard error of [\d.]+ and power ([\d.]+)%/;

/** Those lines as one per plan, in chances: the standard errors stay in the package. */
export function chancesOnce<T extends { text: string }>(items: readonly T[]): T[] {
  const read = items.map((item) => item.text.match(MEASURED));
  const first = new Map<string, number>();
  return items.flatMap((item, at) => {
    const found = read[at];
    if (!found) return [item];
    const key = found.slice(1, 4).join("|");
    if (first.has(key)) return [];
    first.set(key, at);
    const [, tag, planned, size] = found;
    const measured = read.flatMap((m) => (m?.slice(1, 4).join("|") === key ? [Math.round(Number(m[4]))] : []));
    const [low, high] = [Math.min(...measured), Math.max(...measured)];
    const chance = low === high ? `${low} in 100` : `${low} to ${high} in 100, depending on the comparison`;
    return [
      {
        ...item,
        text: `${tag}The chance to find a difference of ${size}, worked out again from the results, is about ${chance}. The plan expected ${Math.round(Number(planned))}.`,
      },
    ];
  });
}

/** What to check before relying on the answer; what a handover lost has a place of its own. */
export const warnings = (report: ResearchReport) =>
  once(chancesOnce(report.breaks.filter((b) => b.kind !== "handover")));

/** The lines of the draft; what a handover lost is told in its own tab. */
export const draftLines = (section: ReportSection) =>
  once(chancesOnce(section.sentences.filter((s) => !/^(Dataset|Question|Design) → /.test(s.text))));

/* ---- between the stages ---- */

const STATES: { state: string; label: string; tone: ChipTone }[] = [
  { state: "changed", label: "Changed", tone: "amber" },
  { state: "dropped", label: "Dropped", tone: "rose" },
  { state: "unclear", label: "Check it", tone: "amber" },
  { state: "added", label: "Added", tone: "sky" },
  { state: "not testable", label: "Could not be tested", tone: "muted" },
  { state: "not taken up", label: "Not taken up", tone: "muted" },
  { state: "not given", label: "Never stated", tone: "muted" },
];

export interface Change {
  what: string;
  label: string;
  tone: ChipTone;
  given: string | null;
  received: string | null;
  why: string | null;
}

/** A value as a person reads it; null for a code or a pointer into a record. */
function value(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const text = Array.isArray(raw) ? raw.map(String).join(", ") : String(raw);
  if (/^read in look-|^raised (?:after|before) looking$|^[a-z]+(_[a-z]+)+$/.test(text)) return null;
  return words(text).replace(/: None$/, "");
}

function whyOf(row: HandoverRow): string | null {
  const why = row.why ?? "";
  return !why || why === "by code" || why === "same_as_the_main_analysis" || why.startsWith("Design recorded")
    ? null
    : say(why);
}

export function changes(rows: readonly HandoverRow[]): { kept: number; changed: Change[] } {
  const seen = new Set<string>();
  const changed = STATES.flatMap(({ state, label, tone }) =>
    rows
      .filter((row) => row.state === state)
      .flatMap((row): Change[] => {
        const what = say(row.what.replace(/^fork \w+: /, "Other analysis: ").replace(/^split_by_group: /, "Split by "));
        const key = `${state}|${what}`;
        if (seen.has(key)) return [];
        seen.add(key);
        return [{ what, label, tone, given: value(row.given), received: value(row.received), why: whyOf(row) }];
      }),
  );
  return { kept: rows.filter((row) => row.state === "kept" || row.state === "check passed").length, changed };
}

/* ---- the limits ---- */

const SEALED_THEME = "the sealed rows: exploration, not confirmation";

const THEMES: Record<string, string> = {
  "read it as written: no theme fits": "Other limits",
  [SEALED_THEME]: "Why this is a lead, not proof",
  "the unit of observation and repeated rows": "Repeated rows",
  "what is known: the literature read": "The papers read",
  "what the data checks found in the columns": "Problems found in the data",
  "what the independent review asks of the literature": "Papers the reviewer expected",
  "leads and other questions not followed": "Leads not followed",
};

/** Every answer of the study came from the rows kept aside. */
export function isConfirmed(report: ResearchReport): boolean {
  const { answer } = report.first_screen;
  return answer.length > 0 && answer.every((a) => a.level === "confirmation");
}

export function limitsByTheme(report: ResearchReport): { title: string; items: string[] }[] {
  const confirmed = isConfirmed(report);
  const rows = report.limitations.rows;
  const checks = rows.flatMap((r) => (r.source === "dry_run" && r.text ? [r.text] : []));
  const themes = new Map<string, string[]>();
  const seen = new Set<string>();
  for (const row of rows) {
    // the name of a check says what should hold; the plan repeats it with what was found
    if (row.source === "dry_run") continue;
    const check = checks.find((c) => row.text?.startsWith(`${c} `));
    const text = limitText(check ? { ...row, text: row.text?.slice(check.length + 1) } : row, []);
    const said = text && say(text);
    if (!said || seen.has(said)) continue;
    seen.add(said);
    const title =
      confirmed && row.theme === SEALED_THEME
        ? "About the rows kept aside"
        : (THEMES[row.theme] ?? row.theme.charAt(0).toUpperCase() + row.theme.slice(1));
    themes.set(title, [...(themes.get(title) ?? []), said]);
  }
  return [...themes]
    .map(([title, items]) => ({ title, items }))
    .sort((a, b) => Number(a.title === "Other limits") - Number(b.title === "Other limits"));
}

/* ---- the columns and the stages ---- */

const ROLES: Record<string, string> = {
  feature: "Used to predict",
  outcome: "Outcome",
  excluded: "Left out",
  unused: "Not used",
  group: "Groups compared",
};

export const roleOf = (role: string | null) =>
  role ? (ROLES[role] ?? itemText(role.replaceAll("_", " "), [])) : "Not in a plan yet";

const USES: Record<string, { label: string; tone: ChipTone }> = {
  exploration: { label: "Lead, not proof", tone: "amber" },
  confirmation: { label: "Confirmed test", tone: "emerald" },
  not_usable: { label: "No conclusion", tone: "amber" },
};

/** What Execution's result may be used for: its answers say it. The stage itself reads the weakest of all its
 * results, and those of the development rows are always a lead. */
export function executionUse(report: ResearchReport): string | null {
  const levels = report.first_screen.answer.filter((a) => a.answer !== "not_answerable").map((a) => a.level);
  if (!levels.length) return report.first_screen.stages.find((s) => s.kind === "execution")?.usable_for ?? null;
  return levels.every((level) => level === "confirmation") ? "confirmation" : "exploration";
}

export function stageUse(
  kind: WorkspaceKind,
  use: string | null,
  open: boolean,
): { label: string; tone: ChipTone } | null {
  if (open) return { label: "In progress", tone: "sky" };
  if (!use) return null;
  if (use.startsWith("not ready")) return { label: "Handed off with open points", tone: "amber" };
  if (kind === "execution") return USES[use] ?? null;
  return { label: "Done", tone: "emerald" };
}
