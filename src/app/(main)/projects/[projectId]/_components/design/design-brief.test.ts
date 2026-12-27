import { describe, expect, it } from "vitest";

import type { Design, StudyRecordItem } from "@/lib/api/services/fetch-design";

import { designBrief, designWeakness, draftedReason, handedBrief, sentAgain } from "./design-brief";

const point = (over: object) => ({
  id: "c1",
  source: "critic",
  ref: "",
  text: "Rows are weighed, not people.",
  verdict: "fix",
  blocking: false,
  resolution: null,
  reason: null,
  ...over,
});

const design = (protocol: object, data: object = {}) =>
  ({
    title: "Sleep helps",
    question: { text: "Sleep helps to predict reaction time." },
    data: { sealed_rows: 96, sealed_spent: false, ...data },
    protocol: {
      level: "confirmation",
      analysis: { rule: { sesoi: 1 } },
      diagnosis: { adequate: false, power_at_sesoi: 0.04 },
      dry_run: { status: "passed" },
      critique: { items: [] },
      ...protocol,
    },
  }) as unknown as Design;

describe("designBrief", () => {
  it("says a weak test in plain words before the plan is locked", () => {
    const got = designBrief(design({}));
    expect(got.weak).toEqual([
      "If a difference just big enough to matter exists, this test finds it only about 4 times in 100.",
    ]);
    expect(got.facts).toContain("Tested once on 96 rows nobody has looked at.");
  });

  it("does not promise a confirmed result on rows already opened", () => {
    const got = designBrief(design({}, { sealed_spent: true }));
    expect(got.weak[0]).toMatch(/already opened/);
    expect(got.facts.join(" ")).not.toMatch(/nobody has looked/);
  });

  it("keeps the promise once the plan's own run has opened the rows", () => {
    const got = designBrief(design({}, { sealed_spent: true, sealed_opened_here: true }));
    expect(got.weak.join(" ")).not.toContain("earlier run");
    expect(got.facts.join(" ")).toContain("Tested once on 96 rows");
  });

  it("tells the assistant's own words from the researcher's", () => {
    const drafts = { promise: { resolution: "limit" as const, text: "I accept that this is\n exploratory.", seq: 1 } };
    const of = (reason: string | null) => draftedReason({ drafts }, { id: "promise", reason });
    expect(of("I accept that this is exploratory. ")).toBe(true);
    expect(of("The rows were opened before.")).toBe(false);
    expect(of(null)).toBe(false);
    expect(draftedReason({}, { id: "promise", reason: "Fine." })).toBe(false);
  });

  it("lists what was left open and what was accepted, with its reason", () => {
    const got = designBrief(
      design({
        critique: {
          items: [
            point({}),
            point({ id: "code:promise", source: "code", text: "Changed.", resolution: "limit", reason: "Fine here." }),
          ],
        },
      }),
    );
    expect(got.open).toEqual(["Rows are weighed, not people."]);
    expect(got.accepted).toEqual([{ text: "Changed.", reason: "Fine here.", drafted: false }]);
    expect(got.weak).toContain("1 point of the review left without an answer.");
  });

  it("says when the chance to find the difference was not estimated", () => {
    expect(designWeakness(design({ diagnosis: undefined }))).toEqual([
      "The chance that this test finds a difference of 1 was not estimated.",
    ]);
  });

  it("does not promise an acceptance to whoever asked for it themselves", () => {
    expect(handedBrief([design({})], "at_once").after).toMatch(/^it is accepted at once/);
    expect(handedBrief([design({})], "you").after).toMatch(/^you accept it/);
    expect(handedBrief([design({})]).after).toMatch(/^the person who asked accepts it/);
  });

  it("says when the plan holds on less than the hypothesis names", () => {
    const readings = [{ id: "better_size_unclear", hypothesis: "fits" }];
    const of = (text: string) => designWeakness({ ...design({ readings }), question: { text } } as unknown as Design);
    const less = /names a difference of 1, but this plan also says it holds/;
    expect(of("Sleep lowers the error by more than one millisecond.").join(" ")).toMatch(less);
    expect(of("Sleep lowers the error by more than 1 ms.").join(" ")).toMatch(less);
    expect(of("Sleep lowers the error, one of three.").join(" ")).not.toMatch(less);
  });

  it("says when no smallest difference is set", () => {
    const got = designWeakness(design({ analysis: { rule: { sesoi: null } }, diagnosis: undefined }));
    expect(got[0]).toMatch(/^No smallest difference/);
  });
});

describe("sentAgain", () => {
  const record = (seq: number, kind: string, payload: object) =>
    ({ seq, kind, payload, object_id: "d" }) as unknown as StudyRecordItem;
  const first = record(1, "design.decided", { decisions: { sesoi: null, primary_metric: "mae", features: [] } });

  it("has nothing to say of a plan never returned", () => {
    expect(sentAgain([first], "d")).toBeNull();
  });

  it("gives the reason of the return and what was changed since", () => {
    const got = sentAgain(
      [
        first,
        record(2, "object.rejected", { reason: "Set 1 ms." }),
        record(3, "design.decided", { decisions: { sesoi: 1, primary_metric: "mae", features: ["age"] } }),
        record(4, "design.statement", {}),
      ],
      "d",
    );
    expect(got).toEqual({
      reason: "Set 1 ms.",
      changes: [
        "The smallest difference that matters: not set → 1",
        "The variables the models read: changed",
        "The researcher's statement was written again.",
      ],
      answered: [],
    });
  });

  it("gives the points of the review answered since the return, each with its last answer", () => {
    const answer = (seq: number, item_id: string, reason: string) =>
      record(seq, "design.critique_answered", { item_id, resolution: "limit", reason });
    const got = sentAgain(
      [
        first,
        answer(2, "critic:1", "before"),
        record(3, "object.rejected", { reason: "Answer the points." }),
        answer(4, "critic:2", "first"),
        answer(5, "critic:2", "last"),
      ],
      "d",
    );
    expect(got?.changes).toEqual([]);
    expect(got?.answered).toEqual([{ id: "critic:2", fixed: false, reason: "last" }]);
  });
});
