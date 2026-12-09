import type { ExploreStep, ExploreThread } from "@/lib/api/services/fetch-explore";

/** Width in pixels of the icon gutter every rail node sits in; branches move over by one gutter. */
export const RAIL_GUTTER = 24;

/** The id the layout gives the question that is still running. */
export const PENDING_STEP_ID = "__pending__";

export interface RailGuide {
  /** Whether the line of this lane carries on below the row. */
  open: boolean;
  /** Whether that line belongs to the path of the selected step. */
  dark: boolean;
}

export interface RailRow {
  step: ExploreStep;
  /** 0 for the main line, 1 for a branch off it, and so on. */
  lane: number;
  /** True for the first row of a branch: an elbow joins it to the line of the lane before. */
  branchStart: boolean;
  /** Whether the row's own line carries on below it (more rows follow in the same chain). */
  lineBelow: boolean;
  /** The row is the selected step, or one of the steps it was asked of. */
  onPath: boolean;
  /** One entry per lane before this row's own: the lines that pass beside it. */
  guides: RailGuide[];
}

interface RawRow {
  step: ExploreStep;
  lane: number;
  chain: number;
  ancestors: number[];
  branchStart: boolean;
}

/**
 * Lays a thread out as a rail. Steps arrive oldest first. A step's first follow-up carries on in its lane; any later
 * follow-up is a branch one lane over, shown straight after its parent so the elbow leaves the line where the
 * question was asked. Questions asked of the source tables sit on lane 0 in order. A step whose parent is missing is a root.
 */
export function buildRailLayout(steps: readonly ExploreStep[], selectedId: string | null): RailRow[] {
  const byId = new Map(steps.map((step) => [step.id, step]));
  const childrenOf = new Map<string, ExploreStep[]>();
  const roots: ExploreStep[] = [];
  for (const step of steps) {
    const parent = step.parent_step_id;
    if (parent && parent !== step.id && byId.has(parent)) {
      childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), step]);
    } else {
      roots.push(step);
    }
  }

  const raw: RawRow[] = [];
  const seen = new Set<string>();
  let nextChain = 1;
  const emit = (step: ExploreStep, lane: number, chain: number, ancestors: number[], branchStart: boolean) => {
    if (seen.has(step.id)) return;
    seen.add(step.id);
    raw.push({ step, lane, chain, ancestors, branchStart });
    const [first, ...rest] = childrenOf.get(step.id) ?? [];
    for (const branch of rest) emit(branch, lane + 1, nextChain++, [...ancestors, chain], true);
    if (first) emit(first, lane, chain, ancestors, false);
  };
  for (const root of roots) emit(root, 0, 0, [], false);

  const pathIds = new Set<string>();
  for (let cursor = selectedId ? byId.get(selectedId) : undefined; cursor && !pathIds.has(cursor.id); ) {
    pathIds.add(cursor.id);
    cursor = cursor.parent_step_id ? byId.get(cursor.parent_step_id) : undefined;
  }

  const lastOfChain = new Map<number, number>();
  raw.forEach((row, index) => {
    lastOfChain.set(row.chain, index);
  });

  const previousOnPath = new Map<number, boolean>();
  return raw.map((row, index) => {
    const onPath = pathIds.has(row.step.id);
    const guides = row.ancestors.map((chain) => ({
      open: (lastOfChain.get(chain) ?? -1) > index,
      dark: previousOnPath.get(chain) ?? false,
    }));
    previousOnPath.set(row.chain, onPath);
    return {
      step: row.step,
      lane: row.lane,
      branchStart: row.branchStart,
      lineBelow: (lastOfChain.get(row.chain) ?? -1) > index,
      onPath,
      guides,
    };
  });
}

/** What a thread is called in the switcher: its title, else its first question, else a neutral name. */
export function threadLabel(
  thread: Pick<ExploreThread, "title"> | null | undefined,
  firstQuestion?: string | null,
): string {
  return thread?.title.trim() || firstQuestion?.trim() || "New thread";
}

/** "3 questions" for the switcher; nothing for a thread without any. */
export function questionCountLabel(count: number): string | null {
  if (count <= 0) return null;
  return `${count} ${count === 1 ? "question" : "questions"}`;
}

const RELATIVE = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 31_536_000],
  ["month", 2_592_000],
  ["week", 604_800],
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
];

/** "5 minutes ago", "yesterday", "just now"; empty when the date cannot be read. */
export function relativeTime(iso: string, now: number = Date.now()): string {
  const seconds = (new Date(iso).getTime() - now) / 1000;
  if (Number.isNaN(seconds)) return "";
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return RELATIVE.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

/** The muted line under a thread in the switcher: when its last question was asked, and how many there are. */
export function threadMeta(thread: Pick<ExploreThread, "step_count" | "last_step_at">, now?: number): string {
  return [thread.last_step_at ? relativeTime(thread.last_step_at, now) : null, questionCountLabel(thread.step_count)]
    .filter(Boolean)
    .join(" · ");
}

/** The running question as a step, so the layout can place it like any other: after its parent, on its lane. */
export function pendingStep(parentId: string | null, question: string, threadId: string): ExploreStep {
  return {
    id: PENDING_STEP_ID,
    thread_id: threadId,
    parent_step_id: parentId,
    question,
    status: "ok",
    message: null,
    code: null,
    rows: [],
    row_count: null,
    columns: [],
    chart: null,
    explanation: null,
    refined_goal: null,
    tables: [],
    part: "all",
    rows_read: 0,
    with_outcome: false,
    label: null,
    df_version: null,
    created_at: "",
    created_by: "",
  };
}
