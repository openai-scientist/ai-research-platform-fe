"use client";

import { useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowRight, GitBranch, ListChecks } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useDswJob } from "@/hooks/use-dsw-job";
import { invalidateDswWorkspace } from "@/hooks/use-dsw-workflow";
import { dswProgressPhase, dswStepsParamsVersions, type StepPreviewResult } from "@/lib/api/services/dsw";

import type { StudioInlineError } from "../../data-studio-errors";
import { StudioErrorAlert } from "../../studio-error-alert";
import type { WorkflowPhaseProps } from "../types";
import { StepCard } from "./step-card";
import { describeTreatError } from "./treat-errors";
import {
  buildVersionTree,
  countSteps,
  currentVersionId,
  type PreviewSummary,
  parsePreview,
  sortSteps,
  withLatestRevision,
} from "./treat-model";
import { useTreatStepsQuery, useTreatVersionsQuery } from "./treat-queries";
import { VersionTree } from "./version-tree";

function Counter({ label, value, tone }: { label: string; value: number; tone?: "amber" | "emerald" }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-lg border bg-muted/20 px-3 py-2">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <span
        className={cn(
          "font-mono font-semibold text-base tabular-nums",
          value > 0 && tone === "amber" && "text-amber-800 dark:text-amber-300",
          value > 0 && tone === "emerald" && "text-emerald-700 dark:text-emerald-300",
        )}
      >
        {value}
      </span>
    </div>
  );
}

