import { describe, expect, it } from "vitest";

import { shortHash } from "./dataset-version-integrity";

describe("shortHash", () => {
  it("shows the first 12 characters of a SHA-256", () => {
    expect(shortHash("a".repeat(64))).toBe("aaaaaaaaaaaa");
  });

  it("leaves a shorter value whole", () => {
    expect(shortHash("abc")).toBe("abc");
  });
});
