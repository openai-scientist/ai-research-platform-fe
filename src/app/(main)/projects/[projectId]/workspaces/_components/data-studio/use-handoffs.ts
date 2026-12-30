"use client";

import { useState } from "react";

import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useCurrentUserQuery } from "@/hooks/use-auth-query";
import { useMembersQuery } from "@/hooks/use-members-query";
import { useProjectDetailQuery } from "@/hooks/use-projects-query";
import { defaultStageWorkspace, fetchWorkspaces, type ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import { type WorkspaceLinkRecord, workspaceLinksApi } from "@/lib/api/services/hsw";
import { stageRuns } from "@/lib/api/services/stage-runs";
import { getProjectAccess } from "@/lib/auth/project-access";
import { ApiError } from "@/types/api";
import { ProjectRole } from "@/types/enums";

import type { HandoffViewer } from "./handoff-link";

/** The stage a handoff leaves from: Data and Explore hand to Hypothesis, Hypothesis to Design, Design to Execution. */
export type HandoffSourceKind = "data" | "question" | "design" | "explore";

export const HANDOFF_TARGETS = {
  data: { kind: "question", name: "Hypothesis" },
  question: { kind: "design", name: "Design" },
  design: { kind: "execution", name: "Execution" },
  explore: { kind: "question", name: "Hypothesis" },
} as const;

export function useHandoffViewer(projectId: string): HandoffViewer & { isPending: boolean } {
  const user = useCurrentUserQuery();
  const project = useProjectDetailQuery(projectId);
  const detail = project.data?.data;
  const access = detail ? getProjectAccess(detail.my_role, detail.status) : null;
  const canManage = access?.canManage ?? false;
  const userId = user.data?.user.id ?? null;
  const managers = useMembersQuery(
    projectId,
    { limit: 100, role: ProjectRole.ProjectManager, status: "active" },
    { enabled: canManage, silentErrorCodes: ["ROLE_REQUIRED"] },
  );
  return {
    userId,
    canManage,
    canWrite: access?.canWrite ?? false,
    // unknown counts as yes: asking for approval always works, approving oneself may be refused
    otherManagers: managers.data?.data.some((member) => member.user_id !== userId) ?? true,
    isPending: user.isPending || project.isPending || (canManage && managers.isPending),
  };
}

export function useProjectLinks(projectId: string) {
  return useQuery({
    queryKey: ["project-links", projectId],
    queryFn: ({ signal }) => workspaceLinksApi.listLinks(projectId, signal),
    enabled: Boolean(projectId),
    refetchInterval: 30000,
    // Someone else may have moved the request on: opening it reads it again.
    refetchOnMount: "always",
  });
}

const FINISH_RUN = ["finish-run"];
const FINISH_RETRIES = 4;
const FINISH_DELAY_MS = 3000;

/** The last turn of a run may still be closing when its decision is taken: the run is then completed a little later. */
export const finishAgain = (error: unknown) =>
  !(error instanceof ApiError) || error.status >= 500 || error.status === 429 || error.code === "RUN_BUSY";

/** True while the page completes this run and hands it on (`useFinishRun`). */
export function useHandingOn(runId: string): boolean {
  return useIsMutating({ mutationKey: FINISH_RUN, predicate: ({ state }) => state.variables === runId }) > 0;
}

/** Completes a run whose last decision was taken and hands it on; it ends once the page's links hold the handoff. */
export function useFinishRun(projectId: string, workspaceId: string, handoff?: boolean) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: FINISH_RUN,
    retry: (failures, error) => failures < FINISH_RETRIES && finishAgain(error),
    retryDelay: (failures) => FINISH_DELAY_MS * (failures + 1),
    mutationFn: async (runId: string) => {
      const done = await stageRuns.finish(projectId, workspaceId, runId, "completed", undefined, {
        handoff,
        handOn: true,
      });
      await client.invalidateQueries({ queryKey: ["project-links", projectId] });
      return done;
    },
  });
}

/** The workspaces a handoff may go to, the stage's default one first. */
export function useHandoffTargets(projectId: string, sourceKind: HandoffSourceKind) {
  const workspaces = useQuery({
    queryKey: ["handoff-target-workspaces", projectId],
    queryFn: ({ signal }) => fetchWorkspaces.getList(projectId, signal),
  });
  const items = workspaces.data?.data ?? [];
  const { kind } = HANDOFF_TARGETS[sourceKind];
  const first = defaultStageWorkspace(items, kind);
  const targets: ProjectWorkspace[] = first
    ? [
        first,
        ...items.filter(
          (item) => item.kind === kind && item.id !== first.id && !item.archived_at && !item.stage_workspace_id,
        ),
      ]
    : [];
  return { targets, isSuccess: workspaces.isSuccess };
}

