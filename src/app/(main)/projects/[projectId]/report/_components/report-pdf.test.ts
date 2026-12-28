import { createElement } from "react";

import { renderToBuffer } from "@react-pdf/renderer";
import { expect, it, vi } from "vitest";

import type { ReportSection, ResearchReport, Study, StudyLine } from "@/lib/api/services/fetch-research";

import { LONG, shortened } from "./paper-model";
import { loadFonts, ReportPdf, type ReportPdfInput } from "./report-pdf";

const stage = (kind: string, number: number) => ({
  id: `${kind}-${number}`,
  number,
  title: kind,
  status: "completed",
  started_at: "2026-12-25T00:00:00Z",
  started_by: null,
  finished_at: null,
  workspace: { id: kind, kind, name: kind, primary: true },
});

const section = (title: string, length: number): ReportSection => ({
  title,
  stage: "data",
  sentences: Array.from({ length }, (_, i) => ({
    text: `Dòng ${i} của ${title}: β → χ² ≥ 0, ${"một câu dài để sang trang mới ".repeat(12)}`,
    unsourced: i % 2 === 0,
  })),
});

function input(facts: number): ReportPdfInput {
  const line = { id: "l", design: stage("design", 1), execution: null } as unknown as StudyLine;
  return {
    project: "Giấc ngủ",
    study: {
      id: "s",
      question: "Does sleep_hours predict exam_score?",
      data: stage("data", 1),
      hypothesis: stage("question", 1),
      lines: [line],
      last_started_at: "2026-12-25T00:00:00Z",
    } as unknown as Study,
    line,
    report: {
      first_screen: { answer: [], decides: null, not_usable_for: [], stages: [] },
      breaks: [],
      report: {
        sections: {
          introduction: [section("Introduction", facts)],
          methods: [section("The data", facts), section("The plan", facts)],
          results: [],
          discussion: [section("Discussion", facts)],
        },
      },
      limitations: { rows: [] },
      columns: { rows: [] },
      handovers: [],
    } as unknown as ResearchReport,
    tests: new Map(),
    author: null,
    approval: undefined,
  };
}

const pages = async (facts: number) => {
  // the element is typed by its own props, the renderer asks for those of a Document
  const paper = createElement(ReportPdf, input(facts)) as unknown as Parameters<typeof renderToBuffer>[0];
  const file = (await renderToBuffer(paper)).toString("latin1");
  expect(file.startsWith("%PDF-")).toBe(true);
  return file.match(/\/Type \/Page\b/g)?.length ?? 0;
};

it("sets a short study and one of many pages, before Execution has run", async () => {
  const problems = vi.spyOn(console, "error");
  loadFonts("public/fonts/report");
  const short = await pages(1);
  expect(short).toBeGreaterThan(0);
  expect(await pages(40)).toBeGreaterThan(short + 5);
  expect(problems).not.toHaveBeenCalled();
}, 60_000);

it("leaves to the appendix what a chapter cuts short or does not show", () => {
  const endless = { text: "word ".repeat(200).trim() };
  const { shown, rest } = shortened([{ text: "Short." }, endless, { text: "Third." }], 2);
  expect(shown[0].text).toBe("Short.");
  expect(shown[1].text.length).toBeLessThanOrEqual(LONG + 2);
  expect(shown[1].text.endsWith("word …")).toBe(true);
  expect(rest).toEqual([endless, { text: "Third." }]);
});
