"use client";

import { useCallback } from "react";

import { useQueries, useQuery } from "@tanstack/react-query";

import { designKeys } from "@/lib/api/query-keys";
import { dswAgentChat } from "@/lib/api/services/dsw";
import { fetchDesign } from "@/lib/api/services/fetch-design";
import { type StageRun, stageRuns } from "@/lib/api/services/stage-runs";
import { projectRefOf } from "@/lib/projects/project-ref";
import { stageRunUrl, stageUrl, withStageQuery, workspaceUrl } from "@/lib/projects/project-url";
import { ApiError } from "@/types/api";

import { openRunState } from "../../../_components/execution/execution-model";
import { useOpenExecutions } from "../../../_components/execution/use-open-executions";
import { designInboxItem } from "./design-inbox";
import { HANDOFF_STATE, isMyLink, isOpenLink, isOwnOrUnknown } from "./handoff-link";
import { useHandoffViewer, useProjectLinks } from "./use-handoffs";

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
  kind: "decision" | "approval" | "design";
  workspaceId: string;
  workspaceName: string;
  workspaceKind?: "data" | "question" | "design" | "execution" | "explore" | "other";
  targetWorkspaceName?: string | null;
  runId: string;
  runTag: string;
  /** The handoff request this row is about; a suggestion to hand off has none. */
  linkId?: string;
  title: string;
  detail: string;
  statusLabel?: string;
  version?: number | null;
  itemsCount?: number | null;
  updatedAt?: string | null;
  href: string;
  state: "open" | "pending" | "approved" | "rejected";
  /** Waits on this person (resolved: they took part). The "Mine" view and every counter use it. */
  mine: boolean;
}

/** A run that is still open while its agent neither works nor waits for an answer: a person continues it. */
export interface PausedRun {
  id: string;
  tag: string;
  stage: string;
  title: string;
  startedAt: string | null;
  href: string;
  mine: boolean;
}

function asIsoString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

const STAGE_NAMES = {
  data: "Data",
  question: "Hypothesis",
  design: "Design",
  execution: "Execution",
  explore: "Explore",
  other: "Data",
};

function normalizeWorkspaceKind(kind: string | null | undefined): NonNullable<InboxItem["workspaceKind"]> {
  if (kind === "data" || kind === "question" || kind === "design" || kind === "explore") return kind;
  return "other";
}

/** The stage page whose Handoffs tab shows a request that leaves from `kind`. */
function handoffReviewHref(
  projectId: string,
  kind: NonNullable<InboxItem["workspaceKind"]>,
  workspaceId: string,
  runId: string,
) {
  const stage = kind === "question" || kind === "explore" ? "question" : kind === "design" ? "design" : "data";
  return withStageQuery(stageUrl(projectRefOf(projectId), stage), {
    tab: "handoffs",
    owner: workspaceId,
    approve: runId,
  });
}

