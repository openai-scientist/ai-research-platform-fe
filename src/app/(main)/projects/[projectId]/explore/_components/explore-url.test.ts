import { describe, expect, it } from "vitest";

import { explorePaperUrl, parseExploreBootstrapPaperId, stripExploreBootstrapQuery } from "./explore-url";

describe("paper Explore links", () => {
  it("encodes project and file identifiers and parses the paper parameter", () => {
    expect(explorePaperUrl({ id: "project /1" }, "paper /1")).toBe("/projects/project%20%2F1/explore?paper=paper+%2F1");
    expect(parseExploreBootstrapPaperId({ paper: " paper /1 " })).toBe("paper /1");
    expect(parseExploreBootstrapPaperId({ paper: "  " })).toBeNull();
  });
  it("removes one-shot source parameters and preserves other query and hash", () => {
    expect(stripExploreBootstrapQuery("https://example.com/projects/p/explore?paper=id&x=1#section")).toBe(
      "/projects/p/explore?x=1#section",
    );
  });
});
