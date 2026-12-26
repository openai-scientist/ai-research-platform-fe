import { describe, expect, it } from "vitest";

import { answerShown } from "./evidence";
import { besideSize, sizeClaim } from "./size-claim";

const more = "Adding hours predicts scores with a held-out RMSE improvement exceeding one point.";
const less = "Study hours add less than one point of RMSE improvement because they overlap.";
const read = (low: number, high: number) => ({ results: [{ low, high }], size_that_matters: null });
const lead = (low: number, high: number) => ({
  answer: "more_unclear_size",
  level: "exploration",
  size_that_matters: null,
  results: [{ key: "d/development/C3-C2", answer: "more_unclear_size", low, high }],
});

describe("the size a hypothesis names", () => {
  it("is read from its words, unless it is on another scale", () => {
    expect(sizeClaim(more)).toEqual({ side: "more", size: 1 });
    expect(sizeClaim(less)).toEqual({ side: "less", size: 1 });
    expect(sizeClaim("It may reduce the error by more than 0.5 milliseconds.")).toEqual({ side: "more", size: 0.5 });
    expect(sizeClaim("It reduces the error by more than 10 percent.")).toBeNull();
    expect(sizeClaim("It lowers the error by less than 5%.")).toBeNull();
    expect(sizeClaim("It helps in schools with more than 100 students.")).toBeNull();
    expect(sizeClaim(undefined)).toBeNull();
  });

  it("is set beside the whole interval, and only when the plan tested no size", () => {
    expect(besideSize(read(-4.28, -1.48), more)).toBe("fits");
    expect(besideSize(read(-4.28, -1.48), less)).toBe("against");
    expect(besideSize(read(-0.8, -0.2), less)).toBe("fits");
    expect(besideSize(read(-4.28, -0.5), more)).toBe("open");
    expect(besideSize(read(-4.28, 0.5), more)).toBeNull();
    expect(besideSize({ ...read(-4.28, -1.48), size_that_matters: 1 }, more)).toBeNull();
  });

  it("does not let a large gain read as met by a hypothesis that denies it", () => {
    expect(answerShown(lead(-4.28, -1.48), more).label).toBe("Fits so far");
    expect(answerShown(lead(-4.28, -1.48), less).label).toBe("Does not fit so far");
    expect(answerShown(lead(-4.28, -0.5), more).label).toBe("Right direction, size unclear");
    expect(answerShown(lead(-4.28, -1.48), "Hours add less than a little.").label).toBe("Fits so far");
    expect(answerShown(lead(-4.28, -1.48), "Hours add less than 5% of the error.").label).toBe("Not settled");
  });

  it("says a confirmed answer without the reserve of a lead", () => {
    expect(answerShown({ answer: "yes", level: "confirmation" }).label).toBe("Holds");
    expect(answerShown({ answer: "yes", level: "exploration" }).label).toBe("Fits so far");
    expect(answerShown({ answer: "no", level: "exploration" }).label).toBe("Does not fit so far");
  });
});
