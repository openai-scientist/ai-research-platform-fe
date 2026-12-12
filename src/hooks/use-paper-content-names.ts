"use client";

import { useEffect, useRef } from "react";

import { useQueryClient } from "@tanstack/react-query";

import { requestContentName } from "@/lib/api/services/content-name-suggestion";
import type { PaperIndexItem } from "@/lib/api/services/fetch-papers";

import { paperKeys } from "./use-papers";

export function usePaperContentNames(projectId: string, papers: readonly PaperIndexItem[], enabled: boolean) {
  const queryClient = useQueryClient();
  const seenProject = useRef(projectId);
  const seen = useRef<Set<string> | null>(null);
  const pending = useRef(new Set<string>());
  useEffect(() => {
    if (seenProject.current !== projectId) {
      seenProject.current = projectId;
      seen.current = null;
      pending.current.clear();
    }
    if (!enabled) return;
    if (!seen.current) {
      seen.current = new Set(papers.map((paper) => paper.project_file_id));
      for (const paper of papers) {
        if (["queued", "parsing", "embedding"].includes(paper.status)) pending.current.add(paper.project_file_id);
      }
    }
    for (const paper of papers) {
      if (!seen.current.has(paper.project_file_id)) {
        seen.current.add(paper.project_file_id);
        pending.current.add(paper.project_file_id);
      }
      if (!pending.current.has(paper.project_file_id)) continue;
      if (paper.document_type === "document" || paper.name_suggestion) {
        pending.current.delete(paper.project_file_id);
        continue;
      }
      if (!["searchable", "profiling", "ready"].includes(paper.status)) continue;
      pending.current.delete(paper.project_file_id);
      void requestContentName(projectId, "paper", paper.project_file_id).then((ok) => {
        if (ok) void queryClient.invalidateQueries({ queryKey: paperKeys.all(projectId) });
      });
    }
  }, [enabled, papers, projectId, queryClient]);
}
