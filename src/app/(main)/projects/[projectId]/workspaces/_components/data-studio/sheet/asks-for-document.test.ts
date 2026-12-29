import { describe, expect, it } from "vitest";

import { asksForDocument } from "./asks-for-document";

describe("asksForDocument", () => {
  it("finds a question about a description of the data", () => {
    expect(asksForDocument("Did this dataset come with a description or codebook?")).toBe(true);
    expect(asksForDocument("Is there a document that says how the scores were measured?")).toBe(true);
  });

  it("leaves other questions alone", () => {
    expect(asksForDocument("Which column is the outcome?")).toBe(false);
    expect(asksForDocument("What does class describe?")).toBe(false);
    expect(asksForDocument("Do repeated rows stand for one student?")).toBe(false);
  });
});
