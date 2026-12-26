import type { StepItem, VersionSchema } from "@/lib/api/services/dsw";

/** The split of a published version with the share it leaves open, or null when none is kept aside. */
export function publishedSplitOf(schema: { split?: VersionSchema["split"] } | null | undefined) {
  const split = schema?.split;
  if (!split) return null;
  const { exploration, confirmation, opened = false } = split;
  return {
    exploration,
    confirmation,
    opened,
    explorePct: Math.round((exploration / (exploration + confirmation)) * 100),
  };
}

import type { StageRun } from "@/lib/api/services/stage-runs";

/** The dataset version a run published last, or null while it has published none. */
export function publishedVersionOf(run: Pick<StageRun, "outputs"> | null | undefined): string | null {
  return publishedDatasetOf(run)?.version_id ?? null;
}

interface PublishedDataset {
  version_id?: string;
  number?: number;
  rows?: number | null;
}

/** The dataset version a run published last, with its number and its rows. */
export function publishedDatasetOf(run: Pick<StageRun, "outputs"> | null | undefined): PublishedDataset | null {
  const published = (run?.outputs as { published_datasets?: PublishedDataset[] } | null | undefined)
    ?.published_datasets;
  return published?.findLast((item) => item.version_id) ?? null;
}

/** The columns approved cleaning steps add to the table the run opened. */
export function addedColumns(
  opened: VersionSchema | undefined,
  steps: readonly Pick<StepItem, "state" | "columns">[],
): string[] {
  if (!opened) return [];
  const known = new Set(opened.columns.map((column) => column.name));
  const added = steps.filter((step) => step.state === "approved").flatMap((step) => step.columns);
  return [...new Set(added)].filter((name) => !known.has(name));
}

/**
 * The table a Data Card describes: the version the run published. Before that, the table it opened with the
 * columns its approved steps add, so a flag the researcher just approved is on the card.
 */
export function cardSchema(
  opened: VersionSchema | undefined,
  published: VersionSchema | undefined,
  steps: readonly Pick<StepItem, "state" | "columns">[],
): VersionSchema | undefined {
  if (published?.columns.length) return published;
  const added = addedColumns(opened, steps);
  if (!opened || added.length === 0) return opened;
  return {
    ...opened,
    columns: [...opened.columns, ...added.map((name) => ({ name, type: "added" }))],
    column_count: opened.column_count + added.length,
  };
}
