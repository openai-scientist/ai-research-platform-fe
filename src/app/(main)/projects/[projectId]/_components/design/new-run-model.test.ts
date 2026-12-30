import { describe, expect, it } from "vitest";

import type { HandoffDraft } from "@/lib/api/services/fetch-design";
import type { WorkspaceLinkRecord } from "@/lib/api/services/hsw";
import type { ProjectDesign } from "@/lib/design-runs";

import { initialForm } from "./new-design-draft";
import { comparisons, handoffCards, type Piece, sealedLine, sentence } from "./new-run-model";

const A = "hypothesis-a";
const B = "hypothesis-b";

function hypothesis(id: string) {
  return {
    id,
    question_type: "predict" as const,
    claim: "predictive" as const,
    population: { text: "Students" },
    contrast: { kind: "models" as const, text: "A model against a baseline." },
    direction: "increase" as const,
    origin: { kind: "exploration" as const },
    outcome: { column: "final_score" },
  };
}

const column = (name: string) => ({
  name,
  meaning: name,
  kind: "numeric" as const,
  role: "covariate" as const,
  measured: "before_time_zero" as const,
});

const predictors = ["study_hours", "attendance_pct", "pretest_score"];

function draftWith(second: string[] = ["attendance_pct", "pretest_score"]): HandoffDraft {
  return {
    sha256: "s1",
    hypotheses: [A, B].map((id) => ({
      id,
      statement: id,
      look: null,
      prediction: "Better",
      refuted_if: null,
      predictors,
      baseline: id === A ? ["attendance_pct", "pretest_score"] : second,
    })),
    fields: {
      data: {
        rows: 320,
        unit: "student",
        dictionary: [...predictors, "final_score"].map(column),
        sealed: { method: "random", rows: 64, opened: false },
      },
      hypotheses: [hypothesis(A), hypothesis(B)],
      researcher: { prior_knowledge: "Data Card" },
    },
  };
}

const read = (pieces: Piece[]) => pieces.map((p) => (typeof p === "string" ? p : `*${p.strong}*`)).join("");

describe("what is compared, in a sentence", () => {
  it("says what is added to what is already known", () => {
    const draft = draftWith();
    expect(read(sentence(draft, initialForm(draft), A))).toBe(
      "Does adding *study hours* predict *final score* better than *attendance pct* and *pretest score* alone?",
    );
  });

  it("does not turn a claim of no difference into its opposite", () => {
    const draft = draftWith([]);
    const form = initialForm(draft);
    for (const id of [A, B]) form.hypotheses[id] = { ...form.hypotheses[id], direction: "no_difference" };
    expect(read(sentence(draft, form, A))).toBe(
      "Does adding *study hours* to *attendance pct* and *pretest score* leave the prediction of *final score* about as good?",
    );
    expect(read(sentence(draft, form, B))).toContain("no better than a simple guess?");
  });

  it("asks about more of an amount, with no groups to name", () => {
    const draft = draftWith();
    draft.hypotheses[0].predictors = ["study_hours"];
    Object.assign(draft.fields.hypotheses[0], { question_type: "compare_groups", contrast: { kind: "amount" } });
    expect(read(sentence(draft, initialForm(draft), A))).toBe("Does *final score* go up with more *study hours*?");
  });

  it("says one sentence for hypotheses that compare the same", () => {
    const draft = draftWith();
    const [only, ...rest] = comparisons(draft, initialForm(draft), [A, B]);
    expect(rest).toEqual([]);
    expect(only).toMatchObject({ ids: [A, B], label: "", columns: predictors });
  });

  it("says one sentence each for hypotheses that compare different columns", () => {
    const draft = draftWith([]);
    const both = comparisons(draft, initialForm(draft), [A, B]);
    expect(both.map((c) => [c.label, c.ids])).toEqual([
      ["H1", [A]],
      ["H2", [B]],
    ]);
    expect(read(both[1].pieces)).toBe(
      "Does reading *study hours*, *attendance pct* and *pretest score* predict *final score* better than a simple guess?",
    );
  });

  it("says when nothing is new", () => {
    const draft = draftWith(predictors);
    expect(read(sentence(draft, initialForm(draft), B))).toContain("Nothing new is tested yet");
  });

  it("writes the other question types from their contrast", () => {
    const draft = draftWith();
    const form = initialForm(draft);
    const as = (patch: object) => {
      form.hypotheses[A] = { ...form.hypotheses[A], ...patch };
      return read(sentence(draft, form, A));
    };
    expect(as({ questionType: "compare_methods" })).toBe(
      "Compared: A model against a baseline. It is judged by *final score*.",
    );
    expect(as({ questionType: "compare_groups", groupColumn: "club", groupA: "1", groupB: "0" })).toBe(
      "Does *final score* differ between rows where *club* is *1* and rows where it is *0*?",
    );
    expect(as({ questionType: "describe" })).toBe("How large is *final score*, and how precisely can that be said?");
  });

  it("names the hypothesis that is explored and not tested", () => {
    const draft = draftWith();
    draft.hypotheses[0].statement = "Sleep moves with the score.";
    const form = initialForm(draft);
    form.hypotheses[A] = { ...form.hypotheses[A], questionType: "explore" };
    expect(read(sentence(draft, form, A))).toBe("Explored, not tested: *Sleep moves with the score*.");
  });

  it("says whether the rows kept aside can still confirm a result", () => {
    const draft = draftWith();
    expect(sealedLine(draft)).toBe("64 rows are kept unopened and are used once, at the end, to confirm the result.");
    if (draft.fields.data) draft.fields.data.sealed = { method: "random", rows: 64, opened: true };
    expect(sealedLine(draft)).toBe(
      "The 64 rows kept aside were already opened by an earlier run, so this design can give a lead, not a confirmed result.",
    );
    if (draft.fields.data) draft.fields.data.sealed = { method: "random", rows: 0, opened: false };
    expect(sealedLine(draft)).toBeNull();
  });
});

describe("the handoffs offered", () => {
  const link = (id: string, shas: string[]): WorkspaceLinkRecord => ({
    id,
    version: 3,
    status: "accepted",
    source: { kind: "question", run_number: 3 },
    response: { by: "user-1", at: "2026-12-23T06:20:59Z" },
    items: shas.map((sha) => ({
      object_id: `handed-${sha}`,
      version: 1,
      kind: "question.handed",
      preview: { document_sha256: sha, question_text: "Does it?", hypothesis_count: 2 },
    })),
  });
  const design = (key: string, number: number) =>
    ({ question: { key, text: "" }, run: { number } }) as unknown as ProjectDesign;

  it("shows each part of a handoff with what the link tells", () => {
    const cards = handoffCards([link("l1", ["a", "b"])], [design("handed-b:1", 2), design("handed-b:1", 2)]);
    expect(cards.map((c) => [c.sha, c.part, c.parts, c.usedIn])).toEqual([
      ["a", 0, 2, []],
      ["b", 1, 2, [2]],
    ]);
    expect(cards[0]).toMatchObject({ runNumber: 3, question: "Does it?", count: 2, acceptedBy: "user-1" });
  });

  it("adds the parts only the drafts tell", () => {
    const cards = handoffCards([link("l1", [])], [], { linkId: "l1", shas: ["a", "b"] });
    expect(cards.map((c) => c.sha)).toEqual(["a", "b"]);
    expect(handoffCards([link("l1", [])], []).map((c) => c.sha)).toEqual([null]);
  });
});
