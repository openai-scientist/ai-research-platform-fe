import { describe, expect, it } from "vitest";

import { shortChoice, shortName } from "./design-chosen";
import { shortWhen } from "./design-sign";

describe("the sign gate in one line each", () => {
  it("ends a long choice at its first pause and keeps a short one whole", () => {
    expect(shortChoice("A lead, not a proof: the answer is not checked on data it has not seen")).toBe(
      "A lead, not a proof",
    );
    expect(
      shortChoice("Study hours were not assigned by a known random draw; the synthetic generation process is unknown."),
    ).toBe("Study hours were not assigned by a known random draw");
    expect(shortChoice("the change with each extra weekly study hour")).toBe(
      "The change with each extra weekly study hour",
    );
    expect(shortChoice("high: absences; low: exam_score")).toBe("high: absences; low: exam_score");
    expect(shortChoice("exam_score")).toBe("exam_score");
  });

  it("keeps a name it has no short form for", () => {
    expect(shortName("How sure the answer can be")).toBe("Certainty");
    expect(shortName("Something new")).toBe("Something new");
  });

  it("joins the results of one verdict without losing a side", () => {
    expect(
      shortWhen([
        "The difference is clearly smaller than 1, either way",
        "The outcome is clearly lower, by more than 1",
        "The outcome is clearly lower, but perhaps by less than 1",
      ]),
    ).toEqual(["Clearly lower, or clearly within 1, either way"]);
    expect(shortWhen(["The outcome is clearly lower, by more than 1"])).toEqual(["Clearly lower, by more than 1"]);
    expect(shortWhen(["The gain is clearly more than 1"])).toEqual(["The gain is clearly more than 1"]);
    expect(shortWhen(["The whole interval lies within ±1", "Any other interval"])).toHaveLength(2);
  });
});
