"use client";

import { Suspense, useEffect, useRef, useState } from "react";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { ProjectItem } from "@/lib/api/services/fetch-project";

import { StudioLayout } from "../studio-layout";
import { workspacesUrl, workspaceUrl } from "../workspace-links";
import { DataStudio, DataStudioSkeleton } from "./data-studio";
import { FirstRunView } from "./first-run-view";
import { HandoffDetailAside, HandoffsView, SettingsView } from "./handoffs-settings-views";
import { NewRunSheet } from "./new-run-sheet";
import { RunHistoryView, WorkspaceContractAside } from "./run-history-view";
import { useDataWorkspaces } from "./use-data-workspaces";
import { useStartRun } from "./use-start-run";
import { useWorkspaceDataset } from "./use-workspace-dataset";
import { type VersionAsideTab, VersionDetailAside, VersionsView } from "./versions-view";
import type { DerivedPhaseState, WorkflowPhaseKey } from "./workflow/types";
import { dequeueRun, useRunQueue } from "./workspace-adapter";
import { WorkspaceExplorer, type WorkspaceView } from "./workspace-explorer";
import { landingRun, runUrl } from "./workspace-model";

const VIEWS: readonly WorkspaceView[] = ["setup", "first", "run", "runs", "versions", "handoffs", "settings"];
const TITLES: Record<WorkspaceView, string> = {
  setup: "Set up this workspace",
  first: "Start the first run",
  run: "Run",
  runs: "Run history",
  versions: "Versions",
  handoffs: "Handoffs",
  settings: "Settings",
};

/**
 * A Data workspace in full screen: the workspace explorer on the left and one view in the centre. The project
 * sidebar is not shown. Opening a workspace lands on setup, the first-run page, or its running (else latest) run.
 */
