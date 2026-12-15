import { createElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import { describe, expect, it } from "vitest";

import type { ExploreReportProgressItem } from "@/lib/api/services/fetch-explore";

import { createDraftStream, markdownBlocks, nextShown, wholeWords } from "./explore-draft-stream";
import { rehypeFadeWords } from "./explore-fade-words";
import {
  activitySources,
  draftMarkdown,
  ExploreDraftAnswer,
  ExploreLiveActivity,
  streamedCode,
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
  it("shows the analysis code inside the analysis step, not after the steps", () => {
    const html = renderToStaticMarkup(
      createElement(ExploreLiveActivity, {
        startedAtMs: Date.now(),
        items,
        analysisDetail: createElement("pre", { "data-detail": "code" }, "result_df = df"),
      }),
    );
    const step = html.indexOf("Generating an answer from retrieved excerpts");
    const detail = html.indexOf('data-detail="code"');
    expect(step).toBeGreaterThan(-1);
    expect(detail).toBeGreaterThan(step);
    expect(html.indexOf("</ol>")).toBeGreaterThan(detail);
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
  it("shows a word only once it is whole, at an even pace that catches up with bursts", () => {
    expect(wholeWords("The base mod", 12, false)).toBe("The base ");
    expect(wholeWords("The base model", 14, true)).toBe("The base model");
    expect(wholeWords("Eight", 5, false)).toBe("");
    expect(nextShown(0, 400, 16)).toBeGreaterThan(nextShown(0, 40, 16)); // a burst is caught up faster
    expect(nextShown(10, 12, 1000)).toBe(12); // never past what has arrived
    expect(nextShown(0, 1, 1)).toBe(1); // always moves
  });
  it("splits Markdown into blocks, never inside a fence or a formula", () => {
    expect(markdownBlocks("Lead.\n\n- a\n- b\n\n$$\nx\n\ny\n$$")).toEqual(["Lead.", "- a\n- b", "$$\nx\n\ny\n$$"]);
    expect(markdownBlocks("```\na\n\nb\n```")).toEqual(["```\na\n\nb\n```"]);
  });
  it("fades each word in, leaving code alone", () => {
    const html = renderToStaticMarkup(
      createElement(ReactMarkdown, { rehypePlugins: [rehypeFadeWords] }, "The **base** model `x y`"),
    );
    expect(html).toContain(
      '<span class="explore-word">The</span> <strong><span class="explore-word">base</span></strong>',
    );
    expect(html).toContain("<code>x y</code>");
  });
  it("streams the answer outside React state to whoever listens", () => {
    const stream = createDraftStream();
    let heard = 0;
    const stop = stream.subscribe(() => heard++);
    stream.append("Eight ");
    stream.append("heads.");
    expect(stream.read()).toBe("Eight heads.");
    stream.reset();
    stop();
    stream.append("x");
    expect(heard).toBe(3);
    const html = renderToStaticMarkup(
      createElement(ExploreDraftAnswer, { stream: createDraftStream(), writing: true }),
    );
    expect(html).toBe(""); // nothing written yet
  });
});

describe("Analysis code being written", () => {
  it("shows the block being written, with its language", () => {
    expect(streamedCode("Planning the chart")).toBeNull();
    expect(streamedCode('```json\n{"chart": {}}')).toEqual({ code: '{"chart": {}}', language: "json" });
    const plan = '```json\n{"chart": {}}\n```\n';
    expect(streamedCode(`${plan}\`\`\`python`)).toEqual({ code: '{"chart": {}}', language: "json" });
    expect(streamedCode(`${plan}\`\`\`python\nimport pandas as pd\nresult_df = df`)).toEqual({
      code: "import pandas as pd\nresult_df = df",
      language: "python",
    });
    expect(streamedCode("```\nresult_df = df\n```\nmore")).toEqual({ code: "result_df = df", language: undefined });
  });
});
