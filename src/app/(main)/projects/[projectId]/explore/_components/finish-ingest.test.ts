import { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type ExploreSource, fetchExplore } from "@/lib/api/services/fetch-explore";

import { finishIngestAfterLeaving } from "./finish-ingest";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));

const source: ExploreSource = {
  dataset_id: "ds-1",
  dataset_name: "Grades",
  version_id: "v-new",
  version_label: "v1",
  rows: 10,
  columns: 2,
  source_kind: "raw",
  readable: true,
  reason: null,
  sealed_in: [],
};
const answer = <T>(data: T) => ({ success: true, message: "", data, meta: { request_id: "r" } });
const session = (versions: string[]) => ({ id: "s-1", dataset_version_ids: versions, dataset_resources: null });

function finish(sessionId: string | null) {
  return finishIngestAfterLeaving({
    projectId: "p",
    sessionId,
    datasetId: "ds-1",
    versionId: "v-new",
    datasetName: "Grades",
    queryClient: new QueryClient(),
  });
}

describe("finishIngestAfterLeaving", () => {
  beforeEach(() => {
    vi.mocked(toast.success).mockReset();
    vi.spyOn(fetchExplore, "listSources").mockResolvedValue(answer([source]) as never);
    vi.spyOn(fetchExplore, "updateSession").mockResolvedValue(answer(session(["v-old", "v-new"])) as never);
  });

  it("loads the dataset next to what the analysis holds by now", async () => {
    vi.spyOn(fetchExplore, "getSession").mockResolvedValue(answer({ session: session(["v-old"]), steps: [] }) as never);
    await finish("s-1");
    expect(fetchExplore.updateSession).toHaveBeenCalledExactlyOnceWith("p", "s-1", {
      dataset_version_ids: ["v-old", "v-new"],
    });
    expect(toast.success).toHaveBeenCalledExactlyOnceWith("Dataset added to your analysis", { description: "Grades" });
  });

  it("leaves a full analysis alone and says so", async () => {
    const full = Array.from({ length: 10 }, (_, index) => `v${index}`);
    vi.spyOn(fetchExplore, "getSession").mockResolvedValue(answer({ session: session(full), steps: [] }) as never);
    await finish("s-1");
    expect(fetchExplore.updateSession).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledExactlyOnceWith("Dataset added to the project", {
      description: expect.stringContaining("full"),
    });
  });

  it("does not open an analysis nobody asked for, and tells of the dataset when the analysis is gone", async () => {
    await finish(null);
    expect(fetchExplore.listSources).not.toHaveBeenCalled();
    vi.spyOn(fetchExplore, "getSession").mockRejectedValue(new Error("gone"));
    await finish("s-1");
    expect(toast.success).toHaveBeenCalledTimes(2);
    expect(toast.success).toHaveBeenLastCalledWith("Dataset added to the project", {
      description: "Grades · Choose it in Explore to ask about it.",
    });
  });
});
