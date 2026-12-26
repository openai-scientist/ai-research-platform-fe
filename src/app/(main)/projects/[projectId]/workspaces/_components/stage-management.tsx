"use client";

import { useEffect, useState } from "react";

import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { Layers, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { WorkspaceRunScopeProvider } from "@/hooks/use-data-run-scope";
import {
  useHswCanvas,
  useHswEvidence,
  useHswHandoff,
  useHswPhases,
  useHswProgress,
  useHswRuns,
} from "@/hooks/use-hsw-workflow";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import {
  defaultStageWorkspace,
  type ProjectWorkspace,
  WORKSPACE_KIND_INFO,
  type WorkspaceKind,
} from "@/lib/api/services/fetch-workspaces";
import { type StageRun, stageRuns } from "@/lib/api/services/stage-runs";

import { HandoffDetailDialog, HandoffsView, SettingsView } from "./data-studio/handoffs-settings-views";
import { useDataWorkspaces } from "./data-studio/use-data-workspaces";
import { useWorkspaceDataset } from "./data-studio/use-workspace-dataset";
import { type VersionAsideTab, VersionDetailAside, VersionsView } from "./data-studio/versions-view";
import { dataStory } from "./data-studio/workspace-lineage";
import type { WorkspaceSummary } from "./data-studio/workspace-model";
import { HswHandoffDetailDialog, HswHandoffsView, HswSettingsView } from "./question-studio/hsw-workspace-views";

type ManagementTab = "versions" | "handoffs" | "settings";

function ManagementSkeleton() {
  return (
    <div
      className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_27rem] 2xl:grid-cols-[minmax(0,1fr)_30rem]"
      role="status"
      aria-label="Loading stage management"
    >
      <div className="flex flex-col gap-3">
        <Skeleton className="h-12 w-full rounded-xl" />
        <Skeleton className="h-56 w-full rounded-xl" />
      </div>
      <Skeleton className="h-72 w-full rounded-xl" />
    </div>
  );
}

function DataOwner({
  projectId,
  summary,
  stageRunsList,
  tab,
  canWrite,
  approveId,
}: {
  projectId: string;
  summary: WorkspaceSummary;
  stageRunsList?: readonly StageRun[];
  tab: ManagementTab;
  canWrite: boolean;
  approveId?: string | null;
}) {
  const dataset = useWorkspaceDataset(projectId, summary);
  const [selected, setSelected] = useState<string | null>(null);
  const [asideTab, setAsideTab] = useState<VersionAsideTab>("inspect");
  const shared = { projectId, summary, dataset };

  if (tab === "settings") return <SettingsView {...shared} stageRunsList={stageRunsList} canWrite={canWrite} />;
  if (tab === "versions") {
    return (
      <div
        className={cn(
          "grid items-start gap-6",
          asideTab === "compare"
            ? "xl:grid-cols-[minmax(0,1fr)_34rem] 2xl:grid-cols-[minmax(0,1fr)_38rem]"
            : "xl:grid-cols-[minmax(0,1fr)_27rem] 2xl:grid-cols-[minmax(0,1fr)_30rem]",
        )}
      >
        <VersionsView
          {...shared}
          selectedId={selected}
          onSelect={setSelected}
          asideTab={asideTab}
          onAsideTabChange={setAsideTab}
        />
        <div className="min-w-0 overflow-hidden rounded-xl border border-border/80 bg-card">
          <VersionDetailAside {...shared} selectedId={selected} asideTab={asideTab} onAsideTabChange={setAsideTab} />
        </div>
      </div>
    );
  }
  return (
    <>
      <HandoffsView
        {...shared}
        stageRunsList={stageRunsList}
        canWrite={canWrite}
        approveId={approveId ?? null}
        selectedId={selected}
        onSelect={setSelected}
      />
      <HandoffDetailDialog
        {...shared}
        stageRunsList={stageRunsList}
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        selectedId={selected}
        canWrite={canWrite}
      />
    </>
  );
}

/**
 * The workspace as the chosen run left it: its record is read for that run, so it carries the run's own number and
 * name, and a run that is over is not in progress however far it got.
 */
function ofStageRun(summary: WorkspaceSummary, runs: readonly StageRun[], runId: string | null): WorkspaceSummary {
  const run = runs.find((item) => item.id === runId);
  if (!run) return summary;
  const over = run.status !== "running";
  return {
    ...summary,
    story: dataStory(runs.filter((item) => item.workspace_id === run.workspace_id)),
    runs: summary.runs.map((item) =>
      item.run.id === summary.home.id
        ? {
            ...item,
            tag: `#${String(run.number).padStart(3, "0")}`,
            title: run.title,
            state: over ? "done" : item.state,
          }
        : item,
    ),
  };
}

