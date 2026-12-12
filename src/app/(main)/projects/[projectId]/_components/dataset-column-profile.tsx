"use client";

import { cn } from "cn";
import { z } from "zod";

import { Skeleton } from "@/components/ui/skeleton";
import { useApiQuery } from "@/hooks/use-api";
import { useDatasetAccessRefresh, useProjectAccess } from "@/hooks/use-project-access";
import apiService from "@/lib/api/core";
import { projectPath } from "@/lib/api/request";
import type { ApiResult } from "@/types/api";

export const profileSchema = z.object({
  masking_applied: z.boolean().optional().default(false),
  classification_stored: z.boolean().optional().default(false),
  sample_rows: z.number(),
  total_rows: z.number(),
  sampled: z.boolean(),
  method: z.literal("prefix"),
  columns: z.array(
    z.object({
      name: z.string(),
      availability: z.enum(["available", "masked"]).optional().default("available"),
      reason: z.string().nullable().optional(),
      null_count: z.number().nullable(),
      valid_count: z.number().nullable(),
      distinct_count: z.number().nullable(),
      kind: z.enum(["numeric", "categorical", "unknown"]),
      numeric: z
        .object({
          min: z.number(),
          max: z.number(),
          mean: z.number(),
          histogram: z.array(z.object({ lower: z.number(), upper: z.number(), count: z.number() })),
        })
        .nullable(),
      categories: z.array(z.object({ value: z.string(), count: z.number() })),
    }),
  ),
});

export function DatasetColumnProfile({
  projectId,
  datasetId,
  versionId,
  resourceName,
  compact = false,
}: {
  projectId: string;
  datasetId: string;
  versionId: string;
  resourceName?: string;
  compact?: boolean;
}) {
  const access = useProjectAccess(projectId);
  const base = `${projectPath(projectId)}/datasets/${encodeURIComponent(datasetId)}/versions/${encodeURIComponent(versionId)}`;
  const path = resourceName ? `${base}/resources/${encodeURIComponent(resourceName)}/profile` : `${base}/profile`;
  const query = useApiQuery(
    [
      "dataset-column-profile",
      projectId,
      datasetId,
      versionId,
      resourceName,
      access.userId,
      access.context?.settings_version,
    ],
    async (signal) => {
      const result = await apiService.get<ApiResult<unknown>>(path, undefined, { signal });
      return profileSchema.parse(result.data.data);
    },
    {
      enabled: Boolean(access.context?.permissions.can_read_raw_datasets),
      retry: false,
      gcTime: 0,
    },
  );
  useDatasetAccessRefresh(projectId, query.error);
  if (!access.context?.permissions.can_read_raw_datasets) return null;
  if (query.isPending)
    return (
      <div role="status" className="flex flex-col gap-2">
        <span className="text-muted-foreground text-xs">Loading column profile…</span>
        <Skeleton className="h-32 w-full" />
      </div>
    );
  if (!query.data)
    return (
      <p className="text-muted-foreground text-sm">
        Column profiles are unavailable for this file under the current server and access settings.
      </p>
    );
  return (
    <section aria-label="Column profiles" className="flex flex-col gap-3">
      <p className="text-muted-foreground text-xs">
        {query.data.sampled
          ? `Prefix sample: ${query.data.sample_rows.toLocaleString()} of ${query.data.total_rows.toLocaleString()} rows`
          : `All ${query.data.sample_rows.toLocaleString()} rows`}{" "}
        · empty or whitespace values count as missing
        {query.data.masking_applied && " · protected columns are unavailable"}
      </p>
      <ul className={cn("rounded-lg border", compact ? "flex overflow-x-auto" : "divide-y")}>
        {query.data.columns.map((column, index) => (
          <li
            key={`${index}:${column.name}`}
            className={cn("flex flex-col gap-1 p-3 text-sm", compact && "w-48 shrink-0 border-r")}
          >
            <span className="break-all font-medium">{column.name || `Column ${index + 1}`}</span>
            {column.availability === "masked" ? (
              <span className="text-muted-foreground text-xs">Statistics unavailable for this protected column.</span>
            ) : (
              <span className="text-muted-foreground text-xs">
                {column.kind} · {column.valid_count?.toLocaleString() ?? "Unavailable"} valid ·{" "}
                {column.null_count?.toLocaleString() ?? "Unavailable"} missing ·{" "}
                {column.distinct_count?.toLocaleString() ?? "Unavailable"} distinct
              </span>
            )}
            {column.numeric && (
              <>
                <div
                  className={cn("flex items-end gap-px", compact ? "h-12" : "h-20")}
                  role="img"
                  aria-label={`Distribution of ${column.name} across profiled rows`}
                >
                  {column.numeric.histogram.map((bin, binIndex) => (
                    <span
                      key={`${binIndex}:${bin.lower}`}
                      className="min-w-1 flex-1 bg-primary/70"
                      style={{
                        height: `${(bin.count / Math.max(1, ...column.numeric!.histogram.map((item) => item.count))) * 100}%`,
                      }}
                      title={`${bin.lower}–${bin.upper}: ${bin.count} rows`}
                    />
                  ))}
                </div>
                <span className="text-muted-foreground text-xs">
                  Min {column.numeric.min} · Max {column.numeric.max} · Mean{" "}
                  {Number(column.numeric.mean.toPrecision(5))}
                </span>
              </>
            )}
            {column.categories.length > 0 && (
              <span className="break-words text-muted-foreground text-xs">
                {column.categories
                  .slice(0, 3)
                  .map((item) => `${item.value}: ${item.count}`)
                  .join(" · ")}
              </span>
            )}
            {column.kind === "unknown" && (
              <span className="text-muted-foreground text-xs">
                Distribution statistics are unavailable for this column.
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
