import type { AskRow } from "@/lib/api/services/fetch-data-ask";
import type { ExploreStep } from "@/lib/api/services/fetch-explore";

export interface StepNode {
  step: ExploreStep;
  /** 0 for a question asked of the thread's tables, 1 for its follow-ups, and so on. */
  depth: number;
  children: StepNode[];
}

/** Only an answered (`ok`) step can be selected as the parent of a follow-up question. */
export function canFollowUpStep(step: Pick<ExploreStep, "status"> | null | undefined): boolean {
  return step?.status === "ok";
}

/** Resolves the active follow-up parent step, ignoring missing or failed (`error`) steps. */
export function resolveFollowUpStep(steps: readonly ExploreStep[], selectedStepId: string | null): ExploreStep | null {
  if (!selectedStepId) return null;
  const found = steps.find((step) => step.id === selectedStepId) ?? null;
  return canFollowUpStep(found) ? found : null;
}

/**
 * The steps of a thread as a forest: a step hangs under the step it was asked of. Steps arrive oldest first and
 * keep that order among siblings. A step whose parent is not in the list is shown as a root rather than dropped.
 */
export function buildStepTree(steps: readonly ExploreStep[]): StepNode[] {
  const nodes = new Map<string, StepNode>(steps.map((step) => [step.id, { step, depth: 0, children: [] }]));
  const roots: StepNode[] = [];
  for (const step of steps) {
    const node = nodes.get(step.id);
    if (!node) continue;
    const parent = step.parent_step_id ? nodes.get(step.parent_step_id) : undefined;
    if (parent && parent !== node) parent.children.push(node);
    else roots.push(node);
  }
  const place = (node: StepNode, depth: number) => {
    node.depth = depth;
    for (const child of node.children) place(child, depth + 1);
  };
  for (const root of roots) place(root, 0);
  return roots;
}

/** The tree in reading order: a step, then its follow-ups. */
export function flattenSteps(roots: readonly StepNode[]): StepNode[] {
  return roots.flatMap((node) => [node, ...flattenSteps(node.children)]);
}

/** A step's refined goal as one line, or null when the explorer gave none. */
export function goalText(goal: ExploreStep["refined_goal"]): string | null {
  if (!goal) return null;
  if (typeof goal === "string") return goal;
  for (const key of ["goal", "refined_goal", "question", "text"]) {
    const value = goal[key];
    if (typeof value === "string" && value) return value;
  }
  return null;
}

const cellText = (value: unknown): string => {
  if (value === null || value === undefined) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
};

/** The rows whose any cell contains the text, ignoring case; an empty search keeps them all. */
export function filterRows(rows: readonly AskRow[], columns: readonly string[], query: string): AskRow[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...rows];
  return rows.filter((row) => columns.some((column) => cellText(row[column]).toLowerCase().includes(needle)));
}

const csvCell = (value: string): string => (/[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);

/** The rows as CSV text, header first; cells with commas, quotes or line breaks are quoted. */
export function toCsv(columns: readonly string[], rows: readonly AskRow[]): string {
  const lines = [columns.map(csvCell).join(",")];
  for (const row of rows) lines.push(columns.map((column) => csvCell(cellText(row[column]))).join(","));
  return lines.join("\r\n");
}

/** A short file name for a step's CSV, taken from its question. */
export function csvFileName(question: string): string {
  const slug = question
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${slug || "result"}.csv`;
}

export type ColumnMark = "#" | "1.2" | "Abc" | "T/F" | "date";

/** Type mark for a result column: the schema type when known, otherwise inferred from the shown values. */
export function columnMark(column: string, rows: readonly AskRow[], schemaType?: string | null): ColumnMark {
  const type = schemaType?.trim().toLowerCase() ?? "";
  if (/date|time/.test(type)) return "date";
  if (/bool/.test(type)) return "T/F";
  const seen = rows.map((row) => row[column]).filter((value) => value !== null && value !== undefined && value !== "");
  if (seen.length > 0 && seen.every((value) => typeof value === "boolean")) return "T/F";
  if (seen.length > 0 && seen.every((value) => typeof value === "number")) {
    return seen.every((value) => Number.isInteger(value)) ? "#" : "1.2";
  }
  return "Abc";
}

/** Whether a column's values are numbers, for right-aligning and the type mark in the header. */
export function columnKind(column: string, rows: readonly AskRow[]): "number" | "text" {
  const seen = rows.map((row) => row[column]).filter((value) => value !== null && value !== undefined && value !== "");
  return seen.length > 0 && seen.every((value) => typeof value === "number") ? "number" : "text";
}
