import { expect, it } from "vitest";

import { mergeRepeats } from "./merge-repeats";

it("counts neighbours that say the same as one", () => {
  const rows = mergeRepeats(["a1", "a2", "b1", "a3"], (item) => item[0]);
  expect(rows.map(({ item, times }) => [item, times])).toEqual([
    ["a1", 2],
    ["b1", 1],
    ["a3", 1],
  ]);
});
