import { describe, expect, it } from "vitest";

import { getExplanationCopy } from "./explore-explanation";
import { explanationDraftMarkdown, parsePartialJson } from "./explore-explanation-stream";

describe("Detailed explanation being written", () => {
  it("reads JSON as far as it has been written", () => {
    expect(parsePartialJson("")).toBeNull();
    expect(parsePartialJson('{"language": "en", "result": "GBL aver')).toEqual({
      language: "en",
      result: "GBL aver",
    });
    expect(parsePartialJson('{"result": "Done.", "method": [{"title": "Group", "det')).toEqual({
      result: "Done.",
      method: [{ title: "Group" }],
    });
    expect(parsePartialJson('{"result": "Done.", "why')).toEqual({ result: "Done." });
    expect(parsePartialJson('{"result": "Say \\"hi')).toEqual({ result: 'Say "hi' });
  });

  it("shows the written sections under the saved explanation's titles", () => {
    const { sections } = getExplanationCopy("en");
    expect(explanationDraftMarkdown('{"language": "en"', sections)).toBe("");
    const json =
      '{"language": "en", "result": "GBL averaged 80.", "method": [{"title": "Group", "detail": "By group."}], ' +
      '"why": "", "meaning": "GBL is higher.", "caveats": ["Small groups."';
    expect(explanationDraftMarkdown(json, sections)).toBe(
      [
        `**${sections.result}**\n\nGBL averaged 80.`,
        `**${sections.method}**\n\n1. **Group** — By group.`,
        `**${sections.meaning}**\n\nGBL is higher.`,
        `**${sections.caveats}**\n\n- Small groups.`,
      ].join("\n\n"),
    );
  });
});
