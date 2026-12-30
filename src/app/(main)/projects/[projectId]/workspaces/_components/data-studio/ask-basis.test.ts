import { createElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { parseStudyRecord } from "@/lib/api/services/dsw/agent-chat";

import { AskBasis, hasBasis } from "./ask-basis";
import { type AskQuestionItem, INITIAL_TIMELINE_STATE, reduceStudyRecord } from "./timeline-reducer";

const ask = (more: Record<string, unknown>) => {
  const record = parseStudyRecord({
    id: "r1",
    workspace_id: "w1",
    seq: 1,
    kind: "approval.requested",
    created_at: "2026-12-30T00:00:00Z",
    payload: {
      call_id: "c1",
      tool: "ask_researcher",
      question: "Which columns were known before the exam?",
      kind: "value",
      options: [{ label: "Study hours", recommended: true }, { label: "Absences" }],
      ...more,
    },
  });
  if (!record) throw new Error("not a record");
  return reduceStudyRecord(INITIAL_TIMELINE_STATE, record).items.at(-1) as AskQuestionItem;
};

describe("a question of the agent", () => {
  it("carries what it rests on, what is unsure and its picture", () => {
    const item = ask({
      context: {
        seen: "",
        evidence: [{ says: "Three entries are 999.", source: "counted in the table" }],
        unsure: "No codebook.",
      },
      arguments: {
        pick: "several",
        picture: {
          form: "range",
          title: "Change per hour",
          items: [{ label: "All rows", value: 2, low: 1.8, high: 2.2, stands_out: true }, { label: "no number" }],
          mark: 1,
          mark_label: "Your threshold",
        },
      },
    });
    expect(item.several).toBe(true);
    expect(item.picture?.items).toHaveLength(1);
    const page = renderToStaticMarkup(createElement(AskBasis, { ask: item }));
    for (const text of [
      "Three entries are 999.",
      "counted in the table",
      "No codebook.",
      "Your threshold",
      "1.8 to 2.2",
    ])
      expect(page).toContain(text);
  });

  it("shows nothing more when there is nothing", () => {
    const item = ask({ context: "Why I ask" });
    expect(item.several).toBe(false);
    expect(hasBasis(item)).toBe(false);
  });
});
