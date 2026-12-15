"use client";

import { Suspense, useEffect, useRef, useState } from "react";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { Minimize2, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { ProjectItem } from "@/lib/api/services/fetch-project";

import { StudioNavigation } from "../studio-navigation";
import { workspacesUrl, workspaceUrl } from "../workspace-links";
import { DataStudio, DataStudioSkeleton } from "./data-studio";
import { FirstRunView } from "./first-run-view";
import { HandoffsView, SettingsView } from "./handoffs-settings-views";
import { NewRunSheet } from "./new-run-sheet";
import { RunHistoryView } from "./run-history-view";
import { SetupScreen } from "./setup-screen";
import { useDataWorkspaces } from "./use-data-workspaces";
import { useStartRun } from "./use-start-run";
import { useWorkspaceDataset } from "./use-workspace-dataset";
import { VersionsView } from "./versions-view";
import type { WorkflowPhaseKey } from "./workflow/types";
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
  const [activePhase, setActivePhase] = useState<WorkflowPhaseKey | null>(null);
  const [phaseRequest, setPhaseRequest] = useState<{ key: WorkflowPhaseKey; nonce: number } | null>(null);
  const draining = useRef(false);
  const [holdSetup, setHoldSetup] = useState(false);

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

  let view: WorkspaceView | null = openRun ? "run" : asked === "run" ? null : asked;
  if (summary && !summary.setupDone && view !== "setup" && !openRun) view = "setup";
  if (summary?.setupDone && view === "setup" && !holdSetup) view = null;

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

  // Landing: no explicit view, so go to the running run, else the latest, else the first-run page.
  const landing = summary && !summary.loading && view === null ? landingRun(summary.runs) : null;
  useEffect(() => {
    if (!summary || summary.loading || view !== null) return;
    router.replace(landing ? runUrl(base, landing, homeId) : `${home}?view=first`);
  }, [summary, view, landing, router, base, home, homeId]);

  let body: React.ReactNode;
  if (isPending && !summary) {
    body = <DataStudioSkeleton />;
  } else if (!summary) {
    body = (
      <div className="flex flex-1 items-center justify-center p-6">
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
    if (view === "run" && openRun) {
      content = (
        <Suspense fallback={<DataStudioSkeleton />}>
          <DataStudio
            key={openRun.run.id}
            project={project}
            userId={userId}
            workspace={openRun.run}
            homeWorkspace={summary.home}
            runLabel={`Run ${openRun.tag}`}
            runTitle={openRun.title}
            historyHref={`${home}?view=runs`}
            galleryHref={base}
            canWrite={canWrite}
            phaseRequest={phaseRequest}
            onActivePhase={setActivePhase}
          />
        </Suspense>
      );
    } else if (view === "setup" && params.get("steward") === "1") {
      content = (
        <Suspense fallback={<DataStudioSkeleton />}>
          <DataStudio
            key={`${summary.home.id}:steward`}
            project={project}
            userId={userId}
            workspace={summary.home}
            homeWorkspace={summary.home}
            runLabel="Setup"
            runTitle="Find a dataset with Steward"
            historyHref={`${home}?view=setup`}
            galleryHref={base}
            canWrite={canWrite}
          />
        </Suspense>
      );
    } else {
      if (view === "first") {
        content = <FirstRunView {...shared} canWrite={canWrite} />;
      } else if (view === "runs") {
        content = <RunHistoryView {...shared} />;
      } else if (view === "versions") {
        content = <VersionsView {...shared} />;
      } else if (view === "handoffs") {
        content = <HandoffsView {...shared} canWrite={canWrite} approveId={params.get("approve")} />;
      } else {
        content = <SettingsView {...shared} />;
      }
      content = (
        <div className="flex min-h-0 flex-1 flex-col">
          <header className="flex h-12 shrink-0 items-center gap-3 border-b px-4">
            <h1 className="font-medium">{TITLES[view]}</h1>
            <span className="min-w-0 truncate text-muted-foreground text-xs">{summary.name}</span>
            <span className="ml-auto flex items-center gap-2">
              {summary.setupDone && view !== "first" && canWrite && (
                <Button size="sm" onClick={() => setSheet(true)}>
                  <Plus data-icon="inline-start" />
                  New run
                </Button>
              )}
              <Button asChild variant="outline" size="icon-sm">
                <Link href={base} aria-label="Back to Data workspaces">
                  <Minimize2 />
                </Link>
              </Button>
            </span>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto bg-muted/20 p-4 md:p-6">{content}</div>
        </div>
      );
    }
    body = content;
  }

  if (summary && !summary.loading && view === "setup" && params.get("steward") !== "1") {
    return (
      <TooltipProvider>
        <section
          aria-label={`${summary.name} workspace setup`}
          data-workspace-studio=""
          className="fixed inset-0 z-50 flex min-h-0 flex-col overflow-hidden bg-background md:flex-row"
        >
          <SetupScreen
            project={project}
            userId={userId}
            canWrite={canWrite}
            summary={summary}
            summaries={summaries}
            dataset={dataset}
            onSealed={() => setHoldSetup(true)}
            onFinished={() => {
              setHoldSetup(false);
              router.replace(`${home}?view=first`);
            }}
            onAskSteward={() => router.push(`${home}?view=setup&steward=1`)}
          />
        </section>
      </TooltipProvider>
    );
  }

  return (
    <TooltipProvider>
      <section
        aria-label={summary ? `${summary.name} workspace` : "Data workspace"}
        data-workspace-studio=""
        className="fixed inset-0 z-50 flex min-h-0 flex-col overflow-hidden bg-background xl:flex-row"
      >
        {summary && (
          <StudioNavigation>
            <WorkspaceExplorer
              projectId={project.id}
              summary={summary}
              dataset={dataset.info?.datasetName ?? null}
              view={view ?? "runs"}
              openRun={openRun}
              activePhase={activePhase}
              queued={queued}
              canWrite={canWrite}
              onNewRun={() => setSheet(true)}
              onSelectPhase={(key) => setPhaseRequest({ key, nonce: Date.now() })}
            />
          </StudioNavigation>
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">{body}</div>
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
      </section>
    </TooltipProvider>
  );
}
