"use client";

import { useState } from "react";

import { CircleCheck, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { useApproveReport, useReportApprovals, useWithdrawReportApproval } from "@/hooks/use-report-feedback";
import type { Study, StudyLine } from "@/lib/api/services/fetch-research";

import { titleOf } from "./study-model";

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** Who approved the report as final, and for a Project Manager the way to say so. It never holds a download back. */
export function ReportApprovalBar({
  projectId,
  study,
  line,
  canManage,
}: {
  projectId: string;
  study: Study;
  line: StudyLine | null;
  canManage: boolean;
}) {
  const approvals = useReportApprovals(projectId);
  const approve = useApproveReport(projectId);
  const withdraw = useWithdrawReportApproval(projectId);
  const [asking, setAsking] = useState<"approve" | "withdraw" | null>(null);
  if (!line || !approvals.data) return null;

  const found = approvals.data.find((a) => a.study_id === study.id && a.line_id === line.id);
  const canApprove = canManage && !found?.current && line.execution?.status === "completed";
  if (!found && !canApprove) return null;

  const busy = approve.isPending || withdraw.isPending;
  const report = { study: study.id, line: line.id };
  const said = found && `${found.approved_by_name} on ${day.format(new Date(found.approved_at))}`;
  const told = { description: titleOf(study) };
  const confirm = () => {
    // the closing dialog can still be pressed: a double click must not withdraw what it just approved
    if (!asking || busy) return;
    if (asking === "approve") approve.mutate(report, { onSuccess: () => toast.success("Report approved", told) });
    else withdraw.mutate(report, { onSuccess: () => toast.success("Approval withdrawn", told) });
  };

  return (
    <section
      aria-label="Approval"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border bg-card px-4 py-2.5 text-sm"
    >
      <p className="flex min-w-0 items-center gap-2">
        {found?.current && (
          <CircleCheck className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        )}
        {found && !found.current && (
          <TriangleAlert className="size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        )}
        <span className="min-w-0 [overflow-wrap:anywhere]">
          {found?.current && `Approved as final by ${said}`}
          {found && !found.current && `Changed since it was approved by ${said}`}
          {!found && <span className="text-muted-foreground">Not approved as final yet</span>}
        </span>
      </p>
      {canManage && (
        <div className="ml-auto flex gap-2">
          {found && (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setAsking("withdraw")}>
              Withdraw approval
            </Button>
          )}
          {canApprove && (
            <Button size="sm" disabled={busy} onClick={() => setAsking("approve")}>
              {found ? "Approve again" : "Approve report"}
            </Button>
          )}
        </div>
      )}
      <ConfirmDialog
        open={asking !== null}
        onOpenChange={(open) => !open && setAsking(null)}
        title={asking === "withdraw" ? "Withdraw the approval?" : "Approve this report as final?"}
        description={
          asking === "withdraw"
            ? "The report no longer shows as approved. Nothing in it changes."
            : "Everyone in the project sees that you approved it. The report can be downloaded either way, and says so if a stage changes later."
        }
        confirmLabel={asking === "withdraw" ? "Withdraw approval" : "Approve report"}
        onConfirm={confirm}
      />
    </section>
  );
}
