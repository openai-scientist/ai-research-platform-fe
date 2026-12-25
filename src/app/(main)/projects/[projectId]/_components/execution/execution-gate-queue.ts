import type { ExecutionState, PhaseKey } from "@/lib/api/services/fetch-execution";

import { developmentDone, missingConclusions } from "./execution-model";
import { type DraftedAnswer, undecidedRounds } from "./round-two";

/** One decision of the run, with the step it belongs to. */
export type ExecutionDecision = { key: string; step: PhaseKey } & (
  | { kind: "seal" }
  | { kind: "conclusion"; member: string }
  | { kind: "round"; answer: DraftedAnswer }
);

export const SEAL_KEY = "seal";
export const conclusionKey = (member: string) => `conclusion:${member}`;
export const roundKey = (member: string) => `round:${member}`;

const conclusion = (member: string): ExecutionDecision => ({
  key: conclusionKey(member),
  kind: "conclusion",
  step: "read",
  member,
});

/** The decisions that wait for the person, one after another. */
export function waitingDecisions(state: ExecutionState): ExecutionDecision[] {
  if (!state.reading) {
    const ready = Boolean(state.family?.confirms.length) && !state.seal && developmentDone(state);
    return ready ? [{ key: SEAL_KEY, kind: "seal", step: "confirm" }] : [];
  }
  const missing = missingConclusions(state);
  if (missing.length) return missing.map((m) => conclusion(m.member));
  return undecidedRounds(state).map((answer) => ({
    key: roundKey(answer.member),
    kind: "round",
    step: "read",
    answer,
  }));
}

export interface GateMemory {
  /** The decision the person asked for, until they hide it. */
  requested: string | null;
  /** Hidden: these do not open by themselves again. */
  hidden: ReadonlySet<string>;
  /** Put away with "Not now": only their step opens them again. */
  declined: ReadonlySet<string>;
}

/** Which decision is in front of the person, and whether the sheet or the pill shows. */
export function decisionView(state: ExecutionState, active: PhaseKey, memory: GateMemory) {
  const all = waitingDecisions(state);
  const waiting = all.filter((d) => !memory.declined.has(d.key));
  // a conclusion already saved is opened again to be changed, and a second round put away to be looked at
  const saved = state.reading ? (state.family?.members ?? []).map((m) => conclusion(m.member)) : [];
  const asked = [...all, ...saved].find((d) => d.key === memory.requested);
  const decision = asked ?? waiting[0] ?? null;
  const at = waiting.findIndex((d) => d.key === decision?.key);
  return {
    decision,
    // a conclusion is written after reading the results: its sheet never covers them unasked
    open:
      decision !== null &&
      (Boolean(asked) ||
        (decision.kind !== "conclusion" && decision.step === active && !memory.hidden.has(decision.key))),
    count: at >= 0 && waiting.length > 1 ? `${at + 1} of ${waiting.length}` : undefined,
  };
}
