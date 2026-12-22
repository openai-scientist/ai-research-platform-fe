import { describe, expect, it } from "vitest";

import { matchingSuggestions } from "./suggestion-input";

const items = [{ value: "service.started" }, { value: "service.ready" }, { value: "MIT", hint: "MIT License" }];
const values = (typed: string) => matchingSuggestions(items, typed).map((item) => item.value);

describe("matchingSuggestions", () => {
  it("narrows the list to the typed text, in the value or its hint", () => {
    expect(values(" SERVICE.r ")).toEqual(["service.ready"]);
    expect(values("license")).toEqual(["MIT"]);
  });

  it("offers everything when nothing is typed, one is chosen, or none match", () => {
    for (const typed of ["", "service.ready", "research.run.x"]) expect(values(typed)).toHaveLength(3);
  });
});
