import { createElement } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { dswProgressKey } from "@/hooks/use-dsw-workflow";
import apiService from "@/lib/api/core";
import { dswProgressPhase } from "@/lib/api/services/dsw";
import { fetchDataAsk, workspaceState } from "@/lib/api/services/fetch-data-ask";

import { useWorkspaceRuns } from "./use-workspace-runs";

vi.mock("@/lib/api/core", () => ({ default: { get: vi.fn() } }));
const partial = { constraints: [], clean_version: "v1" };
const phases = [{ phase: 1, key: "intake", state: "done", sealed: true, exit: [] }];
const workspace = {
  id: "w1",
  project_id: "p1",
  name: "Bank prep",
  kind: "data",
  last_seq: 3,
  assignee_user_id: null,
  due: null,
};
function History() {
  const { runs } = useWorkspaceRuns({ workspace, projectId: "p1", runs: [], hideId: null });
  return `${runs[0].tag} · ${runs[0].state}`;
}
describe("workspace progress", () => {
  it("renders a cached response without phases while waiting for the workspace phase service", () => {
    const client = new QueryClient();
    client.setQueryData(dswProgressKey("p1", "w1"), partial);
    expect(renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(History)))).toBe(
      "#001 · unknown",
    );
    client.clear();
  });
  it("loads workspace phases separately when data progress only contains dataset state", async () => {
    const get = vi.mocked(apiService.get);
    get
      .mockResolvedValueOnce({ data: { success: true, data: partial } } as never)
      .mockResolvedValueOnce({ data: { success: true, data: { phases } } } as never);
    const result = await fetchDataAsk.getProgress("p1", "w1");
    expect(get.mock.calls.map((call) => call[0])).toEqual([
      "/projects/p1/workspaces/w1/data/progress",
      "/projects/p1/workspaces/w1/phases",
    ]);
    expect(workspaceState(result.data)).toMatchObject({ checked: true, sealed: true });
  });
  it("keeps embedded phases without an extra request", async () => {
    const get = vi.mocked(apiService.get).mockClear();
    get.mockResolvedValueOnce({ data: { success: true, data: { ...partial, phases } } } as never);
    expect((await dswProgressPhase.getProgress("p1", "w1")).data.phases).toEqual(phases);
    expect(get).toHaveBeenCalledTimes(1);
  });
});
