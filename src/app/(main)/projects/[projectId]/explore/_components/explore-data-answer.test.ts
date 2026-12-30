import { describe, expect, it } from "vitest";

import { dataAnswerMarkdown } from "./explore-data-answer";
import { detailAfter, explanationMarkdown } from "./explore-explanation-stream";

describe("A data answer as one text", () => {
  it("puts the detailed explanation after the short one, under titles in its language", () => {
    const detail = {
      language: "vi",
      result: "GBL cao hơn.",
      method: [{ title: "Nhóm", detail: "Theo nhóm.", formula: null, code_lines: null }],
      why: "",
      meaning: "",
      caveats: [],
    };
    const text = dataAnswerMarkdown("GBL averaged 80.", explanationMarkdown(detail));
    expect(text.startsWith("GBL averaged 80.")).toBe(true);
    expect(text).toContain("**Kết quả**");
    expect(text).toContain("1. **Nhóm** — Theo nhóm.");
    expect(dataAnswerMarkdown(null, "")).toBe("");
    // the result is not told twice under a short answer that gives it
    expect(detailAfter("GBL averaged 80.", detail)).not.toContain("Kết quả");
    expect(detailAfter("GBL averaged 80.", detail)).toContain("Theo nhóm.");
    expect(detailAfter(null, detail)).toContain("GBL cao hơn.");
  });
});
