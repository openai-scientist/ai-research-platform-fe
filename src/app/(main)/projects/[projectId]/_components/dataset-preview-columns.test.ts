import { createElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { DatasetPreviewColumns } from "./dataset-preview-columns";

describe("preview columns", () => {
  it("shows supplied names and labels unnamed columns without inventing statistics", () => {
    const html = renderToStaticMarkup(createElement(DatasetPreviewColumns, { columns: ["subject_id", ""] }));
    expect(html).toContain("subject_id");
    expect(html).toContain("Column 2");
    expect(html).toContain("distinct summaries are unavailable");
  });
});
