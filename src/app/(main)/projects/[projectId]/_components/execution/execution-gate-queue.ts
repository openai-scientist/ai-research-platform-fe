import type { ExecutionState, PhaseKey } from "@/lib/api/services/fetch-execution";

import { mayStopEarly, missingConclusions, stoppedEarly } from "./execution-model";
import { type DraftedAnswer, undecidedRounds } from "./round-two";

/** One decision of the run, with the step it belongs to. */
export type ExecutionDecision = { key: string; step: PhaseKey } & (
  | { kind: "seal" }
  | { kind: "conclusion"; member: string }
  /** A conclusion written with the rows kept aside closed. */
  | { kind: "initial"; member: string }
  | { kind: "deviation" }
  | { kind: "round"; answer: DraftedAnswer }
);

export const SEAL_KEY = "seal";
export const DEVIATION_KEY = "deviation";
export const initialKey = (member: string) => `initial:${member}`;
export const conclusionKey = (member: string) => `conclusion:${member}`;
export const roundKey = (member: string) => `round:${member}`;

const conclusion = (member: string): ExecutionDecision => ({
  key: conclusionKey(member),
  kind: "conclusion",
  step: "read",
  member,
});

const SEAL: ExecutionDecision = { key: SEAL_KEY, kind: "seal", step: "confirm" };

/** What the person may start or change by themselves: nothing waits for it, and only their click opens it. */
function onDemand(state: ExecutionState, active: PhaseKey): ExecutionDecision[] {
  const members = state.family?.members ?? [];
  const found: ExecutionDecision[] = members.length ? [{ key: DEVIATION_KEY, kind: "deviation", step: active }] : [];
  if (state.reading) found.push(...members.map((m) => conclusion(m.member)));
  else if (mayStopEarly(state))
    found.push(
      SEAL,
      ...members.map((m) => ({
        key: initialKey(m.member),
        kind: "initial" as const,
        step: "confirm" as const,
        member: m.member,
      })),
    );
  return found;
}

/** The decisions that wait for the person, one after another. */
export function waitingDecisions(state: ExecutionState): ExecutionDecision[] {
  if (!state.reading) {
    // once the person stopped here, the rows are opened only when they ask
    return mayStopEarly(state) && !stoppedEarly(state) ? [SEAL] : [];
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
  const asked = [...all, ...onDemand(state, active)].find((d) => d.key === memory.requested);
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
