import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/types/api";

import apiService from "../core";
import {
  EXPLORE_ASK_TIMEOUT_MS,
  exploreSessionDataTableSchema,
  exploreSessionSchema,
  exploreStepSchema,
  fetchExplore,
} from "./fetch-explore";

vi.mock("../core", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

const mockedApi = vi.mocked(apiService);

describe("fetchExplore service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sends explicit resources on session creation and preserves them in the response", async () => {
    const session = {
      id: "session",
      title: "Analysis",
      created_at: "2026-12-09T00:00:00Z",
      created_by: "user",
      last_activity_at: null,
      dataset_version_ids: ["version"],
      dataset_resources: { version: ["orders.csv"] },
      step_count: 0,
    };
    mockedApi.post.mockResolvedValueOnce({ data: { data: session, meta: {} } } as never);
    const result = await fetchExplore.createSession("project", {
      dataset_version_ids: ["version"],
      dataset_resources: { version: ["orders.csv"] },
    });
    expect(mockedApi.post).toHaveBeenCalledWith("/projects/project/explore/sessions", {
      dataset_version_ids: ["version"],
      dataset_resources: { version: ["orders.csv"] },
    });
    expect(result.data.dataset_resources).toEqual({ version: ["orders.csv"] });
  });

  it("retains clarification, verification, provenance and resource names in persisted steps", () => {
    const step = exploreStepSchema.parse({
      id: "step",
      session_id: "session",
      question: "profit?",
      status: "ok",
      created_at: "2026-12-09",
      created_by: "user",
      outcome: "clarification",
      clarification: { kind: "metric_definition", question: "Which column?", choices: [] },
      verification: { status: "blocked", reasons: ["Missing definition"], checks: [] },
      provenance: {
        selected_sources: [],
        loaded_sources: [{ source_id: "v:sales", resource_name: "sales", columns: ["value_usd"] }],
        used_sources: null,
        execution_source_evidence: "Not available",
        constraints: {},
        df_version: null,
      },
      tables: [
        {
          dataset_version_id: "v",
          name: "Sales",
          resource_name: "sales.csv",
          part: "all",
          rows_read: 2,
          with_outcome: false,
        },
      ],
    });
    expect(step.clarification?.kind).toBe("metric_definition");
    expect(step.provenance?.loaded_sources[0].source_id).toBe("v:sales");
    expect(step.verification?.status).toBe("blocked");
    expect(step.tables?.[0].resource_name).toBe("sales.csv");
  });

  it("calls GET /projects/{id}/explore/sources and preserves real backend source shapes (raw + intake, sealed_in, reasons)", async () => {
    const payload = {
      data: [
        {
          dataset_id: "ds-1",
          dataset_name: "Bank",
          version_id: "ver-intake-1",
          version_label: "intake v1",
          rows: 1200,
          columns: 9,
          source_kind: "intake",
          readable: true,
          reason: null,
          sealed_in: [{ workspace_id: "ws-1", workspace_name: "Sealing" }],
        },
        {
          dataset_id: "ds-1",
          dataset_name: "Bank",
          version_id: "ver-raw-1",
          version_label: "raw v1",
          rows: 1200,
          columns: 9,
          source_kind: "raw",
          readable: true,
          reason: null,
          sealed_in: [],
        },
        {
          dataset_id: "ds-2",
          dataset_name: "Gone",
          version_id: "ver-gone",
          version_label: "raw v1",
          rows: 500,
          columns: 6,
          source_kind: "raw",
          readable: false,
          reason: "DATASET_FILE_MISSING",
          sealed_in: [],
        },
      ],
      meta: {},
    };
    mockedApi.get.mockResolvedValueOnce({ data: payload } as never);

    const res = await fetchExplore.listSources("5445cfa5-5819-4bee-ab3b-00ef39ae9181");
    expect(mockedApi.get).toHaveBeenCalledWith(
      "/projects/5445cfa5-5819-4bee-ab3b-00ef39ae9181/explore/sources",
      undefined,
      { signal: undefined },
    );
    expect(res).toEqual(payload);
  });

  it("preserves package layout and resources on GET /explore/sources while staying compatible when absent", async () => {
    const payload = {
      data: [
        {
          dataset_id: "ds-pkg",
          dataset_name: "Survey Bundle",
          version_id: "ver-pkg-1",
          version_label: "raw v1",
          rows: 1200,
          columns: 8,
          source_kind: "raw",
          readable: true,
          reason: null,
          sealed_in: [],
          layout: "package",
          resources: [
            { name: "responses", role: "primary", row_count: 1200 },
            { name: "regions", role: "lookup", row_count: 12 },
          ],
        },
        {
          dataset_id: "ds-plain",
          dataset_name: "Legacy CSV",
          version_id: "ver-plain-1",
          version_label: "raw v1",
          rows: 50,
          columns: 3,
          source_kind: "raw",
          readable: true,
          reason: null,
          sealed_in: [],
        },
      ],
      meta: {},
    };
    mockedApi.get.mockResolvedValueOnce({ data: payload } as never);

    const res = await fetchExplore.listSources("proj-1");
    expect(res.data[0].layout).toBe("package");
    expect(res.data[0].resources).toEqual([
      { name: "responses", role: "primary", row_count: 1200 },
      { name: "regions", role: "lookup", row_count: 12 },
    ]);
    expect(res.data[1].layout).toBeUndefined();
    expect(res.data[1].resources).toBeUndefined();
  });

  it("propagates 403 DATASET_ACCESS_DENIED when dataset-reader access is denied", async () => {
    mockedApi.get.mockRejectedValueOnce(
      new ApiError(403, "DATASET_ACCESS_DENIED", "You do not have access to the datasets"),
    );

    await expect(fetchExplore.listSources("proj-1")).rejects.toMatchObject({
      status: 403,
      code: "DATASET_ACCESS_DENIED",
    });
  });

  it("lists, creates, gets, updates, and deletes sessions without threads", async () => {
    const session = {
      id: "sess-1",
      title: "Session 1",
      created_at: "2026-12-09T17:19:00Z",
      created_by: "u-1",
      last_activity_at: "2026-12-09T17:25:00Z",
      dataset_version_ids: ["ver-1"],
      step_count: 2,
    };
    const step = {
      id: "step-1",
      session_id: "sess-1",
      parent_step_id: null,
      question: "Count rows",
      status: "ok" as const,
      message: null,
      code: "len(df)",
      rows: [{ n: 10 }],
      row_count: 1,
      columns: ["n"],
      chart: null,
      explanation: "10 rows.",
      refined_goal: null,
      df_version: "0.7.0",
      created_at: "2026-12-09T17:20:00Z",
      created_by: "u-1",
    };

    mockedApi.get.mockResolvedValueOnce({ data: { data: [session], meta: {} } } as never);
    const listed = await fetchExplore.listSessions("proj-1");
    expect(mockedApi.get).toHaveBeenCalledWith("/projects/proj-1/explore/sessions", undefined, { signal: undefined });
    expect(listed.data).toEqual([session]);

    mockedApi.post.mockResolvedValueOnce({
      data: { data: { ...session, dataset_version_ids: [] }, meta: {} },
    } as never);
    await fetchExplore.createSession("proj-1", {});
    expect(mockedApi.post).toHaveBeenCalledWith("/projects/proj-1/explore/sessions", {});

    mockedApi.post.mockResolvedValueOnce({ data: { data: session, meta: {} } } as never);
    await fetchExplore.createSession("proj-1", { title: "Wine study", dataset_version_ids: ["ver-1"] });
    expect(mockedApi.post).toHaveBeenCalledWith("/projects/proj-1/explore/sessions", {
      title: "Wine study",
      dataset_version_ids: ["ver-1"],
    });

    mockedApi.get.mockResolvedValueOnce({ data: { data: { session, steps: [step] }, meta: {} } } as never);
    const detail = await fetchExplore.getSession("proj-1", "sess-1");
    expect(mockedApi.get).toHaveBeenCalledWith("/projects/proj-1/explore/sessions/sess-1", undefined, {
      signal: undefined,
    });
    expect(detail.data.steps).toHaveLength(1);
    expect(detail.data.steps[0].session_id).toBe("sess-1");

    mockedApi.patch.mockResolvedValueOnce({ data: { data: { ...session, title: "Renamed" }, meta: {} } } as never);
    await fetchExplore.updateSession("proj-1", "sess-1", { title: "Renamed", dataset_version_ids: ["ver-1", "ver-2"] });
    expect(mockedApi.patch).toHaveBeenCalledWith("/projects/proj-1/explore/sessions/sess-1", {
      title: "Renamed",
      dataset_version_ids: ["ver-1", "ver-2"],
    });

    mockedApi.delete.mockResolvedValueOnce({} as never);
    await fetchExplore.deleteSession("proj-1", "sess-1");
    expect(mockedApi.delete).toHaveBeenCalledWith("/projects/proj-1/explore/sessions/sess-1");
  });

  it("posts ask payloads directly to /sessions/{id}/ask with optional parent_step_id and 180s timeout", async () => {
    const step = {
      id: "step-1",
      session_id: "sess-1",
      parent_step_id: null,
      question: "y by job?",
      status: "ok" as const,
      message: null,
      code: "df.groupby('job')['y'].mean()",
      rows: [{ job: "admin", rate: 0.21 }],
      rows_hidden: false,
      row_count: 1,
      columns: ["job", "rate"],
      chart: null,
      explanation: "Admin jobs lead.",
      refined_goal: null,
      part: "exploration" as const,
      rows_read: 960,
      with_outcome: true,
      label: "khám phá",
      tables: [
        {
          dataset_version_id: "ver-1",
          name: "bank",
          part: "exploration" as const,
          rows_read: 960,
          with_outcome: true,
        },
      ],
      df_version: "0.7.0",
      created_at: "2026-12-09T10:01:00Z",
      created_by: "u-1",
    };

    mockedApi.post.mockResolvedValueOnce({ data: { data: step, meta: {} } } as never);
    const first = await fetchExplore.ask("proj-1", "sess-1", { question: "y by job?" });
    expect(mockedApi.post).toHaveBeenCalledWith(
      "/projects/proj-1/explore/sessions/sess-1/ask",
      { question: "y by job?" },
      { signal: undefined, timeout: EXPLORE_ASK_TIMEOUT_MS },
    );
    expect(first.data.session_id).toBe("sess-1");
    expect(first.data.tables).toHaveLength(1);
    expect(first.data.part).toBe("exploration");
    expect(first.data.with_outcome).toBe(true);

    const confirmation = { source_id: "v:sales", metric_column: "value_usd", confirmed: true as const };
    mockedApi.post.mockResolvedValueOnce({ data: { data: step, meta: {} } } as never);
    await fetchExplore.ask("proj-1", "sess-1", {
      question: "profit?",
      parent_step_id: "clarify",
      reference_document_ids: ["codebook"],
      clarification_confirmation: confirmation,
    });
    expect(mockedApi.post).toHaveBeenLastCalledWith(
      "/projects/proj-1/explore/sessions/sess-1/ask",
      {
        question: "profit?",
        parent_step_id: "clarify",
        reference_document_ids: ["codebook"],
        clarification_confirmation: confirmation,
      },
      { signal: undefined, timeout: EXPLORE_ASK_TIMEOUT_MS },
    );

    mockedApi.post.mockResolvedValueOnce({ data: { data: { ...step, parent_step_id: "step-1" }, meta: {} } } as never);
    await fetchExplore.ask("proj-1", "sess-1", { question: "Sort descending", parent_step_id: "step-1" });
    expect(mockedApi.post).toHaveBeenCalledWith(
      "/projects/proj-1/explore/sessions/sess-1/ask",
      { question: "Sort descending", parent_step_id: "step-1" },
      { signal: undefined, timeout: EXPLORE_ASK_TIMEOUT_MS },
    );
  });

  it("propagates 409 SESSION_HAS_NO_DATA when asking in an empty session", async () => {
    mockedApi.post.mockRejectedValueOnce(new ApiError(409, "SESSION_HAS_NO_DATA", "Session has no datasets loaded."));
    await expect(fetchExplore.ask("proj-1", "sess-1", { question: "Count rows" })).rejects.toMatchObject({
      status: 409,
      code: "SESSION_HAS_NO_DATA",
    });
  });

  it("sends request_id on ask, parses started_at/duration_ms, cancels via /ask/{request_id}/cancel, and fetches /sessions/{id}/data", async () => {
    const timedStep = {
      id: "step-timed",
      session_id: "sess-1",
      parent_step_id: null,
      question: "Subscription rate by month",
      status: "ok" as const,
      message: null,
      code: "df.groupby('month')['y'].mean()",
      rows: [{ month: "may", rate: 0.067 }],
      row_count: 1,
      columns: ["month", "rate"],
      chart: null,
      explanation: "May has the lowest rate.",
      refined_goal: null,
      df_version: "0.7.0",
      started_at: "2026-12-09T12:00:00Z",
      duration_ms: 22_000,
      created_at: "2026-12-09T12:00:22Z",
      created_by: "u-1",
    };

    mockedApi.post.mockResolvedValueOnce({ data: { data: timedStep, meta: {} } } as never);
    const asked = await fetchExplore.ask("proj-1", "sess-1", {
      question: "Subscription rate by month",
      request_id: "req-uuid-123",
    });
    expect(mockedApi.post).toHaveBeenCalledWith(
      "/projects/proj-1/explore/sessions/sess-1/ask",
      { question: "Subscription rate by month", request_id: "req-uuid-123" },
      { signal: undefined, timeout: EXPLORE_ASK_TIMEOUT_MS },
    );
    expect(asked.data.duration_ms).toBe(22_000);
    expect(asked.data.started_at).toBe("2026-12-09T12:00:00Z");

    // Legacy steps without timing fields still validate cleanly via zod
    expect(
      exploreStepSchema.safeParse({
        ...timedStep,
        started_at: null,
        duration_ms: null,
      }).success,
    ).toBe(true);

    mockedApi.post.mockResolvedValueOnce({ data: { data: { cancelled: true }, meta: {} } } as never);
    const cancelled = await fetchExplore.cancelAsk("proj-1", "sess-1", "req-uuid-123");
    expect(mockedApi.post).toHaveBeenCalledWith("/projects/proj-1/explore/sessions/sess-1/ask/req-uuid-123/cancel", {});
    expect(cancelled.data).toEqual({ cancelled: true });

    const tablesPayload = [
      {
        dataset_version_id: "ver-1",
        dataset_name: "Bank Marketing",
        table: "bank",
        row_count: 36168,
        part: "exploration",
        columns: [
          { name: "age", dtype: "int64", hidden: false },
          { name: "y", dtype: "object", hidden: true },
        ],
        preview: [{ age: 42 }],
      },
      {
        dataset_version_id: "ver-2",
        dataset_name: "Multi Sealed",
        table: "multi",
        row_count: null,
        part: "all",
        columns: [],
        preview: [],
        error: "SEALED_IN_SEVERAL",
      },
    ];
    mockedApi.get.mockResolvedValueOnce({ data: { data: tablesPayload, meta: {} } } as never);
    const dataRes = await fetchExplore.getSessionData("proj-1", "sess-1");
    expect(mockedApi.get).toHaveBeenCalledWith("/projects/proj-1/explore/sessions/sess-1/data", undefined, {
      signal: undefined,
    });
    expect(dataRes.data).toHaveLength(2);
    expect(dataRes.data[0].columns[1]).toEqual({ name: "y", dtype: "object", hidden: true });
    expect(dataRes.data[1].error).toBe("SEALED_IN_SEVERAL");

    // Per-table error payloads omitting columns/preview still parse defensively
    const parsedErrTable = exploreSessionDataTableSchema.parse({
      dataset_version_id: "ver-missing",
      dataset_name: "Missing CSV",
      error: "DATASET_FILE_MISSING",
    });
    expect(parsedErrTable.columns).toEqual([]);
    expect(parsedErrTable.preview).toEqual([]);
    expect(parsedErrTable.error).toBe("DATASET_FILE_MISSING");
  });

  it("parses report steps, progress, chart insights, and defaults missing kind to answer", async () => {
    // Legacy step without kind defaults defensively to "answer"
    const legacy = exploreStepSchema.parse({
      id: "step-legacy",
      session_id: "sess-1",
      parent_step_id: null,
      question: "Count rows",
      status: "ok",
      message: null,
      code: "len(df)",
      rows: [{ n: 5 }],
      row_count: 1,
      columns: ["n"],
      chart: null,
      refined_goal: null,
      df_version: "0.7.0",
      created_at: "2026-12-09T10:00:00Z",
      created_by: "u-1",
    });
    expect(legacy.kind).toBe("answer");
    expect(legacy.insight).toBeNull();
    expect(legacy.progress).toEqual([]);
    expect(legacy.report).toBeNull();

    // Running report step returned by POST /analyze (202)
    const runningStep = {
      id: "step-rep-1",
      session_id: "sess-1",
      parent_step_id: null,
      kind: "report" as const,
      question: "Give me an overview of this dataset",
      status: "running" as const,
      progress: [{ at: "2026-12-09T10:01:00Z", type: "explore" as const, label: "Exploring the age column" }],
      report: null,
      created_at: "2026-12-09T10:01:00Z",
      created_by: "u-1",
    };

    mockedApi.post.mockResolvedValueOnce({ data: { data: runningStep, meta: {} } } as never);
    const started = await fetchExplore.analyze("proj-1", "sess-1", {
      question: "Give me an overview of this dataset",
      reference_document_ids: ["codebook"],
      max_steps: 6,
      request_id: "2a7fd3d2-0bf6-4bfd-b457-0559398a4fa2",
    });
    expect(mockedApi.post).toHaveBeenCalledWith(
      "/projects/proj-1/explore/sessions/sess-1/analyze",
      {
        question: "Give me an overview of this dataset",
        reference_document_ids: ["codebook"],
        max_steps: 6,
        request_id: "2a7fd3d2-0bf6-4bfd-b457-0559398a4fa2",
      },
      { signal: undefined },
    );
    expect(started.data.kind).toBe("report");
    expect(started.data.status).toBe("running");
    expect(started.data.rows).toEqual([]);

    // Finished report fetched by GET /steps/{step_id}
    const finishedStep = {
      ...runningStep,
      status: "ok" as const,
      duration_ms: 42_000,
      report: {
        title: "Bank Marketing EDA Dashboard",
        summary: "Overview across **45,211** records.",
        blocks: [
          { type: "markdown" as const, text: "## Findings\n- **11.7%** subscribed." },
          {
            type: "chart" as const,
            chart_id: "c1",
            title: "Target distribution",
            chart: {
              mark: "bar",
              encoding: { x: { field: "outcome" }, y: { field: "share" } },
            },
            rows: [
              { outcome: "No", share: 88.3 },
              { outcome: "Yes", share: 11.7 },
            ],
            row_count: 2,
            columns: ["outcome", "share"],
            code: "df['y'].value_counts(normalize=True)",
            insight: {
              title: "Only 11.7% of records are subscriptions.",
              takeaways: ["88.3% did not subscribe."],
            },
          },
          {
            type: "table" as const,
            title: "Summary stats",
            rows: [{ metric: "rows", value: 45211 }],
            row_count: 1,
            columns: ["metric", "value"],
          },
        ],
      },
    };
    mockedApi.get.mockResolvedValueOnce({ data: { data: finishedStep, meta: {} } } as never);
    const polled = await fetchExplore.getStep("proj-1", "sess-1", "step-rep-1");
    expect(mockedApi.get).toHaveBeenCalledWith("/projects/proj-1/explore/sessions/sess-1/steps/step-rep-1", undefined, {
      signal: undefined,
    });
    expect(polled.data.report?.blocks).toHaveLength(3);

    // Cancel running report step
    mockedApi.post.mockResolvedValueOnce({ data: { data: { cancelled: true }, meta: {} } } as never);
    const cancelRes = await fetchExplore.cancelStep("proj-1", "sess-1", "step-rep-1");
    expect(mockedApi.post).toHaveBeenCalledWith("/projects/proj-1/explore/sessions/sess-1/steps/step-rep-1/cancel", {});
    expect(cancelRes.data).toEqual({ cancelled: true });

    // Generate chart insight (answer step without chart_id and report chart with chart_id)
    const insightPayload = { title: "Students convert highest at 28.7%.", takeaways: ["Retired is second at 22.8%."] };
    mockedApi.post.mockResolvedValueOnce({ data: { data: insightPayload, meta: {} } } as never);
    const answerInsight = await fetchExplore.generateInsight("proj-1", "sess-1", "step-1");
    expect(mockedApi.post).toHaveBeenCalledWith(
      "/projects/proj-1/explore/sessions/sess-1/steps/step-1/insight",
      {},
      { signal: undefined },
    );
    expect(answerInsight.data).toEqual(insightPayload);

    mockedApi.post.mockResolvedValueOnce({ data: { data: insightPayload, meta: {} } } as never);
    await fetchExplore.generateInsight("proj-1", "sess-1", "step-rep-1", { chart_id: "c1" });
    expect(mockedApi.post).toHaveBeenCalledWith(
      "/projects/proj-1/explore/sessions/sess-1/steps/step-rep-1/insight",
      { chart_id: "c1" },
      { signal: undefined },
    );
  });

  it("parses detailed explanation status/detail defensively and calls POST /steps/{id}/explain", async () => {
    const baseStep = {
      id: "step-exp-1",
      session_id: "sess-1",
      parent_step_id: null,
      question: "Tỷ lệ đăng ký theo nghề nghiệp?",
      status: "ok" as const,
      message: null,
      code: "res = df.groupby('job')['y'].mean()\nres.sort_values(ascending=False)",
      rows: [{ job: "student", rate: 0.287 }],
      row_count: 1,
      columns: ["job", "rate"],
      chart: null,
      explanation: "Sinh viên có tỷ lệ cao nhất ở mức 28.7%.",
      refined_goal: null,
      df_version: "0.7.0",
      created_at: "2026-12-09T10:00:00Z",
      created_by: "u-1",
    };

    // Absent fields default cleanly to null
    const legacyParsed = exploreStepSchema.parse(baseStep);
    expect(legacyParsed.explanation_status).toBeNull();
    expect(legacyParsed.explanation_detail).toBeNull();

    // Ready explanation detail parses all 5 fields + method steps
    const readyParsed = exploreStepSchema.parse({
      ...baseStep,
      explanation_status: "ready",
      explanation_detail: {
        language: "vi",
        result: "Nhóm **student** dẫn đầu với **28.7%**.",
        method: [
          {
            title: "Gom nhóm theo nghề nghiệp",
            detail: "Tính tỷ lệ trung bình của cột `y` cho từng nhóm `job`.",
            formula: "\\text{rate} = \\frac{\\text{count}(y = \\text{yes})}{n}",
            code_lines: [1, 1],
          },
          {
            title: "Sắp xếp giảm dần",
            detail: "Đưa nhóm có tỷ lệ cao nhất lên đầu.",
            formula: null,
            code_lines: [2, 2],
          },
        ],
        why: "Sinh viên và người nghỉ hưu phản hồi tốt hơn nhóm lao động phổ thông.",
        meaning: "Nên ưu tiên phân khúc có tỷ lệ chuyển đổi cao khi phân bổ chiến dịch.",
        caveats: ["Tính trên tập exploration (36,168 dòng).", "Tương quan không đồng nghĩa nhân quả."],
      },
    });
    expect(readyParsed.explanation_status).toBe("ready");
    expect(readyParsed.explanation_detail?.language).toBe("vi");
    expect(readyParsed.explanation_detail?.method).toHaveLength(2);
    expect(readyParsed.explanation_detail?.method[0].code_lines).toEqual([1, 1]);
    expect(readyParsed.explanation_detail?.caveats).toHaveLength(2);

    // POST /steps/{id}/explain returns 202 pending step
    mockedApi.post.mockResolvedValueOnce({
      data: { data: { ...baseStep, explanation_status: "pending", explanation_detail: null }, meta: {} },
    } as never);
    const pendingRes = await fetchExplore.explainStep("proj-1", "sess-1", "step-exp-1");
    expect(mockedApi.post).toHaveBeenCalledWith(
      "/projects/proj-1/explore/sessions/sess-1/steps/step-exp-1/explain",
      {},
      { signal: undefined },
    );
    expect(pendingRes.data.explanation_status).toBe("pending");

    // Optional chart_id for report chart blocks
    mockedApi.post.mockResolvedValueOnce({
      data: { data: { ...baseStep, explanation_status: "pending", explanation_detail: null }, meta: {} },
    } as never);
    await fetchExplore.explainStep("proj-1", "sess-1", "step-rep-1", { chart_id: "c1" });
    expect(mockedApi.post).toHaveBeenCalledWith(
      "/projects/proj-1/explore/sessions/sess-1/steps/step-rep-1/explain",
      { chart_id: "c1" },
      { signal: undefined },
    );

    // 409 EXPLANATION_RUNNING propagates with exact error code
    mockedApi.post.mockRejectedValueOnce(
      new ApiError(409, "EXPLANATION_RUNNING", "Detailed explanation is already running."),
    );
    await expect(fetchExplore.explainStep("proj-1", "sess-1", "step-exp-1")).rejects.toMatchObject({
      status: 409,
      code: "EXPLANATION_RUNNING",
    });
  });

  it("parses title_source, first_question, and dataset_names defensively and calls POST /sessions/{id}/title/regenerate", async () => {
    const modernSession = exploreSessionSchema.parse({
      id: "sess-modern",
      title: "Wine alcohol by class",
      title_source: "auto",
      first_question: "Compare alcohol across wine classes",
      dataset_names: ["UCI Wine", "Bank Marketing"],
      created_at: "2026-12-09T17:19:00Z",
      created_by: "u-1",
      last_activity_at: "2026-12-09T17:25:00Z",
      dataset_version_ids: ["ver-1", "ver-2"],
      step_count: 2,
    });
    expect(modernSession.title_source).toBe("auto");
    expect(modernSession.first_question).toBe("Compare alcohol across wine classes");
    expect(modernSession.dataset_names).toEqual(["UCI Wine", "Bank Marketing"]);

    // Legacy backend payloads omitting the new fields still parse cleanly
    const legacySession = exploreSessionSchema.parse({
      id: "sess-legacy",
      title: "Session 4",
      created_at: "2026-12-09T17:19:00Z",
      created_by: "u-1",
      last_activity_at: null,
      dataset_version_ids: ["ver-1"],
      step_count: 0,
    });
    expect(legacySession.title).toBe("Session 4");
    expect(legacySession.title_source).toBeUndefined();
    expect(legacySession.dataset_names).toBeUndefined();

    // PATCH with empty title resets to automatic naming
    mockedApi.patch.mockResolvedValueOnce({
      data: { data: { ...modernSession, title: "UCI Wine", title_source: "data" }, meta: {} },
    } as never);
    const resetRes = await fetchExplore.updateSession("proj-1", "sess-modern", { title: "" });
    expect(mockedApi.patch).toHaveBeenCalledWith("/projects/proj-1/explore/sessions/sess-modern", { title: "" });
    expect(resetRes.data.title_source).toBe("data");

    // POST /sessions/{id}/title/regenerate (202 with full session body)
    mockedApi.post.mockResolvedValueOnce({
      data: { data: { ...modernSession, title: "Alcohol levels by wine variety", title_source: "auto" }, meta: {} },
    } as never);
    const regenWithSession = await fetchExplore.regenerateSessionTitle("proj-1", "sess-modern");
    expect(mockedApi.post).toHaveBeenCalledWith(
      "/projects/proj-1/explore/sessions/sess-modern/title/regenerate",
      {},
      { signal: undefined },
    );
    expect(regenWithSession.data?.title).toBe("Alcohol levels by wine variety");

    // POST /sessions/{id}/title/regenerate (202 with minimal async ack body)
    mockedApi.post.mockResolvedValueOnce({
      data: { data: { queued: true }, meta: {} },
    } as never);
    const regenAck = await fetchExplore.regenerateSessionTitle("proj-1", "sess-modern");
    expect(regenAck.data).toBeNull();

    // 409 TITLE_IS_USER propagates with exact code
    mockedApi.post.mockRejectedValueOnce(
      new ApiError(409, "TITLE_IS_USER", "Custom user titles are not automatically regenerated."),
    );
    await expect(fetchExplore.regenerateSessionTitle("proj-1", "sess-modern")).rejects.toMatchObject({
      status: 409,
      code: "TITLE_IS_USER",
    });
  });
});
