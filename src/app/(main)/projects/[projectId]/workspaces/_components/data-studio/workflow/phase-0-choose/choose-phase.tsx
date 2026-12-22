"use client";

import { useDeferredValue, useMemo, useState } from "react";

import Link from "next/link";

import { cn } from "cn";
import { ArrowRight, CheckCircle2, Eye, Plug, Search, Table2, Upload } from "lucide-react";
import { useReducedMotion } from "motion/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useInfiniteDatasets } from "@/hooks/use-datasets-query";
import { type DatasetItem, datasetApproval } from "@/lib/api/services/fetch-datasets";
import { versionColumnCount } from "@/lib/dataset-version-size";

import { dataSteps, StudioStepPage } from "../../../studio-steps";
import type { LoadWorkspaceSelection } from "../../add-data-dialog";
import { datasetDetailHref } from "../../data-studio-errors";
import { DatasetPreview } from "../../setup-dataset-preview";
import { deriveLiveChoreography, FollowAgentBanner, LiveWorkstreamBanner } from "../../sheet/live-agent-choreography";
import { dswTone } from "../../studio-tone";
import type { LiveThinkingStep, TimelineActor } from "../../timeline-reducer";
import { WORKFLOW_PHASES } from "../phase-status";
import type { DerivedPhaseState, WorkflowPhaseKey, WorkflowPhaseProps } from "../types";
import { ConfigureDatasetDialog } from "./configure-dataset-dialog";

const numFmt = new Intl.NumberFormat("en-US");

function formatDatasetMeta(dataset: DatasetItem): string {
  const v = dataset.latest_version;
  if (!v) return "No version uploaded yet";
  const parts: string[] = [];
  if (typeof v.row_count === "number") parts.push(`${numFmt.format(v.row_count)} rows`);
  if (versionColumnCount(v) > 0) parts.push(`${numFmt.format(versionColumnCount(v))} columns`);
  const ext = v.original_filename?.split(".").pop()?.toUpperCase();
  if (ext && ext.length <= 5) parts.push(ext);
  else if (v.source_type) parts.push(v.source_type);
  parts.push(`v${v.version_number}`);
  return parts.join(" · ");
}

/**
 * Phase 01 — Choose (`choose`):
 * Select a project dataset, upload a file, or connect a data source.
 */
type ChooseProps = WorkflowPhaseProps & {
  phaseStates: readonly DerivedPhaseState[];
  homeHref?: string;
  activeActor?: TimelineActor | null;
  activeLiveStep?: LiveThinkingStep | null;
  workingPhase?: WorkflowPhaseKey | null;
  onFollowAgent?: (targetPhase?: WorkflowPhaseKey) => void;
};

