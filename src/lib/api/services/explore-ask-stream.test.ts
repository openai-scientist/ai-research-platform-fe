import { createElement } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  describeExploreAskError,
  isRecoverableAskDrop,
  recoverAskAfterDrop,
} from "@/app/(main)/projects/[projectId]/explore/_components/explore-ask-recovery";
import { ExploreChat } from "@/app/(main)/projects/[projectId]/explore/_components/explore-chat";
import { ExploreComposer } from "@/app/(main)/projects/[projectId]/explore/_components/explore-composer";
import { ExplorePaperAnswer } from "@/app/(main)/projects/[projectId]/explore/_components/explore-paper-answer";
import { ApiError } from "@/types/api";

import apiService from "../core";
import {
  appendExploreProgress,
  isStreamEndpointUnavailableError,
  parseExploreAskStreamFrame,
  SseFrameParser,
  streamExploreAsk,
} from "./explore-ask-stream";
import type { ExploreSessionDetail, ExploreStep } from "./fetch-explore";

vi.mock("../core", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
    fetchStream: vi.fn(),
  },
}));

const mockedApi = vi.mocked(apiService);

function makeChunkedSseResponse(chunks: readonly string[], contentType = "text/event-stream; charset=utf-8"): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "content-type": contentType },
  });
}

function makeStep(overrides: Partial<ExploreStep> = {}): ExploreStep {
  return {
    id: "step-stream-1",
    session_id: "sess-1",
    parent_step_id: null,
    kind: "paper_answer",
    question: "How does DPR retrieve passages?",
    status: "ok",
    message: null,
    code: null,
    rows: [],
    row_count: null,
    columns: [],
    chart: null,
    refined_goal: null,
    df_version: null,
    duration_ms: 4200,
    progress: [
      {
        at: "2026-12-11T04:00:01Z",
        type: "route",
        label: "Routing question to selected papers",
      },
      {
        at: "2026-12-11T04:00:02Z",
        type: "retrieve",
        label: "Searching 2 papers",
        sources: [
          { id: "file-1", label: "Dense Passage Retrieval", kind: "paper" },
          { id: "file-2", label: "Attention Is All You Need", kind: "paper" },
        ],
      },
    ],
    answer: "DPR encodes questions and passages with BERT dual encoders [1].",
    citations: [
      {
        n: 1,
        project_file_id: "file-1",
        filename: "dpr.pdf",
        title: "Dense Passage Retrieval",
        paper: null,
        page: 2,
        bbox: [72, 144, 540, 216],
        quote: "We use two independent BERT encoders.",
        chunk_id: "ch-1",
        score: 0.92,
        support: "strong",
        section_heading: "3 Method",
        authors: ["Vladimir Karpukhin", "Barlas Oguz", "Sewon Min", "Patrick Lewis"],
        confirmed: false,
        evidence_id: null,
      },
    ],
    created_at: "2026-12-11T04:00:05Z",
    created_by: "user-1",
    ...overrides,
  };
}

