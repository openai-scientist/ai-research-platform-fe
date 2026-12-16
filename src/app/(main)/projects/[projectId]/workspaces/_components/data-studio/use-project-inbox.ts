"use client";

import { workspacesUrl } from "../workspace-links";
import { useDataWorkspaces } from "./use-data-workspaces";
import { type ApprovalState, useHandoffApprovals } from "./workspace-adapter";
import { runLine, runPosition, runUrl, type WorkspaceSummary } from "./workspace-model";

export interface InboxItem {
  id: string;
  kind: "decision" | "approval";
  workspaceId: string;
  workspaceName: string;
  runId: string;
  runTag: string;
  title: string;
  detail: string;
  /** Where the item opens. Approvals open the Handoffs view, where the approval dialog lives. */
  href: string;
  state: "open" | ApprovalState;
}

export function inboxOf(
  projectId: string,
  summaries: readonly WorkspaceSummary[],
  approvals: Record<string, { state: ApprovalState; at: string }>,
): InboxItem[] {
  const base = workspacesUrl(projectId);
  const items: InboxItem[] = [];
  for (const summary of summaries) {
    for (const run of summary.runs) {
      if (run.state === "waiting") {
        const position = runPosition(run);
        items.push({
          id: `decision:${run.run.id}`,
          kind: "decision",
          workspaceId: summary.home.id,
          workspaceName: summary.name,
          runId: run.run.id,
          runTag: run.tag,
          title: runLine(run) ?? "A decision is waiting",
          detail: [`Run ${run.tag}`, position.label].filter(Boolean).join(" · "),
          href: runUrl(base, run, summary.home.id) + (run.legacy ? "&" : "?") + "decision=1",
          state: "open",
        });
      }
      // Backend gap: a handoff has no approval step. Every finished handoff waits here until it is decided.
      if (run.handedOff) {
        items.push({
          id: `approval:${run.run.id}`,
          kind: "approval",
          workspaceId: summary.home.id,
          workspaceName: summary.name,
          runId: run.run.id,
          runTag: run.tag,
          title: `Approve the handoff of Run ${run.tag} to Hypothesis`,
          detail: `Run ${run.tag} · Handoff`,
          href: `${base}/${summary.home.id}?view=handoffs&approve=${run.run.id}`,
          state: approvals[run.run.id]?.state ?? "pending",
        });
      }
    }
  }
  return items;
}

/** Decisions and approvals waiting on the person across the project's Data workspaces. */
export function useProjectInbox(projectId: string) {
  const { summaries, isPending } = useDataWorkspaces(projectId);
  const approvals = useHandoffApprovals(projectId);
  const items = inboxOf(projectId, summaries, approvals);
  return { items, open: items.filter((item) => item.state === "open" || item.state === "pending"), isPending };
}
