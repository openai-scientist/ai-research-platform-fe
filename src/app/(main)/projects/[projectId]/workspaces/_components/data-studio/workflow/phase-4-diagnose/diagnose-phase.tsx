"use client";

import { useMemo, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, ClipboardCheck, ListChecks, RefreshCw, Scale } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useApiQuery } from "@/hooks/use-api";
import { useDswJob } from "@/hooks/use-dsw-job";
import {
  dswCardsKey,
  dswCoverageKey,
  dswCritiqueKey,
  invalidateDswWorkspace,
  useDswFindingsQuery,
} from "@/hooks/use-dsw-workflow";
import { type ChecksJobResult, dswFindingsCoverageCardsCritique, dswProgressPhase } from "@/lib/api/services/dsw";

import type { StudioInlineError } from "../../data-studio-errors";
import { StudioErrorAlert } from "../../studio-error-alert";
import type { WorkflowPhaseProps } from "../types";
import { CleanConditionsCard } from "./clean-conditions-card";
import { CoveragePanel } from "./coverage-panel";
import { CritiquePanel } from "./critique-panel";
import {
  deriveCleanConditions,
  describeDiagnoseError,
  isProblemFinding,
  mergeFindingsWithHistory,
  summarizeCoverage,
  summarizeCritique,
} from "./diagnose-model";
import { FindingsPanel } from "./findings-panel";

const numFmt = new Intl.NumberFormat("en-US");

const SILENT_DSW_CODES = [
  "DATA_REFUSED",
  "NOT_SEALED",
  "DATASET_FILE_MISSING",
  "PARENT_UNREADABLE",
  "NOT_FOUND",
] as const;

type DiagnoseTab = "findings" | "coverage" | "critique";

