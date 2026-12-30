import { describe, expect, it } from "vitest";

import { tutorReadableText } from "./tutor-readable-text";

describe("tutorReadableText", () => {
  it("drops record citations", () => {
    expect(
      tutorReadableText(
        "Not every step failed. [Verification: `verification-863a1a330b91c4cb~19fdf6ad-90a`] Details were withheld. [Study record: `datasetversion-92c5823206cfd6b9`]",
      ),
    ).toBe("Not every step failed. Details were withheld.");
    expect(tutorReadableText("The gain is 0.05 AUC. [record:6125; a recorded item]")).toBe("The gain is 0.05 AUC.");
    expect(tutorReadableText("It was set at 0.05 AUC (see `run-1a9cf644`).")).toBe("It was set at 0.05 AUC.");
  });

  it("keeps links, numbers and plain brackets", () => {
    const text = "See [the docs](https://example.com/a) for the top-100000 rows, COVID-19 and [optional] notes.";
    expect(tutorReadableText(text)).toBe(text);
  });

  it("hides a citation still being streamed", () => {
    expect(tutorReadableText("Details were withheld. [Study record: `datasetv", true)).toBe("Details were withheld.");
  });
});
