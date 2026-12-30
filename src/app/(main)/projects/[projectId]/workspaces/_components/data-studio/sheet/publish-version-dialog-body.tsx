"use client";

import { useMemo, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Download,
  FileArchive,
  FileCode2,
  Rocket,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";

import { useRunAnswerGate } from "@/components/run-answer-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useApiQuery } from "@/hooks/use-api";
import { isDataRunMismatch, useDataRunScope } from "@/hooks/use-data-run-scope";
import { dataHandoffKey, dataProgressKey } from "@/hooks/use-data-studio";
import { dswRootKey, invalidateDswWorkspace, useDswWorkingRevisionQuery } from "@/hooks/use-dsw-workflow";
import {
  canPublishRevision,
  type DataHandoffDocument,
  type DataProgressResponse,
  dswHandoff,
} from "@/lib/api/services/dsw";
import { stageRuns } from "@/lib/api/services/stage-runs";

import { handedOnSays } from "../handoff-next";
import { currentHandoffForVersion, deriveReadinessView, type ReadinessStatus } from "../readiness-model";

const numFmt = new Intl.NumberFormat("en-US");

const SILENT_CODES = [
  "DATA_REFUSED",
  "NOT_SEALED",
  "DATASET_FILE_MISSING",
  "PARENT_UNREADABLE",
  "NOT_FOUND",
  "FORBIDDEN",
  "WORKSPACE_NOT_OPENED",
] as const;

const CONDITION_LABELS: Record<string, string> = {
  data_version: "Source dataset",
  outcome_named: "Outcome column",
  verified_clean: "Check of the clean version",
  outcome_checked: "Check of the outcome",
  outcome_declared_first: "Outcome set before the code runs",
  leakage_checked: "Leakage check",
  phase_exits_met: "Checks of each step",
  timing_answered: "When each column is known",
  confirmatory_seal: "Rows kept aside",
  seal_before_looks: "Rows set aside before the outcome was read",
  unit_known: "What one row stands for",
  seal_fits_time_order: "Time order in the split",
  units_kept_together: "Groups in the split",
};

const LIMITATION_LABELS: Record<string, string> = {
  unknown_findings: "Unresolved findings",
  recorded_limitation: "Kept as limitation",
  late_seal: "Sealed after early looks",
  exploratory_not_corrected: "Exploratory looks",
  decision_not_made: "Open decision",
  unfixed_error: "Unfixed error",
  critique: "Critic note",
};

function humanizeKey(raw: string, map: Record<string, string>): string {
  const hit = map[raw];
  if (hit) return hit;
  const cleaned = raw.replaceAll("_", " ").trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : raw;
}

function readinessSummaryCopy(status: ReadinessStatus): {
  badgeClass: string;
  headline: string;
  explanation: string;
} {
  switch (status) {
    case "confirmation":
      return {
        badgeClass: "border-emerald-600/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300",
        headline: "Ready for confirmatory research",
        explanation: "All integrity and holdout checks passed. Safe for formal hypothesis testing.",
      };
    case "analysis":
      return {
        badgeClass: "border-sky-600/30 bg-sky-500/12 text-sky-800 dark:text-sky-300",
        headline: "Ready for analysis & modeling",
        explanation: "Suitable for modeling and analysis; holdout confirmation checks remain open.",
      };
    case "exploration":
      return {
        badgeClass: "border-amber-600/35 bg-amber-500/12 text-amber-900 dark:text-amber-200",
        headline: "Ready for exploratory research",
        explanation:
          "You can publish now for exploratory work. Open items below are attached automatically so downstream stages know the limits.",
      };
    case "preparing":
    case "not_assessed":
      return {
        badgeClass: "border-border bg-muted text-muted-foreground",
        headline: "Draft working version",
        explanation: "Some verification or readiness checks are still open and will be noted on the published version.",
      };
  }
}

export function PublishVersionDialogBody({
  projectId,
  workspaceId,
  datasetId,
  versionId,
  datasetName,
  canWrite,
  checked,
  published,
  progress,
  handoff: snapshot,
  onClose,
  inline = false,
  note,
  onNoteChange,
  submitting = false,
}: {
  projectId: string;
  workspaceId: string;
  datasetId: string | null | undefined;
  versionId: string | null | undefined;
  datasetName: string;
  canWrite: boolean;
  checked: boolean;
  published: boolean;
  progress: DataProgressResponse;
  handoff: DataHandoffDocument | undefined;
  onClose?: () => void;
  inline?: boolean;
  note?: string;
  onNoteChange?: (value: string) => void;
  submitting?: boolean;
}) {
  const getDataRunId = useDataRunScope();
  const gate = useRunAnswerGate();
  const queryClient = useQueryClient();
  const [internalNote, setInternalNote] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [showAllChecks, setShowAllChecks] = useState(false);
  const [showAllLimitations, setShowAllLimitations] = useState(false);

  const restatement = note ?? internalNote;
  const setRestatement = onNoteChange ?? setInternalNote;
  const isBusy = publishing || submitting;

  const workingRevision = useDswWorkingRevisionQuery({
    projectId,
    workspaceId,
    datasetId,
    versionId,
    enabled: Boolean(checked && projectId),
  });
  const revisionNumber = workingRevision.revisionNumber;
  const activeRunId = workingRevision.runId;

  const previewQuery = useApiQuery(
    [...dswRootKey(projectId, workspaceId), "publish-preview", activeRunId ?? "default", revisionNumber ?? 0],
    async (signal) =>
      (await dswHandoff.getPublishPreview(projectId, workspaceId, revisionNumber ?? 1, signal, activeRunId)).data,
    {
      enabled: Boolean(checked && revisionNumber !== null),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );

  const handoff = currentHandoffForVersion(snapshot, progress.clean_version);
  const readiness = progress.readiness ?? handoff?.readiness;
  const readinessView = useMemo(() => deriveReadinessView(readiness), [readiness]);
  const copy = readinessSummaryCopy(readinessView.status);

  const allConditions = useMemo(
    () =>
      readinessView.levels.flatMap((lvl) =>
        lvl.conditions.map((cond) => ({
          tier: lvl.label,
          key: cond.name,
          label: humanizeKey(cond.name, CONDITION_LABELS),
          holds: cond.holds,
          detail: cond.detail,
        })),
      ),
    [readinessView.levels],
  );
  const passedCount = allConditions.filter((c) => c.holds).length;
  const unmetConditions = allConditions.filter((c) => !c.holds);

  const limitations = previewQuery.data?.limitations ?? [];
  const integrityErrors = previewQuery.data?.integrity_errors ?? [];
  const visibleLimitations = showAllLimitations ? limitations : limitations.slice(0, 3);

  const cleanVersionNumber = handoff?.clean_version?.number ?? null;
  const rows = handoff?.clean_version?.rows ?? null;
  const cols = handoff?.clean_version?.columns ?? null;
  const stepsCount = handoff?.clean_version?.steps ?? null;
  const outcomeName = handoff?.outcome ?? null;

  const loadingPreview = workingRevision.isPending || (revisionNumber !== null && previewQuery.isPending);
  const canPublishNow =
    canWrite &&
    !publishing &&
    revisionNumber !== null &&
    !loadingPreview &&
    previewQuery.isSuccess &&
    !previewQuery.isFetching &&
    canPublishRevision(previewQuery.data, restatement);

  const handlePublish = async () => {
    if (!canPublishNow || revisionNumber === null) return;
    if (!(await gate.confirm(`publish working revision #${revisionNumber} as a dataset version`))) return;
    setPublishing(true);
    try {
      const runId = getDataRunId(projectId, workspaceId);
      const trimmedNote = restatement.trim() || null;
      const res = await dswHandoff.publishRevision(
        projectId,
        workspaceId,
        revisionNumber,
        { restatement: trimmedNote },
        runId,
      );
      let handedOn: string | null = null;
      if (runId) {
        try {
          const done = await stageRuns.finish(projectId, workspaceId, runId, "completed", undefined, {
            handoff: true,
            handOn: true,
            revision: revisionNumber,
            restatement: trimmedNote,
          });
          handedOn = handedOnSays(done.data.handed_on);
        } catch {
          // Keep the published dataset version even if the run is already finished or a turn is still winding down.
        }
      }
      toast.success(`Published dataset version v${res.data.version_number}`, {
        description: handedOn ?? `Frozen from working revision #${revisionNumber}.`,
      });
      await Promise.all([
        invalidateDswWorkspace(queryClient, projectId, workspaceId),
        queryClient.invalidateQueries({ queryKey: dataProgressKey(projectId, workspaceId) }),
        queryClient.invalidateQueries({ queryKey: dataHandoffKey(projectId, workspaceId) }),
        queryClient.invalidateQueries({ queryKey: ["stage-history", projectId] }),
      ]);
      onClose?.();
    } catch (err) {
      if (isDataRunMismatch(err)) return;
      const message =
        err instanceof Error && err.message ? err.message : "Could not publish dataset version. Please try again.";
      toast.error(message);
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* 1. Simple "What you're publishing" summary */}
      <div className="flex flex-col gap-2.5 rounded-xl border border-border/80 bg-muted/25 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="truncate font-semibold text-foreground text-sm">
              {datasetName}
              {cleanVersionNumber !== null ? ` · Clean v${cleanVersionNumber}` : ""}
            </span>
            {revisionNumber !== null && (
              <Badge variant="secondary" className="h-5 px-1.5 font-mono text-[10.5px]">
                Revision #{revisionNumber}
              </Badge>
            )}
          </div>
          <Badge variant="outline" className={cn("h-5 gap-1 px-2 text-[11px]", copy.badgeClass)}>
            <ShieldCheck className="size-3" aria-hidden="true" />
            {readinessView.label}
          </Badge>
        </div>

        <p className="text-muted-foreground text-xs leading-relaxed">
          <span className="font-medium text-foreground">{copy.headline}.</span> {copy.explanation}
        </p>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-border/60 border-t pt-2 font-mono text-[11px] text-muted-foreground tabular-nums">
          {rows !== null && cols !== null && (
            <span>
              <strong className="font-medium text-foreground">{numFmt.format(rows)}</strong> rows ×{" "}
              <strong className="font-medium text-foreground">{numFmt.format(cols)}</strong> cols
            </span>
          )}
          {outcomeName && (
            <span>
              Outcome: <strong className="font-medium text-foreground">{outcomeName}</strong>
            </span>
          )}
          {stepsCount !== null && (
            <span>
              <strong className="font-medium text-foreground">{stepsCount}</strong>{" "}
              {stepsCount === 1 ? "cleaning step" : "cleaning steps"}
            </span>
          )}
        </div>
      </div>

      {/* 2. Integrity blockers (only if publish is actually blocked) */}
      {integrityErrors.length > 0 && (
        <div className="flex flex-col gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/[0.06] p-3 text-xs">
          <p className="flex items-center gap-1.5 font-semibold text-rose-800 dark:text-rose-300">
            <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
            Resolve before publishing
          </p>
          <ul className="list-disc space-y-1 pl-4 text-rose-900/90 dark:text-rose-200/90">
            {integrityErrors.map((err, idx) => (
              <li key={`${err.code}:${idx}`}>{err.message || err.code}</li>
            ))}
          </ul>
        </div>
      )}

      {/* 3. Readiness checks — compact summary + unmet items in plain English */}
      {allConditions.length > 0 && (
        <div className="flex flex-col gap-2 rounded-xl border border-border/80 bg-background p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-medium text-foreground">Quality checklist</span>
              <Badge variant="secondary" className="h-5 px-1.5 font-mono text-[10.5px] tabular-nums">
                {passedCount}/{allConditions.length} passed
              </Badge>
            </div>
            <button
              type="button"
              onClick={() => setShowAllChecks((prev) => !prev)}
              className="inline-flex cursor-pointer items-center gap-1 text-muted-foreground text-xs transition-colors hover:text-foreground"
            >
              {showAllChecks ? (
                <ChevronDown className="size-3.5" aria-hidden="true" />
              ) : (
                <ChevronRight className="size-3.5" aria-hidden="true" />
              )}
              {showAllChecks ? "Hide details" : `View all ${allConditions.length} checks`}
            </button>
          </div>

          {!showAllChecks && unmetConditions.length > 0 && (
            <ul className="flex flex-col gap-1 border-border/50 border-t pt-2 text-xs">
              {unmetConditions.map((item) => (
                <li key={`${item.tier}:${item.key}`} className="flex items-start gap-2">
                  <Circle className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  <span className="text-foreground">
                    {item.label}
                    {item.detail ? <span className="text-muted-foreground"> — {item.detail}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {showAllChecks && (
            <ul className="flex flex-col gap-1.5 border-border/50 border-t pt-2 text-xs">
              {allConditions.map((item) => (
                <li key={`${item.tier}:${item.key}`} className="flex items-start gap-2">
                  {item.holds ? (
                    <CheckCircle2
                      className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                      aria-hidden="true"
                    />
                  ) : (
                    <Circle
                      className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <span className="font-medium text-foreground">{item.label}</span>
                    <span className="ml-1.5 text-[10.5px] text-muted-foreground">({item.tier})</span>
                    {!item.holds && item.detail ? (
                      <p className="text-[11px] text-muted-foreground">{item.detail}</p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* 4. Attached limitations (short, scannable bullets) */}
      {loadingPreview ? (
        <Skeleton className="h-16 w-full rounded-xl" />
      ) : (
        limitations.length > 0 && (
          <div className="flex flex-col gap-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.04] p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-foreground">
                Limitations attached to this version ({limitations.length})
              </span>
              {limitations.length > 3 && (
                <button
                  type="button"
                  onClick={() => setShowAllLimitations((prev) => !prev)}
                  className="cursor-pointer text-muted-foreground text-xs underline-offset-2 hover:text-foreground hover:underline"
                >
                  {showAllLimitations ? "Show less" : `Show all ${limitations.length}`}
                </button>
              )}
            </div>
            <ul className="flex flex-col gap-1.5">
              {visibleLimitations.map((lim) => (
                <li key={`${lim.code}:${lim.text}`} className="flex items-start gap-2 leading-relaxed">
                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-amber-600 dark:bg-amber-400" aria-hidden />
                  <span className="text-foreground/90">
                    <strong className="font-medium text-foreground">{humanizeKey(lim.code, LIMITATION_LABELS)}:</strong>{" "}
                    {lim.text}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )
      )}

      {/* 5. Optional note */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="publish-version-note" className="font-medium text-foreground text-xs">
          Version notes{" "}
          <span className="font-normal text-muted-foreground">
            {previewQuery.data?.publication_review?.requires_restatement ? "(required)" : "(optional)"}
          </span>
        </label>
        <Textarea
          id="publish-version-note"
          rows={2}
          value={restatement}
          onChange={(e) => setRestatement(e.target.value)}
          disabled={!canWrite || isBusy}
          placeholder="Add a short note on cleaning decisions or how this version should be used…"
          className="resize-none bg-background text-xs"
        />
      </div>

      {/* 6. Clear Footer (shown in standalone dialog mode; inline Gate renders its own Confirm + Back footer) */}
      {!inline && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-border/70 border-t pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {revisionNumber !== null && (
              <>
                <Button asChild size="xs" variant="ghost" className="text-muted-foreground hover:text-foreground">
                  <a
                    href={dswHandoff.notebookDownloadUrl(projectId, workspaceId, revisionNumber, activeRunId)}
                    download
                  >
                    <FileCode2 data-icon="inline-start" />
                    Notebook
                    <Download data-icon="inline-end" />
                  </a>
                </Button>
                <Button asChild size="xs" variant="ghost" className="text-muted-foreground hover:text-foreground">
                  <a
                    href={dswHandoff.reviewPackDownloadUrl(projectId, workspaceId, revisionNumber, activeRunId)}
                    download
                  >
                    <FileArchive data-icon="inline-start" />
                    Review pack
                    <Download data-icon="inline-end" />
                  </a>
                </Button>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant="outline" disabled={isBusy} onClick={onClose}>
              Cancel
            </Button>
            <Button type="button" size="sm" disabled={!canPublishNow} onClick={() => void handlePublish()}>
              {isBusy ? <Spinner data-icon="inline-start" /> : <Rocket data-icon="inline-start" />}
              {isBusy
                ? "Publishing…"
                : published
                  ? "Publish new version"
                  : revisionNumber !== null
                    ? `Publish revision #${revisionNumber}`
                    : "Publish version"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
