import { describe, expect, it } from "vitest";

import { revealSlice, revealStep } from "./explore-reveal";

describe("Answer reveal", () => {
  it("reveals any answer within the reveal time", () => {
    expect(revealStep(20)).toBe(2); // short answers still take about half a second
    expect(revealStep(5000)).toBeGreaterThan(40); // long ones never take more than ~2.6s
  });
  it("ends on a whole word and closes open Markdown", () => {
    expect(revealSlice("The base model used **8 attention heads**.", 5)).toBe("The base");
    expect(revealSlice("The base model used **8 attention heads**.", 24)).toBe("The base model used **8 attention**");
    expect(revealSlice("Use `d_model` here", 6)).toBe("Use `d_model`");
    expect(revealSlice("size $$d_{model}$$ for", 7)).toBe("size $$d_{model}$$");
    expect(revealSlice("at $$pos + k$$ here", 6)).toBe("at "); // a formula shows only when whole
  });
  it("holds back a half-shown citation and shows a finished answer as is", () => {
    expect(revealSlice("Dropout was 0.1 [2] in all layers.", 17)).toBe("Dropout was 0.1 [2]");
    expect(revealSlice("Dropout was 0.1 [2", 17)).toBe("Dropout was 0.1 ");
    expect(revealSlice("Done.", 99)).toBe("Done.");
  });
});