export function TreatPhase({
  project,
  workspace,
  canWrite,
  progress,
  datasetInfo,
  onSelectPhase,
  onOpenAddData,
  onOpenSeal,
}: WorkflowPhaseProps) {
  const projectId = project.id;
  const queryClient = useQueryClient();
  const checked = Boolean(progress.clean_version);

  const stepsQuery = useTreatStepsQuery(projectId, workspace.id, checked);
  const versionsQuery = useTreatVersionsQuery(projectId, workspace.id, checked);
  const previewJob = useDswJob<StepPreviewResult>(projectId, workspace.id, { label: "Preview" });

  const revisionRef = useRef(1);
  const [previews, setPreviews] = useState<Record<string, PreviewSummary>>({});
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, StudioInlineError>>({});
  const [notices, setNotices] = useState<Record<string, string>>({});

  const [phaseSummary, setPhaseSummary] = useState("");
  const [movingPhase, setMovingPhase] = useState(false);
  const [phaseError, setPhaseError] = useState<StudioInlineError | null>(null);
  const [phaseNotice, setPhaseNotice] = useState<string | null>(null);

  const datasetId = datasetInfo?.datasetId;
  const steps = sortSteps(stepsQuery.data ?? []);
  const counts = countSteps(steps);
  const versions = versionsQuery.data ?? [];
  const tree = buildVersionTree(versions, stepsQuery.data ?? [], currentVersionId(versions, progress.clean_version));
  const currentNode = tree.find((node) => node.isCurrent);

  const setError = (stepId: string, error: StudioInlineError | null) =>
    setErrors((prev) => {
      const next = { ...prev };
      if (error) next[stepId] = error;
      else delete next[stepId];
      return next;
    });

  const handlePreview = async (stepId: string) => {
    if (!canWrite || previewingId) return;
    setPreviewingId(stepId);
    setError(stepId, null);
    try {
      const result = await previewJob.start(() => dswStepsParamsVersions.previewStep(projectId, workspace.id, stepId));
      setPreviews((prev) => ({ ...prev, [stepId]: parsePreview(result) }));
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setError(stepId, describeTreatError(error, { area: "preview", projectId, datasetId }));
    } finally {
      setPreviewingId(null);
    }
  };

  const handleDecision = async (stepId: string, decision: "approve" | "reject", reason: string) => {
    if (!canWrite || busyId) return;
    setBusyId(stepId);
    setError(stepId, null);
    try {
      const revision = await withLatestRevision(revisionRef.current, (number) =>
        decision === "approve"
          ? dswStepsParamsVersions
              .approveRevisionStep(projectId, workspace.id, number, stepId, { reason: reason || null })
              .then((res) => res.data)
          : dswStepsParamsVersions
              .rejectRevisionStep(projectId, workspace.id, number, stepId, { reason })
              .then((res) => res.data),
      );
      revisionRef.current = revision.number;
      const after = revision.steps.find((s) => s.id === stepId);
      let notice =
        decision === "approve"
          ? "Step approved. A new clean version was built."
          : "Step rejected and kept on record with your reason.";
      if (decision === "approve" && after?.state === "in_fold") {
        notice = "The step learns from other rows, so it stays out of the table and is fitted inside each fold.";
      } else if (decision === "approve" && after?.state === "rejected") {
        notice = `The data core could not apply the step as asked and rejected it${after.review_reason ? `: ${after.review_reason.replaceAll("_", " ")}` : ""}.`;
      }
      setNotices((prev) => ({ ...prev, [stepId]: notice }));
      await invalidateDswWorkspace(queryClient, projectId, workspace.id);
    } catch (error) {
      setError(stepId, describeTreatError(error, { area: decision, projectId, datasetId }));
    } finally {
      setBusyId(null);
    }
  };

  const handleErrorAction = (kind: string) => {
    if (kind === "choose_data") onOpenAddData("library");
    else if (kind === "open_seal") onOpenSeal();
    else if (kind === "retry") void stepsQuery.refetch();
  };

  const handleMovePhase = async () => {
    if (!canWrite || movingPhase || !phaseSummary.trim()) return;
    setMovingPhase(true);
    setPhaseError(null);
    setPhaseNotice(null);
    try {
      const res = await dswProgressPhase.changePhase(projectId, workspace.id, {
        to: "explore",
        summary: phaseSummary.trim(),
        reason: null,
      });
      const open = res.data.limitations.length;
      setPhaseNotice(
        open > 0
          ? `Moved to Explore. ${open} unmet exit condition${open === 1 ? "" : "s"} recorded as open limitation${open === 1 ? "" : "s"}.`
          : "Moved to Explore.",
      );
      setPhaseSummary("");
      await invalidateDswWorkspace(queryClient, projectId, workspace.id);
      onSelectPhase("explore");
    } catch (error) {
      setPhaseError(describeTreatError(error, { area: "phase", projectId, datasetId }));
    } finally {
      setMovingPhase(false);
    }
  };

  if (!checked) {
    return (
      <Empty className="border border-dashed">
        <EmptyHeader>
          <EmptyTitle>No data version checked yet</EmptyTitle>
          <EmptyDescription>
            Treatment steps are proposed against a checked data version. Run the checks in Intake first.
          </EmptyDescription>
        </EmptyHeader>
        <Button type="button" size="sm" variant="outline" onClick={() => onSelectPhase("intake")}>
          Go to Intake
        </Button>
      </Empty>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Counter label="Steps" value={counts.total} />
        <Counter label="Need review" value={counts.proposed} tone="amber" />
        <Counter label="Approved" value={counts.approved} tone="emerald" />
        <Counter label="Rejected" value={counts.rejected} />
        <Counter label="Fitted in folds" value={counts.inFold} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <ListChecks className="size-4 text-muted-foreground" aria-hidden="true" />
            Treatment steps
          </CardTitle>
          <CardDescription>
            Every change to the data is proposed, previewed for its impact, then approved by a person. Previews show
            counts and column summaries, never rows.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {stepsQuery.isPending && (
            <div className="flex flex-col gap-2" role="status" aria-label="Loading steps">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          )}
          {stepsQuery.isError && !stepsQuery.isPending && (
            <StudioErrorAlert
              error={describeTreatError(stepsQuery.error, { area: "preview", projectId, datasetId })}
              onAction={(action) => handleErrorAction(action.kind)}
            />
          )}
          {!stepsQuery.isPending && !stepsQuery.isError && steps.length === 0 && (
            <Empty className="border border-dashed">
              <EmptyHeader>
                <EmptyTitle>No treatment steps proposed</EmptyTitle>
                <EmptyDescription>
                  Steps appear here when the agent or a researcher proposes a fix for a finding. Classify findings in
                  Diagnose to start.
                </EmptyDescription>
              </EmptyHeader>
              <Button type="button" size="sm" variant="outline" onClick={() => onSelectPhase("diagnose")}>
                Go to Diagnose
              </Button>
            </Empty>
          )}
          {steps.map((step) => (
            <StepCard
              key={step.id}
              step={step}
              canWrite={canWrite}
              preview={previews[step.id] ?? null}
              previewing={previewingId === step.id}
              busy={busyId === step.id}
              error={errors[step.id] ?? null}
              notice={notices[step.id] ?? null}
              onPreview={() => void handlePreview(step.id)}
              onApprove={(reason) => void handleDecision(step.id, "approve", reason)}
              onReject={(reason) => void handleDecision(step.id, "reject", reason)}
              onErrorAction={handleErrorAction}
            />
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <GitBranch className="size-4 text-muted-foreground" aria-hidden="true" />
            Clean versions
          </CardTitle>
          <CardDescription>
            {currentNode
              ? `You are on v${currentNode.version.number}. Each version is layer 1 plus its approved steps.`
              : "Each version is layer 1 plus its approved steps."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {versionsQuery.isPending && (
            <div className="flex flex-col gap-2" role="status" aria-label="Loading versions">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-3/4" />
            </div>
          )}
          {versionsQuery.isError && !versionsQuery.isPending && (
            <StudioErrorAlert
              error={describeTreatError(versionsQuery.error, { area: "preview", projectId, datasetId })}
            />
          )}
          {!versionsQuery.isPending && !versionsQuery.isError && tree.length === 0 && (
            <p className="text-muted-foreground text-sm">
              No clean version yet. Approving a step builds the first one.
            </p>
          )}
          {tree.length > 0 && <VersionTree nodes={tree} />}
        </CardContent>
      </Card>

      {canWrite && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Finish treatment</CardTitle>
            <CardDescription>
              {counts.proposed > 0
                ? `${counts.proposed} step${counts.proposed === 1 ? " still needs" : "s still need"} review. Moving on records that as an open limitation.`
                : "Write what was treated and what stays open, then move on to Explore."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2.5">
            {phaseNotice && (
              <p role="status" className="text-emerald-700 text-xs dark:text-emerald-300">
                {phaseNotice}
              </p>
            )}
            {phaseError && <StudioErrorAlert error={phaseError} onAction={(a) => handleErrorAction(a.kind)} />}
            <Textarea
              value={phaseSummary}
              onChange={(event) => setPhaseSummary(event.target.value)}
              rows={2}
              className="text-xs"
              aria-label="Treatment summary"
              placeholder="Summary of this phase (required)"
            />
            <div>
              <Button
                type="button"
                size="sm"
                disabled={movingPhase || !phaseSummary.trim()}
                onClick={() => void handleMovePhase()}
              >
                {movingPhase ? <Spinner data-icon="inline-start" /> : null}
                Move to Explore
                {!movingPhase && <ArrowRight data-icon="inline-end" />}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
