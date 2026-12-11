import { createElement } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { ExploreStep } from "@/lib/api/services/fetch-explore";

import { ExploreChat } from "./explore-chat";
import {
  containsMarkdownTable,
  normalizeCollapsedGfmTables,
  parseGfmTableAt,
  parseTableDelimiterRow,
  splitMarkdownTableRow,
} from "./explore-markdown-tables";
import { ExplorePaperAnswer } from "./explore-paper-answer";
import { ExploreProgressTimeline, stripProgressLabelMarkdown } from "./explore-progress-timeline";
import { parseReportMarkdown } from "./explore-report";
import { ReportMarkdownBlock } from "./explore-report-view";
import { ExploreMarkdown } from "./explore-rich-text";

const USER_COLLAPSED_TABLE = [
  "## Coverage",
  "",
  "| Cultivar | Samples | Share | | --- | ---: | ---: | | cultivar_1 | 59 | 33% | | cultivar_2 | 71 | 40% | | cultivar_3 | 48 | 27% |",
  "",
  "Cultivar_2 is the largest group, while cultivar_3 is the smallest.",
].join("\n");

const MULTILINE_GFM_TABLE = [
  "## Coverage",
  "",
  "| Cultivar | Samples | Share |",
  "| --- | ---: | ---: |",
  "| cultivar_1 | 59 | 33% |",
  "| cultivar_2 | 71 | 40% |",
  "| cultivar_3 | 48 | 27% |",
  "",
  "Cultivar_2 is the largest group, while cultivar_3 is the smallest.",
].join("\n");

function makeStep(overrides: Partial<ExploreStep> = {}): ExploreStep {
  return {
    id: "step-1",
    session_id: "sess-1",
    parent_step_id: null,
    kind: "answer",
    question: "Show coverage by cultivar",
    status: "ok",
    message: null,
    code: null,
    rows: [],
    row_count: null,
    columns: [],
    chart: null,
    refined_goal: null,
    df_version: null,
    created_at: "2026-12-11T05:54:00Z",
    created_by: "user-1",
    ...overrides,
  };
}

describe("explore-markdown-tables normalization and parsing", () => {
  it("normalizes malformed collapsed single-line GFM tables into multi-line tables without corrupting prose or code", () => {
    const normalized = normalizeCollapsedGfmTables(USER_COLLAPSED_TABLE);
    expect(normalized).toBe(MULTILINE_GFM_TABLE);

    // Compact `||` boundary without spaces also expands when delimiter validates.
    expect(normalizeCollapsedGfmTables("| A | B || --- | ---: || 1 | 2 |")).toBe(
      "| A | B |\n| --- | ---: |\n| 1 | 2 |",
    );

    // Normal prose with pipes or logical OR must NEVER be modified.
    const prose = "Use a || b or `foo | bar` when filtering | values | in Python.";
    expect(normalizeCollapsedGfmTables(prose)).toBe(prose);
    expect(containsMarkdownTable(prose)).toBe(false);

    // Fenced code blocks containing collapsed tables must remain completely untouched.
    const fenced = ["```markdown", "| A | B | | --- | --- | | 1 | 2 |", "```"].join("\n");
    expect(normalizeCollapsedGfmTables(fenced)).toBe(fenced);
    expect(containsMarkdownTable(fenced)).toBe(false);

    // Inline backtick code spans containing pipes inside table cells must not split the cell.
    expect(splitMarkdownTableRow("| `a | b` | escaped \\| pipe | 42 |")).toEqual(["`a | b`", "escaped | pipe", "42"]);
    expect(parseTableDelimiterRow("| :--- | :---: | ---: |")).toEqual(["left", "center", "right"]);
    expect(parseTableDelimiterRow("not a delimiter")).toBeNull();
  });

  it("parses both multi-line and collapsed GFM tables into semantic tables in ExploreMarkdown and ReportMarkdownBlock", () => {
    const lines = MULTILINE_GFM_TABLE.split("\n");
    const parsed = parseGfmTableAt(lines, 2);
    expect(parsed?.table).toEqual({
      headers: ["Cultivar", "Samples", "Share"],
      alignments: ["left", "right", "right"],
      rows: [
        ["cultivar_1", "59", "33%"],
        ["cultivar_2", "71", "40%"],
        ["cultivar_3", "48", "27%"],
      ],
    });

    const reportSegments = parseReportMarkdown(USER_COLLAPSED_TABLE);
    expect(reportSegments.map((s) => s.kind)).toEqual(["heading", "table", "paragraph"]);

    const exploreMdHtml = renderToStaticMarkup(createElement(ExploreMarkdown, { text: USER_COLLAPSED_TABLE }));
    expect(exploreMdHtml).toContain('data-markdown-table="true"');
    expect(exploreMdHtml).toContain("<table");
    expect(exploreMdHtml).toContain("<thead");
    expect(exploreMdHtml).toContain("Cultivar");
    expect(exploreMdHtml).toContain("cultivar_2");
    expect(exploreMdHtml).toContain("text-right");
    expect(exploreMdHtml).not.toContain("| --- |");

    const reportHtml = renderToStaticMarkup(createElement(ReportMarkdownBlock, { text: USER_COLLAPSED_TABLE }));
    expect(reportHtml).toContain('data-markdown-table="true"');
    expect(reportHtml).toContain("<table");
    expect(reportHtml).toContain("cultivar_1");
    expect(reportHtml).not.toContain("| --- |");
  });

  it("renders collapsed GFM tables as real HTML tables in AnswerExplanation and ExplorePaperAnswer", () => {
    const dataStepWithTable = makeStep({
      id: "step-table-expl",
      explanation: USER_COLLAPSED_TABLE,
    });
    const chatHtml = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(ExploreChat, {
          projectId: "proj-1",
          steps: [dataStepWithTable],
          stepsLoading: false,
          openedStepId: null,
          panelOpen: false,
          pending: null,
          canAsk: true,
          askDisabled: false,
          hasBrokenSource: false,
          onOpenStep: () => undefined,
          onAskAboutStep: () => undefined,
          onRetryStep: () => undefined,
          onEditStep: () => undefined,
          composer: null,
        }),
      ),
    );
    expect(chatHtml).toContain('data-markdown-table="true"');
    expect(chatHtml).toContain("<table");
    expect(chatHtml).toContain("cultivar_3");
    expect(chatHtml).not.toContain("| --- |");

    const paperStepWithCollapsedTable = makeStep({
      id: "step-paper-table",
      kind: "paper_answer",
      answered_from: "papers",
      answer: "| Metric | Value | | --- | ---: | | Top-20 | 78.4% [1] |",
      citations: [
        {
          n: 1,
          project_file_id: "file-1",
          filename: "dpr.pdf",
          title: "Dense Passage Retrieval",
          paper: null,
          page: 5,
          bbox: null,
          quote: "Top-20 accuracy 78.4%",
          chunk_id: "c1",
          score: 0.9,
          confirmed: false,
          evidence_id: null,
        },
      ],
    });
    const paperHtml = renderToStaticMarkup(
      createElement(ExplorePaperAnswer, {
        step: paperStepWithCollapsedTable,
        canAsk: true,
        askDisabled: false,
        onOpenCitation: () => undefined,
        onAskAbout: () => undefined,
      }),
    );
    expect(paperHtml).toContain("<table");
    expect(paperHtml).toContain("Top-20");
    expect(paperHtml).toContain("[1]");
    expect(paperHtml).not.toContain("| --- |");
  });
});

