import { beforeEach, describe, expect, it, vi } from "vitest";

import { hswApi, linkAndPinDataWorkspace, type WorkspaceLinkRecord, workspaceLinksApi } from ".";

const ok = <T>(data: T) => ({ success: true as const, message: "", data, meta: { request_id: "r", pagination: null } });

const run = (status: string) => ({ id: "run", workspace_id: "data", number: 1, title: "Run", status });

const link = (status: WorkspaceLinkRecord["status"], requestedBy = "res"): WorkspaceLinkRecord => ({
  id: "link",
  version: 1,
  status,
  requested_by: requestedBy,
  source: { run_id: "run" },
  target: { workspace_id: "hyp" },
});

const pin = (canManage: boolean, userId = canManage ? "pm" : "res") =>
  linkAndPinDataWorkspace({
    projectId: "p",
    sourceWorkspaceId: "data",
    targetWorkspaceId: "hyp",
    userId,
    canManage,
  });

describe("linkAndPinDataWorkspace", () => {
  const spies = () => ({
    runs: vi.spyOn(hswApi, "listRuns").mockResolvedValue(ok([run("completed")])),
    finish: vi.spyOn(hswApi, "finishRun"),
    list: vi.spyOn(workspaceLinksApi, "listLinks").mockResolvedValue(ok([])),
    request: vi.spyOn(workspaceLinksApi, "requestLink").mockResolvedValue(ok(link("submitted"))),
    decide: vi.spyOn(workspaceLinksApi, "decideLink").mockResolvedValue(ok(link("approved", "pm"))),
    respond: vi.spyOn(workspaceLinksApi, "respondLink").mockResolvedValue(ok(link("accepted", "pm"))),
  });
  let api: ReturnType<typeof spies>;
  beforeEach(() => {
    api = spies();
  });

  it("never finishes a run and says to finish it first", async () => {
    api.runs.mockResolvedValue(ok([run("running")]));
    const result = await pin(true);
    expect(result).toMatchObject({ pinned: false, pendingApproval: false });
    expect(result.reason).toContain("Finish the Data run first");
    expect(api.finish).not.toHaveBeenCalled();
    expect(api.request).not.toHaveBeenCalled();
  });

  it("leaves a Researcher's request pending", async () => {
    const result = await pin(false);
    expect(result).toMatchObject({ pinned: false, pendingApproval: true });
    expect(result.reason).toContain("Waiting for a Project Manager");
    expect(api.decide).not.toHaveBeenCalled();
    expect(api.respond).not.toHaveBeenCalled();
    expect(api.finish).not.toHaveBeenCalled();
  });

  it("approves and accepts a Project Manager's own request", async () => {
    api.request.mockResolvedValue(ok(link("submitted", "pm")));
    await expect(pin(true)).resolves.toEqual({ pinned: true, pendingApproval: false });
    expect(api.decide).toHaveBeenCalledWith("p", "link", { version: 1, decision: "approve", approved: [] });
    expect(api.respond).toHaveBeenCalledWith("p", "link", { accept: true });
  });

  it.each(["submitted", "approved"] as const)(
    "neither decides nor accepts another member's %s link",
    async (status) => {
      api.list.mockResolvedValue(ok([link(status, "someone")]));
      await expect(pin(true)).resolves.toMatchObject({ pinned: false, pendingApproval: true });
      expect(api.request).not.toHaveBeenCalled();
      expect(api.decide).not.toHaveBeenCalled();
      expect(api.respond).not.toHaveBeenCalled();
    },
  );
});
