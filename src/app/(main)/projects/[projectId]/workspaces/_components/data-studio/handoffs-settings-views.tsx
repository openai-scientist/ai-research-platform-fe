"use client";

import { useState } from "react";

import { Lock, Send } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";

import { HandoffApprovalDialog } from "./handoff-approval-dialog";
import { setupFor } from "./run-adapter";
import { outputOf } from "./run-history-view";
import type { useWorkspaceDataset } from "./use-workspace-dataset";
import { useHandoffApprovals, useSetupNotes } from "./workspace-adapter";
import { formatCount, type WorkspaceSummary } from "./workspace-model";

export function HandoffsView({
  projectId,
  summary,
  canWrite,
  approveId,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  canWrite: boolean;
  approveId: string | null;
}) {
  const approvals = useHandoffApprovals(projectId);
  const [reviewing, setReviewing] = useState<string | null>(approveId);
  const handed = summary.runs.filter((run) => run.handedOff);
  if (handed.length === 0) {
    return (
      <Empty className="max-w-xl border">
        <EmptyHeader>
          <EmptyTitle>No handoffs yet</EmptyTitle>
          <EmptyDescription>A run hands its published version to the next module when it finishes.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  const target = handed.find((run) => run.run.id === reviewing);
  return (
    <div className="flex max-w-3xl flex-col gap-3">
      <ul className="flex flex-col divide-y rounded-xl border bg-card">
        {handed.map((run) => {
          const state = approvals[run.run.id]?.state ?? "pending";
          return (
            <li key={run.run.id} className="flex flex-wrap items-center gap-3 p-4">
              <Send aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <div className="flex min-w-0 flex-1 flex-col">
                <b className="font-medium text-sm">{outputOf(summary, run.run.id) ?? "Published version"} → Question</b>
                <span className="text-muted-foreground text-xs">
                  Run {run.tag} · {run.title}
                </span>
              </div>
              <Badge variant={state === "rejected" ? "destructive" : "secondary"}>
                {state === "pending" ? "Waiting for approval" : state === "approved" ? "Approved" : "Rejected"}
              </Badge>
              {state === "pending" && (
                <Button size="sm" onClick={() => setReviewing(run.run.id)}>
                  Review
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {target && (
        <HandoffApprovalDialog
          projectId={projectId}
          runId={target.run.id}
          title={`Approve the handoff of Run ${target.tag} to Question`}
          detail={`${summary.name} · ${outputOf(summary, target.run.id) ?? "Published version"}`}
          canWrite={canWrite}
          open
          onOpenChange={(open) => !open && setReviewing(null)}
        />
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[9rem_minmax(0,1fr)]">
      <dt className="text-muted-foreground text-sm">{label}</dt>
      <dd className="min-w-0 break-words text-sm">{children}</dd>
    </div>
  );
}

/** Configuration is read-only: a run cannot change it, and setup happens once. */
export function SettingsView({
  projectId,
  summary,
  dataset,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  dataset: ReturnType<typeof useWorkspaceDataset>;
}) {
  const note = useSetupNotes(projectId)[summary.home.id];
  const setup = setupFor(summary.runs);
  const fraction = note?.fraction ?? null;
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <section aria-label="Configuration" className="flex flex-col gap-4 rounded-xl border bg-card p-4">
        <div className="flex items-center gap-2">
          <Lock aria-hidden className="size-4 text-muted-foreground" />
          <h2 className="font-medium">Configuration</h2>
          <span className="text-muted-foreground text-xs">Read-only. Runs inherit it.</span>
        </div>
        <dl className="flex flex-col gap-3">
          <Row label="Dataset">
            {dataset.info?.datasetName ?? "—"}
            {summary.versionChip ? ` · ${summary.versionChip}` : ""}
          </Row>
          <Row label="Purpose">{note?.purpose || setup.purpose || "Not recorded"}</Row>
          <Row label="Outcome">{note?.outcome ?? "Not recorded"}</Row>
          <Row label="Seal">
            {summary.inheritedFrom
              ? `Inherited from ${summary.inheritedFrom}`
              : summary.sealed
                ? `${note?.method ?? "Sealed"}${fraction === null ? "" : ` · ${Math.round(fraction * 100)}% holdout`}${
                    fraction !== null && summary.rows
                      ? ` · ${formatCount(Math.round(summary.rows * fraction))} rows protected`
                      : ""
                  }`
                : "Not sealed"}
          </Row>
          <Row label="Locks">{[...setup.locks, ...(note?.locks ?? [])].join(" · ") || "No locked constraints"}</Row>
        </dl>
      </section>
      <section aria-label="Archive" className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
        <div className="min-w-0 flex-1">
          <b className="font-medium text-sm">Archive workspace</b>
          <p className="text-muted-foreground text-xs">
            Runs and versions stay readable. No new runs can start. Archiving is not available yet.
          </p>
        </div>
        <Button variant="outline" size="sm" disabled>
          Archive
        </Button>
      </section>
    </div>
  );
}
