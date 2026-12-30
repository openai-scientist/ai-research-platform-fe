import { describe, expect, it } from "vitest";

import type { HswStudioReview } from "@/lib/api/services/hsw";

import {
  canvasCopy,
  ethicsStatus,
  objectionReply,
  plainLimitation,
  reviewCopy,
  termNotes,
  unitAfter,
} from "./plain-copy";

describe("plainLimitation", () => {
  it("keeps what is missing and drops the rule it is filed under", () => {
    expect(
      plainLimitation(
        "Synthesis: put the evidence together: every kept study has its design appraised, confirmed by a person (fail: some kept studies are not appraised or confirmed)",
      ),
    ).toEqual({ step: "Synthesis", text: "Some kept studies are not appraised or confirmed" });
    expect(
      plainLimitation(
        "Hypothesis: state what is expected: a reviewer (unless before the choice) agrees (left open: Challenge point 0 remains unresolved. Feasibility is unknown.)",
      ),
    ).toEqual({ step: "Hypothesis", text: "One point of the reviewer remains unresolved. Feasibility is unknown." });
  });

  it("leaves a sentence a person wrote as it is", () => {
    expect(plainLimitation("Only simulated students were studied.")).toEqual({
      step: null,
      text: "Only simulated students were studied.",
    });
  });
});

describe("canvasCopy", () => {
  it("writes no ids and no notation", () => {
    expect(
      canvasCopy(
        "The creator reports a positive term (decision-6ae2d81468e6919b); this is a premise. sourcecard-f9f8632cdb8311e8 frames it differently.",
      ),
    ).toBe("The creator reports a positive term; this is a premise. The source frames it differently.");
    expect(canvasCopy("data version datasetversion-d80cfde63d98c606, I generated this file.")).toBe(
      "I generated this file.",
    );
    expect(canvasCopy("if B: Retain the simpler model.")).toBe("If it does not hold: Retain the simpler model.");
  });
});

describe("reviewCopy", () => {
  it("names a record instead of showing its id", () => {
    expect(reviewCopy("It rests on run-1cbd47193b01d91e only")).toBe("It rests on the run only");
    expect(reviewCopy("Kept under include_1.: The rule holds")).toBe("Kept under inclusion rule 1. The rule holds");
  });
});

describe("ethicsStatus", () => {
  const review = (state: string, why: string | null) =>
    ({
      ethics: { items: [{ answered: true }, {}] },
      exit_requirements: [{ step: "critique", checks: [{ name: "ethics", state, why, evidence: {} }] }],
    }) as unknown as HswStudioReview;

  it("does not count open questions of a study that needs none", () => {
    expect(ethicsStatus(review("na", "the study touches no sensitive data"))).toEqual({
      needed: false,
      open: 0,
      text: "Not needed: the study touches no sensitive data",
    });
    expect(ethicsStatus(review("fail", null))).toEqual({ needed: true, open: 1, text: "1 of 2 questions answered" });
    expect(ethicsStatus(null)).toBeNull();
  });
});

describe("termNotes", () => {
  it("explains only the terms that are there", () => {
    expect(termNotes(["a held-out RMSE improvement exceeding one point", "less than one point of RMSE"])).toEqual([
      "RMSE is the typical size of a prediction error, in the units of the outcome. Lower is better.",
      "Held-out rows are the ones kept aside, not used to find the pattern.",
    ]);
    expect(termNotes(["Sleep shortens reaction time"])).toEqual([]);
  });
});

describe("objectionReply", () => {
  it("takes only a fix as settled", () => {
    expect(objectionReply("fixed").settled).toBe(true);
    expect(objectionReply("confirmed")).toEqual({ label: "Accepted, not solved", settled: false });
  });
});

describe("unitAfter", () => {
  it("says one of a unit in the singular", () => {
    expect(unitAfter(1, "exam score points per study hour")).toBe("exam score point per study hour");
    expect(unitAfter(1, "points of exam_score")).toBe("point of exam_score");
    expect(unitAfter(2, "exam score points per study hour")).toBe("exam score points per study hour");
    expect(unitAfter(1, "ms")).toBe("ms");
    expect(unitAfter(1, "mean loss")).toBe("mean loss");
  });
});

describe("what the checks wrote", () => {
  it("counts the ethics questions in one way", () => {
    expect(reviewCopy("5 of five items unanswered")).toBe("Ethics questions without an answer: 5 of 5");
  });

  it("names a step that changed nothing", () => {
    expect(plainLimitation("Question: Define the questions: it added nothing to the study")).toEqual({
      step: "Question",
      text: 'The step "Define the questions" changed nothing in the study',
    });
  });
});