export function ChoosePhase({
  homeHref,
  project,
  canWrite,
  phaseStates,
  progress,
  datasetInfo,
  onSelectPhase,
  onOpenAddData,
  onRunChecks,
  isChecking,
  agentBusy = false,
  activeActor = null,
  activeLiveStep = null,
  workingPhase = null,
  onFollowAgent,
}: ChooseProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [projectSearch, setProjectSearch] = useState("");
  const deferredSearch = useDeferredValue(projectSearch.trim());
  const [compare, setCompare] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{
    selection: LoadWorkspaceSelection;
    dataset?: DatasetItem;
  } | null>(null);
  const [configureTarget, setConfigureTarget] = useState<LoadWorkspaceSelection | null>(null);

  const datasetsQuery = useInfiniteDatasets(project.id, {
    pageSize: 20,
    filters: deferredSearch ? { q: deferredSearch } : undefined,
    enabled: Boolean(project.id),
    silentErrorCodes: ["FORBIDDEN", "NOT_FOUND"],
  });
  const projectDatasets = datasetsQuery.datasets;
  const totalProjectDatasets = datasetsQuery.totalItems ?? projectDatasets.length;

  const checked = Boolean(progress.clean_version);
  const liveWorking = Boolean(agentBusy) || Boolean(isChecking);
  const liveChoreography = useMemo(
    () =>
      deriveLiveChoreography({
        activePhase: "choose",
        working: liveWorking,
        activeLiveStep,
        activeActor,
        fallbackAction: isChecking
          ? `Loading & checking ${datasetInfo?.datasetName ?? datasetInfo?.filename ?? "dataset"}`
          : "Preparing dataset intake",
        columns: [],
      }),
    [activeActor, activeLiveStep, datasetInfo?.datasetName, datasetInfo?.filename, isChecking, liveWorking],
  );
  const shouldShowFollowBanner = liveWorking && checked && Boolean(workingPhase) && workingPhase !== "choose";
  const workingPhaseLabel = workingPhase
    ? (WORKFLOW_PHASES.find((phase) => phase.key === workingPhase)?.shortTitle ?? workingPhase)
    : "Intake";

  const handleUseProjectDataset = (dataset: DatasetItem) => {
    const v = dataset.latest_version;
    if (!v || !canWrite || isChecking) return;
    setConfigureTarget({
      datasetId: dataset.id,
      datasetName: dataset.name,
      versionId: v.id,
      versionNumber: v.version_number,
      sourceType: v.source_type,
      outcome: null,
      rowCount: v.row_count,
      columnCount: v.column_names.length,
      columnNames: v.column_names,
    });
  };

  const liveBanner = liveWorking ? (
    shouldShowFollowBanner ? (
      <FollowAgentBanner
        choreography={liveChoreography}
        workingPhaseLabel={workingPhaseLabel}
        onFollow={() => {
          if (onFollowAgent) onFollowAgent(workingPhase ?? undefined);
          else if (workingPhase) onSelectPhase(workingPhase);
        }}
        reducedMotion={reducedMotion}
      />
    ) : (
      <LiveWorkstreamBanner choreography={liveChoreography} reducedMotion={reducedMotion} />
    )
  ) : null;

  if (checked && homeHref) {
    return (
      <StudioStepPage
        steps={dataSteps(phaseStates)}
        onSelect={onSelectPhase}
        active="choose"
        title={datasetInfo?.datasetName ?? datasetInfo?.filename ?? "Current dataset"}
        detail={datasetInfo?.versionNumber != null ? "v" + datasetInfo.versionNumber : undefined}
        purpose="Start a new run from Home to work with a different dataset."
      >
        {liveBanner}
        <div>
          <Button asChild variant="outline">
            <Link href={homeHref}>Workspace home</Link>
          </Button>
        </div>
      </StudioStepPage>
    );
  }
  return (
    <StudioStepPage
      steps={dataSteps(phaseStates)}
      onSelect={onSelectPhase}
      active="choose"
      title="Select project dataset"
      purpose="Pick a dataset from this project, upload a file, or connect a data source."
    >
      {liveBanner}
      <section data-dsw-reveal="selection" className="relative">
        {isChecking ? (
          <div
            role="status"
            aria-live="polite"
            className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sky-500/10 px-3.5 py-2.5 text-xs ring-1 ring-sky-500/25"
          >
            <span className="flex min-w-0 items-center gap-2 font-medium text-sky-900 dark:text-sky-200">
              <Spinner className="size-3.5 shrink-0" />
              <span className="truncate">
                Loading &amp; checking {datasetInfo?.datasetName ?? datasetInfo?.filename ?? "dataset"}…
              </span>
            </span>
            <span className="shrink-0 text-muted-foreground text-xs">Stay here to confirm before moving to Step 2</span>
          </div>
        ) : (
          checked && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-500/10 px-3.5 py-2.5 text-xs ring-1 ring-emerald-500/25">
              <span className="flex min-w-0 items-center gap-2 font-medium text-emerald-800 dark:text-emerald-200">
                <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  Loaded: {datasetInfo?.datasetName ?? datasetInfo?.filename ?? "Workspace dataset"}
                  {datasetInfo?.versionNumber !== null && datasetInfo?.versionNumber !== undefined
                    ? ` · v${datasetInfo.versionNumber}`
                    : ""}
                </span>
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                {datasetInfo?.datasetId && datasetInfo?.versionId && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      setPreviewTarget({
                        selection: {
                          datasetId: datasetInfo.datasetId as string,
                          datasetName: datasetInfo.datasetName ?? datasetInfo.filename ?? "Workspace dataset",
                          versionId: datasetInfo.versionId as string,
                          versionNumber: datasetInfo.versionNumber ?? 1,
                          sourceType: datasetInfo.sourceType ?? "upload",
                          outcome: null,
                          rowCount: datasetInfo.rows ?? null,
                          columnCount: datasetInfo.columns ?? null,
                        },
                      })
                    }
                    className="shrink-0 whitespace-nowrap bg-background/80"
                  >
                    <Eye data-icon="inline-start" className="size-3.5" />
                    Preview
                  </Button>
                )}
                <Button
                  type="button"
                  size="xs"
                  onClick={() => onSelectPhase("intake")}
                  className="shrink-0 whitespace-nowrap"
                >
                  Continue to Step 2: Intake
                  <ArrowRight data-icon="inline-end" />
                </Button>
              </div>
            </div>
          )
        )}

        {!canWrite && (
          <p className="mt-3 text-muted-foreground text-xs">
            Read-only access: a project writer can select a dataset from this project.
          </p>
        )}
      </section>

      {/* Already in this project */}
      <section id="choose-project-data" className="mt-5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-baseline gap-2">
            <h2 className="font-semibold text-foreground text-sm">Already in this project</h2>
            <span className="text-muted-foreground text-xs tabular-nums">
              {datasetsQuery.isPending
                ? "Loading…"
                : `${totalProjectDatasets} ${totalProjectDatasets === 1 ? "dataset" : "datasets"}`}
            </span>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {projectDatasets.length > 1 && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                aria-pressed={compare}
                onClick={() => setCompare(!compare)}
              >
                {compare ? "Hide comparison" : "Compare fields"}
              </Button>
            )}
            {canWrite && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={isChecking}
                  onClick={() => onOpenAddData("upload")}
                >
                  <Upload data-icon="inline-start" className={dswTone.dataIcon} />
                  Upload file
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={isChecking}
                  onClick={() => onOpenAddData("connection")}
                >
                  <Plug data-icon="inline-start" className={dswTone.dataIcon} />
                  Connect
                </Button>
              </>
            )}
          </div>
        </div>

        {(projectDatasets.length > 0 || projectSearch.length > 0) && (
          <div className="relative mt-3">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={projectSearch}
              onChange={(event) => setProjectSearch(event.target.value)}
              placeholder="Search project datasets…"
              aria-label="Search project datasets"
              className="h-8 pl-8 text-xs"
            />
          </div>
        )}

        {datasetsQuery.isPending ? (
          <div className="mt-3 flex flex-col gap-3" role="status" aria-label="Loading project datasets">
            <Skeleton className="h-12 w-full rounded-lg" />
            <Skeleton className="h-12 w-full rounded-lg" />
          </div>
        ) : datasetsQuery.isError ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => void datasetsQuery.refetch()}
          >
            Couldn’t load datasets. Retry
          </Button>
        ) : projectDatasets.length === 0 ? (
          <p className="mt-3 text-muted-foreground text-xs">
            {deferredSearch ? `No datasets matching "${deferredSearch}".` : "No datasets in this project yet."}
          </p>
        ) : (
          <>
            <ul className="mt-3 divide-y overflow-hidden rounded-xl border bg-card">
              {projectDatasets.map((dataset) => {
                const version = dataset.latest_version;
                const approval = datasetApproval(dataset);
                const isLocal = version?.storage === "local";
                const isApproved = approval.status === "approved";
                const ready = Boolean(version && !isLocal && isApproved);
                let statusText = "● Ready";
                let statusClass = "text-emerald-700 dark:text-emerald-400";
                if (!version) {
                  statusText = "● File missing";
                  statusClass = "text-destructive";
                } else if (isLocal) {
                  statusText = "● Local only";
                  statusClass = "text-amber-700 dark:text-amber-400";
                } else if (!isApproved) {
                  statusText = approval.status === "rejected" ? "● Rejected" : "● Pending approval";
                  statusClass =
                    approval.status === "rejected" ? "text-destructive" : "text-amber-700 dark:text-amber-400";
                }

                return (
                  <li
                    key={dataset.id}
                    data-dsw-reveal={dataset.id}
                    className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-3 p-3 transition-colors hover:bg-muted/30"
                  >
                    <span className={`grid size-7 place-items-center rounded-md border ${dswTone.data}`}>
                      <Table2 className="size-3.5" aria-hidden="true" />
                    </span>
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        type="button"
                        disabled={!version || compare}
                        className="h-auto w-fit max-w-full justify-start truncate px-0 py-0 text-left font-medium text-sm hover:bg-transparent enabled:hover:underline"
                        title={dataset.name}
                        aria-expanded={compare || expandedId === dataset.id}
                        onClick={() => setExpandedId(expandedId === dataset.id ? null : dataset.id)}
                      >
                        {dataset.name}
                      </Button>
                      <span className="text-muted-foreground text-xs">{formatDatasetMeta(dataset)}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className={cn("hidden whitespace-nowrap text-xs sm:inline", statusClass)}>
                        {statusText}
                      </span>
                      {ready && version && (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() =>
                            setPreviewTarget({
                              dataset,
                              selection: {
                                datasetId: dataset.id,
                                datasetName: dataset.name,
                                versionId: version.id,
                                versionNumber: version.version_number,
                                sourceType: version.source_type,
                                outcome: null,
                                rowCount: version.row_count,
                                columnCount: version.column_names.length,
                                columnNames: version.column_names,
                              },
                            })
                          }
                          className="h-7.5 whitespace-nowrap px-2.5 text-xs"
                        >
                          <Eye data-icon="inline-start" className="size-3.5" />
                          Preview
                        </Button>
                      )}
                      {ready ? (
                        <Button
                          type="button"
                          size="xs"
                          disabled={!canWrite || isChecking || agentBusy}
                          onClick={() => handleUseProjectDataset(dataset)}
                          className="h-7.5 whitespace-nowrap px-3 text-xs"
                        >
                          Use dataset
                        </Button>
                      ) : (
                        <Button
                          asChild
                          size="xs"
                          variant="outline"
                          className="h-7.5 whitespace-nowrap border-destructive/40 px-3 text-destructive text-xs hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Link href={datasetDetailHref(project.id, dataset.id)}>Upload again</Link>
                        </Button>
                      )}
                    </div>
                    {version && (compare || expandedId === dataset.id) && (
                      <div className="col-span-full flex max-h-32 flex-wrap gap-1 overflow-y-auto border-t pt-2">
                        {version.column_names.length ? (
                          version.column_names.map((name) => (
                            <Badge key={name} variant="secondary">
                              {name}
                            </Badge>
                          ))
                        ) : (
                          <span className="text-muted-foreground text-xs">Field names unavailable</span>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            {datasetsQuery.hasNextPage && (
              <div className="mt-3 flex items-center justify-between gap-3">
                <span className="text-muted-foreground text-xs tabular-nums">
                  Showing {projectDatasets.length} of {totalProjectDatasets} datasets
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={datasetsQuery.isFetchingNextPage}
                  onClick={() => void datasetsQuery.loadMore()}
                >
                  {datasetsQuery.isFetchingNextPage ? "Loading more…" : "Load more"}
                </Button>
              </div>
            )}
          </>
        )}
      </section>

      <Dialog open={previewTarget !== null} onOpenChange={(open) => !open && setPreviewTarget(null)}>
        <DialogContent className="flex h-[80dvh] max-h-[85dvh] flex-col gap-3 sm:max-w-5xl">
          {previewTarget && (
            <>
              <DialogHeader className="shrink-0">
                <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
                  <DialogTitle className="flex min-w-0 items-center gap-2">
                    <Table2 className={`size-4 shrink-0 ${dswTone.dataIcon}`} aria-hidden="true" />
                    <span className="truncate">{previewTarget.selection.datasetName}</span>
                    <Badge variant="secondary" className={`shrink-0 font-mono text-[11px] ${dswTone.data}`}>
                      v{previewTarget.selection.versionNumber}
                    </Badge>
                  </DialogTitle>
                  {previewTarget.dataset && canWrite && (
                    <Button
                      type="button"
                      size="xs"
                      disabled={isChecking || agentBusy}
                      onClick={() => {
                        const ds = previewTarget.dataset;
                        setPreviewTarget(null);
                        if (ds) handleUseProjectDataset(ds);
                      }}
                    >
                      Use dataset
                    </Button>
                  )}
                </div>
                <DialogDescription>
                  {[
                    previewTarget.selection.rowCount !== null
                      ? `${numFmt.format(previewTarget.selection.rowCount)} rows`
                      : null,
                    previewTarget.selection.columnCount !== null
                      ? `${numFmt.format(previewTarget.selection.columnCount)} columns`
                      : null,
                    "Showing sample preview rows.",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </DialogDescription>
              </DialogHeader>
              <DatasetPreview projectId={project.id} selection={previewTarget.selection} sample={false} />
            </>
          )}
        </DialogContent>
      </Dialog>
      <ConfigureDatasetDialog
        projectId={project.id}
        selection={configureTarget}
        busy={isChecking || agentBusy}
        onOpenChange={(open) => {
          if (!open) setConfigureTarget(null);
        }}
        onPreview={(selection) => {
          const matchedDataset = projectDatasets.find((d) => d.id === selection.datasetId);
          setConfigureTarget(null);
          setPreviewTarget({ selection, dataset: matchedDataset });
        }}
        onConfirm={(configured) => {
          setConfigureTarget(null);
          void onRunChecks(configured);
        }}
      />
    </StudioStepPage>
  );
}
