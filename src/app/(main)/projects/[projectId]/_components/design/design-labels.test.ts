import { describe, expect, it } from "vitest";

import { hypothesisBadge } from "./design-labels";

const A = "hypothesis-e450b807c830bf48";
const B = "hypothesis-bbbbbbbbbbbbbbbb";
const family = [{ hypothesis: A }, { hypothesis: B }];

describe("hypothesisBadge", () => {
  it("keeps a short id", () => {
    expect(hypothesisBadge("H1", family)).toBe("H1");
    expect(hypothesisBadge("H2a")).toBe("H2a");
  });

  it("numbers a long id by its place in the family", () => {
    expect(hypothesisBadge(A, family)).toBe("H1");
    expect(hypothesisBadge(B, family)).toBe("H2");
  });

  it("has no label for a long id outside a family, or no id", () => {
    expect(hypothesisBadge(A, null)).toBeNull();
    expect(hypothesisBadge("hypothesis-cccccccccccccccc", family)).toBeNull();
    expect(hypothesisBadge(undefined, family)).toBeNull();
  });
});
