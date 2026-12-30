"use client";

import { useQueries } from "@tanstack/react-query";

import { designKeys } from "@/lib/api/query-keys";
import { fetchDesign } from "@/lib/api/services/fetch-design";
import type { WorkspaceLinkRecord } from "@/lib/api/services/hsw";

import { handedMembers, wholeTitle } from "./execution-model";

export interface HandedDesign {
  designRun: number | null;
  designs: { id: string; version: number; title: string; lockHash: string | null }[];
  /** Every row of the data the plan was locked on. */
  rows: number | null;
}

/**
 * The designs each link handed on, read from the design run that made them: the link names them by
 * their lock hash only. In the order of the links.
 */
export function useHandedDesigns(projectId: string, links: readonly (WorkspaceLinkRecord | undefined)[]) {
  const lists = useQueries({
    queries: links.map((link) => {
      const workspaceId = link?.source?.workspace_id ?? "";
      const runId = link?.source?.run_id ?? "";
      return {
        queryKey: [...designKeys.list(projectId, workspaceId), runId],
        queryFn: ({ signal }: { signal: AbortSignal }) => fetchDesign.list(projectId, workspaceId, runId, signal),
        enabled: Boolean(workspaceId && runId),
      };
    }),
  });
  const matched = links.map((link, i) =>
    handedMembers(link)
      .map((member) => lists[i]?.data?.find((d) => d.locked_hash === member.lock_hash))
      .filter((d) => d !== undefined),
  );
  const details = useQueries({
    queries: links.map((link, i) => {
      const workspaceId = link?.source?.workspace_id ?? "";
      const design = matched[i][0];
      const runId = link?.source?.run_id;
      return {
        queryKey: ["design-hand-on", projectId, workspaceId, design?.id ?? "", design?.version ?? 0],
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          fetchDesign.get(projectId, workspaceId, design?.id ?? "", signal, runId ?? undefined),
        enabled: Boolean(design),
      };
    }),
  });
  return links.map(
    (link, i): HandedDesign => ({
      designRun: link?.source?.run_number ?? null,
      designs: matched[i].map((d) => ({
        id: d.id,
        version: d.version,
        title: wholeTitle(d.title, d.question.text),
        lockHash: d.locked_hash,
      })),
      rows: details[i]?.data?.data.rows ?? null,
    }),
  );
}
