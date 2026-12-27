import { describe, expect, it } from "vitest";

import type { LiveThinkingStep } from "../timeline-reducer";
import { pipelineStates } from "./pipeline-states";

const BLUEPRINT = [
  { id: "claim", label: "Write claims", match: /hypothesis/i },
  { id: "columns", label: "Pick columns", match: /column/i },
  { id: "falsify", label: "Set the test", match: /threshold/i },
];
const step = (label: string, status: LiveThinkingStep["status"], kind: LiveThinkingStep["kind"] = "tool") =>
  ({ id: label, kind, label, status, at: "2026-12-27T00:00:00Z" }) as LiveThinkingStep;
const states = (index: number, steps?: LiveThinkingStep[]) =>
  pipelineStates(BLUEPRINT, index, steps).map((stage) => stage.state);

describe("pipelineStates", () => {
  it("does not tick earlier steps the agent never did", () => {
    expect(states(2)).toEqual(["pending", "pending", "active"]);
  });

  it("ticks a step once an action of that kind finished", () => {
    expect(states(2, [step("Read the columns", "done"), step("Save a hypothesis", "error")])).toEqual([
      "pending",
      "done",
      "active",
    ]);
  });

  it("keeps a finished step ticked when the agent goes back, and ignores its thinking", () => {
    expect(states(0, [step("Check the threshold", "done"), step("Think about a column", "done", "reasoning")])).toEqual(
      ["active", "pending", "done"],
    );
  });

  it("shows nothing as done when no agent works", () => {
    expect(states(-1, [step("Read the columns", "done")])).toEqual(["pending", "pending", "pending"]);
  });
});
