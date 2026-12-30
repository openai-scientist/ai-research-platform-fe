import { describe, expect, it } from "vitest";

import type { ResearchFlow, StageHeadline } from "@/lib/api/services/fetch-research";

import { chaptersOf } from "./report-chapters";

const stage = (kind: ResearchFlow["kind"], headline: StageHeadline | null, concluded: string[] = []): ResearchFlow => ({
  kind,
  made: true,
  headline,
  concluded: concluded.map((text) => ({ text, why: null, importance: 4 })),
});

describe("the chapters", () => {
  it("are written from what each stage says of itself", () => {
    const { introduction, methods, results } = chaptersOf({
      flow: [
        stage("data", {
          rows: 423,
          columns: 8,
          rows_kept_aside: 85,
          row_is: "Student observation",
          collected_by: "unknown",
        }),
        stage("question", { why_it_matters: "It settles a test" }, [
          "The question chosen: Does it?",
          "Expected: more.",
        ]),
        stage("design", { estimand: { summary: "The change in score" }, sesoi: 1 }),
        stage("execution", null, ["What the results say of the hypothesis: it holds", "Fold by fold: 4 of 5."]),
      ],
    });
    const texts = (list: typeof results) => list.map((s) => [s.title, ...s.sentences.map((l) => l.text)]);
    expect(texts(introduction)).toEqual([["The question", "It settles a test.", "Expected: more."]]);
    expect(texts(methods)).toEqual([
      [
        "The data",
        "The table has 423 rows and 8 columns; 85 rows kept aside for one final check.",
        "One row is: student observation.",
      ],
      ["The plan", "What is estimated: The change in score.", "The smallest difference that matters is 1."],
    ]);
    expect(texts(results)).toEqual([["What the run recorded", "Fold by fold: 4 of 5."]]);
  });

  it("leave out a stage that made nothing", () => {
    expect(chaptersOf({ flow: [{ ...stage("data", { rows: 3 }), made: false }] })).toEqual({
      introduction: [],
      methods: [],
      results: [],
    });
  });
});
