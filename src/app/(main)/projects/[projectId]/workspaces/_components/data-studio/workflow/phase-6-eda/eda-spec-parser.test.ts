import { describe, expect, it } from "vitest";

import { parseEdaSpec, sortLayerStatuses } from "./eda-spec-parser";

describe("EDA chart parsing", () => {
  it("reads outcome bars and the shuffle threshold", () => {
    const model = parseEdaSpec({
      layer: [
        {
          mark: "bar",
          encoding: { y: { field: "column" }, x: { field: "strength", scale: { domain: [0, 10] } } },
          data: {
            values: [
              { column: "age", strength: 3, p_value: 0.001, rows: 100, above_noise: "yes", capped: "no" },
              { column: "group", strength: 1, p_value: 0.1, rows: 95, above_noise: "no", capped: "no" },
            ],
          },
        },
        { mark: { type: "rule" }, data: { values: [{ noise_bar: 2 }] } },
      ],
    });
    expect(model?.kind).toBe("relation");
    if (model?.kind !== "relation") throw new Error("Expected relation chart");
    expect(model.noiseBar).toBe(2);
    expect(model.records.map((r) => [r.column, r.aboveNoise])).toEqual([
      ["age", true],
      ["group", false],
    ]);
  });
  it("rejects unsupported specs and preserves the input when sorting", () => {
    expect(parseEdaSpec({ mark: "point" })).toBeNull();
    const layers = [
      { layer: "outcome", state: "gated", reason: "" },
      { layer: "structure", state: "shown", reason: "" },
    ];
    expect(sortLayerStatuses(layers).map((l) => l.layer)).toEqual(["structure", "outcome"]);
    expect(layers[0].layer).toBe("outcome");
  });
});
