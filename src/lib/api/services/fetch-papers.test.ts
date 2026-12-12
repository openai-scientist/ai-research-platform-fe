import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/types/api";

import apiService from "../core";
import {
  EXPLORE_ASK_TIMEOUT_MS,
  exploreSessionSchema,
  exploreStepSchema,
  fetchExplore,
  parseExploreSuggestions,
} from "./fetch-explore";
import {
  fetchPapers,
  getProjectFileContentUrl,
  paperAnswerPayloadSchema,
  paperBboxSchema,
  paperCitationSchema,
  paperIndexItemSchema,
  parsePaperProfileRecord,
  parsePapersListResponse,
} from "./fetch-papers";

vi.mock("../core", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

const mockedApi = vi.mocked(apiService);

describe("fetchPapers service and tolerant schemas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("parses GET /projects/{p}/papers with { enabled, items } and tolerates legacy array / papers shapes", async () => {
    const enabledPayload = {
      data: {
        enabled: true,
        items: [
          {
            id: "pi-1",
            project_id: "proj-1",
            project_file_id: "file-1",
            filename: "attention.pdf",
            title: "Attention Is All You Need",
            status: "ready",
            chunk_count: 42,
            indexed_at: "2026-12-10T09:00:00Z",
          },
          {
            project_file_id: "file-2",
            filename: "dpr.pdf",
            status: "parsing",
            progress: 0.62,
          },
        ],
      },
      meta: {},
    };
    mockedApi.get.mockResolvedValueOnce({ data: enabledPayload } as never);

    const res = await fetchPapers.list("proj-1");
    expect(mockedApi.get).toHaveBeenCalledWith("/projects/proj-1/papers", undefined, { signal: undefined });
    expect(res.data.enabled).toBe(true);
    expect(res.data.items).toHaveLength(2);
    expect(res.data.items[0].title).toBe("Attention Is All You Need");
    // Missing `id` falls back defensively to `project_file_id`
    expect(res.data.items[1].id).toBe("file-2");
    expect(res.data.items[1].progress).toBe(0.62);

    // Disabled flag with empty items
    expect(parsePapersListResponse({ enabled: false, items: [] })).toEqual({
      enabled: false,
      items: [],
    });

    // Legacy bare array shape still parses tolerantly
    const bare = parsePapersListResponse([{ project_file_id: "file-3", status: "queued" }]);
    expect(bare.enabled).toBe(true);
    expect(bare.items[0].id).toBe("file-3");
    expect(bare.items[0].status).toBe("queued");

    // Unknown status strings and extra backend fields do not fail parsing
    const custom = paperIndexItemSchema.parse({
      project_file_id: "file-4",
      status: "embedding",
      extra_backend_field: "kept",
    });
    expect(custom.status).toBe("embedding");
    expect((custom as Record<string, unknown>).extra_backend_field).toBe("kept");
  });

  it("preserves document types and citation locators while accepting legacy responses", () => {
    expect(paperIndexItemSchema.parse({ project_file_id: "doc", document_type: "document" }).document_type).toBe(
      "document",
    );
    expect(paperIndexItemSchema.parse({ project_file_id: "legacy" }).document_type).toBeUndefined();
    const citation = paperCitationSchema.parse({
      n: 1,
      project_file_id: "doc",
      locator: { type: "row", row: 7, sheet: "Data" },
    });
    expect(citation.locator).toEqual({ type: "row", row: 7, sheet: "Data" });
    expect(citation.page).toBeNull();
  });

  it("tolerantly parses bbox in [x0,y0,x1,y1], contract 5-tuple [page,x0,y0,x1,y1], nested positions, and object forms", () => {
    expect(paperBboxSchema.parse([72, 140, 540, 210])).toEqual([72, 140, 540, 210]);
    expect(paperBboxSchema.parse(["72", "140", "540", "210"])).toEqual([72, 140, 540, 210]);
    // Backend contract 5-tuple [page, x0, y0, x1, y1] (1-based page, top-left PDF points)
    expect(paperBboxSchema.parse([2, 72, 140, 540, 210])).toEqual([72, 140, 540, 210]);
    expect(paperBboxSchema.parse([[2, 72, 140, 540, 210]])).toEqual([72, 140, 540, 210]);
    expect(paperBboxSchema.parse({ x0: 10, y0: 20, x1: 110, y1: 80 })).toEqual([10, 20, 110, 80]);
    expect(paperBboxSchema.parse(null)).toBeNull();
    expect(paperBboxSchema.parse(undefined)).toBeNull();
    expect(paperBboxSchema.parse(["bad"])).toBeNull();
  });

  it("calls index, reindex, remove, and confirmCitation routes and propagates paper error codes", async () => {
    mockedApi.post.mockResolvedValueOnce({
      data: {
        data: { id: "pi-9", project_file_id: "file-9", status: "parsing", progress: 0 },
        meta: {},
      },
    } as never);
    const indexed = await fetchPapers.index("proj-1", { project_file_id: "file-9" });
    expect(mockedApi.post).toHaveBeenCalledWith("/projects/proj-1/papers", { project_file_id: "file-9" });
    expect(indexed.data.status).toBe("parsing");

    mockedApi.post.mockResolvedValueOnce({
      data: {
        data: { id: "pi-9", project_file_id: "file-9", status: "queued" },
        meta: {},
      },
    } as never);
    await fetchPapers.reindex("proj-1", "pi-9");
    expect(mockedApi.post).toHaveBeenCalledWith("/projects/proj-1/papers/pi-9/reindex", {});

    mockedApi.delete.mockResolvedValueOnce({} as never);
    await fetchPapers.remove("proj-1", "pi-9");
    expect(mockedApi.delete).toHaveBeenCalledWith("/projects/proj-1/papers/pi-9");

    mockedApi.post.mockResolvedValueOnce({
      data: {
        data: {
          id: "ev-1",
          project_id: "proj-1",
          step_id: "step-1",
          n: 2,
          project_file_id: "file-9",
          page: 3,
          bbox: [72, 140, 540, 210],
          quote: "Self-attention replaces recurrence.",
          confirmed_by: "user-1",
          confirmed_at: "2026-12-10T10:00:00Z",
        },
        meta: {},
      },
    } as never);
    const evidence = await fetchPapers.confirmCitation("proj-1", "sess-1", "step-1", 2);
    expect(mockedApi.post).toHaveBeenCalledWith(
      "/projects/proj-1/explore/sessions/sess-1/steps/step-1/citations/2/confirm",
      {},
    );
    expect(evidence.data.id).toBe("ev-1");
    expect(evidence.data.n).toBe(2);

    // 503 PAPERS_OFF and 409 domain errors propagate untouched
    mockedApi.post.mockRejectedValueOnce(new ApiError(503, "PAPERS_OFF", "RAGFlow is not configured."));
    await expect(fetchPapers.index("proj-1", { project_file_id: "file-9" })).rejects.toMatchObject({
      status: 503,
      code: "PAPERS_OFF",
    });

    mockedApi.delete.mockRejectedValueOnce(new ApiError(409, "PAPER_HAS_EVIDENCE", "Paper has confirmed evidence."));
    await expect(fetchPapers.remove("proj-1", "pi-9")).rejects.toMatchObject({
      status: 409,
      code: "PAPER_HAS_EVIDENCE",
    });

    expect(getProjectFileContentUrl("proj-1", "file/a")).toBe("/api/v1/projects/proj-1/files/file%2Fa/content");
  });

  it("parses paper_answer steps (top-level & nested payload), session paper_file_ids, and ask scope", async () => {
    const sessionWithPapers = exploreSessionSchema.parse({
      id: "sess-p1",
      title: "Paper review",
      created_at: "2026-12-10T09:00:00Z",
      created_by: "user-1",
      last_activity_at: null,
      dataset_version_ids: [],
      paper_file_ids: ["file-1", "file-2"],
      step_count: 1,
    });
    expect(sessionWithPapers.paper_file_ids).toEqual(["file-1", "file-2"]);

    // Top-level paper_answer fields
    const topLevelStep = exploreStepSchema.parse({
      id: "step-p1",
      session_id: "sess-p1",
      parent_step_id: null,
      kind: "paper_answer",
      question: "How does DPR retrieve passages?",
      status: "ok",
      answer: "DPR uses dual BERT encoders [1].",
      citations: [
        {
          n: 1,
          project_file_id: "file-2",
          paper: "DPR",
          page: 2,
          bbox: [72, 120, 520, 185],
          quote: "We focus on dense representations.",
        },
      ],
      not_found: false,
      created_at: "2026-12-10T09:05:00Z",
      created_by: "user-1",
    });
    expect(topLevelStep.kind).toBe("paper_answer");
    expect(topLevelStep.citations?.[0].paper).toBe("DPR");

    // Nested payload paper_answer shape
    const nestedStep = exploreStepSchema.parse({
      id: "step-p2",
      session_id: "sess-p1",
      parent_step_id: "step-p1",
      kind: "paper_answer",
      question: "What is the moon's mass?",
      status: "ok",
      payload: {
        answer: "",
        citations: [],
        not_found: true,
      },
      created_at: "2026-12-10T09:06:00Z",
      created_by: "user-1",
    });
    expect(nestedStep.payload?.not_found).toBe(true);

    // Citation & payload schema defaults when sparse
    expect(paperCitationSchema.parse({ n: "3", project_file_id: "file-1" })).toMatchObject({
      n: 3,
      project_file_id: "file-1",
      page: null,
      bbox: null,
      quote: "",
      confirmed: false,
    });
    expect(paperAnswerPayloadSchema.parse({})).toEqual({
      answer: "",
      citations: [],
      not_found: false,
      answered_from: null,
      retrieval: null,
    });

    // fetchExplore.ask forwards scope ("auto" | "data" | "papers")
    mockedApi.post.mockResolvedValueOnce({ data: { data: topLevelStep, meta: {} } } as never);
    await fetchExplore.ask("proj-1", "sess-p1", {
      question: "How does DPR retrieve passages?",
      scope: "papers",
      parent_step_id: "step-0",
    });
    expect(mockedApi.post).toHaveBeenCalledWith(
      "/projects/proj-1/explore/sessions/sess-p1/ask",
      {
        question: "How does DPR retrieve passages?",
        parent_step_id: "step-0",
        scope: "papers",
      },
      { signal: undefined, timeout: EXPLORE_ASK_TIMEOUT_MS },
    );

    mockedApi.post.mockResolvedValueOnce({
      data: {
        data: {
          ...topLevelStep,
          id: "step-unsup",
          status: "unsupported",
          message: "This question needs both data and papers.",
        },
        meta: {},
      },
    } as never);
    const unsupRes = await fetchExplore.ask("proj-1", "sess-p1", {
      question: "Compare dataset revenue with paper table 2",
      scope: "auto",
    });
    expect(unsupRes.data.status).toBe("unsupported");
  });

  it("parses v2 paper statuses, profile_preview, multi-bboxes + support, profile GET/PATCH, and session suggestions", async () => {
    const v2Paper = paperIndexItemSchema.parse({
      project_file_id: "file-v2",
      filename: "dpr.pdf",
      status: "searchable",
      profile_error: "LLM timeout",
      chunk_count: 24,
      profile_preview: {
        field: "Natural Language Processing",
        topics: ["open-domain QA", "dense retrieval"],
        paper_type: "empirical",
        summary: "DPR trains dual encoders.",
      },
    });
    expect(v2Paper.status).toBe("searchable");
    expect(v2Paper.profile_error).toBe("LLM timeout");
    expect(v2Paper.profile_preview?.field).toBe("Natural Language Processing");

    const v2Citation = paperCitationSchema.parse({
      n: 1,
      project_file_id: "file-v2",
      page: 5,
      bboxes: [
        [5, 72, 120, 540, 160],
        [6, 72, 164, 480, 200],
      ],
      page_width: 612,
      page_height: 792,
      quote: "Top-20 accuracy 78.4 on NQ.",
      support: "weak",
    });
    expect(v2Citation.bboxes).toEqual([
      [72, 120, 540, 160],
      [72, 164, 480, 200],
    ]);
    expect(v2Citation.positioned_bboxes).toEqual([
      { page: 5, rect: [72, 120, 540, 160] },
      { page: 6, rect: [72, 164, 480, 200] },
    ]);
    expect(v2Citation.bbox).toEqual([72, 120, 540, 160]);
    expect(v2Citation.page_width).toBe(612);
    expect(v2Citation.page_height).toBe(792);
    expect(v2Citation.support).toBe("weak");

    // Profile GET / PATCH
    const profilePayload = {
      project_file_id: "file-v2",
      edited_by: null,
      updated_at: "2026-12-10T11:00:00Z",
      profile: {
        title: "Dense Passage Retrieval",
        authors: ["Karpukhin", "Oguz"],
        year: 2020,
        field: "NLP",
        topics: ["dense retrieval"],
        paper_type: "empirical",
        methods: ["BERT dual encoder"],
        datasets: ["Natural Questions", "TriviaQA"],
        key_findings: [{ text: "Top-20 accuracy 78.4 vs 59.1 BM25 on NQ", page: 5 }],
        limitations: ["Requires large batch sizes"],
        summary: "DPR learns dense representations for QA.",
      },
    };
    mockedApi.get.mockResolvedValueOnce({ data: { data: profilePayload, meta: {} } } as never);
    const profRes = await fetchPapers.getProfile("proj-1", "file-v2");
    expect(mockedApi.get).toHaveBeenCalledWith("/projects/proj-1/papers/file-v2/profile", undefined, {
      signal: undefined,
    });
    expect(profRes.data?.profile.key_findings[0]).toMatchObject({ page: 5 });

    mockedApi.patch.mockResolvedValueOnce({
      data: { data: { ...profilePayload, edited_by: "user-1" }, meta: {} },
    } as never);
    const patched = await fetchPapers.updateProfile("proj-1", "file-v2", { summary: "Updated summary" });
    expect(mockedApi.patch).toHaveBeenCalledWith("/projects/proj-1/papers/file-v2/profile", {
      summary: "Updated summary",
    });
    expect(patched.data?.edited_by).toBe("user-1");

    // Flat profile response also parses cleanly
    const flat = parsePaperProfileRecord({ field: "Physics", topics: ["optics"] });
    expect(flat?.profile.field).toBe("Physics");
    expect(flat?.profile.key_findings).toEqual([]);

    // Suggestions GET
    mockedApi.get.mockResolvedValueOnce({
      data: { data: { suggestions: ["Revenue by state?", "Which paper uses TriviaQA?"] }, meta: {} },
    } as never);
    const sugRes = await fetchExplore.getSuggestions("proj-1", "sess-p1");
    expect(mockedApi.get).toHaveBeenCalledWith("/projects/proj-1/explore/sessions/sess-p1/suggestions", undefined, {
      signal: undefined,
    });
    expect(sugRes.data.map((s) => s.text)).toEqual(["Revenue by state?", "Which paper uses TriviaQA?"]);
    expect(parseExploreSuggestions([{ question: "Compare methods", scope: "papers" }])).toEqual([
      { text: "Compare methods", scope: "papers" },
    ]);
  });
});
