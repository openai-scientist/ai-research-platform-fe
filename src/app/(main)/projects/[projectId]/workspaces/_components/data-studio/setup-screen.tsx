"use client";

import { useEffect } from "react";

import { Check, Circle, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { ProjectItem } from "@/lib/api/services/fetch-project";

import { PulseDot } from "../../../_components/run-studio/run-bits";
import { STATUS_TONE } from "../../../_components/run-studio/run-meta";
import { type SetupFlow, useSetupFlow } from "./setup-flow";
import { SetupSteward } from "./setup-steward";
import { SetupWizard } from "./setup-wizard";
import { dswTone } from "./studio-tone";
import type { useWorkspaceDataset } from "./use-workspace-dataset";
import { WorkspaceExplorer } from "./workspace-explorer";
import { formatCount, RUN_PHASE_KEYS, RUN_PHASE_LABELS, type WorkspaceSummary } from "./workspace-model";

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
    <section aria-label="Workspace contract" className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-5 py-8">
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

/** Left-sidebar progress during Setup: Phase 1-2 live status + Phase 3-9 run roadmap. */
function SetupSidebarProgress({ flow }: { flow: SetupFlow }) {
  const done = Boolean(flow.sealed);
  const datasetReady = done || Boolean(flow.picked || flow.datasetName);
  const intakeReady = done;
  const intakeActive = datasetReady && !done;
  const version = flow.picked?.versionNumber ?? flow.choice?.latest_version?.version_number;

  const setupItems = [
    {
      label: "1 · Choose",
      detail: flow.datasetName ? `${flow.datasetName}${version ? ` · v${version}` : ""}` : "Select a dataset",
      done: datasetReady,
      active: !datasetReady,
    },
    {
      label: "2 · Intake & seal",
      detail: done
        ? "Sealed"
        : flow.checking
          ? "Running checks…"
          : flow.intent === "predict"
            ? flow.outcome
              ? `Predict ${flow.outcome} (${flow.holdout}%)`
              : "Choose target & holdout"
            : flow.checksComplete
              ? "Checks complete"
              : "Configure goal & checks",
      done: intakeReady,
      active: intakeActive,
    },
  ];

  return (
    <div className="flex flex-col gap-1">
      <h2 className="px-2 pt-2 font-medium text-[11px] text-muted-foreground uppercase tracking-wider">
        Setup · Phase 1–2
      </h2>
      <ol aria-label="Setup phases" className="ml-2 flex flex-col border-l pl-2">
        {setupItems.map((item) => (
          <li key={item.label} className="flex items-start gap-2 rounded-md px-2 py-1.5">
            <span aria-hidden className="mt-0.5 grid size-4 shrink-0 place-items-center">
              {item.done ? (
                <Check className={`size-3.5 ${dswTone.completeIcon}`} />
              ) : item.active ? (
                <PulseDot className={STATUS_TONE.running.dot} />
              ) : (
                <Circle className="size-3 text-muted-foreground" />
              )}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium text-[13px]">{item.label}</span>
              <span
                className={`truncate text-[11px] ${
                  item.done ? dswTone.completeIcon : item.active ? dswTone.analysisIcon : "text-muted-foreground"
                }`}
              >
                {item.detail}
              </span>
            </span>
          </li>
        ))}
      </ol>

      <h2 className="px-2 pt-3 font-medium text-[11px] text-muted-foreground uppercase tracking-wider">
        Run · Phase 3–9
      </h2>
      <p className="px-2 pb-1 text-[11px] text-muted-foreground">Unlocks after setup &amp; seal.</p>
      <ol aria-label="Upcoming run phases" className="ml-2 flex flex-col border-l pl-2 opacity-60">
        {RUN_PHASE_KEYS.map((key, index) => (
          <li key={key} className="flex items-center gap-2 px-2 py-1 text-muted-foreground text-xs">
            <Circle aria-hidden className="size-2.5 shrink-0" />
            <span className="truncate">
              {index + 3} · {RUN_PHASE_LABELS[key]}
            </span>
          </li>
        ))}
      </ol>
    </div>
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

/** Unified 3-zone workspace frame: Left sidebar (WorkspaceExplorer) | Center content | Right Agent (Steward). */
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
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background md:flex-row">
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
        setupSlot={<SetupSidebarProgress flow={flow} />}
      />
      <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">{children}</main>
      {steward}
    </div>
  );
}
