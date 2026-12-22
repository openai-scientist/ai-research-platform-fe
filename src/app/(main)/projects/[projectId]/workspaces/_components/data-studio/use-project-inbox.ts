"use client";

import { useCallback } from "react";

import { useQueries, useQuery } from "@tanstack/react-query";

import { dswAgentChat } from "@/lib/api/services/dsw";
import { workspaceLinksApi } from "@/lib/api/services/hsw";
import { type StageRun, stageRuns } from "@/lib/api/services/stage-runs";
import { ApiError } from "@/types/api";

import { stageUrl, withStageQuery, workspaceUrl } from "../workspace-links";
import { useHandoffApprovals } from "./workspace-adapter";

const SILENT_INBOX_CODES = [
  "NO_PHASES",
  "WORKSPACE_NOT_OPENED",
  "NOT_FOUND",
  "FORBIDDEN",
  "DATA_REFUSED",
  "RUN_MISMATCH",
  "RUN_ID_REQUIRED",
] as const;

export interface InboxItem {
  id: string;
  kind: "decision" | "approval";
  workspaceId: string;
  workspaceName: string;
  workspaceKind?: "data" | "question" | "other";
  targetWorkspaceName?: string | null;
  runId: string;
  runTag: string;
  title: string;
  detail: string;
  statusLabel?: string;
  version?: number | null;
  itemsCount?: number | null;
  updatedAt?: string | null;
  href: string;
  state: "open" | "pending" | "approved" | "rejected";
}

/** A run that is still open while its agent neither works nor waits for an answer: a person continues it. */
export interface PausedRun {
  id: string;
  tag: string;
  stage: string;
  title: string;
  startedAt: string | null;
  href: string;
}

function asIsoString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function normalizeWorkspaceKind(kind: string | null | undefined): "data" | "question" | "other" {
  if (kind === "data" || kind === "question") return kind;
  return "other";
}

function hasDataHandoffProduct(run: StageRun): boolean {
  const products = (run.outputs as { products?: unknown } | null | undefined)?.products;
  if (!Array.isArray(products)) return false;
  return products.some((item) => {
    if (!item || typeof item !== "object") return false;
    const kind = String((item as Record<string, unknown>).kind ?? "").toLowerCase();
    return kind.includes("handoff") || kind.includes("dataset");
  });
}

function handoffReviewHref(projectId: string, kind: "data" | "question" | "other", workspaceId: string, runId: string) {
  const stage = kind === "question" ? "question" : "data";
  return withStageQuery(stageUrl(projectId, stage), {
    tab: "handoffs",
    owner: workspaceId,
    approve: runId,
  });
}

