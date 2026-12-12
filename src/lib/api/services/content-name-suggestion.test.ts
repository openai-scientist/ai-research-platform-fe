import { beforeEach, describe, expect, it, vi } from "vitest";

const post = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/core", () => ({ default: { post } }));

import { requestContentName } from "./content-name-suggestion";

describe("content name requests", () => {
  beforeEach(() => {
    post.mockReset();
  });

  it("deduplicates a source and sends no body", async () => {
    post.mockResolvedValue({});
    expect(await requestContentName("p", "dataset", "v1", "d1")).toBe(true);
    expect(await requestContentName("p", "dataset", "v1", "d1")).toBe(false);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("/projects/p/datasets/d1/versions/v1/name-suggestion");
  });

  it("reports an unavailable suggestion even on a successful retry response", async () => {
    post.mockResolvedValue({ data: { data: { status: "unavailable" } } });
    expect(await requestContentName("p", "paper", "retry2", undefined, { refresh: true })).toBe(false);
  });

  it("allows explicit retries after an earlier request", async () => {
    post.mockResolvedValue({});
    expect(await requestContentName("p", "paper", "retry1")).toBe(true);
    expect(await requestContentName("p", "paper", "retry1", undefined, { refresh: true })).toBe(true);
    expect(post).toHaveBeenLastCalledWith("/projects/p/papers/retry1/name-suggestion?refresh=true");
  });

  it("keeps the original label when the endpoint is unavailable and does not retry automatically", async () => {
    post.mockRejectedValue(new Error("Not found"));
    expect(await requestContentName("p", "paper", "missing1")).toBe(false);
    expect(await requestContentName("p", "paper", "missing1")).toBe(false);
    expect(post).toHaveBeenCalledTimes(1);
  });
});