/** Every step of a handoff. Each toasts its own result and reads the links again, also when it fails. */
export function useHandoffActions({
  projectId,
  sourceWorkspaceId,
  sourceKind,
  runId,
  label,
  viewer,
  items = [],
}: {
  projectId: string;
  sourceWorkspaceId: string;
  sourceKind: HandoffSourceKind;
  runId: string;
  /** What the toasts call the thing handed off. */
  label: string;
  viewer: HandoffViewer;
  /** What a new request names; empty: what the run handed on last. */
  items?: Array<{ object_id: string; version: number }>;
}) {
  const client = useQueryClient();
  const [saving, setSaving] = useState(false);

  const perform = async <T>(success: string | ((result: T) => string), work: () => Promise<T>) => {
    if (saving) return false;
    setSaving(true);
    try {
      const result = await work();
      toast.success(typeof success === "string" ? success : success(result), { description: label });
      return true;
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : "Could not update the handoff.");
      return false;
    } finally {
      await Promise.all(
        ["project-links", "project-link", "handoff-target-workspaces"].map((key) =>
          client.invalidateQueries({ queryKey: [key, projectId] }),
        ),
      );
      setSaving(false);
    }
  };

  const send = async (targetId: string, message: string) => {
    const target = HANDOFF_TARGETS[sourceKind];
    const targetWorkspaceId = targetId || (await fetchWorkspaces.create(projectId, target.kind, target.name)).data.id;
    return (
      await workspaceLinksApi.requestLink(projectId, {
        source_workspace_id: sourceWorkspaceId,
        target_workspace_id: targetWorkspaceId,
        run_id: runId,
        items,
        message,
        ...(sourceKind === "data"
          ? { question_intake: { mode: "dsw" as const, documents: [], public_sources: "propose_first" as const } }
          : {}),
      })
    ).data;
  };

  // The version is the one the person was looking at; the backend answers STALE when it moved on.
  // An approval passes the handoff on: asking for it was already the requester's yes.
  // One with conditions does not: they bind the requester, who reads and accepts them first.
  const approveLink = async (link: WorkspaceLinkRecord, conditions: string[] = []) => {
    // a locked design was approved with its lock: its request comes back decided
    if (link.status !== "submitted") return;
    const mine = link.requested_by === viewer.userId;
    await workspaceLinksApi.decideLink(projectId, link.id, {
      version: link.version,
      decision: "approve",
      ...(mine ? {} : conditions.length ? { conditions } : { pass_on: true }),
    });
    if (mine) {
      await workspaceLinksApi.respondLink(projectId, link.id, { accept: true });
    }
  };

  return {
    saving,
    request: (targetId: string, message: string) =>
      perform(
        // a locked design needs no second approval: Execution has it at once
        (link) => (link.status === "accepted" ? "Design handed off" : "Handoff requested"),
        () => send(targetId, message),
      ),
    selfApprove: (targetId: string) =>
      perform("Handoff approved", async () =>
        approveLink(await send(targetId, "Approved by a Project Manager for the next stage.")),
      ),
    approve: (link: WorkspaceLinkRecord) => perform("Handoff approved", () => approveLink(link)),
    approveWith: (link: WorkspaceLinkRecord, conditions: string[]) =>
      perform("Handoff approved with conditions", () => approveLink(link, conditions)),
    decide: (
      link: Pick<WorkspaceLinkRecord, "id" | "version">,
      decision: "request_changes" | "reject",
      reason: string,
    ) =>
      perform(decision === "reject" ? "Handoff rejected" : "Changes requested", () =>
        workspaceLinksApi.decideLink(projectId, link.id, { version: link.version, decision, reason }),
      ),
    revise: (link: WorkspaceLinkRecord, message: string) =>
      perform("Handoff sent again", () =>
        workspaceLinksApi.reviseLink(projectId, link.id, { message: message || null }),
      ),
    withdraw: (link: WorkspaceLinkRecord) =>
      perform("Handoff request withdrawn", () => workspaceLinksApi.withdrawLink(projectId, link.id)),
    close: (link: Pick<WorkspaceLinkRecord, "id">, reason: string) =>
      perform("Handoff request closed", () => workspaceLinksApi.withdrawLink(projectId, link.id, { reason })),
    respond: (link: WorkspaceLinkRecord, accept: boolean) =>
      perform(accept ? "Handoff accepted" : "Handoff declined", () =>
        workspaceLinksApi.respondLink(projectId, link.id, { accept }),
      ),
  };
}
