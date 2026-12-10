import { createElement } from "react";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { ExploreStep } from "@/lib/api/services/fetch-explore";
import type { PaperCitation, PaperIndexItem } from "@/lib/api/services/fetch-papers";
import type { ProjectFileItem } from "@/lib/api/services/fetch-project-files";
import { ApiError } from "@/types/api";

import { ExplorePaperAnswer } from "./explore-paper-answer";
import {
  buildCitationMap,
  filterIndexableProjectFiles,
  formatPaperProgress,
  getPaperAnswerPayload,
  hasInProgressPapers,
  inferAskScope,
  isPapersDisabledError,
  isPapersFeatureEnabled,
  PAPER_AI_NOTICE,
  parseCitationTokens,
  scalePdfBbox,
  shouldShowScopeSelector,
} from "./explore-papers";
import { ExploreSourcePicker } from "./explore-source-picker";

vi.mock("@/hooks/use-papers", () => ({
  useIndexableProjectFilesQuery: () => ({ data: [], isLoading: false }),
}));

function makePaper(overrides: Partial<PaperIndexItem> = {}): PaperIndexItem {
  return {
    id: "pi-1",
    project_id: "proj-1",
    project_file_id: "file-1",
    filename: "attention.pdf",
    title: "Attention Is All You Need",
    doi: null,
    sha256: "abc123",
    ragflow_dataset_id: "rf-ds-1",
    ragflow_document_id: "rf-doc-1",
    status: "ready",
    progress: null,
    error: null,
    chunk_count: 38,
    indexed_at: "2026-12-10T09:00:00Z",
    created_at: "2026-12-10T08:55:00Z",
    updated_at: "2026-12-10T09:00:00Z",
    ...overrides,
  };
}

function makePaperStep(overrides: Partial<ExploreStep> = {}): ExploreStep {
  return {
    id: "step-paper-1",
    session_id: "sess-1",
    parent_step_id: null,
    kind: "paper_answer",
    question: "How does multi-head attention work?",
    status: "ok",
    message: null,
    code: null,
    rows: [],
    row_count: null,
    columns: [],
    chart: null,
    refined_goal: null,
    df_version: null,
    created_at: "2026-12-10T09:10:00Z",
    created_by: "user-1",
    ...overrides,
  };
}

