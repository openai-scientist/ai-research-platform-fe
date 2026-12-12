import { describe, expect, it } from "vitest";

import { resolveSourceMention } from "./explore-mention";

function setup() {
  const revision = { current: 1 };
  let settle!: (value: boolean) => void;
  const selection = new Promise<boolean>((resolve) => {
    settle = resolve;
  });
  const result = resolveSourceMention({
    draft: "Compare @pa please",
    start: 8,
    end: 11,
    title: "Paper A",
    revision: 1,
    currentRevision: () => revision.current,
    select: () => selection,
  });
  return { revision, settle, result };
}

describe("source mention completion", () => {
  it("inserts at the caret after a successful selection", async () => {
    const { settle, result } = setup();
    settle(true);
    expect(await result).toEqual({ draft: "Compare Paper A  please", caret: 16 });
  });
  it("preserves intervening typing, including after a remount and reverting text", async () => {
    const { revision, settle, result } = setup();
    revision.current += 2;
    settle(true);
    expect(await result).toBeNull();
  });
  it("does not insert after cancellation or failure", async () => {
    const { settle, result } = setup();
    settle(false);
    expect(await result).toBeNull();
    await expect(
      resolveSourceMention({
        draft: "@a",
        start: 0,
        end: 2,
        title: "A",
        revision: 0,
        currentRevision: () => 0,
        select: async () => {
          throw new Error("failed");
        },
      }),
    ).resolves.toBeNull();
  });
});
