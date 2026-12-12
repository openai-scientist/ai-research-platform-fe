import { describe, expect, it } from "vitest";

import { pdfLoadFailure } from "./explore-pdf-error";

describe("PDF load failures", () => {
  it("treats missing and inaccessible files identically", () => {
    for (const status of [401, 403, 404, 410]) expect(pdfLoadFailure({ status })).toBe("unavailable");
  });

  it("handles malformed PDFs and network errors without assuming the cause", () => {
    expect(pdfLoadFailure(new Error("Invalid PDF"))).toBe("failed");
    expect(pdfLoadFailure({ status: 500 })).toBe("failed");
    expect(pdfLoadFailure(null)).toBe("failed");
  });
});