describe("SseFrameParser and streamExploreAsk wire contract", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("stops processing late frames after cancellation and accepts exactly one result on retry", async () => {
    const abort = new AbortController();
    const seen: string[] = [];
    const streamState: { controller?: ReadableStreamDefaultController<Uint8Array> } = {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        streamState.controller = controller;
      },
    });
    mockedApi.fetchStream.mockResolvedValueOnce(
      new Response(stream, { headers: { "content-type": "text/event-stream" } }),
    );
    const first = streamExploreAsk(
      "/stream",
      { question: "Compare", request_id: "first" },
      {
        signal: abort.signal,
        onStart: () => seen.push("start"),
        onProgress: () => {
          seen.push("progress");
          abort.abort();
        },
      },
    );
    if (!streamState.controller) throw new Error("Stream fixture did not start");
    streamState.controller.enqueue(
      new TextEncoder().encode(
        `event: start\ndata: {"request_id":"first"}\n\nevent: progress\ndata: {"at":"t","type":"retrieve","label":"Reading"}\n\nevent: progress\ndata: {"at":"t2","type":"synthesize","label":"Late"}\n\nevent: result\ndata: ${JSON.stringify(makeStep({ id: "stale" }))}\n\n`,
      ),
    );
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    expect(seen).toEqual(["start", "progress"]);

    const retryStep = makeStep({ id: "retry-result" });
    mockedApi.fetchStream.mockResolvedValueOnce(
      makeChunkedSseResponse([
        `event: start\ndata: {"request_id":"retry"}\n\nevent: result\ndata: ${JSON.stringify(retryStep)}\n\nevent: result\ndata: ${JSON.stringify(makeStep({ id: "duplicate" }))}\n\nevent: progress\ndata: {"at":"late","type":"retrieve","label":"Late"}\n\n`,
      ]),
    );
    const retried = await streamExploreAsk(
      "/stream",
      { question: "Compare", request_id: "retry", reference_document_ids: ["codebook"] },
      {
        onProgress: () => seen.push("retry-late"),
      },
    );
    expect(retried.step.id).toBe("retry-result");
    expect(mockedApi.fetchStream).toHaveBeenLastCalledWith(
      "/stream",
      expect.objectContaining({ data: expect.objectContaining({ reference_document_ids: ["codebook"] }) }),
    );
    expect(retried.requestId).toBe("retry");
    expect(seen).toEqual(["start", "progress"]);
    expect(mockedApi.fetchStream).toHaveBeenCalledTimes(2);
  });

  it("recovers a delayed persisted answer after an idle timeout without sending another ask", async () => {
    vi.useFakeTimers();
    try {
      mockedApi.fetchStream.mockImplementationOnce(async (_path, options) => {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('event: start\ndata: {"request_id":"slow"}\n\n'));
            options?.signal?.addEventListener("abort", () =>
              controller.error(new DOMException("Aborted", "AbortError")),
            );
          },
        });
        return new Response(stream, { headers: { "content-type": "text/event-stream" } });
      });
      const pending = streamExploreAsk("/stream", { question: "Slow question" }, { timeoutMs: 100 });
      const failure = pending.catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(101);
      const error = await failure;
      expect(error).toMatchObject({ code: "ASK_STREAM_TIMEOUT" });
      expect(describeExploreAskError(error, { phase: "ask", projectId: "p" }).title).toBe("Question timed out");
      expect(isRecoverableAskDrop(error)).toBe(true);
      const step = makeStep({ id: "persisted", question: "Slow question" });
      const detail = { session: { id: "s" }, steps: [step] } as ExploreSessionDetail;
      const fetchSession = vi
        .fn()
        .mockResolvedValueOnce({ ...detail, steps: [] })
        .mockResolvedValueOnce(detail);
      const recovered = await recoverAskAfterDrop({
        fetchSession,
        knownStepIds: new Set(),
        question: "Slow question",
        parentStepId: null,
        delayMs: 0,
      });
      expect(recovered?.step.id).toBe("persisted");
      expect(fetchSession).toHaveBeenCalledTimes(2);
      expect(mockedApi.fetchStream).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ignores a delayed result delivered after stop while a read is pending", async () => {
    const state: { controller?: ReadableStreamDefaultController<Uint8Array> } = {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        state.controller = controller;
      },
    });
    mockedApi.fetchStream.mockResolvedValueOnce(
      new Response(stream, { headers: { "content-type": "text/event-stream" } }),
    );
    const abort = new AbortController();
    let notifyStart: () => void = () => undefined;
    const started = new Promise<void>((resolve) => {
      notifyStart = resolve;
    });
    const onProgress = vi.fn();
    const pending = streamExploreAsk(
      "/stream",
      { question: "Delayed" },
      { signal: abort.signal, onStart: notifyStart, onProgress },
    );
    if (!state.controller) throw new Error("Stream fixture did not start");
    state.controller.enqueue(new TextEncoder().encode('event: start\ndata: {"request_id":"delayed"}\n\n'));
    await started;
    abort.abort();
    state.controller.enqueue(
      new TextEncoder().encode(
        `event: progress\ndata: {"at":"late","type":"retrieve","label":"Late"}\n\nevent: result\ndata: ${JSON.stringify(makeStep({ id: "stale" }))}\n\n`,
      ),
    );
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(onProgress).not.toHaveBeenCalled();
  });

  it.each(["provider_timeout", "request_timeout"])("preserves %s from SSE and JSON errors", async (reason) => {
    const error = { code: "PAPER_MODEL_ERROR", message: "Provider failed", reason };
    mockedApi.fetchStream.mockResolvedValueOnce(
      makeChunkedSseResponse([`event: error\ndata: ${JSON.stringify(error)}\n\n`]),
    );
    await expect(streamExploreAsk("/stream", { question: "Question" })).rejects.toMatchObject(error);
    mockedApi.fetchStream.mockResolvedValueOnce(
      new Response(JSON.stringify({ error }), { status: 200, headers: { "content-type": "application/json" } }),
    );
    await expect(streamExploreAsk("/stream", { question: "Question" })).rejects.toMatchObject(error);
  });

  it("reassembles fragmented SSE frames, CRLF split across chunks, UTF-8 text, and comment keepalives", () => {
    const parser = new SseFrameParser();
    const step = makeStep();

    const fullPayload = [
      ": keepalive\r\n\r\n",
      `event: start\r\ndata: {"request_id":"req-srv-1"}\r\n\r\n`,
      `event: progress\ndata: {"at":"2026-12-11T04:00:01Z","type":"retrieve",\ndata: "label":"Đang tìm trong tài liệu","sources":[{"id":"f1","label":"Paper A","kind":"paper"}]}\n\n`,
      ": heartbeat\n\n",
      `event: result\r\ndata: ${JSON.stringify(step)}\r\n\r\n`,
    ].join("");

    // Split into awkward 7-character chunks (including splitting CRLF and multi-byte JSON)
    const frames = [];
    for (let i = 0; i < fullPayload.length; i += 7) {
      frames.push(...parser.push(fullPayload.slice(i, i + 7)));
    }
    frames.push(...parser.flush());

    expect(frames).toHaveLength(3);
    const parsed = frames.map(parseExploreAskStreamFrame);
    expect(parsed[0]).toEqual({ event: "start", data: { request_id: "req-srv-1" } });
    expect(parsed[1]).toEqual({
      event: "progress",
      data: {
        at: "2026-12-11T04:00:01Z",
        type: "retrieve",
        label: "Đang tìm trong tài liệu",
        sources: [{ id: "f1", label: "Paper A", kind: "paper" }],
      },
    });
    expect(parsed[2]?.event).toBe("result");
    if (parsed[2]?.event === "result") {
      expect(parsed[2].data.id).toBe("step-stream-1");
      expect(parsed[2].data.citations?.[0]?.section_heading).toBe("3 Method");
      expect(parsed[2].data.citations?.[0]?.authors).toEqual([
        "Vladimir Karpukhin",
        "Barlas Oguz",
        "Sewon Min",
        "Patrick Lewis",
      ]);
    }
  });

  it("streams start, progress with authorized sources, and persisted result step via apiService.fetchStream", async () => {
    const persistedStep = makeStep();
    mockedApi.fetchStream.mockResolvedValueOnce(
      makeChunkedSseResponse([
        `: keepalive\n\n`,
        `event: start\ndata: {"request_id":"srv-req-42"}\n\n`,
        `event: progress\ndata: {"at":"2026-12-11T04:00:01Z","type":"route","label":"Routing question"}\n\n`,
        `event: progress\ndata: {"at":"2026-12-11T04:00:02Z","type":"retrieve","label":"Searching 2 papers","sources":[{"id":"file-1","label":"Dense Passage Retrieval","kind":"paper"},{"id":"ver-1","label":"Bank dataset","kind":"dataset"}]}\n\n`,
        `event: result\ndata: ${JSON.stringify(persistedStep)}\n\n`,
      ]),
    );

    const starts: string[] = [];
    const progressEvents: Array<{ type: string; label: string; sources?: number }> = [];

    const outcome = await streamExploreAsk(
      "/projects/p1/explore/sessions/s1/ask/stream",
      { question: "How does DPR retrieve passages?", request_id: "client-req-1", scope: "auto" },
      {
        onStart: (ev) => starts.push(ev.request_id),
        onProgress: (ev) => progressEvents.push({ type: ev.type, label: ev.label, sources: ev.sources?.length }),
      },
    );

    expect(mockedApi.fetchStream).toHaveBeenCalledWith(
      "/projects/p1/explore/sessions/s1/ask/stream",
      expect.objectContaining({
        method: "POST",
        data: {
          question: "How does DPR retrieve passages?",
          request_id: "client-req-1",
          scope: "auto",
        },
      }),
    );
    expect(starts).toEqual(["srv-req-42"]);
    expect(progressEvents).toEqual([
      { type: "route", label: "Routing question", sources: undefined },
      { type: "retrieve", label: "Searching 2 papers", sources: 2 },
    ]);
    expect(outcome.requestId).toBe("srv-req-42");
    expect(outcome.step.id).toBe("step-stream-1");
  });

  it("treats HTTP 200 plus SSE error event as ApiError failure while resolving persisted error steps via result event", async () => {
    // Case A: exception after stream headers -> event: error {code, message}
    mockedApi.fetchStream.mockResolvedValueOnce(
      makeChunkedSseResponse([
        `event: start\ndata: {"request_id":"req-err-1"}\n\n`,
        `event: progress\ndata: {"at":"2026-12-11T04:00:01Z","type":"retrieve","label":"Reading sources"}\n\n`,
        `event: error\ndata: {"code":"ASK_CANCELLED","message":"Question was cancelled."}\n\n`,
      ]),
    );

    await expect(
      streamExploreAsk("/projects/p1/explore/sessions/s1/ask/stream", { question: "Cancelled ask" }),
    ).rejects.toMatchObject({
      code: "ASK_CANCELLED",
      message: "Question was cancelled.",
    });

    // Case B: explorer returns a persisted error step -> event: result with step.status === "error"
    const persistedErrorStep = makeStep({
      id: "step-err-persisted",
      kind: "answer",
      status: "error",
      message: "Column 'missing_col' not found.",
      progress: [
        { at: "2026-12-11T04:00:01Z", type: "code", label: "Running generated Python" },
        { at: "2026-12-11T04:00:02Z", type: "error", label: "Execution failed" },
      ],
    });
    mockedApi.fetchStream.mockResolvedValueOnce(
      makeChunkedSseResponse([
        `event: start\ndata: {"request_id":"req-err-2"}\n\n`,
        `event: result\ndata: ${JSON.stringify(persistedErrorStep)}\n\n`,
      ]),
    );

    const res = await streamExploreAsk("/projects/p1/explore/sessions/s1/ask/stream", { question: "Broken query" });
    expect(res.step.id).toBe("step-err-persisted");
    expect(res.step.status).toBe("error");
    expect(res.step.message).toBe("Column 'missing_col' not found.");
    expect(res.step.progress).toHaveLength(2);
  });

  it("handles premature EOF as recoverable STREAM_INCOMPLETE, supports AbortSignal cancellation, and detects fallback status codes", async () => {
    // Premature EOF without result or error
    mockedApi.fetchStream.mockResolvedValueOnce(
      makeChunkedSseResponse([
        `event: start\ndata: {"request_id":"req-eof"}\n\n`,
        `event: progress\ndata: {"at":"2026-12-11T04:00:01Z","type":"route","label":"Routing"}\n\n`,
      ]),
    );

    let caughtError: unknown;
    try {
      await streamExploreAsk("/projects/p1/explore/sessions/s1/ask/stream", { question: "Dropped mid-stream" });
    } catch (error) {
      caughtError = error;
    }
    expect(caughtError).toBeInstanceOf(ApiError);
    expect((caughtError as ApiError).code).toBe("STREAM_INCOMPLETE");
    expect(isRecoverableAskDrop(caughtError)).toBe(true);

    // Abort mid-stream
    const abortController = new AbortController();
    const blockingStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(`event: start\ndata: {"request_id":"req-abort"}\n\n`));
        abortController.signal.addEventListener("abort", () => {
          controller.error(new DOMException("Aborted", "AbortError"));
        });
      },
    });
    mockedApi.fetchStream.mockResolvedValueOnce(
      new Response(blockingStream, { status: 200, headers: { "content-type": "text/event-stream" } }),
    );

    const streamPromise = streamExploreAsk(
      "/projects/p1/explore/sessions/s1/ask/stream",
      { question: "Abort me" },
      {
        signal: abortController.signal,
        onStart: () => abortController.abort(),
      },
    );
    await expect(streamPromise).rejects.toMatchObject({ name: "AbortError" });

    // Route unavailable detection for graceful fallback to POST /ask
    expect(isStreamEndpointUnavailableError(new ApiError(404, "NOT_FOUND", "Not found"))).toBe(true);
    expect(isStreamEndpointUnavailableError(new ApiError(405, "METHOD_NOT_ALLOWED", "Not allowed"))).toBe(true);
    expect(isStreamEndpointUnavailableError(new ApiError(501, "NOT_IMPLEMENTED", "Not implemented"))).toBe(true);
    expect(isStreamEndpointUnavailableError(new ApiError(409, "EXPLORER_BUSY", "Busy"))).toBe(false);
    expect(isStreamEndpointUnavailableError(new ApiError(500, "INTERNAL_ERROR", "Err"))).toBe(false);

    // Dedupe identical consecutive progress entries
    const first = { at: "t1", type: "route", label: "Routing" };
    expect(appendExploreProgress([first], first)).toHaveLength(1);
    expect(appendExploreProgress([first], { at: "t2", type: "retrieve", label: "Searching" })).toHaveLength(2);
    const sourceEvent = { ...first, sources: [{ id: "a", label: "A", kind: "paper" as const }] };
    expect(
      appendExploreProgress([sourceEvent], { ...sourceEvent, sources: [{ id: "b", label: "B", kind: "paper" }] }),
    ).toHaveLength(2);
    expect(
      appendExploreProgress([sourceEvent], { ...sourceEvent, sources: [{ kind: "paper", label: "A", id: "a" }] }),
    ).toHaveLength(1);

    // Unterminated SSE frame at EOF must not be dispatched (parser + end-to-end stream)
    const incomplete = new SseFrameParser();
    expect(incomplete.push('event: result\ndata: {"id":"partial"}\n')).toEqual([]);
    expect(incomplete.flush()).toEqual([]);

    mockedApi.fetchStream.mockResolvedValueOnce(
      makeChunkedSseResponse([`event: result\ndata: ${JSON.stringify(makeStep())}\n`]),
    );
    await expect(
      streamExploreAsk("/projects/p1/explore/sessions/s1/ask/stream", { question: "Unterminated EOF" }),
    ).rejects.toMatchObject({ code: "STREAM_INCOMPLETE" });
  });
});

