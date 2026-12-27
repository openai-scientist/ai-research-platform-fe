import { createElement } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { type ExploreSession, type ExploreStep, exploreSessionDetailSchema } from "@/lib/api/services/fetch-explore";
import { type PaperCitation, type PaperIndexItem, paperCitationSchema } from "@/lib/api/services/fetch-papers";
import type { ProjectFileItem } from "@/lib/api/services/fetch-project-files";
import { ApiError } from "@/types/api";

import { ExploreChat } from "./explore-chat";
import { ExploreComposer } from "./explore-composer";
import { ExploreEntryView } from "./explore-entry-view";
import { deriveExploreComposerReason } from "./explore-model";
import { ExplorePaperAnswer } from "./explore-paper-answer";
import { ExplorePaperGuide } from "./explore-paper-guide";
import {
  buildCitationMap,
  filterBboxesForPage,
  filterIndexableProjectFiles,
  formatCheckedSourcesPlaceholder,
  formatPaperProfilePreviewLine,
  formatPaperProgress,
  getCitationBboxes,
  getCitationPositionedBboxes,
  getPaperAnswerPayload,
  getPaperDisplayTitle,
  getPaperStatusMeta,
  getStepAnsweredFrom,
  hasInProgressPapers,
  hasStepSourcesChanged,
  inferAskScope,
  isPaperSelectable,
  isPapersDisabledError,
  isPapersFeatureEnabled,
  isReferenceSelectable,
  lastReferences,
  PAPER_AI_NOTICE,
  parseCitationTokens,
  readableQuote,
  scalePdfBbox,
  scalePdfBboxes,
  shouldShowScopeSelector,
} from "./explore-papers";
import { ExploreSourcePicker } from "./explore-source-picker";
import { ExploreSourcesDialog } from "./explore-sources-dialog";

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
  it("renders a waiting state without a simulated chart, code or steps", () => {
    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(ExploreChat, {
          projectId: "proj-1",
          steps: [],
          stepsLoading: false,
          openedStepId: null,
          panelOpen: false,
          pending: {
            parentId: null,
            question: "Compare papers",
            requestId: "req",
            startedAtMs: Date.now(),
            scope: "papers",
          },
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
    // Only what the backend reported: before its first progress event, "Thinking" and the time.
    expect(html).toContain("Thinking");
    expect(html).toContain('data-live-progress="true"');
    expect(html).not.toContain("ds-working");
    expect(html).not.toContain("Searching selected papers");
  });
  it("honors the server display name including a cleared-title filename fallback", () => {
    expect(getPaperDisplayTitle(makePaper({ display_name: "User title" }))).toBe("User title");
    expect(getPaperDisplayTitle(makePaper({ display_name: "attention.pdf" }))).toBe("attention.pdf");
    expect(getPaperDisplayTitle(makePaper({ display_name: undefined }))).toBe("Attention Is All You Need");
  });
  it("never shows the project file ID as a paper label", () => {
    const stub = { display_name: undefined, title: null, profile_preview: undefined };
    expect(getPaperDisplayTitle(makePaper({ ...stub, filename: "bert.pdf", project_file_id: "8a2051fe" }))).toBe(
      "bert.pdf",
    );
    expect(getPaperDisplayTitle(makePaper({ ...stub, filename: null, project_file_id: "8a2051fe" }))).toBe(
      "Untitled document",
    );
  });
  it("infers scope automatically for single source types and respects user selection when both are loaded", () => {
    // Only papers -> always papers, segmented control hidden
    expect(shouldShowScopeSelector({ hasDatasets: false, hasPapers: true })).toBe(false);
    expect(inferAskScope({ hasDatasets: false, hasPapers: true, preferredScope: "data" })).toBe("papers");
    expect(inferAskScope({ hasDatasets: false, hasPapers: true, preferredScope: "papers" })).toBe("papers");

    // Only datasets -> always data, segmented control hidden
    expect(shouldShowScopeSelector({ hasDatasets: true, hasPapers: false })).toBe(false);
    expect(inferAskScope({ hasDatasets: true, hasPapers: false, preferredScope: "papers" })).toBe("data");
    expect(inferAskScope({ hasDatasets: true, hasPapers: false, preferredScope: "data" })).toBe("data");

    // Both -> segmented control visible, respects preferredScope (default "auto", plus "data" and "papers")
    expect(shouldShowScopeSelector({ hasDatasets: true, hasPapers: true })).toBe(true);
    expect(inferAskScope({ hasDatasets: true, hasPapers: true, preferredScope: "auto" })).toBe("auto");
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
    expect(formatPaperProgress(1)).toBeNull();
    expect(formatPaperProgress(0)).toBeNull();
    expect(formatPaperProgress(100)).toBeNull();
    expect(formatPaperProgress(120)).toBeNull();
    expect(formatPaperProgress(null)).toBeNull();

    expect(hasInProgressPapers([makePaper({ status: "ready" })])).toBe(false);
    expect(hasInProgressPapers([makePaper({ status: "queued" })])).toBe(true);
    expect(hasInProgressPapers([makePaper({ status: "parsing" })])).toBe(true);
    expect(hasInProgressPapers([makePaper({ status: "embedding" })])).toBe(true);
    expect(hasInProgressPapers([makePaper({ status: "profiling" })])).toBe(true);
    expect(hasInProgressPapers([makePaper({ status: "searchable" })])).toBe(true);
    expect(hasInProgressPapers([makePaper({ status: "searchable", profile_error: "LLM timeout" })])).toBe(false);

    // Amendment F1: checkable from searchable onward
    expect(isPaperSelectable(makePaper({ status: "queued" }))).toBe(false);
    expect(isPaperSelectable(makePaper({ status: "parsing" }))).toBe(false);
    expect(isPaperSelectable(makePaper({ status: "embedding" }))).toBe(false);
    expect(isPaperSelectable(makePaper({ status: "failed" }))).toBe(false);
    expect(isPaperSelectable(makePaper({ status: "searchable" }))).toBe(true);
    expect(isPaperSelectable(makePaper({ status: "profiling" }))).toBe(true);
    expect(isPaperSelectable(makePaper({ status: "ready" }))).toBe(true);

    expect(getPaperStatusMeta(makePaper({ status: "searchable" }))).toMatchObject({
      label: "Summary pending",
      checkable: true,
      profilePending: true,
      profileFailed: false,
    });
    expect(getPaperStatusMeta(makePaper({ status: "searchable", profile_error: "Quota exceeded" }))).toMatchObject({
      label: "Searchable",
      checkable: true,
      profilePending: false,
      profileFailed: true,
    });

    // Profile preview formatting
    expect(
      formatPaperProfilePreviewLine(
        makePaper({
          profile_preview: {
            title: null,
            authors: [],
            year: 2020,
            field: "Natural Language Processing",
            topics: ["open-domain QA", "dense retrieval", "dual encoder"],
            paper_type: "empirical",
            summary: null,
          },
        }),
      ),
    ).toBe("Natural Language Processing · open-domain QA, dense retrieval");
    expect(formatPaperProfilePreviewLine(makePaper({ profile_preview: null }))).toBeNull();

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

    // Multi-bbox scaling preferring payload page_width/page_height (Amendment F3)
    const multiScaled = scalePdfBboxes(
      [
        [50, 100, 250, 140],
        [50, 150, 250, 190],
      ],
      { pageWidthPt: 612, pageHeightPt: 792, renderedWidth: 500, renderedHeight: 1000 },
      { pageWidthPt: 500, pageHeightPt: 1000 },
    );
    expect(multiScaled).toHaveLength(2);
    expect(multiScaled[0].leftPct).toBeCloseTo(10, 4);
    expect(multiScaled[0].topPct).toBeCloseTo(10, 4);
    expect(multiScaled[1].topPct).toBeCloseTo(15, 4);
    expect(getCitationBboxes({ bbox: [1, 2, 3, 4], bboxes: [[5, 6, 7, 8]] })).toEqual([[5, 6, 7, 8]]);
    expect(getCitationBboxes({ bbox: [1, 2, 3, 4], bboxes: [] })).toEqual([[1, 2, 3, 4]]);

    // Per-page bbox filtering for multi-page citations (contract 5-tuples [page, x0, y0, x1, y1])
    const positioned = getCitationPositionedBboxes({
      page: 4,
      bbox: [10, 20, 100, 60],
      bboxes: [
        [10, 20, 100, 60],
        [10, 70, 100, 110],
      ],
      positioned_bboxes: [
        { page: 4, rect: [10, 20, 100, 60] },
        { page: 5, rect: [10, 70, 100, 110] },
      ],
    });
    expect(filterBboxesForPage(positioned, 4, 4)).toEqual([[10, 20, 100, 60]]);
    expect(filterBboxesForPage(positioned, 5, 4)).toEqual([[10, 70, 100, 110]]);
    expect(filterBboxesForPage(positioned, 6, 4)).toEqual([]);
  });
});

