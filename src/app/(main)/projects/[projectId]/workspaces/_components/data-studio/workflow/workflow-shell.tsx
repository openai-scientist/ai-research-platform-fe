"use client";

import Link from "next/link";

import { AlertCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { WorkspaceDatasetInfo } from "@/hooks/use-data-studio";
import type { DataHandoffDocument, DataJob, DataProgressResponse, VersionSchema } from "@/lib/api/services/dsw";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";

import type { AddDataTab, LoadWorkspaceSelection } from "../add-data-dialog";
import { datasetDetailHref, datasetsListHref, type StudioInlineError } from "../data-studio-errors";
import { StudioErrorAlert } from "../studio-error-alert";
import { WorkflowPhaseNavigator } from "./phase-navigator";
import { deriveAllPhaseStatuses, PHASE_META_BY_NUMBER } from "./phase-status";
import { PHASE_COMPONENTS } from "./phases";
import { WorkflowSceneHeader } from "./scene-header";
import type { WorkflowPhaseNumber } from "./types";

export function WorkflowShellSkeleton() {
  return (
    <div role="status" aria-label="Loading workflow" className="flex min-h-0 flex-1 flex-col md:flex-row">
      <div className="hidden w-60 shrink-0 flex-col gap-2 border-r p-3 md:flex">
        <Skeleton className="h-5 w-28" />
        <Skeleton className="h-12 w-full rounded-lg" />
        <Skeleton className="h-12 w-full rounded-lg" />
        <Skeleton className="h-12 w-full rounded-lg" />
        <Skeleton className="h-12 w-full rounded-lg" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-4 p-5">
        <Skeleton className="h-16 w-full max-w-2xl" />
        <Skeleton className="h-44 w-full rounded-xl" />
        <Skeleton className="h-44 w-full rounded-xl" />
      </div>
    </div>
  );
}

export function WorkflowShell({
  project,
  workspace,
  canWrite,
  progress,
  progressLoading,
  broken,
  brokenMessage,
  checksError,
  onChecksErrorAction,
  selectedPhase,
  onSelectPhase,
  handoff,
  handoffLoading,
  datasetInfo,
  datasetInfoLoading,
  schema,
  schemaLoading,
  onOpenAddData,
  onOpenSeal,
  onRunChecks,
  checkingJob,
  isChecking,
}: {
  project: ProjectItem;
  workspace: ProjectWorkspace;
  canWrite: boolean;
  progress: DataProgressResponse | undefined;
  progressLoading: boolean;
  broken: boolean;
  brokenMessage: string | null;
  checksError: StudioInlineError | null;
  onChecksErrorAction: (action: { kind: string }) => void;
  selectedPhase: WorkflowPhaseNumber;
  onSelectPhase: (phase: WorkflowPhaseNumber) => void;
  handoff: DataHandoffDocument | undefined;
  handoffLoading: boolean;
  datasetInfo: WorkspaceDatasetInfo | undefined;
  datasetInfoLoading: boolean;
  schema: VersionSchema | undefined;
  schemaLoading: boolean;
  onOpenAddData: (tab?: AddDataTab) => void;
  onOpenSeal: () => void;
  onRunChecks: (selection: LoadWorkspaceSelection) => Promise<void>;
  checkingJob: DataJob | null;
  isChecking: boolean;
}) {
  if (progressLoading && !progress && !broken) {
    return <WorkflowShellSkeleton />;
  }

  if (broken) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3.5 px-6 py-10 text-center">
        <span className="grid size-10 place-items-center rounded-full bg-destructive/10 text-destructive ring-1 ring-destructive/30">
          <AlertCircle className="size-5" aria-hidden="true" />
        </span>
        <b className="font-semibold text-base text-foreground">Dataset file missing</b>
        <p className="max-w-md text-muted-foreground text-xs leading-relaxed">
          {brokenMessage ?? "The file of this dataset version is no longer in storage; upload it again."}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button asChild size="sm" variant="destructive">
            <Link
              href={
                datasetInfo?.datasetId
                  ? datasetDetailHref(project.id, datasetInfo.datasetId)
                  : datasetsListHref(project.id)
              }
            >
              Upload again
            </Link>
          </Button>
          {canWrite && (
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenAddData("library")}>
              Change data
            </Button>
          )}
        </div>
      </div>
    );
  }

  if (!progress) {
    return <WorkflowShellSkeleton />;
  }

  const states = deriveAllPhaseStatuses(progress);
  const selectedMeta = PHASE_META_BY_NUMBER[selectedPhase];
  const selectedState = states[selectedPhase - 1];
  const selectedItem = progress.phases.find((item) => item.key === selectedMeta.key) ?? null;
  const PhaseComponent = PHASE_COMPONENTS[selectedPhase];

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
      <WorkflowPhaseNavigator selectedPhase={selectedPhase} states={states} onSelectPhase={onSelectPhase} />

      <main
        aria-label={`Phase ${selectedPhase}: ${selectedMeta.title}`}
        className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain bg-muted/20"
      >
        <div className="mx-auto flex w-full min-w-0 max-w-5xl flex-col gap-5 px-4 py-5 pb-12 sm:px-6">
          {checksError && <StudioErrorAlert error={checksError} onAction={onChecksErrorAction} />}

          <WorkflowSceneHeader meta={selectedMeta} state={selectedState} goalOverride={selectedItem?.goal} />

          <PhaseComponent
            project={project}
            workspace={workspace}
            canWrite={canWrite}
            progress={progress}
            phaseItem={selectedItem}
            phaseState={selectedState}
            handoff={handoff}
            handoffLoading={handoffLoading}
            datasetInfo={datasetInfo}
            datasetInfoLoading={datasetInfoLoading}
            schema={schema}
            schemaLoading={schemaLoading}
            onSelectPhase={onSelectPhase}
            onOpenAddData={onOpenAddData}
            onOpenSeal={onOpenSeal}
            onRunChecks={onRunChecks}
            checkingJob={checkingJob}
            isChecking={isChecking}
          />
        </div>
      </main>
    </div>
  );
}