export function WorkspaceShell({
  project,
  userId,
  canWrite,
  workspaceId,
}: {
  project: ProjectItem;
  userId: string;
  canWrite: boolean;
  /** The id in the URL: the workspace itself, or one of its run records. */
  workspaceId: string;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const { summaries, parents, isPending } = useDataWorkspaces(project.id);
  const homeId = parents.get(workspaceId) ?? workspaceId;
  const summary = summaries.find((item) => item.home.id === homeId);
  const dataset = useWorkspaceDataset(project.id, summary);
  const queueAll = useRunQueue(project.id);
  const queued = queueAll.filter((item) => item.workspaceId === homeId);
  const { start } = useStartRun(project.id);
  const [sheet, setSheet] = useState(false);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [versionAsideTab, setVersionAsideTab] = useState<VersionAsideTab>("inspect");
  const [selectedHandoffId, setSelectedHandoffId] = useState<string | null>(null);
  const draining = useRef(false);

  const base = workspacesUrl(project.id);
  const home = workspaceUrl(project.id, homeId);
  const viewParam = params.get("view");
  const asked = VIEWS.find((value) => value === viewParam) ?? null;
  const openRun = summary
    ? parents.has(workspaceId)
      ? (summary.runs.find((run) => run.run.id === workspaceId) ?? null)
      : asked === "run"
        ? (summary.runs.find((run) => run.legacy) ?? null)
        : null
    : null;

  let view: WorkspaceView | null = openRun
    ? "run"
    : asked === "run" && summary?.setupDone
      ? "run"
      : asked === "run"
        ? null
        : asked;
  if (summary && !summary.setupDone && view !== "setup" && !openRun) view = "setup";
  if (summary?.setupDone && view === "setup") view = null;
  if (summary?.setupDone && view === "first" && summary.runs.length > 0) view = null;

  // A queued run starts when no run of the workspace is active any more.
  const active = summary?.runs.some((run) => run.state === "active" || run.state === "waiting") ?? false;
  const next = queued[0];
  useEffect(() => {
    if (!summary || summary.loading || active || !next || !canWrite || draining.current || !next.versionId) return;
    draining.current = true;
    dequeueRun(project.id, next.id);
    void start({
      workspaceId: homeId,
      goal: next.goal,
      mode: next.mode,
      versionId: next.versionId,
      versionLabel: next.versionLabel,
    }).finally(() => {
      draining.current = false;
    });
  }, [summary, active, next, canWrite, homeId, project.id, start]);

  // Landing: no explicit view, so go to the running run, else the latest, else Run #001 directly.
  const landing = summary && !summary.loading && view === null ? landingRun(summary.runs) : null;
  useEffect(() => {
    if (!summary || summary.loading || view !== null) return;
    router.replace(landing ? runUrl(base, landing, homeId) : `${home}?view=run`);
  }, [summary, view, landing, router, base, home, homeId]);

  const renderSidebar = (
    activePhase: WorkflowPhaseKey | null,
    phaseStates?: readonly DerivedPhaseState[],
    onSelectPhase?: (key: WorkflowPhaseKey) => void,
  ) =>
    summary && (
      <WorkspaceExplorer
        projectId={project.id}
        summary={summary}
        dataset={dataset.info?.datasetName ?? null}
        view={view ?? "runs"}
        openRun={openRun}
        activePhase={activePhase}
        phaseStates={phaseStates}
        queued={queued}
        canWrite={canWrite}
        onNewRun={() => setSheet(true)}
        onSelectPhase={onSelectPhase}
      />
    );
  let body: React.ReactNode;
  if (isPending && !summary) {
    body = <DataStudioSkeleton />;
  } else if (!summary) {
    body = (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-background p-6">
        <Empty className="max-w-md border bg-card">
          <EmptyHeader>
            <EmptyTitle>Workspace not found</EmptyTitle>
            <EmptyDescription>It may have been removed, or it belongs to another project.</EmptyDescription>
          </EmptyHeader>
          <Button asChild variant="outline">
            <Link href={base}>Data workspaces</Link>
          </Button>
        </Empty>
      </div>
    );
  } else if (view === null || summary.loading) {
    body = <DataStudioSkeleton />;
  } else {
    const shared = { projectId: project.id, summary, dataset };
    let content: React.ReactNode = null;
    if (view === "run") {
      const targetWorkspace = openRun?.run ?? summary.home;
      content = (
        <Suspense fallback={<DataStudioSkeleton />}>
          <DataStudio
            renderSidebar={renderSidebar}
            key={targetWorkspace.id}
            project={project}
            userId={userId}
            workspace={targetWorkspace}
            homeWorkspace={summary.home}
            runLabel={openRun ? `Run ${openRun.tag}` : "Run #001"}
            runTitle={openRun ? openRun.title : "Initial data preparation"}
            historyHref={`${home}?view=runs`}
            galleryHref={base}
            canWrite={canWrite}
          />
        </Suspense>
      );
    } else if (view === "setup") {
      content = (
        <Suspense fallback={<DataStudioSkeleton />}>
          <DataStudio
            renderSidebar={renderSidebar}
            key={summary.home.id}
            project={project}
            userId={userId}
            workspace={summary.home}
            homeWorkspace={summary.home}
            runLabel="Setup"
            runTitle={summary.name}
            historyHref={`${home}?view=runs`}
            galleryHref={base}
            canWrite={canWrite}
          />
        </Suspense>
      );
    } else {
      const newRunAction = summary.setupDone && canWrite ? () => setSheet(true) : undefined;
      if (view === "first") {
        content = <FirstRunView {...shared} canWrite={canWrite} />;
      } else if (view === "runs") {
        content = <RunHistoryView {...shared} onNewRun={newRunAction} />;
      } else if (view === "versions") {
        content = (
          <VersionsView
            {...shared}
            selectedId={selectedVersionId}
            onSelect={setSelectedVersionId}
            asideTab={versionAsideTab}
            onAsideTabChange={setVersionAsideTab}
            onNewRun={newRunAction}
          />
        );
      } else if (view === "handoffs") {
        content = (
          <HandoffsView
            {...shared}
            canWrite={canWrite}
            approveId={params.get("approve")}
            selectedId={selectedHandoffId}
            onSelect={setSelectedHandoffId}
            onNewRun={newRunAction}
          />
        );
      } else {
        content = <SettingsView {...shared} canWrite={canWrite} />;
      }
      const workspaceAside =
        view === "versions" ? (
          <VersionDetailAside
            {...shared}
            selectedId={selectedVersionId}
            canWrite={canWrite}
            asideTab={versionAsideTab}
            onAsideTabChange={setVersionAsideTab}
          />
        ) : view === "handoffs" ? (
          <HandoffDetailAside {...shared} selectedId={selectedHandoffId} />
        ) : view === "runs" || view === "settings" ? (
          <WorkspaceContractAside {...shared} />
        ) : undefined;
      content = (
        <StudioLayout
          label={summary.name}
          sidebar={renderSidebar(null)}
          aside={workspaceAside}
          header={
            <>
              <Button
                asChild
                variant="ghost"
                size="xs"
                className="h-7 shrink-0 px-1.5 text-muted-foreground text-xs hover:text-foreground"
              >
                <Link href={base}>
                  <ChevronLeft data-icon="inline-start" className="size-3.5" />
                  <span className="max-sm:sr-only">Data workspaces</span>
                </Link>
              </Button>
              <span aria-hidden className="text-muted-foreground/60 text-xs">
                /
              </span>
              <h1 className="shrink-0 font-medium text-[13px]">{TITLES[view]}</h1>
              <span className="min-w-0 truncate text-muted-foreground text-xs">{summary.name}</span>
            </>
          }
        >
          <div className="min-h-0 flex-1 overflow-y-auto bg-background px-5 py-6 md:px-10 md:py-7">{content}</div>
        </StudioLayout>
      );
    }
    body = content;
  }

  return (
    <TooltipProvider>
      {body}
      {summary?.setupDone && (
        <NewRunSheet
          projectId={project.id}
          summary={summary}
          dataset={dataset}
          canWrite={canWrite}
          open={sheet}
          onOpenChange={setSheet}
        />
      )}
    </TooltipProvider>
  );
}
