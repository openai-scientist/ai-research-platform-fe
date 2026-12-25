import { describe, expect, it } from "vitest";

import type { ExecutionPhases, ExecutionState } from "@/lib/api/services/fetch-execution";
import { fullState } from "@/lib/api/services/fetch-execution";

import {
  DEVIATION_KEY,
  decisionView,
  type GateMemory,
  initialKey,
  SEAL_KEY,
  waitingDecisions,
} from "./execution-gate-queue";
import { comparisons, executionSteps, stoppedEarly, whatNow } from "./execution-model";
import data from "./execution-samples.json";

const sample = (n: string) => fullState((data as unknown as Record<string, { state: ExecutionState }>)[n].state);
const memory = (extra: Partial<GateMemory> = {}): GateMemory => ({
  requested: null,
  hidden: new Set(),
  declined: new Set(),
  ...extra,
});

describe("the decisions of a run", () => {
  it("asks to open the rows once the development runs are done, on the step that does it", () => {
    const state = sample("04");
    expect(waitingDecisions(state).map((d) => d.key)).toEqual([SEAL_KEY]);
    expect(decisionView(state, "confirm", memory()).open).toBe(true);
    expect(decisionView(state, "run", memory()).open).toBe(false);
    expect(decisionView(state, "confirm", memory({ hidden: new Set([SEAL_KEY]) }))).toMatchObject({ open: false });
    expect(waitingDecisions(sample("03"))).toEqual([]);
    expect(waitingDecisions(sample("05"))).toEqual([]);
  });

  it("never covers the results with the conclusion unasked", () => {
    const state = sample("06");
    const view = decisionView(state, "read", memory());
    expect(view.decision?.kind).toBe("conclusion");
    expect(view.open).toBe(false);
    expect(decisionView(state, "read", memory({ requested: view.decision?.key })).open).toBe(true);
  });

  it("opens a saved conclusion again only when asked", () => {
    const state = sample("07");
    expect(decisionView(state, "read", memory()).decision).toBeNull();
    const key = `conclusion:${state.family?.members[0].member}`;
    expect(decisionView(state, "read", memory({ requested: key }))).toMatchObject({ open: true, count: undefined });
  });

  it("asks about a second round after the conclusions, until it is put away", () => {
    const base = sample("07");
    const member = base.family?.members[0];
    const answer = {
      member: member?.member ?? "",
      design: member?.design_id ?? "",
      answer: "inconclusive",
      causes: [],
      round_two: { because: "", changes: [], rows: "new_data_needed" as const, sealed_rows: null },
      round_two_approved: false,
    };
    const state = { ...base, answers: [answer] };
    const view = decisionView(state, "read", memory());
    expect(view).toMatchObject({ open: true, decision: { kind: "round" } });
    const away = memory({ declined: new Set([view.decision?.key ?? ""]) });
    expect(decisionView(state, "read", away).decision).toBeNull();
    expect(decisionView({ ...state, conclusions: {} }, "read", memory()).decision?.kind).toBe("conclusion");
  });

  it("lets the person conclude with the rows closed, and still open them later", () => {
    const base = sample("04");
    const members = base.family?.members ?? [];
    const key = initialKey(members[0].member);
    expect(decisionView(base, "confirm", memory()).decision?.kind).toBe("seal");
    expect(decisionView(base, "confirm", memory({ requested: key }))).toMatchObject({
      open: true,
      decision: { kind: "initial" },
    });
    const readings = [
      {
        design: members[0].design_id,
        member: members[0].member,
        part: "development" as const,
        key: `${members[0].design_id}/development/C2-C1`,
        item: "",
        level: "exploration",
        reasons: [],
        decision: null,
        why_no_conclusion: null,
      },
    ];
    const initial = Object.fromEntries(
      members.map((m) => [m.member, { member: m.member, text: "A lead.", by: "x", readings }]),
    );
    const state = { ...base, initial };
    expect(stoppedEarly(state)).toBe(true);
    expect(waitingDecisions(state)).toEqual([]);
    expect(decisionView(state, "confirm", memory({ requested: SEAL_KEY })).open).toBe(true);
    expect(comparisons(state, undefined)[0].lead).toBeDefined();

    const phases = (data as unknown as Record<string, { phases: ExecutionPhases }>)["04"].phases;
    const now = whatNow({ state, phases, finished: false, sessions: [] });
    expect(now).toMatchObject({ tone: "yours", step: "package" });
    const steps = executionSteps({ phases, now, early: true });
    expect(steps.filter((s) => s.disabled)).toEqual([]);
    // once the rows are opened the usual path goes on
    const seal = { reason: "", opened_before: false, at: "" };
    expect(stoppedEarly({ ...state, seal })).toBe(false);
  });

  it("records a departure from any step, only when asked", () => {
    for (const n of ["03", "07"]) {
      const view = decisionView(sample(n), "receive", memory({ requested: DEVIATION_KEY }));
      expect(view).toMatchObject({ open: true, decision: { kind: "deviation", step: "receive" } });
    }
    expect(decisionView(sample("07"), "receive", memory()).decision).toBeNull();
  });
});
