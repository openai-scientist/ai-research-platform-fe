"use client";

import { useCallback } from "react";

import { useQueries, useQuery } from "@tanstack/react-query";

import { designKeys, workspaceKeys } from "@/lib/api/query-keys";
import { dswAgentChat } from "@/lib/api/services/dsw";
import { fetchDesign } from "@/lib/api/services/fetch-design";
import { fetchWorkspaceSettings } from "@/lib/api/services/fetch-workspace-settings";
import { stageRuns } from "@/lib/api/services/stage-runs";
import { projectRefOf } from "@/lib/projects/project-ref";
import { designUrl, stageRunUrl, stageUrl, withStageQuery } from "@/lib/projects/project-url";
import { workspaceLabel } from "@/lib/projects/stage-name";
import { waitingLabel } from "@/lib/runs/waiting-label";
import { ApiError } from "@/types/api";

import { openRunState } from "../../../_components/execution/execution-model";
import { useOpenExecutions } from "../../../_components/execution/use-open-executions";
import { assignedInboxItem, designInboxItem } from "./design-inbox";
import { handoffLabel, isMyLink, isOpenLink, isOwnOrUnknown } from "./handoff-link";
import { tokenInboxItem } from "./token-inbox";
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
  kind: "decision" | "approval" | "design" | "tokens";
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
  /** Who started the run a decision is about. */
  startedBy?: string | null;
  /** The agent stopped without a question: a person continues the run. */
  stopped?: boolean;
}

function asIsoString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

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

  // The questions a Project Manager gave a member to design.
  const assignments = useQueries({
    queries: designWorkspaces.map((workspaceId) => ({
      queryKey: designKeys.assignments(projectId, workspaceId),
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchDesign.assignments(projectId, workspaceId, signal),
      refetchInterval: 30000,
    })),
  });

  const tokenRequests = useQuery({
    queryKey: workspaceKeys.tokenRequests(projectId),
    queryFn: ({ signal }) => fetchWorkspaceSettings.tokenRequests(projectId, signal),
    enabled: Boolean(projectId),
    refetchInterval: 30000,
  });

  const items: InboxItem[] = (tokenRequests.data ?? []).map((request) => tokenInboxItem(projectId, request, viewer));
  runs.forEach((run, index) => {
    const working = sessions[index]?.data?.filter((session) => session.role !== "tutor" && session.role !== "critic");
    const asks = Boolean(working?.some((session) => session.status === "waiting_approval"));
    const stopped = !asks && Boolean(working?.every((session) => session.status !== "running"));
    if (!asks && !stopped) return;
    const mine = isOwnOrUnknown(run.started_by, viewer);
    const href = stageRunUrl(projectRefOf(projectId), run);
    const runTag = `#${String(run.number).padStart(3, "0")}`;
    const workspaceKind = normalizeWorkspaceKind(run.workspace.kind);
    const workspaceName = workspaceLabel(run.workspace.kind, run.workspace.name);
    items.push({
      id: `decision:${run.id}`,
      kind: "decision",
      workspaceId: run.workspace.id,
      workspaceName,
      workspaceKind,
      runId: run.id,
      runTag,
      title: run.title || "Untitled run",
      detail: stopped ? "The agent stopped. Someone has to continue the run." : "The agent asks a question.",
      statusLabel: waitingLabel(mine),
      updatedAt: run.started_at ?? null,
      href: asks ? withStageQuery(href, { decision: "1" }) : href,
      state: "open",
      mine,
      startedBy: run.started_by,
      stopped,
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
      workspaceName: workspaceLabel("execution", run.workspace.name),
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
      startedBy: run.started_by,
      stopped: true,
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
    const sourceName = workspaceLabel(source.kind, source.workspace_name);
    const targetName = workspaceLabel(link.target?.kind, link.target?.workspace_name);
    const mine = isMyLink(link, viewer);
    const title = {
      submitted: mine ? `Approve the handoff to ${targetName}` : `Handoff to ${targetName} requested`,
      changes_requested: "Changes requested on a handoff",
      approved: mine ? `Accept the handoff to ${targetName}` : "Handoff approved",
      accepted: "Handoff accepted",
      rejected: "Handoff rejected",
      declined: "Handoff declined",
      withdrawn: "Handoff withdrawn",
    }[link.status];

    // what is handed on, by the title of the run that made it
    const made = (history.data?.data ?? []).find((run) => run.id === source.run_id)?.title?.trim();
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
      detail: made || `${sourceName} → ${targetName}`,
      statusLabel: handoffLabel(link.status, link, viewer),
      itemsCount: Array.isArray(link.items) ? link.items.length : null,
      updatedAt: asIsoString(link.decision?.at) ?? asIsoString(link.requested_at),
      href: handoffReviewHref(projectId, sourceKind, source.workspace_id, source.run_id),
      state,
      mine,
    });
  }

  // A finished run nobody has handed off yet: a suggestion for the person who started it.
  for (const run of history.data?.data ?? []) {
    if (linkedRunIds.has(run.id) || run.status !== "completed") continue;
    const workspaceKind = normalizeWorkspaceKind(run.workspace.kind);
    if (workspaceKind !== "data" && workspaceKind !== "question") continue;

    const runTag = `#${String(run.number).padStart(3, "0")}`;
    const workspaceName = workspaceLabel(run.workspace.kind, run.workspace.name);
    const primary = (run.datasets ?? []).find((d) => d.role === "primary") ?? run.datasets?.[0] ?? null;
    const title =
      workspaceKind === "data"
        ? primary?.dataset_name
          ? `${primary.dataset_name}${primary.number != null ? ` v${primary.number}` : ""}`
          : run.title || `Published handoff ${runTag}`
        : run.title || `Design brief ${runTag}`;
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
    for (const given of assignments[index]?.data ?? []) {
      const item = assignedInboxItem(projectId, workspaceId, given, viewer.userId);
      if (item) items.push(item);
    }
    for (const review of reviews[index]?.data ?? []) {
      const item = designInboxItem(projectId, workspaceId, review, viewer.userId, reviews[index]?.data);
      if (item) items.push(item);
    }
  });

  const refetch = useCallback(async () => {
    await Promise.all([
      history.refetch(),
      links.refetch(),
      tokenRequests.refetch(),
      executions.refetch(),
      ...[...sessions, ...reviews, ...assignments].map((q) => q.refetch()),
    ]);
  }, [history, links, tokenRequests, executions, sessions, reviews, assignments]);

  const isError =
    history.isError ||
    links.isError ||
    tokenRequests.isError ||
    [...reviews, ...assignments].some((query) => query.isError);
  const waitingRuns = new Set(items.filter((item) => item.kind === "decision").map((item) => item.runId));
  return {
    items,
    /** What waits on this person; the sidebar counts it. */
    open: items.filter((item) => item.mine && (item.state === "open" || item.state === "pending")),
    /** Open runs whose agent is working. */
    activeRunsCount:
      runs.filter((run) => !waitingRuns.has(run.id)).length +
      executions.runs.filter(({ now }) => now !== null && !openRunState(now).yours).length,
    isPending:
      viewer.isPending ||
      history.isPending ||
      links.isPending ||
      tokenRequests.isPending ||
      executions.isPending ||
      [...sessions, ...reviews, ...assignments].some((query) => query.isPending),
    isFetching: history.isFetching || links.isFetching || [...sessions, ...reviews].some((query) => query.isFetching),
    isError,
    refetch,
  };
}
