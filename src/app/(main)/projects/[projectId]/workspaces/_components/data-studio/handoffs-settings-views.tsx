"use client";

import { useState } from "react";

import { Archive, ArrowRight, CheckCircle2, Clock, Database, Lock, Send, Shield, Target, XCircle } from "lucide-react";

import { EmptyState } from "@/components/affectui/empty-state-clean";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import { HandoffApprovalDialog } from "./handoff-approval-dialog";
import { setupFor } from "./run-adapter";
import { outputOf } from "./run-history-view";
import { dswTone } from "./studio-tone";
import type { useWorkspaceDataset } from "./use-workspace-dataset";
import { useHandoffApprovals, useSealCounts, useSetupNotes } from "./workspace-adapter";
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
  const pendingCount = handed.filter((run) => (approvals[run.run.id]?.state ?? "pending") === "pending").length;

  if (handed.length === 0) {
    return (
      <div className="mx-auto w-full max-w-3xl rounded-2xl bg-card p-6 shadow-2xs ring-1 ring-border">
        <EmptyState
          icon={<Send className={`size-5 ${dswTone.dataIcon}`} />}
          title="No handoffs yet"
          text="When a run completes Phase 7 (Handoff), its published version appears here for review and transfer to downstream research."
        />
      </div>
    );
  }

  const target = handed.find((run) => run.run.id === reviewing);
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <section
        aria-label="Published handoffs"
        className="flex flex-col overflow-hidden rounded-2xl bg-card shadow-2xs ring-1 ring-border"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3.5">
          <div className="flex flex-col gap-0.5">
            <h2 className="font-semibold text-sm">Published handoffs</h2>
            <p className="text-muted-foreground text-xs">
              Review and approve clean dataset versions before downstream modules consume them.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {pendingCount > 0 && (
              <Badge variant="secondary" className={`h-5 px-2 text-[11px] ${dswTone.attention}`}>
                {pendingCount} pending
              </Badge>
            )}
            <Badge variant="outline" className="h-5 font-mono text-[10.5px] tabular-nums">
              {handed.length} total
            </Badge>
          </div>
        </div>

        <ul className="divide-y">
          {handed.map((run) => {
            const state = approvals[run.run.id]?.state ?? "pending";
            const StateIcon = state === "approved" ? CheckCircle2 : state === "rejected" ? XCircle : Clock;
            const toneClass =
              state === "pending" ? dswTone.attention : state === "approved" ? dswTone.complete : dswTone.rejected;
            return (
              <li
                key={run.run.id}
                className="flex flex-wrap items-center gap-3.5 px-5 py-4 transition-colors hover:bg-muted/25"
              >
                <span className={`grid size-9 shrink-0 place-items-center rounded-xl border ${toneClass}`}>
                  <Send aria-hidden className="size-4" />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-1.5 font-medium text-sm">
                    <span>{outputOf(summary, run.run.id) ?? "Published version"}</span>
                    <ArrowRight aria-hidden className="size-3.5 text-muted-foreground" />
                    <span>Question</span>
                  </div>
                  <span className="truncate text-muted-foreground text-xs">
                    Run {run.tag} · {run.title}
                  </span>
                </div>
                <Badge variant="secondary" className={`gap-1 ${toneClass}`}>
                  <StateIcon className="size-3" aria-hidden />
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
      </section>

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

function SettingRow({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5 px-5 py-3.5 sm:grid-cols-[12rem_minmax(0,1fr)] sm:items-start">
      <div className="flex flex-col gap-0.5">
        <dt className="font-medium text-sm">{label}</dt>
        {hint && <span className="text-[11px] text-muted-foreground">{hint}</span>}
      </div>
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
  const counts = useSealCounts(projectId, summary.home.id, summary.sealed ? summary.versionId : null);
  const locks = [...setup.locks, ...(note?.locks ?? [])];

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
      <section
        aria-label="Workspace contract"
        className="flex flex-col overflow-hidden rounded-2xl bg-card shadow-2xs ring-1 ring-border"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className={`grid size-8 shrink-0 place-items-center rounded-xl border ${dswTone.data}`}>
              <Shield aria-hidden className="size-4" />
            </span>
            <div className="flex flex-col">
              <h2 className="font-semibold text-sm">Workspace contract</h2>
              <span className="text-muted-foreground text-xs">
                Locked during setup. Every run in this workspace inherits these rules.
              </span>
            </div>
          </div>
          <Badge variant="outline" className="h-5 text-[10.5px] text-muted-foreground">
            <Lock data-icon="inline-start" className="size-3" />
            Read-only
          </Badge>
        </div>

        <dl className="divide-y">
          <SettingRow label="Dataset" hint="Source table & version">
            <div className="flex flex-wrap items-center gap-2">
              <Database aria-hidden className={`size-4 shrink-0 ${dswTone.dataIcon}`} />
              <span className="font-medium">{dataset.info?.datasetName ?? "—"}</span>
              {summary.versionChip && (
                <Badge variant="secondary" className={`h-5 px-1.5 font-mono text-[10.5px] ${dswTone.data}`}>
                  {summary.versionChip}
                </Badge>
              )}
            </div>
          </SettingRow>

          <SettingRow label="Research question" hint="Guides checks & runs">
            <p className={note?.purpose || setup.purpose ? "text-foreground leading-relaxed" : "text-muted-foreground"}>
              {note?.purpose || setup.purpose || "Not recorded"}
            </p>
          </SettingRow>

          <SettingRow label="Outcome column" hint="Prediction target">
            {note?.outcome ? (
              <Badge variant="secondary" className={`gap-1 font-mono text-xs ${dswTone.analysis}`}>
                <Target className="size-3" aria-hidden />
                {note.outcome}
              </Badge>
            ) : (
              <span className="text-muted-foreground">Not recorded</span>
            )}
          </SettingRow>

          <SettingRow label="Holdout seal" hint="Final validation split">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary" className={summary.sealed ? dswTone.complete : dswTone.attention}>
                <Lock data-icon="inline-start" className="size-3" />
                {summary.inheritedFrom
                  ? `Inherited from ${summary.inheritedFrom}`
                  : summary.sealed
                    ? `${note?.method ?? "Sealed"}`
                    : "Not sealed"}
              </Badge>
              {summary.sealed && !summary.inheritedFrom && counts ? (
                <span className="text-muted-foreground text-xs tabular-nums">
                  {formatCount(counts.confirmation)} rows protected
                </span>
              ) : null}
            </div>
          </SettingRow>

          <SettingRow label="Locked constraints" hint="Excluded fields & rules">
            {locks.length > 0 ? (
              <ul className="flex flex-wrap gap-1.5">
                {locks.map((rule) => (
                  <li key={rule}>
                    <Badge variant="secondary" className={`h-5 px-2 text-[11px] ${dswTone.attention}`}>
                      <Lock data-icon="inline-start" className="size-3" />
                      {rule}
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <span className="text-muted-foreground">No locked constraints</span>
            )}
          </SettingRow>
        </dl>
      </section>

      <section
        aria-label="Archive workspace"
        className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-card px-5 py-4 shadow-2xs ring-1 ring-border"
      >
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-xl border bg-muted/50 text-muted-foreground">
            <Archive aria-hidden className="size-4" />
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <h3 className="font-semibold text-sm">Archive workspace</h3>
            <p className="text-muted-foreground text-xs leading-relaxed">
              Runs and dataset versions stay readable, but no new runs can start. Archiving is not available yet.
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" disabled>
          Archive
        </Button>
      </section>
    </div>
  );
}