function DataManagement({
  projectId,
  workspace,
  stageRunsList,
  tab,
  canWrite,
  runId,
  approveId,
}: {
  projectId: string;
  workspace: ProjectWorkspace;
  stageRunsList?: readonly StageRun[];
  tab: ManagementTab;
  canWrite: boolean;
  runId: string | null;
  approveId?: string | null;
}) {
  const { summaries, isPending } = useDataWorkspaces(projectId, workspace.id, runId);
  const summary = summaries.find((item) => item.home.id === workspace.id);
  if (!summary && isPending) return <ManagementSkeleton />;
  if (!summary) {
    return <ManagementEmpty title="Workspace unavailable" description="This workspace could not be found." />;
  }
  return (
    <DataOwner
      key={`${workspace.id}:${runId ?? "default"}:${tab}`}
      projectId={projectId}
      summary={tab === "versions" ? ofStageRun(summary, stageRunsList ?? [], runId) : summary}
      stageRunsList={stageRunsList}
      tab={tab}
      canWrite={canWrite}
      approveId={approveId}
    />
  );
}

function QuestionOwner({
  projectId,
  workspace,
  stageRunsList,
  tab,
  canWrite,
  runId,
  approveId,
}: {
  projectId: string;
  workspace: ProjectWorkspace;
  stageRunsList?: readonly StageRun[];
  tab: ManagementTab;
  canWrite: boolean;
  runId: string | null;
  approveId?: string | null;
}) {
  const runScopedEnabled = Boolean(runId);
  const progress = useHswProgress(projectId, workspace.id, runId, runScopedEnabled);
  const canvas = useHswCanvas(projectId, workspace.id, runId, runScopedEnabled);
  const handoff = useHswHandoff(projectId, workspace.id, runId, runScopedEnabled);
  const runs = useHswRuns(projectId, workspace.id);
  const phases = useHswPhases(projectId, workspace.id, runId, tab !== "settings" && runScopedEnabled);
  const evidence = useHswEvidence(projectId, workspace.id, runId, tab !== "settings" && runScopedEnabled);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    if (tab === "handoffs" && approveId) {
      setSelected(approveId);
    }
  }, [approveId, tab]);

  if (tab === "settings") {
    return (
      <HswSettingsView
        projectId={projectId}
        workspace={workspace}
        progress={progress.data}
        canvas={canvas.data}
        handoff={handoff.data}
        canWrite={canWrite}
      />
    );
  }
  if (tab === "versions") {
    return (
      <ManagementEmpty title="No versions available" description="Version history is not available for this stage." />
    );
  }
  const records = runs.data ?? [];
  const openRun =
    (runId ? records.find((run) => run.id === runId) : null) ?? records.find((run) => run.status === "running") ?? null;
  const phaseList = phases.data?.phases ?? [];
  return (
    <>
      <HswHandoffsView
        projectId={projectId}
        workspace={workspace}
        runs={records}
        stageRunsList={stageRunsList}
        handoff={handoff.data}
        progress={progress.data}
        openRun={openRun}
        canWrite={canWrite}
        selectedId={selected}
        onSelect={setSelected}
        onOpenHandoffStep={() => toast.info("Open a run from the Runs tab to continue its handoff.")}
      />
      <HswHandoffDetailDialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        projectId={projectId}
        workspace={workspace}
        runs={records}
        stageRunsList={stageRunsList}
        progress={progress.data}
        phases={phases.data}
        canvas={canvas.data}
        evidence={evidence.data}
        handoff={handoff.data}
        doneCount={phaseList.filter((phase) => phase.state === "done").length}
        stepCount={phaseList.length}
        selectedId={selected}
        canWrite={canWrite}
      />
    </>
  );
}