describe("explore-papers scope inference and availability", () => {
  it("infers scope automatically for single source types and respects user selection when both are loaded", () => {
    // Only papers -> always papers, segmented control hidden
    expect(shouldShowScopeSelector({ hasDatasets: false, hasPapers: true })).toBe(false);
    expect(inferAskScope({ hasDatasets: false, hasPapers: true, preferredScope: "data" })).toBe("papers");
    expect(inferAskScope({ hasDatasets: false, hasPapers: true, preferredScope: "papers" })).toBe("papers");

    // Only datasets -> always data, segmented control hidden
    expect(shouldShowScopeSelector({ hasDatasets: true, hasPapers: false })).toBe(false);
    expect(inferAskScope({ hasDatasets: true, hasPapers: false, preferredScope: "papers" })).toBe("data");
    expect(inferAskScope({ hasDatasets: true, hasPapers: false, preferredScope: "data" })).toBe("data");

    // Both -> segmented control visible, respects preferredScope
    expect(shouldShowScopeSelector({ hasDatasets: true, hasPapers: true })).toBe(true);
    expect(inferAskScope({ hasDatasets: true, hasPapers: true, preferredScope: "papers" })).toBe("papers");
    expect(inferAskScope({ hasDatasets: true, hasPapers: true, preferredScope: "data" })).toBe("data");

    // Neither -> defaults to data
    expect(shouldShowScopeSelector({ hasDatasets: false, hasPapers: false })).toBe(false);
    expect(inferAskScope({ hasDatasets: false, hasPapers: false, preferredScope: "papers" })).toBe("data");
  });

  it("hides Papers feature when enabled is false or backend returns 503 PAPERS_OFF", () => {
    expect(isPapersFeatureEnabled({ papersEnabled: true, papersQueryError: null })).toBe(true);
    expect(isPapersFeatureEnabled({ papersEnabled: false, papersQueryError: null })).toBe(false);
    expect(
      isPapersFeatureEnabled({
        papersEnabled: undefined,
        papersQueryError: new ApiError(503, "PAPERS_OFF", "Papers disabled"),
      }),
    ).toBe(false);
    expect(isPapersDisabledError(new ApiError(503, "PAPERS_OFF", "Off"))).toBe(true);
    expect(isPapersDisabledError(new ApiError(409, "NO_READY_PAPERS", "Wait"))).toBe(false);
  });

  it("normalizes parse progress percentages, tracks in-progress polling, and filters indexable project files", () => {
    expect(formatPaperProgress(0.62)).toBe(62);
    expect(formatPaperProgress(62)).toBe(62);
    expect(formatPaperProgress(1)).toBe(100);
    expect(formatPaperProgress(0)).toBe(0);
    expect(formatPaperProgress(120)).toBe(100);
    expect(formatPaperProgress(null)).toBeNull();

    expect(hasInProgressPapers([makePaper({ status: "ready" })])).toBe(false);
    expect(hasInProgressPapers([makePaper({ status: "queued" })])).toBe(true);
    expect(hasInProgressPapers([makePaper({ status: "parsing" })])).toBe(true);

    const files: ProjectFileItem[] = [
      {
        id: "file-1",
        project_id: "proj-1",
        filename: "attention.pdf",
        kind: "pdf",
        content_type: "application/pdf",
        size_bytes: 1_200_000,
        sha256: "a",
        created_by_user_id: "u1",
        created_at: "2026-12-10T00:00:00Z",
      },
      {
        id: "file-2",
        project_id: "proj-1",
        filename: "notes.docx",
        kind: "docx",
        content_type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        size_bytes: 45_000,
        sha256: "b",
        created_by_user_id: "u1",
        created_at: "2026-12-10T00:00:00Z",
      },
      {
        id: "file-3",
        project_id: "proj-1",
        filename: "table.csv",
        kind: "csv",
        content_type: "text/csv",
        size_bytes: 2_000,
        sha256: "c",
        created_by_user_id: "u1",
        created_at: "2026-12-10T00:00:00Z",
      },
      {
        id: "file-4",
        project_id: "proj-1",
        filename: "appendix.txt",
        kind: "text",
        content_type: "text/plain",
        size_bytes: 1_000,
        sha256: "d",
        created_by_user_id: "u1",
        created_at: "2026-12-10T00:00:00Z",
      },
    ];
    const unindexed = filterIndexableProjectFiles(files, [makePaper({ project_file_id: "file-1" })]);
    expect(unindexed.map((f) => f.id)).toEqual(["file-2", "file-4"]);
  });
});

