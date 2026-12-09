import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/types/api";

import apiService from "../core";
import {
  EXPLORE_ASK_TIMEOUT_MS,
  exploreSessionDataTableSchema,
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
});
