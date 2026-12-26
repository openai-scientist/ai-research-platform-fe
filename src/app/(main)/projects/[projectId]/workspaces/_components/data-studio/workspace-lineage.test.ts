import { describe, expect, it } from "vitest";

import type { DatasetVersionItem } from "@/lib/api/services/fetch-datasets";
import type { RunDataset } from "@/lib/api/services/stage-runs";

import { buildLineage, dataStory } from "./workspace-lineage";
import type { WorkspaceSummary } from "./workspace-model";

const read = (version_id: string, kind: string) => ({ version_id, kind, number: 1 }) as RunDataset;
const run = (number: number, datasets: RunDataset[], published: string[] = []) => ({
  number,
  title: `Run ${number}`,
  datasets,
  outputs: { published_datasets: published.map((version_id, i) => ({ version_id, number: number + i, rows: 480 })) },
});

const story = dataStory([
  run(3, [read("p1", "published")]),
  run(1, [read("in", "intake")], ["p1"]),
  run(2, [read("p1", "published")], ["p2"]),
]);

describe("the story of a dataset", () => {
  it("names who made each version and who read it", () => {
    expect(story.readRaw).toEqual(["Run #001"]);
    expect(story.published.map((v) => [v.versionId, v.tag, v.usedBy])).toEqual([
      ["p1", "#001", ["Run #002", "Run #003"]],
      ["p2", "#002", []],
    ]);
  });

  it("shows every published version, and none in progress once the chosen run is over", () => {
    const summary = {
      home: { id: "home" },
      runs: [{ run: { id: "home" }, tag: "#003", title: "Run 3", state: "done", handedOff: false }],
      checked: true,
      versionId: "raw",
      rows: 480,
      story,
    } as unknown as WorkspaceSummary;
    const raw = { id: "raw", version_number: 1, row_count: 484, column_names: [], original_filename: "a.csv" };
    const nodes = buildLineage(summary, [raw as unknown as DatasetVersionItem]);
    expect(nodes.map((n) => n.label)).toEqual(["raw v1", "intake v1", "published v1", "published v2"]);
    expect(nodes.at(-1)?.latest).toBe(true);
    expect(nodes[0].usedBy).toEqual(["Run #001"]);
  });
});
