import { describe, expect, it } from "vitest";

import type { ExecutionState } from "@/lib/api/services/fetch-execution";
import { fullState } from "@/lib/api/services/fetch-execution";

import { decisionView, type GateMemory, SEAL_KEY, waitingDecisions } from "./execution-gate-queue";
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
});
