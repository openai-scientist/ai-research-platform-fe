import { describe, expect, it } from "vitest";

import { workingStage } from "./working-stage";

describe("workingStage", () => {
  it("follows the seconds spent", () => {
    expect(workingStage(0)).toBe("Reading the columns…");
    expect(workingStage(2)).toBe("Reading the columns…");
    expect(workingStage(3)).toBe("Writing Python code…");
    expect(workingStage(9)).toBe("Running it on the table…");
    expect(workingStage(15)).toBe("Drawing the chart…");
    expect(workingStage(120)).toBe("Still working…");
  });
});
