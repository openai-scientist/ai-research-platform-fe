import { createElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ExploreDocumentPreview } from "./explore-document-preview";
import type { ActivePaperCitationTarget } from "./explore-papers";

const target: ActivePaperCitationTarget = {
  stepId: "step",
  n: 1,
  projectFileId: "doc",
  title: "Codebook",
  page: 1,
  bbox: null,
  quote: "Variable definition",
  confirmed: false,
};
describe("document citation preview", () => {
  it("shows a row and sheet with the source quote", () => {
    const html = renderToStaticMarkup(
      createElement(ExploreDocumentPreview, {
        target: { ...target, locator: { type: "row", row: 12, sheet: "Codes" } },
      }),
    );
    expect(html).toContain("Sheet Codes");
    expect(html).toContain("12");
    expect(html).toContain("Variable definition");
  });
  it("shows headings or an honest empty excerpt when no locator is available", () => {
    const section = renderToStaticMarkup(
      createElement(ExploreDocumentPreview, {
        target: { ...target, locator: { type: "section", headings: ["Methods", "Measures"], chunk_index: 2 } },
      }),
    );
    expect(section).toContain("Methods / Measures");
    const empty = renderToStaticMarkup(createElement(ExploreDocumentPreview, { target: { ...target, quote: "" } }));
    expect(empty).toContain("No citation excerpt is available");
    expect(empty).not.toContain("Page 1");
  });
});
