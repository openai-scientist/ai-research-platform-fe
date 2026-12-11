import { z } from "zod";

import type { ApiResult } from "@/types/api";

import apiService from "../core";
import { projectPath } from "../request";
import { packageRelationSuggestionSchema } from "./dataset-package-schemas";

const inspectionSchema = z.object({
  resources: z.array(
    z.object({
      name: z.string(),
      path: z.string(),
      format: z.string(),
      row_count: z.number().nullable(),
      column_names: z.array(z.string()).nullable(),
    }),
  ),
  suggestions: packageRelationSuggestionSchema,
});

export type CollectionInspection = z.output<typeof inspectionSchema>;

export function collectionReviewSummary(inspection: CollectionInspection) {
  const tables = inspection.resources.filter((resource) => resource.row_count !== null);
  const names = new Set(tables.map((resource) => resource.name));
  const links = inspection.suggestions.resources.filter(
    (resource) =>
      resource.key &&
      resource.via &&
      names.has(resource.name) &&
      names.has(resource.via) &&
      (resource.confidence === "high" || resource.confidence === "check"),
  );
  const linked = new Set(links.flatMap((link) => [link.name, link.via as string]));
  const stackLinks: { head: string; member: string }[] = [];
  for (const group of inspection.suggestions.stacks) {
    const members = group.resources.filter((name) => names.has(name));
    if (names.has(group.head) && members.some((name) => name !== group.head)) {
      linked.add(group.head);
      for (const name of members) {
        linked.add(name);
        if (name !== group.head) stackLinks.push({ head: group.head, member: name });
      }
    }
  }
  return { tables, links, stackLinks, unlinkedCount: tables.filter((table) => !linked.has(table.name)).length };
}

export async function inspectDatasetCollection(
  projectId: string,
  files: readonly File[],
  onProgress: (value: number) => void,
  signal: AbortSignal,
): Promise<CollectionInspection> {
  const form = new FormData();
  for (const file of files) form.append("files", file);
  const response = await apiService.upload<ApiResult<unknown>>(
    `${projectPath(projectId)}/datasets/package/inspect`,
    form,
    onProgress,
    { signal, timeout: 240_000 },
  );
  return inspectionSchema.parse(response.data.data);
}
