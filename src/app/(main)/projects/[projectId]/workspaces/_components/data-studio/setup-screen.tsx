"use client";

import { useEffect } from "react";

import Link from "next/link";

import { Check, ChevronLeft, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { stageUrl } from "@/lib/projects/project-url";

import { StudioLayout } from "../studio-layout";
import { dataOutputs, dataStages, type StudioStep, StudioSteps } from "../studio-steps";
import { type SetupFlow, useSetupFlow } from "./setup-flow";
import { SetupSteward } from "./setup-steward";
import { SetupWizard } from "./setup-wizard";
import type { useWorkspaceDataset } from "./use-workspace-dataset";
import { WORKFLOW_PHASES } from "./workflow/phase-status";
import type { WorkflowPhaseKey } from "./workflow/types";
import { WorkspaceExplorer } from "./workspace-explorer";
import { formatCount, type WorkspaceSummary } from "./workspace-model";

/** The finished contract, shown right after the seal before the first-run page. */
function FinishedContract({ flow, onContinue }: { flow: SetupFlow; onContinue: () => void }) {
  const sealed = flow.sealed;
  useEffect(() => {
    const timer = window.setTimeout(onContinue, 4000);
    return () => window.clearTimeout(timer);
  }, [onContinue]);
  if (!sealed) return null;
  const note = sealed.note;
  const rows: [string, string][] = [
    ["Dataset", flow.datasetName ?? "—"],
    ["Schema", `${flow.columns.length} columns · ${formatCount(flow.rows)} rows`],
    ["Purpose", note.purpose || "Not recorded"],
    ["Outcome", note.outcome ?? "Not set"],
    [
      "Seal",
      sealed.inheritedFrom
        ? `Inherited from ${sealed.inheritedFrom}`
        : note.method === "none"
          ? "No holdout"
          : `${Math.round((note.fraction ?? 0) * 100)}% holdout, ${(note.method ?? "").replace("_", " ")}`,
    ],
    ["Locks", note.locks?.length ? note.locks.join(" · ") : "No locked constraints"],
  ];
  return (
    <section aria-label="Workspace contract" className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-5 py-8">
      <div className="flex items-center gap-3">
        <span className="grid size-9 place-items-center rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
          <ShieldCheck aria-hidden className="size-5" />
        </span>
        <div>
          <h2 className="font-heading text-xl tracking-tight">Workspace contract locked</h2>
          <p className="text-muted-foreground text-sm">
            Locked by you · {new Date(sealed.at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
          </p>
        </div>
      </div>
      <dl className="grid gap-x-4 gap-y-2.5 rounded-xl bg-card p-4 ring-1 ring-border sm:grid-cols-[8rem_minmax(0,1fr)]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground text-sm">{label}</dt>
            <dd className="break-words text-sm">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted-foreground text-xs">Every run in this workspace inherits this and cannot change it.</p>
        <Button onClick={onContinue}>
          <Check data-icon="inline-start" />
          Start the first run
        </Button>
      </div>
    </section>
  );
}

/** Left-sidebar progress during Setup: reuses the shared 9-step StudioSteps component. */
function SetupSidebarProgress({ flow, summary }: { flow: SetupFlow; summary: WorkspaceSummary }) {
  const done = Boolean(flow.sealed);
  const datasetReady = done || Boolean(flow.picked || flow.datasetName);
  const intakeActive = datasetReady && !done;
  const busy = flow.checking || flow.sealing;
  const version = flow.picked?.versionNumber ?? flow.choice?.latest_version?.version_number;

  const steps: StudioStep<WorkflowPhaseKey>[] = WORKFLOW_PHASES.map((phase) => {
    if (phase.key === "choose") {
      return {
        key: phase.key,
        stage: dataStages[phase.key],
        label: phase.title,
        note: flow.datasetName ? `${flow.datasetName}${version ? ` · v${version}` : ""}` : dataOutputs.choose,
        status: datasetReady ? "done" : "needs_you",
        disabled: done || busy || summary.checked,
      };
    }
    if (phase.key === "intake") {
      return {
        key: phase.key,
        stage: dataStages[phase.key],
        label: phase.title,
        note: done
          ? "Sealed"
          : flow.intent === "predict" && flow.outcome
            ? `Predict ${flow.outcome} (${flow.holdout}%)`
            : dataOutputs.intake,
        status: done ? "done" : intakeActive ? (busy ? "in_progress" : "needs_you") : "not_started",
        disabled: !datasetReady || done,
      };
    }
    return {
      key: phase.key,
      stage: dataStages[phase.key],
      label: phase.title,
      note: dataOutputs[phase.key],
      status: "not_started",
      disabled: true,
    };
  });

  const active: WorkflowPhaseKey | null = done ? null : datasetReady ? "intake" : "choose";

  return (
    <StudioSteps
      foldable
      compact
      steps={steps}
      active={active}
      onSelect={(key) => {
        if (key === "choose" && datasetReady && !done && !busy && !summary.checked) {
          flow.setPicked(null);
          flow.setChoice(null);
        }
      }}
    />
  );
}

/** 3-zone DSW Setup screen: Left (Progress & Runs) | Center (Configure/Data/Columns/Exclusions) | Right (Steward Agent). */
export function SetupScreen({
  project,
  userId,
  canWrite,
  summary,
  summaries,
  dataset,
  onSealed,
  onFinished,
}: {
  project: ProjectItem;
  userId: string;
  canWrite: boolean;
  summary: WorkspaceSummary;
  summaries: readonly WorkspaceSummary[];
  dataset: ReturnType<typeof useWorkspaceDataset>;
  onSealed: () => void;
  onFinished: () => void;
  onAskSteward: () => void;
}) {
  const flow = useSetupFlow({ projectId: project.id, summary, others: summaries, dataset, onSealed });
  const done = Boolean(flow.sealed);

  const steward = (
    <SetupSteward
      projectId={project.id}
      userId={userId}
      workspaceId={summary.home.id}
      flow={flow}
      canWrite={canWrite}
      enabled
    />
  );

  return (
    <SetupShell project={project} summary={summary} flow={flow} steward={steward}>
      {done ? (
        <div className="h-full overflow-y-auto">
          <FinishedContract flow={flow} onContinue={onFinished} />
        </div>
      ) : (
        <SetupWizard
          project={project}
          userId={userId}
          workspaceId={summary.home.id}
          flow={flow}
          others={summaries}
          canWrite={canWrite}
          checked={summary.checked}
        />
      )}
    </SetupShell>
  );
}

/** Unified 3-zone workspace frame sharing StudioLayout with Run & Workspace views. */
export function SetupShell({
  project,
  summary,
  flow,
  steward,
  children,
}: {
  project: ProjectItem;
  summary: WorkspaceSummary;
  flow: SetupFlow;
  steward: React.ReactNode;
  strip?: React.ReactNode;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
}) {
  const backHref = stageUrl(project, "data");
  return (
    <StudioLayout
      label={`${summary.name} workspace setup`}
      header={
        <>
          <Button
            asChild
            variant="ghost"
            size="xs"
            className="h-7 shrink-0 px-1.5 text-muted-foreground text-xs hover:text-foreground"
          >
            <Link href={backHref}>
              <ChevronLeft data-icon="inline-start" className="size-3.5" />
              <span className="max-sm:sr-only">Data workspaces</span>
            </Link>
          </Button>
          <span aria-hidden className="text-muted-foreground/60 text-xs">
            /
          </span>
          <h1 className="shrink-0 font-medium text-[13px]">Set up workspace</h1>
          <span className="min-w-0 truncate text-muted-foreground text-xs">{summary.name}</span>
        </>
      }
      sidebar={
        <WorkspaceExplorer
          projectId={project.id}
          summary={summary}
          dataset={flow.datasetName ?? null}
          view="setup"
          openRun={null}
          activePhase={null}
          queued={[]}
          canWrite={false}
          onNewRun={() => undefined}
          onSelectPhase={() => undefined}
          setupSlot={<SetupSidebarProgress flow={flow} summary={summary} />}
        />
      }
      aside={steward}
    >
      <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">{children}</main>
    </StudioLayout>
  );
}