export function DiagnosePhase({
  project,
  workspace,
  canWrite,
  progress,
  handoff,
  datasetInfo,
  onSelectPhase,
  onOpenAddData,
}: WorkflowPhaseProps) {
  const projectId = project.id;
  const queryClient = useQueryClient();
  const checked = Boolean(progress.clean_version);
  const platformVersionId = datasetInfo?.versionId ?? null;

  const understandItem = progress.phases.find((p) => p.key === "understand");
  const declaredOutcome =
    typeof understandItem?.outcome === "string" && understandItem.outcome
      ? understandItem.outcome
      : (handoff?.outcome ?? null);

  const findingsQuery = useDswFindingsQuery(projectId, workspace.id, checked);
  const rawFindings = findingsQuery.data ?? [];
  const hasAgentFindings = rawFindings.some((f) => f.source === "agent");
  const hasRejectedFindings = rawFindings.some((f) => f.source === "rejected");

  const agentHistoryQuery = useDswFindingsQuery(projectId, workspace.id, checked && hasAgentFindings, "agent");
  const rejectedHistoryQuery = useDswFindingsQuery(projectId, workspace.id, checked && hasRejectedFindings, "rejected");

  const cardsQuery = useApiQuery(
    dswCardsKey(projectId, workspace.id),
    async (signal) => (await dswFindingsCoverageCardsCritique.getCards(projectId, workspace.id, signal)).data,
    {
      enabled: checked && Boolean(projectId && workspace.id),
      silentErrorCodes: SILENT_DSW_CODES,
      refetchOnWindowFocus: false,
    },
  );

  const coverageQuery = useApiQuery(
    dswCoverageKey(projectId, workspace.id),
    async (signal) => (await dswFindingsCoverageCardsCritique.getCoverage(projectId, workspace.id, signal)).data,
    {
      enabled: checked && Boolean(projectId && workspace.id),
      silentErrorCodes: SILENT_DSW_CODES,
      refetchOnWindowFocus: false,
    },
  );

  const critiqueQuery = useApiQuery(
    dswCritiqueKey(projectId, workspace.id),
    async (signal) => (await dswFindingsCoverageCardsCritique.getCritique(projectId, workspace.id, signal)).data,
    {
      enabled: checked && Boolean(projectId && workspace.id),
      silentErrorCodes: SILENT_DSW_CODES,
      refetchOnWindowFocus: false,
      refetchInterval: (query) => (query.state.data?.state === "running" ? 3000 : false),
    },
  );

  const [activeTab, setActiveTab] = useState<DiagnoseTab>("findings");

  // "Run checks again" async job
  const checksJob = useDswJob<ChecksJobResult>(projectId, workspace.id, { label: "Checks" });
  const [checksError, setChecksError] = useState<StudioInlineError | null>(null);
  const [lastCheckResult, setLastCheckResult] = useState<ChecksJobResult | null>(null);

  const mergedFindings = useMemo(
    () => mergeFindingsWithHistory(rawFindings, agentHistoryQuery.data, rejectedHistoryQuery.data),
    [agentHistoryQuery.data, rawFindings, rejectedHistoryQuery.data],
  );

  const effectiveCoverage = coverageQuery.data ?? progress.coverage ?? undefined;

  const activeProblemFindings = useMemo(
    () => mergedFindings.filter((f) => isProblemFinding(f) && f.source !== "rejected"),
    [mergedFindings],
  );
  const unclassifiedCount = useMemo(
    () => activeProblemFindings.filter((f) => f.status === "unknown").length,
    [activeProblemFindings],
  );

  const cleanConditions = useMemo(
    () =>
      deriveCleanConditions({
        progress,
        findings: mergedFindings,
        coverage: effectiveCoverage,
        handoff,
      }),
    [effectiveCoverage, handoff, mergedFindings, progress],
  );

  const coverageSummary = useMemo(() => summarizeCoverage(effectiveCoverage), [effectiveCoverage]);
  const critiqueSummary = useMemo(() => summarizeCritique(critiqueQuery.data), [critiqueQuery.data]);

  const handleRerunChecks = async () => {
    if (!canWrite || !platformVersionId || checksJob.isRunning) return;
    setChecksError(null);
    setLastCheckResult(null);
    try {
      const result = await checksJob.start(() =>
        dswProgressPhase.runChecks(projectId, workspace.id, {
          dataset_version_id: platformVersionId,
          outcome: declaredOutcome,
        }),
      );
      setLastCheckResult(result);
      await invalidateDswWorkspace(queryClient, projectId, workspace.id);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setChecksError(describeDiagnoseError(error, { area: "checks", projectId, datasetId: datasetInfo?.datasetId }));
    }
  };

  const handleErrorAction = (action: { kind: string }) => {
    if (action.kind === "choose_data") {
      onOpenAddData("library");
    } else if (action.kind === "retry") {
      void findingsQuery.refetch();
      void cardsQuery.refetch();
      void coverageQuery.refetch();
      void critiqueQuery.refetch();
    }
  };

  if (!checked) {
    return (
      <Card>
        <CardContent className="py-8">
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>No checks run yet</EmptyTitle>
              <EmptyDescription>
                Load a dataset version and run the check suite in Intake before diagnosing findings, inspecting the
                coverage card, or running independent critique.
              </EmptyDescription>
            </EmptyHeader>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {canWrite && (
                <Button type="button" size="sm" onClick={() => onOpenAddData("library")}>
                  Load dataset
                </Button>
              )}
              <Button type="button" size="sm" variant="outline" onClick={() => onSelectPhase("intake")}>
                Go to Intake
              </Button>
            </div>
          </Empty>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Top action bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {unclassifiedCount > 0 ? (
            <Badge variant="outline" className="border-amber-600/35 bg-amber-500/15 text-amber-900 dark:text-amber-200">
              {unclassifiedCount} of {activeProblemFindings.length} problem
              {activeProblemFindings.length === 1 ? "" : "s"} unclassified
            </Badge>
          ) : (
            <Badge
              variant="outline"
              className="border-emerald-600/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300"
            >
              All {activeProblemFindings.length} active problem{activeProblemFindings.length === 1 ? "" : "s"}{" "}
              classified
            </Badge>
          )}

          {critiqueSummary.openUndecided > 0 && (
            <Badge variant="outline" className="border-amber-600/35 bg-amber-500/15 text-amber-900 dark:text-amber-200">
              {critiqueSummary.openUndecided} critique disagreement
              {critiqueSummary.openUndecided === 1 ? "" : "s"} open
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canWrite && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!platformVersionId || checksJob.isRunning}
              onClick={() => void handleRerunChecks()}
            >
              {checksJob.isRunning ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
              {checksJob.isRunning ? "Running checks…" : "Run checks again"}
            </Button>
          )}
          <Button type="button" size="sm" variant="secondary" onClick={() => onSelectPhase("treat")}>
            Treat errors
            <ArrowRight data-icon="inline-end" />
          </Button>
        </div>
      </div>

      {checksJob.isRunning && (
        <div role="status" className="flex items-center gap-2 rounded-lg border bg-sky-500/10 px-3 py-2 text-xs">
          <Spinner />
          <span className="text-sky-900 dark:text-sky-200">
            Check suite job {checksJob.state.job?.id ? `(${checksJob.state.job.id.slice(0, 8)}…)` : ""} is{" "}
            {checksJob.state.phase === "submitting" ? "starting" : "running"}…
          </span>
        </div>
      )}

      {lastCheckResult && (
        <Alert className="border-emerald-500/35 bg-emerald-500/10">
          <CheckCircle2 className="text-emerald-700 dark:text-emerald-300" />
          <AlertTitle className="text-emerald-950 dark:text-emerald-100">Check suite completed</AlertTitle>
          <AlertDescription className="text-emerald-900/90 text-xs dark:text-emerald-200/90">
            Found {numFmt.format(lastCheckResult.findings)} issue{lastCheckResult.findings === 1 ? "" : "s"} (
            {numFmt.format(lastCheckResult.skipped)} skipped, {numFmt.format(lastCheckResult.looks)} looks).
          </AlertDescription>
        </Alert>
      )}

      {checksError && <StudioErrorAlert error={checksError} onAction={handleErrorAction} />}

      {/* 5 Clean-data conditions proximity card */}
      <CleanConditionsCard conditions={cleanConditions} progress={progress} onSelectPhase={onSelectPhase} />

      {/* Main Diagnose Workspace Tabs */}
      <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as DiagnoseTab)} className="gap-3">
        <div className="overflow-x-auto pb-0.5">
          <TabsList className="w-fit">
            <TabsTrigger value="findings" className="gap-1.5 px-3 text-xs">
              <ListChecks className="size-3.5" aria-hidden="true" />
              <span>Findings</span>
              <Badge
                variant={unclassifiedCount > 0 ? "outline" : "secondary"}
                className={
                  unclassifiedCount > 0
                    ? "border-amber-600/35 bg-amber-500/15 font-mono text-[10px] text-amber-900 dark:text-amber-200"
                    : "font-mono text-[10px]"
                }
              >
                {unclassifiedCount > 0 ? `${unclassifiedCount} open` : activeProblemFindings.length}
              </Badge>
            </TabsTrigger>

            <TabsTrigger value="coverage" className="gap-1.5 px-3 text-xs">
              <ClipboardCheck className="size-3.5" aria-hidden="true" />
              <span>Coverage card</span>
              {coverageSummary.total > 0 && (
                <Badge
                  variant={coverageSummary.unchecked > 0 ? "outline" : "secondary"}
                  className={
                    coverageSummary.unchecked > 0
                      ? "border-amber-600/35 bg-amber-500/15 font-mono text-[10px] text-amber-900 dark:text-amber-200"
                      : "font-mono text-[10px]"
                  }
                >
                  {coverageSummary.checked}/{coverageSummary.total}
                </Badge>
              )}
            </TabsTrigger>

            <TabsTrigger value="critique" className="gap-1.5 px-3 text-xs">
              <Scale className="size-3.5" aria-hidden="true" />
              <span>Independent critique</span>
              {critiqueSummary.state === "running" && (
                <Badge
                  variant="outline"
                  className="border-sky-600/35 bg-sky-500/15 font-mono text-[10px] text-sky-800 dark:text-sky-200"
                >
                  Running
                </Badge>
              )}
              {critiqueSummary.state === "done" && critiqueSummary.openUndecided > 0 && (
                <Badge
                  variant="outline"
                  className="border-amber-600/35 bg-amber-500/15 font-mono text-[10px] text-amber-900 dark:text-amber-200"
                >
                  {critiqueSummary.openUndecided} open
                </Badge>
              )}
              {critiqueSummary.state === "stale" && (
                <Badge
                  variant="outline"
                  className="border-amber-600/35 bg-amber-500/15 font-mono text-[10px] text-amber-900 dark:text-amber-200"
                >
                  Stale
                </Badge>
              )}
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="findings">
          <FindingsPanel
            findings={mergedFindings}
            cards={cardsQuery.data}
            isLoading={findingsQuery.isPending}
            isError={findingsQuery.isError}
            error={findingsQuery.error}
            projectId={projectId}
            workspaceId={workspace.id}
            datasetId={datasetInfo?.datasetId}
            canWrite={canWrite}
            onErrorAction={handleErrorAction}
          />
        </TabsContent>

        <TabsContent value="coverage">
          <CoveragePanel
            coverage={effectiveCoverage}
            isLoading={coverageQuery.isPending && !effectiveCoverage}
            isError={coverageQuery.isError && !effectiveCoverage}
            error={coverageQuery.error}
            projectId={projectId}
            datasetId={datasetInfo?.datasetId}
            onErrorAction={handleErrorAction}
          />
        </TabsContent>

        <TabsContent value="critique">
          <CritiquePanel
            critique={critiqueQuery.data}
            isLoading={critiqueQuery.isPending}
            isError={critiqueQuery.isError}
            error={critiqueQuery.error}
            projectId={projectId}
            workspaceId={workspace.id}
            datasetId={datasetInfo?.datasetId}
            canWrite={canWrite}
            onErrorAction={handleErrorAction}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