/** Project-wide work is based on persisted sessions, published runs awaiting handoff review, and handoff links. */
export function useProjectInbox(projectId: string) {
  const approvals = useHandoffApprovals(projectId);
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
        try {
          const result = await dswAgentChat.listSessions(projectId, run.workspace.id, signal, run.id);
          return result ?? [];
        } catch (error) {
          if (error instanceof ApiError && (error.status === 404 || error.status === 405 || error.status === 409)) {
            return [];
          }
          throw error;
        }
      },
      refetchInterval: 30000,
      retry: false,
      meta: { silentErrorCodes: SILENT_INBOX_CODES },
    })),
  });

  const items: InboxItem[] = [];
  const pausedRuns: PausedRun[] = [];
  runs.forEach((run, index) => {
    const working = sessions[index]?.data?.filter((session) => session.role !== "tutor" && session.role !== "critic");
    if (working?.every((session) => session.status !== "running" && session.status !== "waiting_approval")) {
      pausedRuns.push({
        id: run.id,
        tag: `#${String(run.number).padStart(3, "0")}`,
        stage: run.workspace.kind === "question" ? "Hypothesis" : "Data",
        title: run.title || "Untitled run",
        startedAt: run.started_at ?? null,
        href: `${workspaceUrl(projectId, run.workspace.id)}?runId=${encodeURIComponent(run.id)}`,
      });
    }
    const waiting = sessions[index]?.data?.some(
      (session) => session.role !== "tutor" && session.role !== "critic" && session.status === "waiting_approval",
    );
    if (!waiting) return;
    const runTag = `#${String(run.number).padStart(3, "0")}`;
    const workspaceKind = normalizeWorkspaceKind(run.workspace.kind);
    const workspaceName = run.workspace.name ?? (workspaceKind === "question" ? "Hypothesis" : "Data");
    items.push({
      id: `decision:${run.id}`,
      kind: "decision",
      workspaceId: run.workspace.id,
      workspaceName,
      workspaceKind,
      runId: run.id,
      runTag,
      title: run.title || "Run needs your decision",
      detail: `Agent is waiting for your input on ${runTag}`,
      statusLabel: "Needs decision",
      updatedAt: run.started_at ?? null,
      href: `${workspaceUrl(projectId, run.workspace.id)}?runId=${encodeURIComponent(run.id)}&decision=1`,
      state: "open",
    });
  });

  const linkedRunIds = new Set<string>();
  for (const link of links.data?.data ?? []) {
    const source = link.source;
    if (
      !source?.workspace_id ||
      !source.run_id ||
      !["submitted", "approved", "accepted", "rejected", "declined"].includes(link.status)
    )
      continue;
    linkedRunIds.add(source.run_id);
    const runTag = source.run_number != null ? `#${String(source.run_number).padStart(3, "0")}` : "";
    const state =
      link.status === "accepted" ? "approved" : ["rejected", "declined"].includes(link.status) ? "rejected" : "pending";
    const sourceKind = normalizeWorkspaceKind(source.kind);
    const sourceName = source.workspace_name ?? (sourceKind === "question" ? "Hypothesis" : "Data");
    const targetName = link.target?.workspace_name ?? (link.target?.kind === "question" ? "Hypothesis" : "destination");
    const statusLabel =
      link.status === "accepted"
        ? "Accepted"
        : ["rejected", "declined"].includes(link.status)
          ? "Rejected"
          : link.status === "approved"
            ? "Ready to accept"
            : "Pending review";
    const title =
      link.status === "approved"
        ? "Accept approved handoff"
        : state === "approved"
          ? "Handoff accepted"
          : state === "rejected"
            ? "Handoff rejected"
            : "Review workspace handoff";

    items.push({
      id: `approval:${link.id}`,
      kind: "approval",
      workspaceId: source.workspace_id,
      workspaceName: sourceName,
      workspaceKind: sourceKind,
      targetWorkspaceName: targetName,
      runId: source.run_id,
      runTag,
      title,
      detail: `${sourceName} → ${targetName}`,
      statusLabel,
      version: typeof link.version === "number" ? link.version : null,
      itemsCount: Array.isArray(link.items) ? link.items.length : null,
      updatedAt: asIsoString(link.updated_at) ?? asIsoString(link.decided_at) ?? asIsoString(link.created_at),
      href: handoffReviewHref(projectId, sourceKind, source.workspace_id, source.run_id),
      state,
    });
  }

  // Include published Data and Hypothesis runs waiting for initial handoff review before a workspace link is created.
  for (const run of history.data?.data ?? []) {
    if (linkedRunIds.has(run.id)) continue;
    const workspaceKind = normalizeWorkspaceKind(run.workspace.kind);
    if (workspaceKind === "other") continue;

    const isDataPublished = workspaceKind === "data" && (run.status === "completed" || hasDataHandoffProduct(run));
    const isQuestionPublished = workspaceKind === "question" && run.status === "completed";
    if (!isDataPublished && !isQuestionPublished) continue;

    const localDecision = approvals[run.id]?.state;
    const state: InboxItem["state"] =
      workspaceKind === "data"
        ? localDecision === "rejected"
          ? "rejected"
          : "pending"
        : localDecision === "approved"
          ? "approved"
          : localDecision === "rejected"
            ? "rejected"
            : "pending";
    const runTag = `#${String(run.number).padStart(3, "0")}`;
    const workspaceName = run.workspace.name ?? (workspaceKind === "question" ? "Hypothesis" : "Data");
    const primary = (run.datasets ?? []).find((d) => d.role === "primary") ?? run.datasets?.[0] ?? null;
    const title =
      workspaceKind === "data"
        ? primary?.dataset_name
          ? `${primary.dataset_name}${primary.number != null ? ` v${primary.number}` : ""}`
          : run.title || `Published handoff ${runTag}`
        : run.title || `Experiment Design brief ${runTag}`;
    const targetWorkspaceName = workspaceKind === "data" ? "Hypothesis & Design" : "Experiment Design";
    const statusLabel = state === "approved" ? "Approved" : state === "rejected" ? "Rejected" : "Waiting for approval";

    items.push({
      id: `handoff-run:${run.id}`,
      kind: "approval",
      workspaceId: run.workspace.id,
      workspaceName,
      workspaceKind,
      targetWorkspaceName,
      runId: run.id,
      runTag,
      title,
      detail: `${workspaceName} → ${targetWorkspaceName}`,
      statusLabel,
      version: primary?.number ?? null,
      itemsCount: null,
      updatedAt: run.finished_at ?? run.started_at ?? null,
      href: handoffReviewHref(projectId, workspaceKind, run.workspace.id, run.id),
      state,
    });
  }

  const refetch = useCallback(async () => {
    await Promise.all([history.refetch(), links.refetch(), ...sessions.map((q) => q.refetch())]);
  }, [history, links, sessions]);

  const isError = history.isError || links.isError;
  return {
    items,
    open: items.filter((item) => item.state === "open" || item.state === "pending"),
    pausedRuns,
    /** Open runs whose agent is working or waits for an answer. */
    activeRunsCount: runs.length - pausedRuns.length,
    isPending: history.isPending || links.isPending || sessions.some((query) => query.isPending),
    isFetching: history.isFetching || links.isFetching || sessions.some((query) => query.isFetching),
    isError,
    refetch,
  };
}
