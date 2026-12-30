import { describe, expect, it } from "vitest";

import type { Decisions, Design } from "@/lib/api/services/fetch-design";

import {
  acceptedIn,
  asks,
  type GateState,
  gateAnswer,
  gatesOf,
  gateView,
  type PlanGate,
  sizeGate,
  waitingGates,
  withOnlyLevel,
  withProposedSize,
} from "./design-gate-queue";
import type { Build, BuildStep } from "./design-stream";

const decisions = { level: "confirmation", outcome: "churn", population: "All clients" } as Decisions;

function step(name: string, field: string | null, kind = "choice", blocking = true): BuildStep {
  return {
    step: name,
    title: name,
    line: "",
    status: field ? "needs_you" : "done",
    problems: field ? [{ code: "BR-ED-03", field, message: `Settle ${field}.`, blocking }] : [],
    gate: field ? { field, kind, message: `Settle ${field}.` } : null,
    seq: 1,
    at: "",
  };
}

const build: Build = {
  id: "b",
  at: "",
  done: true,
  trigger: "decisions",
  steps: [
    step("inputs", "level", "level"),
    step("estimand", "primary_metric"),
    step("variables", null),
    step("rule", "sesoi", "sesoi", false),
  ],
};

const view = (patch: Partial<GateState> = {}) =>
  gateView({
    editable: true,
    queue: waitingGates(build, decisions),
    all: gatesOf(build),
    requested: null,
    hidden: new Set(),
    arrived: true,
    ...patch,
  });

describe("gates of the plan", () => {
  it("come one at a time in the order of the plan, counted", () => {
    expect(waitingGates(build, decisions).map((g) => g.field)).toEqual(["level", "primary_metric", "sesoi"]);
    expect(view()).toMatchObject({ gate: { field: "level" }, open: true, count: "1 of 3" });
  });

  it("do not ask again for an answer already given", () => {
    const given = { ...decisions, level: "exploration", sesoi_unknown: true } as Decisions;
    const small = { ...build, steps: [step("inputs", "level", "level", false), step("rule", "sesoi", "sesoi", false)] };
    expect(waitingGates(small, given)).toEqual([]);
  });

  it("ask only what their field is about", () => {
    const of = (field: string, kind: string) => asks({ field, kind });
    expect(of("level", "level")).toBe("level");
    expect(of("primary_metric", "choice")).toBe("metric");
    expect(of("population", "text")).toBe("population");
    expect(of("known_before", "text")).toBe("known_before");
    expect(of("variables", "variables")).toBe("variables");
    expect(of("missing_mechanism", "mechanism")).toBe("mechanism");
    expect(of("sesoi_basis", "sesoi")).toBe("sesoi");
    expect(of("subgroups", "subgroups")).toBe("subgroups");
    expect(of("family", "family")).toBeNull();
  });

  it("save every decision of the design with what was typed over it", () => {
    const design = { decisions } as Design;
    expect(gateAnswer(design, { primary_metric: "roc_auc" })).toEqual({ ...decisions, primary_metric: "roc_auc" });
  });
});

describe("the size a hypothesis names", () => {
  const named = { decisions, suggestions: [{ field: "sesoi", value: 1 }] } as unknown as Design;
  it("is asked about until it is used or not known", () => {
    expect(sizeGate(named, [])).toMatchObject({ field: "sesoi", message: expect.stringContaining("Use 1 ") });
    expect(sizeGate(named, waitingGates(build, decisions))).toBeNull();
    expect(sizeGate({ ...named, decisions: { ...decisions, sesoi: 1 } }, [])).toBeNull();
    expect(sizeGate({ ...named, decisions: { ...decisions, sesoi_unknown: true } }, [])).toBeNull();
    expect(sizeGate({ ...named, suggestions: [] }, [])).toBeNull();
  });
  it("is filled in where it is asked, until the person types or clears it", () => {
    expect(withProposedSize(named, "sesoi", {})).toEqual({ sesoi: 1 });
    expect(withProposedSize(named, "sesoi", { sesoi: null })).toEqual({ sesoi: null });
    expect(withProposedSize(named, "sesoi", { sesoi_unknown: true })).toEqual({ sesoi_unknown: true });
    expect(withProposedSize(named, "metric", {})).toEqual({});
    expect(withProposedSize({ ...named, decisions: { ...decisions, sesoi: 2 } }, "sesoi", {})).toEqual({});
  });
});

describe("the level of a plan that cannot confirm", () => {
  it("is set to exploring, the one answer that lets the plan go on", () => {
    expect(withOnlyLevel("level", {})).toEqual({ level: "exploration" });
    expect(withOnlyLevel("level", { level: "confirmation" })).toEqual({ level: "confirmation" });
    expect(withOnlyLevel("metric", {})).toEqual({});
  });
});

describe("whether the gate shows", () => {
  it("stays hidden as the pill once hidden, and opens when asked for", () => {
    const hidden = new Set(["level"]);
    expect(view({ hidden })).toMatchObject({ present: true, open: false, gate: { field: "level" } });
    expect(view({ hidden, requested: "level" }).open).toBe(true);
  });

  it("does not open by itself away from the step that builds the plan", () => {
    expect(view({ arrived: false })).toMatchObject({ present: true, open: false });
  });

  it("is never there for someone who may not edit or on a read-only run", () => {
    expect(view({ editable: false, requested: "level" })).toMatchObject({ gate: null, present: false, open: false });
  });

  it("opens the offer of a subgroup only when asked, and leaves no pill behind", () => {
    const none: PlanGate[] = [];
    expect(view({ queue: none, all: none, requested: "subgroups" })).toMatchObject({ open: true, present: true });
    expect(view({ queue: none, all: none })).toMatchObject({ present: false });
  });
});

describe("what the record says was taken from an agent", () => {
  const design = { suggestions: [{ field: "primary_metric", value: "rmse" }] } as unknown as Design;
  it("names the field when the proposal was chosen, and nothing for another choice", () => {
    expect(acceptedIn(design, { primary_metric: "rmse" })).toEqual(["primary_metric"]);
    expect(acceptedIn(design, { primary_metric: "mae" })).toEqual([]);
    expect(acceptedIn(design, {})).toEqual([]);
  });
});
