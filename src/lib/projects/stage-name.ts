import type { WorkspaceKind } from "@/lib/api/services/fetch-workspaces";

/** What the menu, and every screen after it, calls a stage. */
export const STAGE_NAME: Record<WorkspaceKind, string> = {
  data: "Data preparation",
  question: "Hypothesis",
  design: "Design",
  execution: "Execution",
};

/** The names the backend makes the stages' own workspaces with. */
const MADE_WITH: Partial<Record<string, string>> = {
  data: "Dataset",
  question: "Hypothesis",
  design: "Experimental Design",
  execution: "Execution",
};

/** A workspace as screens call it: the name a person gave it, else the name of its stage. */
export function workspaceLabel(kind: string | null | undefined, name?: string | null): string {
  const given = name?.trim();
  if (given && given !== MADE_WITH[kind ?? ""]) return given;
  return STAGE_NAME[kind as WorkspaceKind] ?? given ?? "Workspace";
}
