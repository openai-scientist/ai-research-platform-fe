import type { Decisions, Design } from "@/lib/api/services/fetch-design";

import { draftOf } from "./design-decisions";
import type { Build, BuildStep } from "./design-stream";

/** One decision the plan waits for, with the part of the plan it belongs to. */
export type PlanGate = { field: string; kind: string; message: string; step: string };

/** What the gate asks for. Null: no field of this screen settles it. */
export type Ask =
  | "level"
  | "metric"
  | "population"
  | "variables"
  | "known_before"
  | "mechanism"
  | "sesoi"
  | "subgroups";

export function asks(gate: { field: string; kind: string }): Ask | null {
  if (gate.kind === "mechanism") return "mechanism";
  if (gate.kind === "subgroups") return "subgroups";
  if (gate.field === "primary_metric") return "metric";
  if (gate.field === "sesoi" || gate.field === "sesoi_basis") return "sesoi";
  if (gate.field === "level") return "level";
  if (gate.field === "population") return "population";
  if (gate.field === "variables") return "variables";
  if (gate.field === "known_before") return "known_before";
  return null;
}

/**
 * The person has already given the only answer there is, and the standard goes on naming it as a limit
 * ("I don't know" for the smallest difference; too few rows for a confirmation). Nothing is left to ask.
 */
export function answered(step: BuildStep, decisions: Decisions | null): boolean {
  const field = step.gate?.field;
  if (!decisions || !step.problems.filter((p) => p.field === field).every((p) => !p.blocking)) return false;
  if (field === "sesoi") return Boolean(decisions.sesoi_unknown);
  if (field === "level") return decisions.level === "exploration";
  return false;
}

/** Every decision the latest complete build stops at, in the order of the plan. */
export function gatesOf(build: Build | undefined): PlanGate[] {
  return (build?.steps ?? []).flatMap((s) => (s.gate ? [{ ...s.gate, step: s.step }] : []));
}

/** The decisions that wait for the person, one after another. */
export function waitingGates(build: Build | undefined, decisions: Decisions | null): PlanGate[] {
  return gatesOf(build).filter((g) => {
    const step = build?.steps.find((s) => s.step === g.step);
    return step ? !answered(step, decisions) : false;
  });
}

/** The size the hypothesis names and the plan does not use yet, asked for as a decision; null when there is none. */
export function sizeGate(
  design: Pick<Design, "suggestions" | "decisions">,
  queue: readonly PlanGate[],
): PlanGate | null {
  const d = design.decisions;
  if (!d || d.sesoi != null || d.sesoi_unknown || queue.some((g) => asks(g) === "sesoi")) return null;
  const named = design.suggestions.find((s) => s.field === "sesoi" && s.value != null);
  if (!named) return null;
  return {
    field: "sesoi",
    kind: "sesoi",
    step: "",
    message: `Use ${String(named.value)} as the smallest difference that matters?`,
  };
}

export const SUBGROUP_OFFER: PlanGate = {
  field: "subgroups",
  kind: "subgroups",
  step: "",
  message:
    "A subgroup declared now, with a reason and a direction, is a credible secondary analysis; one picked after the result is only exploratory.",
};

export type GateState = {
  /** May change this design, in an open run. */
  editable: boolean;
  queue: PlanGate[];
  /** Every gate of the build, the answered ones included: each can be opened from its part. */
  all: PlanGate[];
  /** The field whose decision the person asked for, until they hide it. */
  requested: string | null;
  /** The fields they hid: those do not open by themselves again. */
  hidden: ReadonlySet<string>;
  /** On the step that builds the plan, with the build shown in full. */
  arrived: boolean;
};

export type GateView = {
  gate: PlanGate | null;
  /** The sheet, or the pill once hidden. */
  present: boolean;
  open: boolean;
  count?: string;
};

/** Which decision is in front of the person, and whether the sheet or the pill shows. */
export function gateView({ editable, queue, all, requested, hidden, arrived }: GateState): GateView {
  if (!editable) return { gate: null, present: false, open: false };
  const asked =
    requested === null
      ? undefined
      : (all.find((g) => g.field === requested) ?? (requested === "subgroups" ? SUBGROUP_OFFER : undefined));
  const gate = asked ?? queue[0] ?? null;
  if (!gate) return { gate: null, present: false, open: false };
  const at = queue.findIndex((g) => g.field === gate.field);
  const open = requested !== null || (arrived && !hidden.has(gate.field));
  return {
    gate,
    present: at >= 0 || open,
    open,
    count: at >= 0 && queue.length > 1 ? `${at + 1} of ${queue.length}` : undefined,
  };
}

/** What saving sends: every decision of the design, with what was typed in the gate over it. */
export function gateAnswer(design: Design, typed: Partial<Decisions>): Decisions {
  return { ...draftOf(design).decisions, ...typed };
}

/**
 * What is typed in the gate, with the size a hypothesis or an agent proposed filled in: the gate asks to use that
 * number, so it is one click away. What the person typed, or cleared, wins.
 */
export function withProposedSize(
  design: Pick<Design, "suggestions" | "decisions">,
  ask: Ask | null,
  typed: Partial<Decisions>,
): Partial<Decisions> {
  const d = design.decisions;
  if (ask !== "sesoi" || "sesoi" in typed || typed.sesoi_unknown || d?.sesoi != null || d?.sesoi_unknown) return typed;
  const value = design.suggestions.find((s) => s.field === "sesoi")?.value;
  return typeof value === "number" ? { ...typed, sesoi: value } : typed;
}

/**
 * What is typed in the gate, with the level filled in: a plan stops at its level only when it cannot be a
 * confirmation, so exploring is the one answer that lets it go on.
 */
export function withOnlyLevel(ask: Ask | null, typed: Partial<Decisions>): Partial<Decisions> {
  return ask === "level" && !("level" in typed) ? { ...typed, level: "exploration" } : typed;
}

/** The answers given in the gate that are what an agent proposed: the record says so. */
export function acceptedIn(design: Pick<Design, "suggestions">, typed: Partial<Decisions>): string[] {
  return Object.entries(typed)
    .filter(([field, value]) =>
      design.suggestions.some((s) => s.field === field && JSON.stringify(s.value) === JSON.stringify(value)),
    )
    .map(([field]) => field);
}
