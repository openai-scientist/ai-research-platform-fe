import { createElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { ExploreReportProgressItem } from "@/lib/api/services/fetch-explore";

import {
  activitySources,
  draftMarkdown,
  ExploreDraftAnswer,
  ExploreLiveActivity,
  thinkingElapsed,
} from "./explore-live-activity";

const paper = (id: string) => ({ id, kind: "paper" as const, label: `Paper ${id}` });
const items: ExploreReportProgressItem[] = [
  { at: "2026-12-13T09:00:00Z", type: "route", label: "Selected papers source" },
  {
    at: "2026-12-13T09:00:01Z",
    type: "retrieve",
    label: "Searching selected papers",
    sources: ["1", "2", "3", "4", "5", "6"].map(paper),
  },
  { at: "2026-12-13T09:00:02Z", type: "synthesize", label: "Generating an answer from **retrieved** excerpts" },
];

describe("Live ask activity", () => {
  it("counts the time and lists each reported source once", () => {
    expect(thinkingElapsed(0, 7_900)).toBe("7s");
    expect(thinkingElapsed(0, 65_000)).toBe("1m 05s");
    expect(activitySources([...items, { ...items[1], at: "later" }]).map((s) => s.id)).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
    ]);
  });
  it("shows the searched sources and the steps, the last one running", () => {
    const html = renderToStaticMarkup(createElement(ExploreLiveActivity, { startedAtMs: Date.now(), items }));
    expect(html).toContain("Thinking");
    expect(html).toContain("Searched");
    expect(html).toContain("Paper 4");
    expect(html).not.toContain(">Paper 5<");
    expect(html).toContain("+2 more");
    expect(html).toContain("Searching selected papers");
    expect(html).toContain("Generating an answer from retrieved excerpts");
    expect(html).not.toContain("Selected papers source"); // routing is not a step worth showing
    expect(html.match(/explore-step-active/g)).toHaveLength(1);
  });
  it("stops highlighting once stopping", () => {
    const html = renderToStaticMarkup(
      createElement(ExploreLiveActivity, { startedAtMs: Date.now(), items, stopping: true }),
    );
    expect(html).toContain("Stopping");
    expect(html).not.toContain("explore-step-active");
  });
});

describe("Answer being written", () => {
  it("holds back a formula until it is closed and closes open emphasis", () => {
    expect(draftMarkdown(String.raw`Size \(d_{model}\) and \(2\pi`)).toBe("Size $$d_{model}$$ and ");
    expect(draftMarkdown("The **big model")).toBe("The **big model**");
    expect(draftMarkdown("Eight heads [1")).toBe("Eight heads ");
    expect(draftMarkdown("chose sinusoids because they **")).toBe("chose sinusoids because they ");
    expect(draftMarkdown("set `")).toBe("set ");
  });
  it("shows the text with a caret while writing", () => {
    const html = renderToStaticMarkup(createElement(ExploreDraftAnswer, { text: "The base **model", writing: true }));
    expect(html).toContain('data-writing="true"');
    expect(html).toContain("<strong>model</strong>");
  });
});
