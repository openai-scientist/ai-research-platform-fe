"use client";

import { createContext, createElement, type ReactNode, useCallback, useContext, useEffect, useMemo } from "react";

import { usePathname, useSearchParams } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";

import { ApiError } from "@/types/api";

interface WorkspaceRunScopeValue {
  projectId: string;
  workspaceId: string;
  runId: string | null;
}

const WorkspaceRunScopeContext = createContext<WorkspaceRunScopeValue | null>(null);

export function WorkspaceRunScopeProvider({
  projectId,
  workspaceId,
  runId,
  children,
}: WorkspaceRunScopeValue & { children: ReactNode }) {
  const value = useMemo(() => ({ projectId, workspaceId, runId }), [projectId, workspaceId, runId]);
  return createElement(WorkspaceRunScopeContext.Provider, { value }, children);
}

export function isDataRunMismatch(error: unknown): boolean {
  return error instanceof ApiError && (error.code === "RUN_MISMATCH" || error.code === "RUN_ID_REQUIRED");
}

export function isRunScopeError(error: unknown): boolean {
  return error instanceof ApiError && (error.code === "RUN_MISMATCH" || error.code === "RUN_ID_REQUIRED");
}

/** Returns the selected studio `runId` when on the workspace studio URL, or an enclosing `WorkspaceRunScopeProvider`. */
export function useWorkspaceRunId(projectId: string, workspaceId: string): string | null {
  const pathname = usePathname();
  const runId = useSearchParams().get("runId");
  const ctx = useContext(WorkspaceRunScopeContext);
  const studioPath = `/projects/${encodeURIComponent(projectId)}/workspaces/${encodeURIComponent(workspaceId)}`;
  if (pathname === studioPath) return runId;
  if (ctx && ctx.projectId === projectId && ctx.workspaceId === workspaceId) return ctx.runId;
  return null;
}

export function useDataRunScope() {
  const pathname = usePathname();
  const runId = useSearchParams().get("runId");
  const ctx = useContext(WorkspaceRunScopeContext);
  const queryClient = useQueryClient();

  useEffect(() => {
    const refresh = () => void queryClient.invalidateQueries({ queryKey: ["projects"] });
    window.addEventListener("data-run-mismatch", refresh);
    window.addEventListener("workspace-run-required", refresh);
    return () => {
      window.removeEventListener("data-run-mismatch", refresh);
      window.removeEventListener("workspace-run-required", refresh);
    };
  }, [queryClient]);

  return useCallback(
    (projectId: string, workspaceId: string) => {
      const studioPath = `/projects/${encodeURIComponent(projectId)}/workspaces/${encodeURIComponent(workspaceId)}`;
      if (pathname === studioPath) return runId;
      if (ctx && ctx.projectId === projectId && ctx.workspaceId === workspaceId) return ctx.runId;
      return null;
    },
    [ctx, pathname, runId],
  );
}