/** Project-wide work is based on persisted sessions, published runs awaiting handoff review, and handoff links. */
export function useProjectInbox(projectId: string) {
  const viewer = useHandoffViewer(projectId);
  const history = useQuery({
    queryKey: ["stage-history", projectId],
    queryFn: ({ signal }) => stageRuns.history(projectId, signal),
    enabled: Boolean(projectId),
    refetchInterval: 30000,
  });
  const links = useProjectLinks(projectId);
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

  const executions = useOpenExecutions(projectId, history.data?.data ?? []);

  // Designs are made in runs, so a project without a design run has none to ask about.
  const designWorkspaces = [
    ...new Set(
      (history.data?.data ?? []).filter((run) => run.workspace.kind === "design").map((run) => run.workspace.id),
    ),
  ];
  const reviews = useQueries({
    queries: designWorkspaces.map((workspaceId) => ({
      queryKey: designKeys.reviews(projectId, workspaceId),
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchDesign.reviews(projectId, workspaceId, signal),
      refetchInterval: 30000,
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
        href: stageRunUrl(projectRefOf(projectId), run),
        mine: isOwnOrUnknown(run.started_by, viewer),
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
      href: withStageQuery(stageRunUrl(projectRefOf(projectId), run), { decision: "1" }),
      state: "open",
      mine: isOwnOrUnknown(run.started_by, viewer),
    });
  });

  for (const { run, now } of executions.runs) {
    if (!now) continue;
    const mine = isOwnOrUnknown(run.started_by, viewer);
    const state = openRunState(now, mine);
    if (!state.yours) continue;
    const runTag = `#${String(run.number).padStart(3, "0")}`;
    items.push({
      id: `decision:${run.id}`,
      kind: "decision",
      workspaceId: run.workspace.id,
      workspaceName: run.workspace.name ?? STAGE_NAMES.execution,
      workspaceKind: "execution",
      runId: run.id,
      runTag,
      title: run.title || "Execution run",
      detail: `Execution · ${now.title}`,
      statusLabel: state.label,
      updatedAt: run.started_at ?? null,
      href: stageRunUrl(projectRefOf(projectId), run),
      state: "open",
      mine,
    });
  }

  const linkedRunIds = new Set<string>();
  for (const link of links.data?.data ?? []) {
    const source = link.source;
    if (!source?.workspace_id || !source.run_id) continue;
    linkedRunIds.add(source.run_id);
    const runTag = source.run_number != null ? `#${String(source.run_number).padStart(3, "0")}` : "";
    const state = link.status === "accepted" ? "approved" : isOpenLink(link) ? "pending" : "rejected";
    const sourceKind = normalizeWorkspaceKind(source.kind);
    const sourceName = source.workspace_name ?? STAGE_NAMES[sourceKind];
    const targetName = link.target?.workspace_name ?? "destination";
    const title = {
      submitted: "Review workspace handoff",
      changes_requested: "Changes requested on a handoff",
      approved: "Accept approved handoff",
      accepted: "Handoff accepted",
      rejected: "Handoff rejected",
      declined: "Handoff declined",
      withdrawn: "Handoff withdrawn",
    }[link.status];

    items.push({
      id: `approval:${link.id}`,
      kind: "approval",
      workspaceId: source.workspace_id,
      workspaceName: sourceName,
      workspaceKind: sourceKind,
      targetWorkspaceName: targetName,
      runId: source.run_id,
      linkId: link.id,
      runTag,
      title,
      detail: `${sourceName} → ${targetName}`,
      statusLabel: HANDOFF_STATE[link.status].label,
      itemsCount: Array.isArray(link.items) ? link.items.length : null,
      updatedAt: asIsoString(link.decision?.at) ?? asIsoString(link.requested_at),
      href: handoffReviewHref(projectId, sourceKind, source.workspace_id, source.run_id),
      state,
      mine: isMyLink(link, viewer),
    });
  }

  // A finished run nobody has handed off yet: a suggestion for the person who started it.
  for (const run of history.data?.data ?? []) {
    if (linkedRunIds.has(run.id) || run.status !== "completed") continue;
    const workspaceKind = normalizeWorkspaceKind(run.workspace.kind);
    if (workspaceKind !== "data" && workspaceKind !== "question") continue;

    const runTag = `#${String(run.number).padStart(3, "0")}`;
    const workspaceName = run.workspace.name ?? (workspaceKind === "question" ? "Hypothesis" : "Data");
    const primary = (run.datasets ?? []).find((d) => d.role === "primary") ?? run.datasets?.[0] ?? null;
    const title =
      workspaceKind === "data"
        ? primary?.dataset_name
          ? `${primary.dataset_name}${primary.number != null ? ` v${primary.number}` : ""}`
          : run.title || `Published handoff ${runTag}`
        : run.title || `Experiment Design brief ${runTag}`;
    const targetWorkspaceName = workspaceKind === "data" ? "Hypothesis" : "Design";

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
      statusLabel: "Ready to hand off",
      version: primary?.number ?? null,
      itemsCount: null,
      updatedAt: run.finished_at ?? run.started_at ?? null,
      href: handoffReviewHref(projectId, workspaceKind, run.workspace.id, run.id),
      state: "pending",
      mine: isOwnOrUnknown(run.started_by, viewer),
    });
  }

  designWorkspaces.forEach((workspaceId, index) => {
    for (const review of reviews[index]?.data ?? []) {
      const item = designInboxItem(projectId, workspaceId, review, viewer.userId);
      if (item) items.push(item);
    }
  });

  const refetch = useCallback(async () => {
    await Promise.all([
      history.refetch(),
      links.refetch(),
      executions.refetch(),
      ...[...sessions, ...reviews].map((q) => q.refetch()),
    ]);
  }, [history, links, executions, sessions, reviews]);

  const isError = history.isError || links.isError || reviews.some((query) => query.isError);
  return {
    items,
    /** What waits on this person; the sidebar counts it. */
    open: items.filter((item) => item.mine && (item.state === "open" || item.state === "pending")),
    pausedRuns,
    /** Open runs whose agent is working or waits for an answer. */
    activeRunsCount:
      runs.length -
      pausedRuns.length +
      executions.runs.filter(({ now }) => now !== null && !openRunState(now).yours).length,
    isPending:
      viewer.isPending ||
      history.isPending ||
      links.isPending ||
      executions.isPending ||
      [...sessions, ...reviews].some((query) => query.isPending),
    isFetching: history.isFetching || links.isFetching || [...sessions, ...reviews].some((query) => query.isFetching),
    isError,
    refetch,
  };
}