describe("progress timeline formatting and report timestamp alignment", () => {
  it("renders inline markdown in progress labels cleanly without raw ** markers and strips them for plain text", () => {
    expect(stripProgressLabelMarkdown("Which features distinguish each **cultivar**?")).toBe(
      "Which features distinguish each cultivar?",
    );
    expect(stripProgressLabelMarkdown("Check `alcohol` and *malic_acid*")).toBe("Check alcohol and malic_acid");

    const html = renderToStaticMarkup(
      createElement(ExploreProgressTimeline, {
        items: [
          { at: "2026-12-11T05:54:00Z", type: "explore", label: "Which features distinguish each **cultivar**?" },
          { at: "2026-12-11T05:54:05Z", type: "chart", label: "Chart: How balanced are the **cultivar** groups?" },
          { at: "2026-12-11T05:54:10Z", type: "retrieve", label: "Searching 5 papers" },
        ],
      }),
    );
    expect(html).toContain('data-progress-rail-gutter="true"');
    expect(html).toContain("<strong");
    expect(html).toContain("cultivar");
    expect(html).toContain("Searching 5 papers");
    expect(html).not.toContain("**cultivar**");
  });

  it("places report step timestamp inside the top meta row alongside the collapsible trigger, never beside expanded progress content", () => {
    const reportStep = makeStep({
      id: "step-rep-1",
      kind: "report",
      duration_ms: 42_000,
      progress: [
        { at: "2026-12-11T05:54:00Z", type: "explore", label: "Which features distinguish each **cultivar**?" },
        { at: "2026-12-11T05:54:30Z", type: "report", label: "Writing report" },
      ],
      report: {
        title: "Wine dataset overview",
        summary: USER_COLLAPSED_TABLE,
        blocks: [],
      },
    });
    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(ExploreChat, {
          projectId: "proj-1",
          steps: [reportStep],
          stepsLoading: false,
          openedStepId: null,
          panelOpen: false,
          pending: null,
          canAsk: true,
          askDisabled: false,
          hasBrokenSource: false,
          onOpenStep: () => undefined,
          onAskAboutStep: () => undefined,
          onRetryStep: () => undefined,
          onEditStep: () => undefined,
          composer: null,
        }),
      ),
    );
    expect(html).toContain("Made 1 artifact");
    expect(html).toContain("Worked 0:42 · 2 steps");
    expect(html).toContain("<time");
    expect(html).toContain('data-markdown-table="true"');
    expect(html).not.toContain("| --- |");
  });

  it("recovers historical pre-3ec619d9f flattened paper tables (with leading prose or stripped headers) without touching prose or code", () => {
    // Case 1: Leading prose on the same line before a collapsed GFM table with delimiter.
    const withLead =
      "Key layers from the paper [1]: | Layer Type | Complexity | | --- | --- | | Self-Attention | O(n^2) [1] | | Recurrent | O(n) [1] |";
    const normalizedLead = normalizeCollapsedGfmTables(withLead);
    expect(normalizedLead).toBe(
      [
        "Key layers from the paper [1]:",
        "",
        "| Layer Type | Complexity |",
        "| --- | --- |",
        "| Self-Attention | O(n^2) [1] |",
        "| Recurrent | O(n) [1] |",
      ].join("\n"),
    );

    // Case 2: Pre-3ec619d9f saved answer where uncited header & separator rows were dropped, leaving >= 2 flat pipe rows.
    const legacyFlat =
      "Architecture summary [1]. | Self-Attention | Scaled dot-product attention [1] | | Multi-Head | Eight parallel heads [2] | These results match Section 3 [2].";
    const normalizedLegacy = normalizeCollapsedGfmTables(legacyFlat);
    expect(normalizedLegacy).toBe(
      [
        "Architecture summary [1].",
        "",
        "|  |  |",
        "| --- | --- |",
        "| Self-Attention | Scaled dot-product attention [1] |",
        "| Multi-Head | Eight parallel heads [2] |",
        "",
        "These results match Section 3 [2].",
      ].join("\n"),
    );
    expect(containsMarkdownTable(legacyFlat)).toBe(true);

    // ExploreMarkdown renders recovered legacy table cleanly with tbody rows and no fabricated header row.
    const mdHtml = renderToStaticMarkup(createElement(ExploreMarkdown, { text: legacyFlat }));
    expect(mdHtml).toContain('data-markdown-table="true"');
    expect(mdHtml).toContain("<table");
    expect(mdHtml).not.toContain("<thead");
    expect(mdHtml).toContain("Self-Attention");
    expect(mdHtml).toContain("Multi-Head");
    expect(mdHtml).toContain("Architecture summary");
    expect(mdHtml).toContain("These results match Section");

    // ExplorePaperAnswer also renders the legacy table as HTML with interactive citation chips and hidden empty thead.
    const paperStep = makeStep({
      id: "step-legacy-table",
      kind: "paper_answer",
      paper_answer: {
        answer: legacyFlat,
        not_found: false,
        answered_from: "papers",
        citations: [
          {
            n: 1,
            project_file_id: "file-1",
            filename: "attention.pdf",
            title: "Attention Is All You Need",
            paper: null,
            page: 3,
            bbox: null,
            bboxes: [],
            quote: "3.2 Attention",
            chunk_id: "c1",
            score: 0.9,
            confirmed: false,
            evidence_id: null,
          },
          {
            n: 2,
            project_file_id: "file-1",
            filename: "attention.pdf",
            title: "Attention Is All You Need",
            paper: null,
            page: 4,
            bbox: null,
            bboxes: [],
            quote: "Multi-head attention",
            chunk_id: "c2",
            score: 0.85,
            confirmed: false,
            evidence_id: null,
          },
        ],
        retrieval: null,
      },
    });
    const paperHtml = renderToStaticMarkup(
      createElement(ExplorePaperAnswer, {
        step: paperStep,
        canAsk: true,
        askDisabled: false,
        onOpenCitation: () => undefined,
        onAskAbout: () => undefined,
      }),
    );
    expect(paperHtml).toContain("<table");
    expect(paperHtml).toContain("Self-Attention");
    expect(paperHtml).toContain("Multi-Head");
    expect(paperHtml).toContain('aria-label="Citation 1:');
    expect(paperHtml).toContain('aria-label="Citation 2:');

    // Normal prose and code blocks with pipes must still remain untouched.
    const ordinaryProse = "Compare |A| and |B| when x || y holds.";
    expect(normalizeCollapsedGfmTables(ordinaryProse)).toBe(ordinaryProse);
    expect(containsMarkdownTable(ordinaryProse)).toBe(false);

    const fencedLegacy = ["```txt", "| Self-Attention | O(n^2) | | Recurrent | O(n) |", "```"].join("\n");
    expect(normalizeCollapsedGfmTables(fencedLegacy)).toBe(fencedLegacy);
    expect(containsMarkdownTable(fencedLegacy)).toBe(false);
  });
});
