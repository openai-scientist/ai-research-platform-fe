"use client";

import { useEffect } from "react";

import Link from "next/link";

import { Check, Minimize2, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { ProjectItem } from "@/lib/api/services/fetch-project";

import { workspacesUrl } from "../workspace-links";
import { SetupContract } from "./setup-contract";
import { type SetupFlow, useSetupFlow } from "./setup-flow";
import { SetupPreview } from "./setup-preview";
import { SetupSteward } from "./setup-steward";
import { SetupStrip } from "./setup-strip";
import { SetupWizard } from "./setup-wizard";
import type { useWorkspaceDataset } from "./use-workspace-dataset";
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
    <section
      aria-label="Workspace contract"
      className="mx-auto flex w-full max-w-2xl flex-col gap-4 rounded-xl border bg-card p-6 shadow-xs"
    >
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
      <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[8rem_minmax(0,1fr)]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground text-sm">{label}</dt>
            <dd className="break-words text-sm">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex items-center justify-between gap-3 border-t pt-4">
        <p className="text-muted-foreground text-xs">Every run in this workspace inherits this and cannot change it.</p>
        <Button onClick={onContinue}>
          <Check data-icon="inline-start" />
          Start the first run
        </Button>
      </div>
    </section>
  );
}

/** Setup in three columns, like a run: explorer with the contract draft, the step with its preview, Steward. */
export function SetupScreen({
  project,
  userId,
  canWrite,
  summary,
  summaries,
  dataset,
  onSealed,
  onFinished,
  onAskSteward,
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
  const base = workspacesUrl(project.id);
  const done = Boolean(flow.sealed);
  return (
    <>
      <WorkspaceExplorer
        projectId={project.id}
        summary={summary}
        dataset={flow.datasetName}
        view="setup"
        openRun={null}
        activePhase={null}
        queued={[]}
        canWrite={canWrite}
        onNewRun={() => undefined}
        onSelectPhase={() => undefined}
        setupSlot={<SetupContract flow={flow} done={done} />}
      />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <SetupStrip userId={userId} />
        <header className="flex h-12 shrink-0 items-center gap-3 border-b px-4">
          <h1 className="font-medium">Set up this workspace</h1>
          <span className="min-w-0 truncate text-muted-foreground text-xs">{summary.name}</span>
          <Button asChild variant="outline" size="icon-sm" className="ml-auto">
            <Link href={base} aria-label="Back to Data workspaces">
              <Minimize2 />
            </Link>
          </Button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto bg-muted/20 p-4 md:p-6">
          {done ? (
            <FinishedContract flow={flow} onContinue={onFinished} />
          ) : (
            <div className="mx-auto grid w-full max-w-7xl gap-6 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
              <div className="min-w-0 rounded-xl border bg-card p-5 shadow-xs">
                <SetupWizard
                  project={project}
                  userId={userId}
                  workspaceId={summary.home.id}
                  flow={flow}
                  canWrite={canWrite}
                  checked={summary.checked}
                  onAskSteward={onAskSteward}
                />
              </div>
              <div className="min-w-0">
                <SetupPreview flow={flow} />
              </div>
            </div>
          )}
        </div>
      </div>
      <SetupSteward
        projectId={project.id}
        userId={userId}
        workspaceId={summary.home.id}
        flow={flow}
        canWrite={canWrite}
      />
    </>
  );
}
