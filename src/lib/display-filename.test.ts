import { describe, expect, it } from "vitest";

import { displayDatasetName, displayFilename } from "./display-filename";

describe("uploaded filename display", () => {
  it("preserves the original filename when no semantic suggestion is available", () => {
    expect(displayFilename("olist_customers-dataset.CSV")).toBe("olist_customers-dataset.CSV");
    expect(displayFilename("NLP_paper.v2.pdf")).toBe("NLP_paper.v2.pdf");
    expect(displayFilename("---.csv")).toBe("---.csv");
  });
  it("leaves custom dataset names untouched", () => {
    expect(displayDatasetName("sales_data", "sales_data.csv")).toBe("sales_data");
    expect(displayDatasetName("My_custom_name", "sales_data.csv")).toBe("My_custom_name");
  });
});
