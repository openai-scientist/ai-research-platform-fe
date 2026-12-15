"use client";

import { useEffect, useRef } from "react";

import { useQueryClient } from "@tanstack/react-query";

export function isNamePending(suggestion?: { status: string } | null) {
  return suggestion?.status === "pending" || suggestion?.status === "running";
}

/** Refresh pending server-owned suggestions at most 12 times per source while mounted. */
export function usePendingNameRefresh(projectId: string, sourceIds: readonly string[], queryKey: readonly unknown[]) {
  const queryClient = useQueryClient();
  const attempts = useRef(new Map<string, number>());
  const project = useRef(projectId);
  const signature = JSON.stringify([...sourceIds].sort());
  const key = JSON.stringify(queryKey);
  useEffect(() => {
    if (project.current !== projectId) {
      project.current = projectId;
      attempts.current.clear();
    }
    const ids: string[] = JSON.parse(signature);
    if (!projectId || ids.length === 0) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (cancelled) return;
      if (document.visibilityState !== "hidden") {
        const eligible = ids.filter((id) => (attempts.current.get(id) ?? 0) < 12);
        if (!eligible.length) return;
        for (const id of eligible) attempts.current.set(id, (attempts.current.get(id) ?? 0) + 1);
        await queryClient.invalidateQueries({ queryKey: JSON.parse(key) });
      }
      if (!cancelled) timer = setTimeout(tick, 5000);
    };
    timer = setTimeout(tick, 5000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [projectId, signature, key, queryClient]);
}