function ManagementEmpty({ title, description }: { title: string; description: string }) {
  return (
    <Empty className="border bg-card py-10">
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function StageManagement({
  project,
  workspaces,
  kind,
  tab,
  canWrite,
  initialOwnerId,
  approveId,
}: {
  project: ProjectItem;
  workspaces: ProjectWorkspace[];
  kind: WorkspaceKind;
  tab: ManagementTab;
  canWrite: boolean;
  initialOwnerId?: string;
  approveId?: string | null;
}) {
  const owners = workspaces.filter(
    (workspace) =>
      workspace.kind === kind &&
      !workspace.archived_at &&
      (workspace.id === initialOwnerId || (!workspace.stage_workspace_id && !/^\[dsw-run:/i.test(workspace.name))),
  );
  const defaultOwner = defaultStageWorkspace(owners, kind);
  const owner = owners.find((item) => item.id === initialOwnerId) ?? defaultOwner;
  const history = useQuery({
    queryKey: ["stage-history", project.id],
    queryFn: ({ signal }) => stageRuns.history(project.id, signal),
    enabled: Boolean(owner && (kind === "data" || kind === "question")),
  });
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);

  if (!owner) {
    return (
      <ManagementEmpty title="Stage unavailable" description="The stage workspace has not been provisioned yet." />
    );
  }

  const stageInfo = WORKSPACE_KIND_INFO[kind];
  const stageRunsList = (history.data?.data ?? []).filter((run) => run.workspace.kind === kind);
  const ownerRuns = stageRunsList.filter((run) => run.workspace_id === owner.id);
  const sortedOwnerRuns = [...ownerRuns].sort((a, b) => b.number - a.number);
  const activeRuns = sortedOwnerRuns.filter((run) => run.status === "running");
  const dataVersions = tab === "versions" && kind === "data";
  const versionRuns = dataVersions ? sortedOwnerRuns : [];
  const selectedRun = versionRuns.find((run) => run.id === selectedRunId);
  const defaultRun = activeRuns.length > 1 ? undefined : (activeRuns[0] ?? versionRuns[0]);
  const effectiveRunId = dataVersions
    ? ((selectedRun ?? defaultRun)?.id ?? null)
    : (activeRuns[0]?.id ?? sortedOwnerRuns[0]?.id ?? null);
  const showRunChoice = versionRuns.length > 1;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {showRunChoice && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-muted/25 px-3.5 py-2.5 text-xs">
          <span className="text-muted-foreground">Select a run to inspect its dataset versions.</span>
          <Select value={effectiveRunId ?? ""} onValueChange={setSelectedRunId}>
            <SelectTrigger aria-label="Select run" className="h-8 w-full bg-background text-xs sm:w-72">
              <SelectValue placeholder="Select a run…" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {versionRuns.map((run) => (
                  <SelectItem key={run.id} value={run.id}>
                    #{String(run.number).padStart(3, "0")} · {run.title} · {run.status}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      )}

      {history.isPending && (kind === "data" || kind === "question") ? (
        <ManagementSkeleton />
      ) : showRunChoice && !effectiveRunId ? (
        <ManagementEmpty
          title="Select a run"
          description="Multiple runs are active in this workspace. Choose a run above to load its versions."
        />
      ) : kind === "data" ? (
        <WorkspaceRunScopeProvider projectId={project.id} workspaceId={owner.id} runId={effectiveRunId}>
          <DataManagement
            projectId={project.id}
            workspace={owner}
            stageRunsList={stageRunsList}
            tab={tab}
            canWrite={canWrite}
            runId={effectiveRunId}
            approveId={approveId}
          />
        </WorkspaceRunScopeProvider>
      ) : kind === "question" ? (
        <WorkspaceRunScopeProvider projectId={project.id} workspaceId={owner.id} runId={effectiveRunId}>
          <QuestionOwner
            key={`${owner.id}:${effectiveRunId ?? "default"}:${tab}`}
            projectId={project.id}
            workspace={owner}
            stageRunsList={stageRunsList}
            tab={tab}
            canWrite={canWrite}
            runId={effectiveRunId}
            approveId={approveId}
          />
        </WorkspaceRunScopeProvider>
      ) : tab === "settings" ? (
        <Card className="max-w-2xl">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Layers className="size-4 text-muted-foreground" aria-hidden />
                Stage settings
              </CardTitle>
              <Badge variant="outline" className="gap-1 text-xs">
                <ShieldCheck className="size-3" aria-hidden />
                {canWrite ? "Contributor access" : "Read-only"}
              </Badge>
            </div>
            <CardDescription>{stageInfo.description}</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-1 gap-3 border-border/60 border-t pt-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="font-mono text-[10.5px] text-muted-foreground uppercase tracking-wider">Workspace</dt>
                <dd className="mt-0.5 font-medium text-foreground">{owner.name}</dd>
              </div>
              <div>
                <dt className="font-mono text-[10.5px] text-muted-foreground uppercase tracking-wider">Stage</dt>
                <dd className="mt-0.5 font-medium text-foreground">{stageInfo.label}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      ) : (
        <ManagementEmpty title={`No ${tab} available`} description="This stage does not provide this view yet." />
      )}
    </div>
  );
}
