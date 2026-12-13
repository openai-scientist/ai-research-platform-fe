import { describe, expect, it } from "vitest";

import { latexDelimitersToMath } from "./explore-math";

describe("LaTeX in document answers", () => {
  it("turns ( ) and [ ] into math", () => {
    expect(latexDelimitersToMath("same size \\(d_{\\text{model}}\\) as tokens")).toBe(
      "same size $$d_{\\text{model}}$$ as tokens",
    );
    expect(latexDelimitersToMath("from \\(2pi\\) to \\(10000 cdot 2pi\\).")).toBe(
      "from $$2pi$$ to $$10000 cdot 2pi$$.",
    );
    expect(latexDelimitersToMath("Where\n\\[ PE = sin(x) \\]\nholds")).toBe("Where\n\n$$\nPE = sin(x)\n$$\n\nholds");
  });
  it("preserves citation markers and literal delimiters in code", () => {
    const text = "Formula \\(x^2\\)[1]. Code: `\\(x^2\\)`.\n\n```tex\n\\[x^2\\]\n```";
    expect(latexDelimitersToMath(text)).toBe("Formula $$x^2$$[1]. Code: `\\(x^2\\)`.\n\n```tex\n\\[x^2\\]\n```");
  });
  it("leaves prose, citations and code alone", () => {
    const text = "It cost $5 and $10 [1]. Use `(x)` literally.";
    expect(latexDelimitersToMath(text)).toBe(text);
  });
});
