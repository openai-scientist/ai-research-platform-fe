import { beforeEach, describe, expect, it, vi } from "vitest";

const post = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/core", () => ({ default: { post } }));

import { requestContentName } from "./content-name-suggestion";

describe("content name requests", () => {
  beforeEach(() => post.mockReset());

  it("deduplicates a source and sends no body", async () => {
    post.mockResolvedValue({});
    expect(await requestContentName("p", "dataset", "v1", "d1")).toBe(true);
    expect(await requestContentName("p", "dataset", "v1", "d1")).toBe(false);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("/projects/p/datasets/d1/versions/v1/name-suggestion");
  });
});