describe("citation mapping and PDF bbox scaling math", () => {
  const citations: PaperCitation[] = [
    {
      n: 1,
      project_file_id: "file-1",
      filename: "attention.pdf",
      title: "Attention Is All You Need",
      paper: null,
      page: 2,
      bbox: [72, 144, 540, 216],
      quote: "The Transformer uses stacked self-attention.",
      chunk_id: "ch-1",
      score: 0.91,
      confirmed: false,
      evidence_id: null,
    },
    {
      n: 2,
      project_file_id: "file-2",
      filename: "dpr.pdf",
      title: "Dense Passage Retrieval",
      paper: null,
      page: 3,
      bbox: [100, 200, 500, 280],
      quote: "We use a dense bi-encoder.",
      chunk_id: "ch-2",
      score: 0.87,
      confirmed: true,
      evidence_id: "ev-2",
    },
  ];

  it("maps valid [n] inline tokens and preserves unknown [n] markers as plain text", () => {
    const map = buildCitationMap(citations);
    expect(map.size).toBe(2);

    const segments = parseCitationTokens("DPR encodes passages [2] while Transformer attends [1][99].", citations);
    expect(segments).toEqual([
      { kind: "text", text: "DPR encodes passages " },
      { kind: "citation", n: 2, citation: citations[1] },
      { kind: "text", text: " while Transformer attends " },
      { kind: "citation", n: 1, citation: citations[0] },
      { kind: "text", text: "[99]." },
    ]);

    expect(parseCitationTokens("No citations here.", citations)).toEqual([
      { kind: "text", text: "No citations here." },
    ]);
    expect(parseCitationTokens("Text [1]", [])).toEqual([{ kind: "text", text: "Text [1]" }]);
  });

  it("scales [x0,y0,x1,y1] in PDF points (top-left origin) onto rendered page viewports accurately", () => {
    // US Letter arXiv page: 612 x 792 pt rendered at 1.5x zoom (918 x 1188 px)
    const letterScaled = scalePdfBbox([72, 144, 540, 216], {
      pageWidthPt: 612,
      pageHeightPt: 792,
      renderedWidth: 918,
      renderedHeight: 1188,
    });
    expect(letterScaled).not.toBeNull();
    expect(letterScaled?.left).toBeCloseTo(108, 4);
    expect(letterScaled?.top).toBeCloseTo(216, 4);
    expect(letterScaled?.width).toBeCloseTo(702, 4);
    expect(letterScaled?.height).toBeCloseTo(108, 4);
    expect(letterScaled?.leftPct).toBeCloseTo((72 / 612) * 100, 4);
    expect(letterScaled?.topPct).toBeCloseTo((144 / 792) * 100, 4);
    expect(letterScaled?.widthPct).toBeCloseTo(((540 - 72) / 612) * 100, 4);
    expect(letterScaled?.heightPct).toBeCloseTo(((216 - 144) / 792) * 100, 4);

    // 390px mobile sheet (~358px rendered page width) on A4 (595.28 x 841.89 pt)
    const a4MobileScale = 358 / 595.28;
    const mobileScaled = scalePdfBbox([50, 100, 545.28, 220], {
      pageWidthPt: 595.28,
      pageHeightPt: 841.89,
      renderedWidth: 358,
      renderedHeight: 841.89 * a4MobileScale,
    });
    expect(mobileScaled?.left).toBeCloseTo(50 * a4MobileScale, 3);
    expect(mobileScaled?.width).toBeCloseTo(495.28 * a4MobileScale, 3);

    // Reversed coordinates and out-of-bounds clamping
    const clamped = scalePdfBbox([700, 250, -10, 100], {
      pageWidthPt: 612,
      pageHeightPt: 792,
      renderedWidth: 612,
      renderedHeight: 792,
    });
    expect(clamped?.left).toBe(0);
    expect(clamped?.width).toBe(612);
    expect(clamped?.top).toBe(100);
    expect(clamped?.height).toBe(150);

    // Invalid / zero-area boxes return null
    expect(
      scalePdfBbox([100, 100, 100, 200], {
        pageWidthPt: 612,
        pageHeightPt: 792,
        renderedWidth: 612,
        renderedHeight: 792,
      }),
    ).toBeNull();
    expect(
      scalePdfBbox(null, { pageWidthPt: 612, pageHeightPt: 792, renderedWidth: 612, renderedHeight: 792 }),
    ).toBeNull();
  });
});

