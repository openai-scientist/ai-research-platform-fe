import { describe, expect, it } from "vitest";

import type { Design, StudyRecordItem } from "@/lib/api/services/fetch-design";

import type { BriefLine } from "../../workspaces/_components/decision-summary";
import { designBrief, designWeakness, handedBrief, openCounts, sentAgain, signWeakness } from "./design-brief";
import { answeredByAssistant } from "./design-labels";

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

const texts = (lines?: BriefLine[]) => lines?.map((line) => (typeof line === "string" ? line : line.text));
const marked = (lines?: BriefLine[]) => lines?.flatMap((line) => (typeof line === "string" ? [] : [line.tone]));
const lines = (brief: ReturnType<typeof handedBrief>, ask: string) => brief.answers.find((a) => a.ask === ask)?.says;
const says = (brief: ReturnType<typeof handedBrief>, ask: string) => texts(lines(brief, ask));
const TRUST = "How far can we trust it?";

describe("designBrief", () => {
  it("says a weak test in plain words before the plan is locked", () => {
    const got = designBrief(design({}));
    expect(says(got, "What will be tested?")).toEqual(["Sleep helps to predict reaction time."]);
    expect(says(got, TRUST)).toEqual([
      "It can confirm the answer once, on 96 rows nobody has looked at.",
      "If a difference just big enough to matter exists, this test finds it only about 4 times in 100.",
    ]);
    expect(says(got, "What is still open?")).toEqual(["Nothing was recorded."]);
    expect(marked(lines(got, TRUST))).toEqual(["good", "warn"]);
  });

  it("does not promise a confirmed result on rows already opened", () => {
    const got = designBrief(design({}, { sealed_spent: true }));
    expect(says(got, TRUST)?.[0]).toMatch(/^As a lead, not proof.*already looked at/);
    expect(says(got, TRUST)?.join(" ")).not.toMatch(/nobody has looked/);
  });

  it("keeps the promise once the plan's own run has opened the rows", () => {
    const got = designBrief(design({}, { sealed_spent: true, sealed_opened_here: true }));
    expect(says(got, TRUST)?.join(" ")).not.toContain("earlier run");
    expect(says(got, TRUST)?.[0]).toContain("on 96 rows nobody has looked at");
  });

  it("tells the assistant's own words from the researcher's", () => {
    const of = (by: string | null) => answeredByAssistant({ resolution: "limit", by });
    expect(of("assistant:gpt")).toBe(true);
    expect(of("the researcher")).toBe(false);
    expect(of(null)).toBe(false);
    expect(answeredByAssistant({ resolution: null, by: "assistant:gpt" })).toBe(false);
  });

  it("lists what was left open and what was accepted, with its reason", () => {
    const plan = design({
      critique: {
        items: [
          point({}),
          point({ id: "code:promise", source: "code", text: "Changed.", resolution: "limit", reason: "Fine here." }),
        ],
      },
    });
    const got = designBrief(plan);
    expect(got.open).toEqual(["Rows are weighed, not people."]);
    expect(got.accepted).toEqual([{ text: "Changed.", reason: "Fine here.", drafted: false }]);
    expect(signWeakness(plan)).toContain("1 point of the review left without an answer.");
    expect(says(got, "What is still open?")).toEqual(["1 reviewer point."]);
  });

  it("counts every limit of the plan by its kind, and a point it also carries once", () => {
    const limits = [
      "Not told apart by this plan: age.",
      "Not told apart by this plan: diet.",
      "The reviewer's opinion: Rows are weighed, not people. (nobody answered)",
      "Asked for and not answered before the plan was submitted: a code book",
      "Blank cells were not counted. Two columns.",
    ];
    const got = openCounts(design({ limits, critique: { items: [point({})] } }));
    expect(got).toEqual([
      { text: "1 request not answered.", tone: "warn" },
      "2 other explanations not ruled out, 1 reviewer point, 1 other limit.",
    ]);
  });

  it("says in one line each what counts as a yes", () => {
    const readings = [
      { id: "better", hypothesis: "fits", when: "x" },
      { id: "better_size_unclear", hypothesis: "fits_side", when: "y" },
    ];
    const got = handedBrief(design({ readings }));
    expect(says(got, "When is the answer yes?")).toHaveLength(2);
    const onlyGain = handedBrief(design({ readings: readings.slice(0, 1) }));
    expect(says(onlyGain, "When is the answer yes?")).toHaveLength(1);
    expect(says(handedBrief(design({})), "When is the answer yes?")).toBeUndefined();
  });

  it("says when the chance to find the difference was not estimated", () => {
    expect(designWeakness(design({ diagnosis: undefined }))).toEqual([
      "The chance that this test finds a difference of 1 was not estimated.",
    ]);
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
        record(3, "design.decided", {
          decisions: { sesoi: 1, primary_metric: "mae", features: ["age"], missing_mechanism: "mar" },
        }),
        record(4, "design.statement", {}),
      ],
      "d",
    );
    expect(got).toEqual({
      reason: "Set 1 ms.",
      changes: [
        "The smallest difference that matters: not set → 1",
        "The variables the models read: changed",
        "Why values are missing: not set → At random, given other columns",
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
    expect(got?.answered).toEqual([{ id: "critic:2", resolution: "limit", reason: "last" }]);
  });
});