describe("not_found rendering and Papers tab visibility", () => {
  it("preserves clarification separately from missing evidence and cited partial answers", () => {
    const clarification = exploreSessionDetailSchema.parse({
      session: {
        id: "s",
        title: "Papers",
        created_at: "2026-12-10T09:00:00Z",
        created_by: "u",
        last_activity_at: "2026-12-10T09:00:00Z",
        dataset_version_ids: [],
        step_count: 1,
      },
      steps: [
        {
          ...makePaperStep(),
          paper_answer: { answer: "Which paper do you mean?", not_found: false, clarification: true, citations: [] },
        },
      ],
    }).steps[0] as ExploreStep;
    expect(getPaperAnswerPayload(clarification).clarification).toBe(true);
    const html = renderToStaticMarkup(
      createElement(ExplorePaperAnswer, {
        step: clarification,
        canAsk: true,
        askDisabled: false,
        onOpenCitation: () => undefined,
        onAskAbout: () => undefined,
      }),
    );
    expect(html).toContain('data-paper-answer-state="clarification"');
    expect(html).toContain("Which paper do you mean?");
    expect(html).not.toContain('data-paper-answer-state="not_found"');
    expect(html).not.toContain("Citation 1:");
    expect(getPaperAnswerPayload(makePaperStep()).clarification).toBeUndefined();
  });

  it("keeps cited partial answers and their evidence gaps together", () => {
    const step = makePaperStep({
      answer: "| Method | Evidence |\n| --- | --- |\n| DPR | Encoders [1] |\n| Data | Not enough evidence |",
      citations: [
        {
          n: 1,
          project_file_id: "file-1",
          filename: "dpr.pdf",
          title: "DPR",
          paper: null,
          page: 2,
          bbox: null,
          quote: "Encoders",
          chunk_id: "c1",
          score: null,
          confirmed: false,
          evidence_id: null,
        },
      ],
      not_found: false,
    });
    const html = renderToStaticMarkup(
      createElement(ExplorePaperAnswer, {
        step,
        canAsk: true,
        askDisabled: false,
        onOpenCitation: () => undefined,
        onAskAbout: () => undefined,
      }),
    );
    expect(html).toContain('data-paper-answer-state="answered"');
    expect(html).toContain("Not enough evidence");
    expect(html).toContain('aria-label="Citation 1: DPR, p. 2"');
    expect(html).not.toContain('data-paper-answer-state="not_found"');
  });
  it("renders paper_answer not_found as a distinct Not found state rather than a normal answer", () => {
    const notFoundStep = makePaperStep({
      payload: {
        answer: "None of the selected documents mention lunar gravity.",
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
    expect(html).toContain("Not found in the selected documents");
    expect(html).not.toContain('data-paper-answer-state="answered"');
    expect(html).not.toContain("Sources (");
  });

  it("renders paper_answer with inline citation chips and no source card grid", () => {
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
    expect(html).not.toContain("Sources (2)");
    expect(html).toContain("Attention Is All You Need");
    expect(html).toContain("p. 2");
    expect(html).not.toContain("Add to evidence");
  });

  it("renders unified checkbox Sources panel (Datasets + Papers), hides Papers when disabled, and covers F1 statuses", () => {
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
    expect(disabledHtml).not.toContain('data-sources-group="papers"');
    expect(disabledHtml).not.toContain(PAPER_AI_NOTICE);

    const enabledHtml = renderToStaticMarkup(
      createElement(ExploreSourcePicker, {
        projectId: "proj-1",
        papersEnabled: true,
        sources: [
          {
            dataset_id: "ds-1",
            dataset_name: "Olist orders",
            version_id: "ver-1",
            version_label: "v2",
            rows: 112650,
            columns: 9,
            source_kind: "upload",
            readable: true,
            reason: null,
            sealed_in: [],
          },
          {
            dataset_id: "ds-pkg-1",
            dataset_name: "Clinical trial package",
            version_id: "ver-pkg-1",
            version_label: "raw v1",
            rows: null,
            columns: 0,
            source_kind: "raw",
            readable: true,
            reason: null,
            sealed_in: [],
            layout: "package",
            resource_count: 3,
            resources: [
              { name: "patients", role: "primary", row_count: 200 },
              { name: "labs", role: "lookup", row_count: 600 },
              { name: "notes", role: "aside", row_count: 20 },
            ],
          },
          {
            dataset_id: "ds-pkg-sealed",
            dataset_name: "Sealed study package",
            version_id: "ver-pkg-sealed",
            version_label: "intake v1",
            rows: null,
            columns: 0,
            source_kind: "intake",
            readable: false,
            reason: "PACKAGE_SEALED_UNSUPPORTED",
            sealed_in: [{ workspace_id: "w1", workspace_name: "Study 1" }],
            layout: "package",
            resource_count: 2,
            resources: [
              { name: "main", role: "primary", row_count: 100 },
              { name: "meta", role: "lookup", row_count: 10 },
            ],
          },
        ],
        sourcesLoading: false,
        loadedVersionIds: ["ver-1", "ver-pkg-1"],
        papers: [
          makePaper({
            id: "p1",
            project_file_id: "f1",
            title: "Attention Is All You Need",
            status: "ready",
            profile_preview: {
              title: null,
              authors: [],
              year: 2017,
              field: "NLP",
              topics: ["Transformer", "self-attention"],
              paper_type: "empirical",
              summary: null,
            },
          }),
          makePaper({ id: "p2", project_file_id: "f2", title: "DPR", status: "parsing", progress: 0.62 }),
          makePaper({ id: "p3", project_file_id: "f3", title: "Queued Paper", status: "queued" }),
          makePaper({ id: "p4", project_file_id: "f4", title: "Embedding Paper", status: "embedding" }),
          makePaper({ id: "p5", project_file_id: "f5", title: "Searchable Paper", status: "searchable" }),
          makePaper({
            id: "p6",
            project_file_id: "f6",
            title: "Profile Error Paper",
            status: "searchable",
            profile_error: "Timeout generating profile",
          }),
          makePaper({ id: "p7", project_file_id: "f7", title: "Profiling Paper", status: "profiling" }),
          makePaper({
            id: "p8",
            project_file_id: "f8",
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
        onSelectAllPapers: () => undefined,
        onUploadPaper: () => undefined,
        onReindexPaper: () => undefined,
      }),
    );

    // No Datasets/Documents tabs; one unified picker showing dataset vs package distinction, combined 10-table cap, and Documents repository
    expect(enabledHtml).not.toContain('role="tab"');
    expect(enabledHtml).not.toContain("Index a document");
    expect(enabledHtml).toContain("Datasets");
    expect(enabledHtml).toContain("4/10");
    expect(enabledHtml).toContain('data-source-layout="dataset"');
    expect(enabledHtml).toContain('data-source-layout="package"');
    expect(enabledHtml).toContain("Dataset");
    expect(enabledHtml).toContain("Package · 3 files");
    expect(enabledHtml).toContain("Olist orders");
    expect(enabledHtml).toContain("Clinical trial package");
    expect(enabledHtml).toContain("Sealed study package");
    expect(enabledHtml).toContain("Documents");
    expect(enabledHtml).toContain("Select all");
    expect(enabledHtml).toContain('aria-label="Upload document to Documents"');
    expect(enabledHtml).toContain(PAPER_AI_NOTICE);
    expect(enabledHtml).toContain("Attention Is All You Need");
    expect(enabledHtml).toContain("attention.pdf");
    expect(enabledHtml.indexOf("Attention Is All You Need")).toBeLessThan(enabledHtml.indexOf("attention.pdf"));
    expect(enabledHtml).toContain("Reading 62%");
    expect(enabledHtml).toContain("Queued");
    expect(enabledHtml).toContain("Preparing");
    expect(enabledHtml).toContain("Summary pending");
    expect(enabledHtml).toContain("Profile unavailable");
    expect(enabledHtml).toContain("Timeout generating profile");
    expect(enabledHtml).toContain("Encrypted PDF");
    expect(enabledHtml).toContain("Retry");
  });

  it("renders composer checked-count placeholder, disabled state when empty, F2 routing control, and suggestions row", () => {
    expect(formatCheckedSourcesPlaceholder({ datasetCount: 0, paperCount: 0 })).toBe(
      "Add a dataset or document first, then ask your question…",
    );
    expect(formatCheckedSourcesPlaceholder({ datasetCount: 1, paperCount: 2 })).toBe(
      "Ask about 1 dataset and 2 documents…",
    );
    expect(formatCheckedSourcesPlaceholder({ datasetCount: 2, paperCount: 0 })).toBe("Ask about 2 datasets…");
    expect(formatCheckedSourcesPlaceholder({ datasetCount: 0, paperCount: 1 })).toBe("Ask about 1 document…");

    const emptyReason = deriveExploreComposerReason({
      canAsk: true,
      selectedCount: 0,
      hasUnreadableSelected: false,
      hasMultiSealedSelected: false,
      formulatorUnavailable: false,
      scope: "auto",
      selectedPaperCount: 0,
      readyPaperCount: 0,
      papersUnavailable: false,
    });
    expect(emptyReason?.text).toContain("Add a dataset or document");

    const disabledComposerHtml = renderToStaticMarkup(
      createElement(ExploreComposer, {
        contextLabel: "No datasets selected",
        hasSelectedStep: false,
        selectedStepNumber: null,
        followUps: [],
        showFollowUps: false,
        onHideFollowUps: () => undefined,
        running: false,
        reason: emptyReason,
        error: null,
        loadedVersionIds: [],
        loadedPaperCount: 0,
        showScopeSelector: false,
        onClearContext: () => undefined,
        onErrorAction: () => undefined,
        onSubmit: () => undefined,
        onStop: () => undefined,
      }),
    );
    expect(disabledComposerHtml).toContain("disabled");
    expect(disabledComposerHtml).not.toContain('data-scope-routing-control="true"');

    const bothCheckedComposerHtml = renderToStaticMarkup(
      createElement(ExploreComposer, {
        contextLabel: "1 dataset",
        hasSelectedStep: false,
        selectedStepNumber: null,
        followUps: [],
        showFollowUps: false,
        onHideFollowUps: () => undefined,
        running: false,
        reason: null,
        error: null,
        loadedVersionIds: ["v1"],
        loadedPaperCount: 2,
        askScope: "auto",
        showScopeSelector: true,
        onScopeChange: () => undefined,
        suggestions: [{ text: "Which paper uses TriviaQA?", scope: "papers" }],
        onClearContext: () => undefined,
        onErrorAction: () => undefined,
        onSubmit: () => undefined,
        onStop: () => undefined,
      }),
    );
    expect(bothCheckedComposerHtml).toContain("Ask about 1 dataset and 2 documents…");
    expect(bothCheckedComposerHtml).toContain('data-scope-routing-control="true"');
    expect(bothCheckedComposerHtml).toContain("Auto");
    expect(bothCheckedComposerHtml).toContain("Data");
    expect(bothCheckedComposerHtml).toContain("Documents");
    expect(bothCheckedComposerHtml).toContain("Which paper uses TriviaQA?");
  });

  it("renders answered_from chips, re-ask actions, weak support markers, unsupported notice, and snapshot staleness (F2-F4)", () => {
    const paperStep = makePaperStep({
      id: "step-p-weak",
      answered_from: "papers",
      source_file_ids: ["file-1", "file-removed"],
      answer: "DPR reaches 78.4% top-20 accuracy [1].",
      citations: [
        {
          n: 1,
          project_file_id: "file-1",
          filename: "dpr.pdf",
          title: "Dense Passage Retrieval",
          paper: null,
          page: 5,
          bbox: [72, 144, 540, 216],
          bboxes: [[72, 144, 540, 216]],
          page_width: 612,
          page_height: 792,
          quote: "Top-20 accuracy 78.4 on NQ.",
          chunk_id: "c1",
          score: 0.42,
          support: "weak",
          confirmed: false,
          evidence_id: null,
        },
      ],
    });
    expect(getStepAnsweredFrom(paperStep)).toBe("papers");

    const currentPapers = new Map<string, PaperIndexItem>([
      ["file-1", makePaper({ project_file_id: "file-1", sha256: "abc123" })],
    ]);
    // file-removed is missing -> source changed
    expect(hasStepSourcesChanged(paperStep, currentPapers, true)).toBe(true);
    // While papers query hasn't loaded -> never flash false positive
    expect(hasStepSourcesChanged(paperStep, currentPapers, false)).toBe(false);

    // Reindexed sha256 mismatch -> source changed
    const hashStep = makePaperStep({
      source_file_ids: ["file-1"],
      source_hashes: { "file-1": "old-hash" },
    });
    expect(hasStepSourcesChanged(hashStep, currentPapers, true)).toBe(true);
    const matchingHashStep = makePaperStep({
      source_file_ids: ["file-1"],
      source_hashes: { "file-1": "abc123" },
    });
    expect(hasStepSourcesChanged(matchingHashStep, currentPapers, true)).toBe(false);

    const paperHtml = renderToStaticMarkup(
      createElement(ExplorePaperAnswer, {
        step: paperStep,
        papersByFileId: currentPapers,
        papersLoaded: true,
        canAsk: true,
        askDisabled: false,
        canReaskWithData: true,
        onOpenCitation: () => undefined,
        onAskAbout: () => undefined,
        onReaskWithData: () => undefined,
      }),
    );
    expect(paperHtml).toContain('data-answered-from="papers"');
    expect(paperHtml).toContain("weak support");
    expect(paperHtml).toContain("Source changed since this answer");
    expect(paperHtml).toContain("Ask again with Data");

    const unsupportedStep = makePaperStep({
      id: "step-unsupported",
      kind: "answer",
      status: "unsupported",
      message: "This question needs both data and papers, which is not supported yet. Ask about one of them.",
    });
    const dataStep = makePaperStep({
      id: "step-data-1",
      kind: "answer",
      status: "ok",
      answered_from: "data",
      explanation: "SP leads with 5.2M.",
      columns: ["state", "revenue"],
      rows: [{ state: "SP", revenue: 5200000 }],
      row_count: 1,
    });
    expect(getStepAnsweredFrom(unsupportedStep)).toBeNull();
    expect(getStepAnsweredFrom(dataStep)).toBe("data");

    const chatHtml = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(ExploreChat, {
          projectId: "proj-1",
          steps: [dataStep, unsupportedStep],
          stepsLoading: false,
          openedStepId: null,
          papersEnabled: true,
          papersLoaded: true,
          hasBothSourceKinds: true,
          papersByFileId: currentPapers,
          panelOpen: false,
          pending: null,
          canAsk: true,
          askDisabled: false,
          hasBrokenSource: false,
          onOpenStep: () => undefined,
          onAskAboutStep: () => undefined,
          onRetryStep: () => undefined,
          onEditStep: () => undefined,
          onReaskWithScope: () => undefined,
          composer: null,
        }),
      ),
    );
    expect(chatHtml).toContain('data-answered-from="data"');
    expect(chatHtml).toContain("Ask again with Documents");
    expect(chatHtml).toContain('data-step-status="unsupported"');
    expect(chatHtml).toContain("This question needs both data and papers");
    expect(chatHtml).toContain("Ask with Data");
    expect(chatHtml).toContain("Ask with Documents");
  });

  it("renders ExplorePaperGuide for full profiles with key-finding page links, empty fields, pending, and profile_error", () => {
    const fullGuideHtml = renderToStaticMarkup(
      createElement(ExplorePaperGuide, {
        paper: makePaper({ status: "ready" }),
        title: "Dense Passage Retrieval",
        profileRecord: {
          project_file_id: "file-1",
          edited_by: "user-1",
          updated_at: "2026-12-10T11:00:00Z",
          model: "gpt-4o-mini",
          prompt_version: "v1",
          profile: {
            title: "Dense Passage Retrieval for Open-Domain QA",
            authors: ["Karpukhin", "Oguz"],
            year: 2020,
            field: "Natural Language Processing",
            paper_type: "empirical",
            topics: ["open-domain QA", "dense retrieval"],
            research_questions: ["Can dense retrieval outperform BM25?"],
            methods: ["BERT dual encoder", "in-batch negatives"],
            datasets: ["Natural Questions", "TriviaQA"],
            key_findings: [{ text: "Top-20 accuracy 78.4 vs 59.1 BM25 on NQ", page: 5, chunk_id: "ch-5" }],
            limitations: ["Requires large in-batch negatives"],
            style: { tone: "formal", math_density: "medium", evidence: "benchmark tables" },
            summary: "DPR trains dual encoders for dense retrieval.",
            keywords: ["DPR", "FAISS"],
          },
        },
        loading: false,
        canEdit: true,
        onOpenPage: () => undefined,
        onOpenPdf: () => undefined,
        onSaveProfile: () => undefined,
      }),
    );
    expect(fullGuideHtml).toContain("Dense Passage Retrieval for Open-Domain QA");
    expect(fullGuideHtml).toContain("Natural Language Processing");
    expect(fullGuideHtml).toContain("empirical");
    expect(fullGuideHtml).toContain("2020");
    expect(fullGuideHtml).toContain("Edited");
    expect(fullGuideHtml).toContain("Edit");
    expect(fullGuideHtml).toContain("Open PDF");
    expect(fullGuideHtml).toContain("DPR trains dual encoders for dense retrieval.");
    expect(fullGuideHtml).toContain("open-domain QA");
    expect(fullGuideHtml).toContain("BERT dual encoder");
    expect(fullGuideHtml).toContain('data-profile-methods-list="true"');
    expect(fullGuideHtml).toContain("Natural Questions");
    expect(fullGuideHtml).toContain("Top-20 accuracy 78.4 vs 59.1 BM25 on NQ");
    expect(fullGuideHtml).toContain("p. 5");
    expect(fullGuideHtml).toContain('aria-label="Open page 5 in PDF"');
    expect(fullGuideHtml).toContain("Requires large in-batch negatives");

    // Empty fields render cleanly without crashing or showing blank section headings
    const emptyGuideHtml = renderToStaticMarkup(
      createElement(ExplorePaperGuide, {
        paper: makePaper({ status: "ready", profile_preview: null }),
        title: "Sparse Paper",
        profileRecord: {
          project_file_id: "file-1",
          edited_by: null,
          updated_at: null,
          model: null,
          prompt_version: null,
          profile: {
            title: null,
            authors: [],
            year: null,
            field: null,
            paper_type: null,
            topics: [],
            research_questions: [],
            methods: [],
            datasets: [],
            key_findings: [],
            limitations: [],
            style: null,
            summary: null,
            keywords: [],
          },
        },
        loading: false,
        canEdit: false,
        onOpenPage: () => undefined,
        onOpenPdf: () => undefined,
      }),
    );
    expect(emptyGuideHtml).toContain("Sparse Paper");
    expect(emptyGuideHtml).toContain("No source guide yet");
    expect(emptyGuideHtml).not.toContain("Key findings");
    expect(emptyGuideHtml).not.toContain("Limitations");

    // Pending & profile_error states (Amendment F1)
    const pendingGuideHtml = renderToStaticMarkup(
      createElement(ExplorePaperGuide, {
        paper: makePaper({ status: "profiling", profile_preview: null }),
        title: "Profiling Paper",
        profileRecord: null,
        loading: false,
        canEdit: true,
        onOpenPage: () => undefined,
        onOpenPdf: () => undefined,
      }),
    );
    expect(pendingGuideHtml).toContain("Summary pending");

    const errorGuideHtml = renderToStaticMarkup(
      createElement(ExplorePaperGuide, {
        paper: makePaper({ status: "searchable", profile_error: "Model rate limit", profile_preview: null }),
        title: "Searchable Paper",
        profileRecord: null,
        loading: false,
        canEdit: true,
        onOpenPage: () => undefined,
        onOpenPdf: () => undefined,
      }),
    );
    expect(errorGuideHtml).toContain("The summary could not be written");
    expect(errorGuideHtml).toContain("You can still ask about");
  });

  it("renders labeled Stop control, source-overflow +N more collapse, and real Recent sessions strip", () => {
    const runningComposerHtml = renderToStaticMarkup(
      createElement(ExploreComposer, {
        contextLabel: "1 dataset",
        hasSelectedStep: false,
        selectedStepNumber: null,
        followUps: [],
        showFollowUps: false,
        onHideFollowUps: () => undefined,
        running: true,
        runningStartedAtMs: Date.now() - 5000,
        stopping: false,
        reason: null,
        error: null,
        papersEnabled: true,
        onUploadPaper: () => undefined,
        onClearContext: () => undefined,
        onErrorAction: () => undefined,
        onSubmit: () => undefined,
        onStop: () => undefined,
      }),
    );
    expect(runningComposerHtml).toContain("Stop");
    expect(runningComposerHtml).toContain("Esc");
    expect(runningComposerHtml).not.toContain("to stop");

    const idlePaperComposerHtml = renderToStaticMarkup(
      createElement(ExploreComposer, {
        contextLabel: "1 paper",
        hasSelectedStep: false,
        selectedStepNumber: null,
        followUps: [],
        showFollowUps: false,
        onHideFollowUps: () => undefined,
        running: false,
        reason: null,
        error: null,
        papersEnabled: true,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
        onUploadFile: () => undefined,
        onUploadPaper: () => undefined,
        onClearContext: () => undefined,
        onErrorAction: () => undefined,
        onSubmit: () => undefined,
        onStop: () => undefined,
      }),
    );
    expect(idlePaperComposerHtml).toContain('aria-label="Add sources"');

    const dialogTriggerComposerHtml = renderToStaticMarkup(
      createElement(ExploreComposer, {
        contextLabel: "No sources selected",
        hasSelectedStep: false,
        selectedStepNumber: null,
        followUps: [],
        showFollowUps: false,
        onHideFollowUps: () => undefined,
        running: false,
        reason: null,
        error: null,
        loadedVersionIds: [],
        loadedPaperCount: 0,
        onOpenSources: () => undefined,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
        onClearContext: () => undefined,
        onErrorAction: () => undefined,
        onSubmit: () => undefined,
        onStop: () => undefined,
      }),
    );
    expect(dialogTriggerComposerHtml).toContain("Choose sources");
    expect(dialogTriggerComposerHtml).not.toContain(">Choose sources</span>");
    expect(dialogTriggerComposerHtml).toContain('aria-expanded="false"');
    expect(dialogTriggerComposerHtml).toContain('data-composer-sources-trigger="true"');

    // Integrated interactive source chips inside composer: eliminates redundant bottom count button
    const inlineSourcesComposerHtml = renderToStaticMarkup(
      createElement(ExploreComposer, {
        variant: "floating",
        contextLabel: "c05-wine-feature-scaling · whole table",
        hasSelectedStep: false,
        selectedStepNumber: null,
        followUps: [],
        showFollowUps: false,
        onHideFollowUps: () => undefined,
        running: false,
        reason: null,
        error: null,
        loadedVersionIds: ["v1"],
        loadedPaperCount: 2,
        resolvedSources: [
          {
            versionId: "v1",
            source: {
              dataset_id: "ds-1",
              dataset_name: "c05-wine-feature-scaling",
              version_id: "v1",
              version_label: "raw v1",
              rows: 178,
              columns: 14,
              source_kind: "raw",
              readable: true,
              reason: null,
              sealed_in: [],
            },
          },
        ],
        loadedPapers: [
          makePaper({ project_file_id: "file-1", title: "Attention Is All You Need", status: "ready" }),
          makePaper({ project_file_id: "file-2", title: "Dense Passage Retrieval", status: "parsing" }),
        ],
        papersEnabled: true,
        canAsk: true,
        onOpenSources: () => undefined,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
        onRemovePaper: () => undefined,
        onClearContext: () => undefined,
        onErrorAction: () => undefined,
        onSubmit: () => undefined,
        onStop: () => undefined,
      }),
    );
    expect(inlineSourcesComposerHtml).toContain('data-composer-sources-bar="true"');
    expect(inlineSourcesComposerHtml).toContain("c05-wine-feature-scaling");
    expect(inlineSourcesComposerHtml).toContain("Attention Is All You Need");
    expect(inlineSourcesComposerHtml).toContain('aria-label="Remove c05-wine-feature-scaling from session"');
    expect(inlineSourcesComposerHtml).toContain("+1 · Sources");
    expect(inlineSourcesComposerHtml).not.toContain("1 table · 2 papers");

    // Read-only composer keeps Sources inspectable without remove buttons
    const readOnlyComposerHtml = renderToStaticMarkup(
      createElement(ExploreComposer, {
        variant: "floating",
        contextLabel: "c05-wine-feature-scaling · whole table",
        hasSelectedStep: false,
        selectedStepNumber: null,
        followUps: [],
        showFollowUps: false,
        onHideFollowUps: () => undefined,
        running: false,
        reason: { text: "Read-only access", tone: "muted" },
        error: null,
        loadedVersionIds: ["v1"],
        loadedPaperCount: 0,
        resolvedSources: [
          {
            versionId: "v1",
            source: {
              dataset_id: "ds-1",
              dataset_name: "c05-wine-feature-scaling",
              version_id: "v1",
              version_label: "raw v1",
              rows: 178,
              columns: 14,
              source_kind: "raw",
              readable: true,
              reason: null,
              sealed_in: [],
            },
          },
        ],
        canAsk: false,
        onOpenSources: () => undefined,
        onClearContext: () => undefined,
        onErrorAction: () => undefined,
        onSubmit: () => undefined,
        onStop: () => undefined,
      }),
    );
    expect(readOnlyComposerHtml).toContain('data-composer-sources-bar="true"');
    expect(readOnlyComposerHtml).toContain('data-composer-sources-trigger="true"');
    expect(readOnlyComposerHtml).not.toContain('aria-label="Remove c05-wine-feature-scaling from session"');

    // On-demand ExploreSourcesDialog closed state renders cleanly with zero persistent sidebar markup
    const closedDesktopDialogHtml = renderToStaticMarkup(
      createElement(ExploreSourcesDialog, {
        open: false,
        onOpenChange: () => undefined,
        isMobile: false,
        projectId: "proj-1",
        papersEnabled: true,
        loadedTableCount: 1,
        loadedPaperCount: 0,
        sources: [],
        sourcesLoading: false,
        loadedVersionIds: ["v1"],
        papers: [],
        papersLoading: false,
        loadedPaperFileIds: [],
        sourcesError: null,
        askError: null,
        ingestJobs: [],
        canAsk: true,
        busyVersionId: null,
        busyPaperId: null,
        uploadingPaper: false,
        busy: false,
        onErrorAction: () => undefined,
        onRetryIngest: () => undefined,
        onDismissIngest: () => undefined,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
        onLoadPaper: () => undefined,
        onRemovePaper: () => undefined,
        onSelectAllPapers: () => undefined,
        onReindexPaper: () => undefined,
        onRemovePaperFromIndex: () => undefined,
        onOpenPaper: () => undefined,
      }),
    );
    expect(closedDesktopDialogHtml).not.toContain('aria-label="Sources panel"');
    expect(closedDesktopDialogHtml).not.toContain("data-sources-overlay-body");

    const manyCitations: PaperCitation[] = Array.from({ length: 6 }, (_, idx) => ({
      n: idx + 1,
      project_file_id: `file-${idx + 1}`,
      filename: `paper-${idx + 1}.pdf`,
      title: `Paper ${idx + 1}`,
      paper: null,
      page: idx + 1,
      bbox: null,
      quote: `Quote from paper ${idx + 1}.`,
      chunk_id: `ch-${idx + 1}`,
      score: 0.9 - idx * 0.05,
      confirmed: false,
      evidence_id: null,
    }));
    const manyStep = makePaperStep({
      id: "step-many",
      answer: "Result supported by [1], [2], [3], [4], [5], and [6].",
      citations: manyCitations,
    });

    const collapsedHtml = renderToStaticMarkup(
      createElement(ExplorePaperAnswer, {
        step: manyStep,
        canAsk: true,
        askDisabled: false,
        onOpenCitation: () => undefined,
        onAskAbout: () => undefined,
      }),
    );
    expect(collapsedHtml).not.toContain('data-sources-overflow-toggle="true"');
    expect(collapsedHtml).toContain("Citation 6:");

    const recentSessions: ExploreSession[] = [
      {
        id: "sess-recent-1",
        title: "Bank churn cohorts",
        title_source: "auto",
        dataset_version_ids: ["v1"],
        paper_file_ids: [],
        step_count: 3,
        created_by: "u1",
        created_at: "2026-12-10T09:00:00Z",
        last_activity_at: "2026-12-11T09:00:00Z",
      },
    ];
    const entryWithRecentHtml = renderToStaticMarkup(
      createElement(ExploreEntryView, {
        projectId: "proj-1",
        sources: [],
        sourcesLoading: false,
        sourcesError: null,
        turns: [],
        recentSessions,
        canAsk: true,
        onErrorAction: () => undefined,
        onShowDatasets: () => undefined,
        onCompareDatasets: () => undefined,
        onWhatCanIAsk: () => undefined,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
        onSelectSession: () => undefined,
        onOpenHistory: () => undefined,
        composer: null,
      }),
    );
    expect(entryWithRecentHtml).toContain('data-recent-sessions="true"');
    expect(entryWithRecentHtml).toContain("Bank churn cohorts");
    expect(entryWithRecentHtml).toContain("All history");

    const entryEmptyHtml = renderToStaticMarkup(
      createElement(ExploreEntryView, {
        projectId: "proj-1",
        sources: [],
        sourcesLoading: false,
        sourcesError: null,
        turns: [],
        recentSessions: [],
        canAsk: true,
        onErrorAction: () => undefined,
        onShowDatasets: () => undefined,
        onCompareDatasets: () => undefined,
        onWhatCanIAsk: () => undefined,
        onLoadVersion: () => undefined,
        onRemoveVersion: () => undefined,
        onSelectSession: () => undefined,
        composer: null,
      }),
    );
    expect(entryEmptyHtml).not.toContain('data-recent-sessions="true"');
  });

  it("parses backend paper_answer citations with nullable page_width/page_height, nullable step fields, and 5-tuple bboxes", () => {
    const rawDetail = {
      session: {
        id: "sess-paper-3",
        title: "Attention Is All You Need",
        created_at: "2026-12-11T08:00:00Z",
        created_by: "user-1",
        last_activity_at: "2026-12-11T08:05:00Z",
        dataset_version_ids: [],
        paper_file_ids: ["file-attn"],
        step_count: 1,
      },
      steps: [
        {
          id: "step-attn-1",
          session_id: "sess-paper-3",
          parent_step_id: null,
          kind: "paper_answer",
          question: "Summarize attention in a table",
          status: "ok",
          message: null,
          code: null,
          rows: null,
          rows_hidden: null,
          row_count: null,
          columns: null,
          chart: null,
          tables: null,
          part: null,
          rows_read: null,
          with_outcome: null,
          refined_goal: null,
          df_version: null,
          progress: null,
          paper_answer: {
            answer: "| Mechanism | Detail |\n| --- | --- |\n| Attention | Scaled dot-product [1] |",
            not_found: false,
            answered_from: "papers",
            citations: [
              {
                n: 1,
                project_file_id: "file-attn",
                filename: "attention-is-all-you-need.pdf",
                page: 3,
                bboxes: [[3, 107.64, 702.61, 505.25, 722.07]],
                page_width: null,
                page_height: null,
                quote: "3.2 Attention An attention function can be described as mapping a query...",
                score: null,
                support: "strong",
              },
            ],
          },
          created_at: "2026-12-11T08:05:00Z",
          created_by: "user-1",
        },
      ],
    };

    const parsed = exploreSessionDetailSchema.safeParse(rawDetail);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    const step = parsed.data.steps[0] as ExploreStep;
    const payload = getPaperAnswerPayload(step);
    expect(payload.citations).toHaveLength(1);
    const citation = payload.citations[0];
    expect(citation.page).toBe(3);
    expect(citation.page_width).toBeNull();
    expect(citation.page_height).toBeNull();
    expect(citation.score).toBeNull();
    expect(citation.positioned_bboxes).toEqual([{ page: 3, rect: [107.64, 702.61, 505.25, 722.07] }]);
    expect(citation.bboxes).toEqual([[107.64, 702.61, 505.25, 722.07]]);

    // Scales accurately to page 3 (612x792 US Letter) at 100% and 150% zoom
    const page3Boxes = filterBboxesForPage(getCitationPositionedBboxes(citation), 3, 3);
    expect(page3Boxes).toEqual([[107.64, 702.61, 505.25, 722.07]]);

    const rects100 = scalePdfBboxes(page3Boxes, {
      pageWidthPt: 612,
      pageHeightPt: 792,
      renderedWidth: 612,
      renderedHeight: 792,
    });
    expect(rects100).toHaveLength(1);
    expect(rects100[0].leftPct).toBeCloseTo((107.64 / 612) * 100, 2);
    expect(rects100[0].topPct).toBeCloseTo((702.61 / 792) * 100, 2);
    expect(rects100[0].widthPct).toBeCloseTo(((505.25 - 107.64) / 612) * 100, 2);
    expect(rects100[0].heightPct).toBeCloseTo(((722.07 - 702.61) / 792) * 100, 2);

    const rects150 = scalePdfBboxes(page3Boxes, {
      pageWidthPt: 612,
      pageHeightPt: 792,
      renderedWidth: 918,
      renderedHeight: 1188,
    });
    expect(rects150[0].leftPct).toBeCloseTo(rects100[0].leftPct, 4);
    expect(rects150[0].topPct).toBeCloseTo(rects100[0].topPct, 4);
    expect(rects150[0].left).toBeCloseTo(rects100[0].left * 1.5, 2);
    expect(rects150[0].top).toBeCloseTo(rects100[0].top * 1.5, 2);
  });

  it("defensively normalizes unparsed 5-tuple bboxes, filters multi-page boxes, handles PDF rotation, and never fabricates empty highlights", () => {
    // Raw unparsed citation with 5-tuples spanning page 3 (two boxes) and page 4 (one box)
    const rawCitation = {
      page: 3,
      bbox: null,
      bboxes: [
        [3, 107.64, 702.61, 505.25, 722.07],
        [3, 107.64, 726.0, 420.0, 744.5],
        [4, 72.0, 96.0, 540.0, 132.0],
      ],
    };

    const positioned = getCitationPositionedBboxes(rawCitation);
    expect(positioned).toHaveLength(3);
    expect(filterBboxesForPage(positioned, 3, 3)).toHaveLength(2);
    expect(filterBboxesForPage(positioned, 4, 3)).toHaveLength(1);
    expect(filterBboxesForPage(positioned, 2, 3)).toHaveLength(0);
    expect(getCitationBboxes(rawCitation)).toHaveLength(3);

    // Rotated page uses PDF.js convertToViewportRectangle when provided
    const rotatedRect = scalePdfBbox([100, 200, 300, 250], {
      pageWidthPt: 612,
      pageHeightPt: 792,
      renderedWidth: 792,
      renderedHeight: 612,
      rotation: 90,
      viewBox: [0, 0, 612, 792],
      // 90 deg clockwise mapping of [pdfX0, pdfYBottom, pdfX1, pdfYTop] onto 792x612 viewport
      convertToViewportRectangle: ([x0, yBottom, x1, yTop]) => [792 - yTop, x0, 792 - yBottom, x1],
    });
    expect(rotatedRect).not.toBeNull();
    expect(rotatedRect?.left).toBeCloseTo(200, 2);
    expect(rotatedRect?.width).toBeCloseTo(50, 2);
    expect(rotatedRect?.top).toBeCloseTo(100, 2);
    expect(rotatedRect?.height).toBeCloseTo(200, 2);

    // Citation with no bboxes produces zero highlights (no fabricated overlay)
    const emptyCitation = paperCitationSchema.parse({
      n: 2,
      project_file_id: "file-attn",
      page: 3,
      bboxes: [],
      page_width: null,
      page_height: null,
      quote: "Unboxed quote",
    });
    expect(getCitationPositionedBboxes(emptyCitation)).toEqual([]);
    expect(
      scalePdfBboxes(filterBboxesForPage(getCitationPositionedBboxes(emptyCitation), 3, 3), {
        pageWidthPt: 612,
        pageHeightPt: 792,
        renderedWidth: 612,
        renderedHeight: 792,
      }),
    ).toEqual([]);
  });
});

describe("references of a data question", () => {
  it("come back with a reopened analysis, from its last data question", () => {
    const reference = (id: string) => ({ project_file_id: id });
    expect(
      lastReferences([
        { kind: "answer", reference_documents: [reference("old")] },
        { kind: "answer", reference_documents: [reference("dictionary")] },
        { kind: "paper_answer" },
      ]),
    ).toEqual(["dictionary"]);
    expect(lastReferences([{ kind: "answer", reference_documents: [] }])).toEqual([]);
    expect(lastReferences([])).toEqual([]);
  });

  it("may be a text document whose index failed, not a PDF", () => {
    expect(isReferenceSelectable(makePaper({ status: "failed", filename: "dictionary.md" }))).toBe(true);
    expect(isReferenceSelectable(makePaper({ status: "failed", filename: "paper.pdf" }))).toBe(false);
  });
});

describe("readableQuote", () => {
  it("reads the rows of a table as text, without the bars and rules Markdown draws them with", () => {
    expect(
      readableQuote(
        "The difference was 6.2 ms. | Predictor | Effect (ms) | |-----------|-------| | Sleep (per hour) | -9.4 | |---|---| | Age | 14.8 |",
      ),
    ).toBe("The difference was 6.2 ms. · Predictor · Effect (ms); Sleep (per hour) · -9.4; Age · 14.8");
  });

  it("leaves a plain sentence as it is", () => {
    expect(readableQuote("  Sleep matters;\n it does. ")).toBe("Sleep matters; it does.");
  });
});
