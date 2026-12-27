import { describe, expect, it } from "vitest";

import { workspaceLabel } from "./stage-name";

describe("workspaceLabel", () => {
  it("uses the stage's name for a workspace nobody named", () => {
    expect(workspaceLabel("data", "Dataset")).toBe("Data preparation");
    expect(workspaceLabel("design", "Experimental Design")).toBe("Design");
    expect(workspaceLabel("question", null)).toBe("Hypothesis");
  });

  it("keeps a name a person gave", () => {
    expect(workspaceLabel("data", "Loan data")).toBe("Loan data");
    expect(workspaceLabel(undefined, "Loan data")).toBe("Loan data");
    expect(workspaceLabel(undefined, null)).toBe("Workspace");
  });
});
