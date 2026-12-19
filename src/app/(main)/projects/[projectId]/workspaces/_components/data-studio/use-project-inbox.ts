"use client";

import { useQueries, useQuery } from "@tanstack/react-query";

import { dswAgentChat } from "@/lib/api/services/dsw";
import { workspaceLinksApi } from "@/lib/api/services/hsw";
import { stageRuns } from "@/lib/api/services/stage-runs";

import { workspaceUrl } from "../workspace-links";

export interface InboxItem {
  id: string;
  kind: "decision" | "approval";
  workspaceId: string;
  workspaceName: string;
  runId: string;
  runTag: string;
  title: string;
  detail: string;
  href: string;
  state: "open" | "pending" | "approved" | "rejected";
}

/** Project-wide work is based on persisted sessions and handoff links. */
export function useProjectInbox(projectId: string) {
  const history = useQuery({
    queryKey: ["stage-history", projectId],
    queryFn: ({ signal }) => stageRuns.history(projectId, signal),
    enabled: Boolean(projectId),
    refetchInterval: 30000,
  });
  const links = useQuery({
    queryKey: ["project-links", projectId],
    queryFn: ({ signal }) => workspaceLinksApi.listLinks(projectId, signal),
    enabled: Boolean(projectId),
    refetchInterval: 30000,
  });
  const runs = (history.data?.data ?? []).filter(
    (run) => run.status === "running" && (run.workspace.kind === "data" || run.workspace.kind === "question"),
  );
  const sessions = useQueries({
    queries: runs.map((run) => ({
      queryKey: ["project-inbox-sessions", projectId, run.workspace.id, run.id],
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const result = await dswAgentChat.listSessions(projectId, run.workspace.id, signal, run.id);
        if (result === null) throw new Error("Session information is unavailable.");
        return result;
      },
      refetchInterval: 30000,
      retry: false,
    })),
  });

  const items: InboxItem[] = [];
  runs.forEach((run, index) => {
    const waiting = sessions[index]?.data?.some(
      (session) => session.role !== "tutor" && session.role !== "critic" && session.status === "waiting_approval",
    );
    if (!waiting) return;
    const runTag = `#${String(run.number).padStart(3, "0")}`;
    items.push({
      id: `decision:${run.id}`,
      kind: "decision",
      workspaceId: run.workspace.id,
      workspaceName: run.workspace.name ?? (run.workspace.kind === "question" ? "Hypothesis" : "Data"),
      runId: run.id,
      runTag,
      title: run.title || "Run needs your decision",
      detail: `Run ${runTag} · Agent is waiting for your review`,
      href: `${workspaceUrl(projectId, run.workspace.id)}?runId=${encodeURIComponent(run.id)}&decision=1`,
      state: "open",
    });
  });

  for (const link of links.data?.data ?? []) {
    const source = link.source;
    if (
      !source?.workspace_id ||
      !source.run_id ||
      !["submitted", "approved", "accepted", "rejected", "declined"].includes(link.status)
    )
      continue;
    const runTag = source.run_number != null ? `#${String(source.run_number).padStart(3, "0")}` : "";
    const state =
      link.status === "accepted" ? "approved" : ["rejected", "declined"].includes(link.status) ? "rejected" : "pending";
    items.push({
      id: `approval:${link.id}`,
      kind: "approval",
      workspaceId: source.workspace_id,
      workspaceName: source.workspace_name ?? "Workspace",
      runId: source.run_id,
      runTag,
      title: link.status === "approved" ? "Accept the approved handoff" : "Review workspace handoff",
      detail: `Run ${runTag} · ${source.workspace_name ?? "Workspace"} → ${link.target?.workspace_name ?? "destination"}`,
      href: `${workspaceUrl(projectId, source.workspace_id)}?view=handoffs&approve=${encodeURIComponent(source.run_id)}`,
      state,
    });
  }

  const isError = history.isError || links.isError || sessions.some((query) => query.isError);
  return {
    items,
    open: items.filter((item) => item.state === "open" || item.state === "pending"),
    isPending: history.isPending || links.isPending || sessions.some((query) => query.isPending),
    isError,
  };
}