describe("not_found rendering and Papers tab visibility", () => {
  it("renders paper_answer not_found as a distinct Not found state rather than a normal answer", () => {
    const notFoundStep = makePaperStep({
      payload: {
        answer: "None of the selected papers mention lunar gravity.",
        citations: [],
        not_found: true,
        retrieval: null,
      },
    });
    expect(getPaperAnswerPayload(notFoundStep).not_found).toBe(true);

    const html = renderToStaticMarkup(
      createElement(ExplorePaperAnswer, {
        step: notFoundStep,
        canAsk: true,
        askDisabled: false,
        onOpenCitation: () => undefined,
        onAskAbout: () => undefined,
        onOpenSources: () => undefined,
      }),
    );

    expect(html).toContain('data-paper-answer-state="not_found"');
    expect(html).toContain("Not found in the selected papers");
    expect(html).not.toContain('data-paper-answer-state="answered"');
    expect(html).not.toContain("Sources (");
  });

  it("renders paper_answer with inline citation chips, Sources list, and Add to evidence / In evidence states", () => {
    const answeredStep = makePaperStep({
      answer: "Transformers rely entirely on attention [1] and DPR retrieves dense passages [2].",
      citations: [
        {
          n: 1,
          project_file_id: "file-1",
          filename: "attention.pdf",
          title: "Attention Is All You Need",
          paper: null,
          page: 2,
          bbox: [72, 144, 540, 216],
          quote: "Self-attention replaces recurrence.",
          chunk_id: "c1",
          score: 0.9,
          confirmed: false,
          evidence_id: null,
        },
        {
          n: 2,
          project_file_id: "file-2",
          filename: "dpr.pdf",
          title: "Dense Passage Retrieval",
          paper: null,
          page: 4,
          bbox: [72, 300, 540, 360],
          quote: "Dense encoders outperform BM25.",
          chunk_id: "c2",
          score: 0.88,
          confirmed: true,
          evidence_id: "ev-2",
        },
      ],
      not_found: false,
    });

    const html = renderToStaticMarkup(
      createElement(ExplorePaperAnswer, {
        step: answeredStep,
        canAsk: true,
        askDisabled: false,
        onOpenCitation: () => undefined,
        onConfirmCitation: () => undefined,
        onAskAbout: () => undefined,
      }),
    );

    expect(html).toContain('data-paper-answer-state="answered"');
    expect(html).toContain("[1]");
    expect(html).toContain("[2]");
    expect(html).toContain("Sources (2)");
    expect(html).toContain("Attention Is All You Need");
    expect(html).toContain("p. 2");
    expect(html).toContain("Add to evidence");
    expect(html).toContain("In evidence");
  });

  it("hides the Papers tab when papersEnabled is false and shows tabs + notice + statuses when enabled", () => {
    const disabledHtml = renderToStaticMarkup(
      createElement(ExploreSourcePicker, {
        projectId: "proj-1",
        papersEnabled: false,
        sources: [],
        sourcesLoading: false,
        loadedVersionIds: [],
        papers: [makePaper()],
        papersLoading: false,
        loadedPaperFileIds: [],
        canAsk: true,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
        onLoadPaper: () => undefined,
        onRemovePaper: () => undefined,
      }),
    );

    expect(disabledHtml).not.toContain('role="tab"');
    expect(disabledHtml).not.toContain("Papers");
    expect(disabledHtml).not.toContain(PAPER_AI_NOTICE);

    const enabledHtml = renderToStaticMarkup(
      createElement(ExploreSourcePicker, {
        projectId: "proj-1",
        papersEnabled: true,
        activeTab: "papers",
        sources: [],
        sourcesLoading: false,
        loadedVersionIds: [],
        papers: [
          makePaper({ id: "p1", project_file_id: "f1", title: "Attention Is All You Need", status: "ready" }),
          makePaper({ id: "p2", project_file_id: "f2", title: "DPR", status: "parsing", progress: 0.62 }),
          makePaper({ id: "p3", project_file_id: "f3", title: "Queued Paper", status: "queued" }),
          makePaper({
            id: "p4",
            project_file_id: "f4",
            title: "Broken Paper",
            status: "failed",
            error: "Encrypted PDF",
          }),
        ],
        papersLoading: false,
        loadedPaperFileIds: ["f1"],
        canAsk: true,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
        onLoadPaper: () => undefined,
        onRemovePaper: () => undefined,
        onIndexFile: () => undefined,
        onReindexPaper: () => undefined,
      }),
    );

    expect(enabledHtml).toContain("Datasets");
    expect(enabledHtml).toContain("Papers");
    expect(enabledHtml).toContain(PAPER_AI_NOTICE);
    expect(enabledHtml).toContain("Index a document");
    expect(enabledHtml).toContain("Ready");
    expect(enabledHtml).toContain("Parsing 62%");
    expect(enabledHtml).toContain("Queued");
    expect(enabledHtml).toContain("Failed");
    expect(enabledHtml).toContain("Encrypted PDF");
    expect(enabledHtml).toContain("Retry");
  });
});
