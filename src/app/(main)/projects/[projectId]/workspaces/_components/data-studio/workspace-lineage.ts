import type { DatasetVersionItem } from "@/lib/api/services/fetch-datasets";
import type { StageRun } from "@/lib/api/services/stage-runs";

import type { DataStory, WorkspaceSummary } from "./workspace-model";

export type LineageKind = "raw" | "intake" | "published" | "pending";

export interface LineageNode {
  id: string;
  kind: LineageKind;
  /** "raw v1", "intake v1", "published v2". */
  label: string;
  detail: string;
  madeBy: string;
  latest: boolean;
  sha: string | null;
  sizeBytes: number | null;
  rows: number | null;
  columns: readonly string[];
  /** How the version differs from its parent. */
  change: string;
  usedBy: readonly string[];
}

const count = new Intl.NumberFormat("en-US");

type ReadingRun = Pick<StageRun, "number" | "title" | "datasets" | "outputs">;

/** What the runs of a data stage read and published, from their own records. */
export function dataStory(runs: readonly ReadingRun[]): DataStory {
  const tag = (run: ReadingRun) => `#${String(run.number).padStart(3, "0")}`;
  const oldestFirst = [...runs].sort((a, b) => a.number - b.number);
  const readers = (test: (read: { version_id: string; kind: string }) => boolean) =>
    oldestFirst.filter((run) => run.datasets?.some(test)).map((run) => `Run ${tag(run)}`);
  return {
    published: oldestFirst.flatMap((run) => {
      const made = run.outputs?.published_datasets as
        | { version_id: string; number: number; rows?: number | null }[]
        | undefined;
      return (made ?? []).map((version) => ({
        versionId: version.version_id,
        number: version.number,
        rows: version.rows ?? null,
        tag: tag(run),
        title: run.title,
        usedBy: readers((read) => read.version_id === version.version_id),
      }));
    }),
    readRaw: readers((read) => read.kind !== "published"),
  };
}

/**
 * The dataset lineage of a workspace: raw → intake → published versions.
 *
 * Backend gap: there is no lineage endpoint. Raw versions are real dataset versions (sha256, size); the intake
 * node is the workspace's own setup; each published node is a run that reached Handoff, and the pending node is the
 * run still working. Numbers follow that order, not a backend version number.
 */
export function buildLineage(summary: WorkspaceSummary, versions: readonly DatasetVersionItem[]): LineageNode[] {
  const nodes: LineageNode[] = [];
  const rawReaders = summary.story?.readRaw ?? summary.runs.map((run) => `Run ${run.tag}`);
  const oldestFirst = [...versions].sort((a, b) => a.version_number - b.version_number);
  const usedIn = summary.versionId ? oldestFirst.filter((v) => v.id === summary.versionId) : [];
  const raws = usedIn.length ? usedIn : oldestFirst.slice(-1);
  raws.forEach((version, index) => {
    const previous = oldestFirst[oldestFirst.findIndex((v) => v.id === version.id) - 1];
    nodes.push({
      id: version.id,
      kind: "raw",
      label: `raw v${version.version_number}`,
      detail: `${version.original_filename} · ${count.format(version.row_count)} rows · uploaded`,
      madeBy: version.source_type === "upload" ? "Upload" : "Import",
      latest: false,
      sha: version.sha256,
      sizeBytes: version.size_bytes,
      rows: version.row_count,
      columns: version.column_names,
      change: previous
        ? `${count.format(version.row_count - previous.row_count)} rows vs v${previous.version_number}`
        : "First version",
      usedBy: version.id === summary.versionId ? rawReaders : [],
    });
    void index;
  });
  const base = nodes[0];
  if (summary.checked) {
    nodes.push({
      id: `${summary.home.id}:intake`,
      kind: "intake",
      label: "intake v1",
      detail: "Types read · workspace setup",
      madeBy: "Workspace setup",
      latest: false,
      sha: null,
      sizeBytes: null,
      rows: summary.rows ?? base?.rows ?? null,
      columns: base?.columns ?? [],
      change: "Same rows as the raw version; types read",
      usedBy: rawReaders,
    });
  }
  for (const [index, version] of (summary.story?.published ?? []).entries()) {
    nodes.push({
      id: version.versionId,
      kind: "published",
      label: `published v${version.number}`,
      detail: `${version.title} · Run ${version.tag}`,
      madeBy: `Run ${version.tag}`,
      latest: false,
      sha: null,
      sizeBytes: null,
      rows: version.rows,
      columns: base?.columns ?? [],
      change: index === 0 ? "Cleaned from intake v1" : `Published after v${version.number - 1}`,
      usedBy: version.usedBy,
    });
  }
  const finished = summary.story ? [] : summary.runs.filter((run) => run.handedOff).reverse();
  finished.forEach((run, index) => {
    nodes.push({
      id: run.run.id,
      kind: "published",
      label: `published v${index + 1}`,
      detail: `${run.title} · Run ${run.tag}`,
      madeBy: `Run ${run.tag}`,
      latest: false,
      sha: run.progress?.clean_version ?? null,
      sizeBytes: null,
      rows: summary.rows,
      columns: base?.columns ?? [],
      change: index === 0 ? "Cleaned from intake v1" : `Cleaned from published v${index}`,
      usedBy: [`Run ${run.tag}`],
    });
  });
  const published = nodes.filter((node) => node.kind === "published");
  const last = published.at(-1);
  if (last) last.latest = true;
  const active = summary.runs.find((run) => run.state === "active" || run.state === "waiting");
  if (active) {
    nodes.push({
      id: `${active.run.id}:pending`,
      kind: "pending",
      label: `Run ${active.tag} in progress`,
      detail: "Will publish the next version if it finishes",
      madeBy: `Run ${active.tag}`,
      latest: false,
      sha: null,
      sizeBytes: null,
      rows: null,
      columns: [],
      change: "Not published yet",
      usedBy: [],
    });
  }
  return nodes;
}