describe("Truthful streaming timeline, citation metadata, and Esc-to-stop UI rendering", () => {
  it("renders live Thinking timeline with authorized source chips, persisted error step progress, citation metadata, and Esc hint", () => {
    const persistedError = makeStep({
      id: "step-err-ui",
      kind: "answer",
      status: "error",
      message: "Division by zero.",
      duration_ms: 3100,
      progress: [
        { at: "t1", type: "code", label: "Generated analysis code" },
        { at: "t2", type: "error", label: "Execution raised ZeroDivisionError" },
      ],
    });

    const chatHtml = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(ExploreChat, {
          projectId: "proj-1",
          steps: [persistedError],
          stepsLoading: false,
          openedStepId: null,
          panelOpen: false,
          pending: {
            parentId: null,
            question: "Compare methods across papers",
            requestId: "req-live-1",
            startedAtMs: Date.now() - 7000,
            streaming: true,
            scope: "papers",
            progress: [
              {
                at: "2026-12-11T04:00:01Z",
                type: "retrieve",
                label: "Searching 5 papers",
                sources: [
                  { id: "f1", label: "Paper One", kind: "paper" },
                  { id: "f2", label: "Paper Two", kind: "paper" },
                  { id: "f3", label: "Paper Three", kind: "paper" },
                  { id: "f4", label: "Paper Four", kind: "paper" },
                  { id: "f5", label: "Paper Five", kind: "paper" },
                ],
              },
              {
                at: "2026-12-11T04:00:03Z",
                type: "synthesize",
                label: "Drafting cited answer",
              },
            ],
          },
          canAsk: true,
          askDisabled: true,
          hasBrokenSource: false,
          onOpenStep: () => undefined,
          onAskAboutStep: () => undefined,
          onRetryStep: () => undefined,
          onEditStep: () => undefined,
          composer: null,
        }),
      ),
    );

    expect(chatHtml).toContain('data-live-progress="true"');
    expect(chatHtml).toContain("Thinking");
    expect(chatHtml).toContain("Searched");
    expect(chatHtml).toContain("Searching 5 papers");
    expect(chatHtml).toContain("Paper One");
    expect(chatHtml).toContain("+1 more");
    expect(chatHtml).toContain("Drafting cited answer");
    // Persisted error step shows collapsible progress summary + error alert
    expect(chatHtml).toContain("2 steps");
    expect(chatHtml).toContain("Division by zero.");

    const paperHtml = renderToStaticMarkup(
      createElement(ExplorePaperAnswer, {
        step: makeStep(),
        canAsk: true,
        askDisabled: false,
        onOpenCitation: () => undefined,
        onAskAbout: () => undefined,
      }),
    );
    // Hover-card contents render in a portal only after the citation is opened.
    expect(paperHtml).toContain('aria-label="Citation 1: Dense Passage Retrieval, p. 2"');
    expect(paperHtml).toContain("2 steps");

    const composerRunningHtml = renderToStaticMarkup(
      createElement(ExploreComposer, {
        contextLabel: "1 dataset",
        hasSelectedStep: false,
        selectedStepNumber: null,
        followUps: [],
        showFollowUps: false,
        onHideFollowUps: () => undefined,
        running: true,
        runningStartedAtMs: Date.now() - 4000,
        stopping: false,
        reason: null,
        error: null,
        onClearContext: () => undefined,
        onErrorAction: () => undefined,
        onSubmit: () => undefined,
        onStop: () => undefined,
      }),
    );
    expect(composerRunningHtml).toContain("Stop (Esc)");
    expect(composerRunningHtml).not.toContain("to stop");
  });
});
