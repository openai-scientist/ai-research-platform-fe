import { describe, expect, it } from "vitest";

import type { Decisions, Design } from "@/lib/api/services/fetch-design";

import { cleaned, proposalWhy } from "./design-decisions";
import { critiqueCounts, gapStep, isSettled, pointText, refText } from "./design-labels";
import { questionRestored } from "./restore-question";

const sets = [
  { id: "c1", label: "Known", columns: ["age", "caffeine_cups"] },
  { id: "c2", label: "With sleep", columns: ["age", "caffeine_cups", "sleep_hours"] },
];
const design = (decisions: Partial<Decisions>) =>
  ({
    question: {
      hypothesis: {
        contrast: { kind: "feature_sets", sets },
        outcome: { column: "reaction_ms" },
        asked: { sesoi: 1 },
      },
    },
    decisions: { level: "confirmation", outcome: "reaction_ms", ...decisions },
  }) as unknown as Design;

describe("questionRestored", () => {
  it("puts back only what left the question", () => {
    expect(questionRestored(design({ feature_sets: sets }))).toEqual({ full_against_baseline: true });
    expect(questionRestored(design({ full_against_baseline: true, sesoi: 2 }))).toEqual({
      feature_sets: sets,
      sesoi: 1,
    });
  });

  it("has nothing to do when the plan keeps the question, or a size is not chosen yet", () => {
    expect(questionRestored(design({ feature_sets: sets, full_against_baseline: true }))).toBeNull();
    expect(questionRestored(design({ feature_sets: sets, full_against_baseline: true, sesoi: 1 }))).toBeNull();
  });
});

describe("cleaned", () => {
  it("loses no decision the screen does not edit", () => {
    const kept: Partial<Decisions> = {
      full_against_baseline: true,
      feature_sets: sets,
      assignment: "A draw for each row",
      rival_checks: [{ rival: "r1" }],
      own_methods: [{ id: "m" }],
      own_method_confirmations: { m: "abc" },
    };
    expect(cleaned({ level: "confirmation", ...kept })).toEqual({ level: "confirmation", ...kept });
  });
});

describe("the points of a review", () => {
  const point = (id: string, blocking = false, resolution: "limit" | "fixed" | null = null) =>
    ({ id, blocking, resolution, verdict: "fix" }) as const;

  it("counts a changed question as required, settled by accepting it", () => {
    expect(critiqueCounts([point("code:promise"), point("a", true), point("b")])).toEqual({
      required: 2,
      requiredAnswered: 0,
      optional: 1,
      optionalAnswered: 0,
    });
    expect(isSettled(point("code:promise", false, "limit"))).toBe(true);
    expect(isSettled(point("a", true, "limit"))).toBe(false);
  });
});

describe("words for a reader", () => {
  it("drops the account id of a proposal and names the part of a gap", () => {
    expect(proposalWhy("Suggested by 9d3680b8-2f84-4a14-a351-f3a8f54ce323 (practical): A threshold")).toBe(
      "A threshold",
    );
    expect(proposalWhy("Use absolute error")).toBe("Use absolute error");
    expect(gapStep("rows")).toBe("Which rows");
    expect(gapStep("S1")).toBe("What is estimated");
  });

  it("reads a point of the review without the platform's own names", () => {
    expect(pointText("It is a proxy.. Test it (or the rival model: decision rival_checks), or say why not.")).toBe(
      "It is a proxy. Test it (or the rival model), or say why not.",
    );
    expect(pointText("Please draft it. (The question's rivals, item code:rival:hypothesis-5b1c): x")).toBe(
      "Please draft it. (The question's rivals): x",
    );
    expect(pointText("Not told apart: it may bend..")).toBe("Not told apart: it may bend.");
    expect(pointText("And so on...")).toBe("And so on...");
    expect(refText("SAP missing data, if_then, data.limitations, hypothesis.rivals[0]")).toBe("SAP missing data");
    expect(refText("REFORMS 3.2")).toBe("REFORMS 3.2");
  });
});
