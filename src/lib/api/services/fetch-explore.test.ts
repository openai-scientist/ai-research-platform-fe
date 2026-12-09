import { beforeEach, describe, expect, it, vi } from "vitest";

import apiService from "../core";
import { fetchExplore } from "./fetch-explore";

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

  it("calls GET /projects/{id}/explore/sources", async () => {
    const payload = {
      data: [
        {
          dataset_id: "ds-1",
          dataset_name: "Wine",
          version_id: "ver-1",
          version_label: "v1",
          rows: 178,
          columns: 14,
          source_kind: "upload",
          readable: true,
          reason: null,
          sealed_in: [],
        },
      ],
      meta: {},
    };
    mockedApi.get.mockResolvedValueOnce({ data: payload } as never);

    const res = await fetchExplore.listSources("proj-1");
    expect(mockedApi.get).toHaveBeenCalledWith("/projects/proj-1/explore/sources", undefined, { signal: undefined });
    expect(res).toEqual(payload);
  });

  it("lists, creates, gets, updates, and deletes threads against the Explore contract", async () => {
    const thread = {
      id: "th-1",
      title: "Alcohol study",
      created_at: "2026-12-09T10:00:00Z",
      created_by: "u-1",
      step_count: 0,
      last_step_at: null,
      dataset_version_ids: ["ver-1", "ver-2"],
    };

    mockedApi.get.mockResolvedValueOnce({ data: { data: [thread], meta: {} } } as never);
    await fetchExplore.listThreads("proj-1");
    expect(mockedApi.get).toHaveBeenCalledWith("/projects/proj-1/explore/threads", undefined, { signal: undefined });

    mockedApi.post.mockResolvedValueOnce({ data: { data: thread, meta: {} } } as never);
    await fetchExplore.createThread("proj-1", {
      title: "Alcohol study",
      dataset_version_ids: ["ver-1", "ver-2"],
    });
    expect(mockedApi.post).toHaveBeenCalledWith("/projects/proj-1/explore/threads", {
      title: "Alcohol study",
      dataset_version_ids: ["ver-1", "ver-2"],
    });

    mockedApi.get.mockResolvedValueOnce({ data: { data: { thread, steps: [] }, meta: {} } } as never);
    await fetchExplore.getThread("proj-1", "th-1");
    expect(mockedApi.get).toHaveBeenCalledWith("/projects/proj-1/explore/threads/th-1", undefined, {
      signal: undefined,
    });

    mockedApi.patch.mockResolvedValueOnce({ data: { data: { ...thread, title: "Updated" }, meta: {} } } as never);
    await fetchExplore.updateThread("proj-1", "th-1", { title: "Updated", dataset_version_ids: ["ver-1"] });
    expect(mockedApi.patch).toHaveBeenCalledWith("/projects/proj-1/explore/threads/th-1", {
      title: "Updated",
      dataset_version_ids: ["ver-1"],
    });

    mockedApi.delete.mockResolvedValueOnce({} as never);
    await fetchExplore.deleteThread("proj-1", "th-1");
    expect(mockedApi.delete).toHaveBeenCalledWith("/projects/proj-1/explore/threads/th-1");
  });

  it("posts ask payloads with optional parent_step_id and 180s timeout", async () => {
    const step = {
      id: "step-1",
      thread_id: "th-1",
      parent_step_id: null,
      question: "Average alcohol by class",
      status: "ok" as const,
      message: null,
      code: "df.groupby('class')['alcohol'].mean()",
      rows: [{ class: "1", alcohol: 13.7 }],
      row_count: 1,
      columns: ["class", "alcohol"],
      chart: null,
      refined_goal: null,
      tables: [
        { dataset_version_id: "ver-1", name: "Wine", part: "all" as const, rows_read: 178, with_outcome: false },
      ],
      df_version: "0.7.0",
      created_at: "2026-12-09T10:01:00Z",
      created_by: "u-1",
    };

    mockedApi.post.mockResolvedValueOnce({ data: { data: step, meta: {} } } as never);
    await fetchExplore.ask("proj-1", "th-1", { question: "Average alcohol by class" });
    expect(mockedApi.post).toHaveBeenCalledWith(
      "/projects/proj-1/explore/threads/th-1/ask",
      { question: "Average alcohol by class" },
      { signal: undefined, timeout: 180_000 },
    );

    mockedApi.post.mockResolvedValueOnce({ data: { data: { ...step, parent_step_id: "step-1" }, meta: {} } } as never);
    await fetchExplore.ask("proj-1", "th-1", { question: "Sort descending", parent_step_id: "step-1" });
    expect(mockedApi.post).toHaveBeenCalledWith(
      "/projects/proj-1/explore/threads/th-1/ask",
      { question: "Sort descending", parent_step_id: "step-1" },
      { signal: undefined, timeout: 180_000 },
    );
  });
});
