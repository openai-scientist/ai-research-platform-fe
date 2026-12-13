"use client";

import { useEffect, useRef, useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, ChevronRight, Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useDatasetsQuery } from "@/hooks/use-datasets-query";
import { invalidateDswWorkspace } from "@/hooks/use-dsw-workflow";
import { useCreateWorkspaceMutation } from "@/hooks/use-workspaces-query";
import { type AgentMode, dswAgentChat } from "@/lib/api/services/dsw";
import { fetchDataAsk, formatJobErrorMessage } from "@/lib/api/services/fetch-data-ask";
import type { DatasetItem } from "@/lib/api/services/fetch-datasets";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";

import { workspacesUrl, workspaceUrl } from "../workspace-links";
import { AddDataDialog, type AddDataTab, type LoadWorkspaceSelection } from "./add-data-dialog";
import { runName } from "./data-runs";
import { DatasetSheet } from "./dataset-browser";
import { EYEBROW } from "./dossier-bits";
import { DossierDetail } from "./dossier-detail";
import { DossierList, runHref, UnfinishedStrip } from "./dossier-list";
import {
  type DatasetEntry,
  type HomeActions,
  type RunItem,
  readinessOf,
  runBelongsTo,
  unfinishedRun,
} from "./dossier-model";
import { DossierPicker } from "./dossier-picker";
import { DossierSingle } from "./dossier-single";
import { recordStart } from "./run-adapter";
import { RunHome } from "./run-home";
import { useWorkspaceRuns } from "./use-workspace-runs";

type Start = { selection: LoadWorkspaceSelection } | { prompt: string; mode?: AgentMode };

/** Runs that no dataset could be matched to: work from before Home, or a dataset that is gone. */
function OtherRuns({ runs, title = "Other runs" }: { runs: readonly RunItem[]; title?: string | null }) {
  if (!runs.length) return null;
  return (
    <section aria-labelledby="other-runs" className="flex flex-col gap-1">
      {title && (
        <h2 id="other-runs" className={EYEBROW}>
          {title}
        </h2>
      )}
      <ul>
        {runs.map((run) => (
          <li
            key={run.run.id}
            className="flex flex-wrap items-center gap-x-4 gap-y-1 border-border/60 border-b py-3 last:border-b-0"
          >
            <b className="font-mono font-semibold text-xs">{run.legacy ? "Original" : run.tag}</b>
            <span className="min-w-28 flex-1 truncate text-sm" title={run.run.name}>
              {run.run.name}
            </span>
            {run.loading ? (
              <Skeleton className="h-3 w-24" />
            ) : (
              <span className="text-muted-foreground text-xs">{run.phaseText}</span>
            )}
            <Button asChild variant="ghost" size="sm" className="-mr-2">
              <Link href={runHref(run)}>
                {run.action} <ChevronRight data-icon="inline-end" />
              </Link>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function WorkspaceHome({
  project,
  userId,
  workspace,
  runs: runWorkspaces,
  canWrite,
}: {
  project: ProjectItem;
  userId: string;
  workspace: ProjectWorkspace;
  runs: readonly ProjectWorkspace[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const client = useQueryClient();
  const create = useCreateWorkspaceMutation(project.id);
  const [tab, setTab] = useState<AddDataTab | null>(null);
  const [asking, setAsking] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState("");
  const [startingId, setStartingId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState<{ item: DatasetItem; versionId?: string } | null>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  const start = async (input: Start) => {
    if (!canWrite || pending.current) return;
    const request = new AbortController();
    pending.current = request;
    setBusy("Creating run…");
    let href: string | undefined;
    try {
      const title =
        "selection" in input
          ? input.selection.datasetName + " · v" + input.selection.versionNumber
          : input.mode
            ? input.prompt
            : "Public dataset search";
      const run = await create.mutateAsync({ kind: "data", name: runName(workspace.id, title) });
      if (request.signal.aborted) return;
      recordStart(run.id);
      href = workspaceUrl(project.id, run.id);
      setStartingId(run.id);
      if ("selection" in input) {
        setBusy("Checking " + title + "…");
        const { data: job } = await fetchDataAsk.runChecks(project.id, run.id, {
          dataset_version_id: input.selection.versionId,
          outcome: input.selection.outcome,
        });
        const finished = await fetchDataAsk.waitForJob(project.id, run.id, job.id, request.signal);
        if (finished.status === "failed") throw new Error(formatJobErrorMessage(finished));
        await invalidateDswWorkspace(client, project.id, run.id);
        href += "?phase=intake";
      } else {
        setBusy("Starting Steward…");
        const { data: session } = await dswAgentChat.openSession(project.id, run.id, { mode: input.mode });
        if (request.signal.aborted) return;
        await dswAgentChat.sendTurn(project.id, run.id, session.id, input.prompt);
      }
      if (!request.signal.aborted) router.push(href);
    } catch (error) {
      if (request.signal.aborted) return;
      const message = error instanceof Error ? error.message : "Could not start the run.";
      const target = href;
      toast.error(
        message,
        target ? { action: { label: "Continue in the same run", onClick: () => router.push(target) } } : undefined,
      );
      setStartingId(null);
      pending.current = null;
      setBusy("");
    }
  };

  const { runs, pending: runsPending } = useWorkspaceRuns({
    projectId: project.id,
    workspace,
    runs: runWorkspaces,
    hideId: startingId,
  });
  const datasetsQuery = useDatasetsQuery(project.id, { limit: 100, offset: 0 });
  const datasets = datasetsQuery.data?.data ?? [];

  // A dataset is "in use" once a run of this workspace has worked on it.
  const entries: DatasetEntry[] = datasets
    .map((item) => {
      const matched = runs.filter((run) => runBelongsTo(run, item));
      return { item, runs: matched, readiness: readinessOf(matched), unfinished: unfinishedRun(matched) };
    })
    .filter((entry) => entry.runs.length > 0)
    .sort((a, b) => runs.indexOf(a.runs[0]) - runs.indexOf(b.runs[0]));
  const used = new Set(entries.flatMap((entry) => entry.runs.map((run) => run.run.id)));
  const unmatched = datasetsQuery.isPending ? [] : runs.filter((run) => !used.has(run.run.id));
  const idle = datasets.filter((item) => !entries.some((entry) => entry.item.id === item.id));
  const unfinished = unfinishedRun(runs);
  const unfinishedDataset = unfinished && entries.find((entry) => entry.runs.includes(unfinished))?.item.name;
  const opened = entries.find((entry) => entry.item.id === openId);
  const loading = runsPending || datasetsQuery.isPending;

  const actions: HomeActions = {
    canWrite,
    busy: Boolean(busy),
    onStart: (selection) => void start({ selection }),
    onPreview: (item, versionId) => setPreviewing({ item, versionId }),
    onUpload: () => setTab("upload"),
    onProjectDatasets: () => setTab("library"),
    onAskSteward: () => setAsking(true),
  };

  const waiting = runs.filter((run) => run.state === "waiting").length;
  const stats = [
    { n: entries.length, text: entries.length === 1 ? "dataset" : "datasets" },
    { n: runs.length, text: runs.length === 1 ? "run" : "runs" },
    ...(waiting ? [{ n: waiting, text: "needs you" }] : []),
  ];
  const empty = runs.length === 0;

  let body: React.ReactNode;
  if (loading && !empty) {
    body = (
      <div className="flex flex-col gap-3.5" aria-hidden>
        <Skeleton className="h-10 w-full rounded-xl" />
        <Skeleton className="h-40 w-full rounded-xl" />
      </div>
    );
  } else if (empty || !entries.length) {
    // No dataset is linked to a run yet (new workspace, or runs that have not picked data): lead with the picker.
    body = (
      <div className="flex flex-col gap-6">
        <OtherRuns runs={unmatched} title="Earlier runs" />
        <DossierPicker
          projectId={project.id}
          workspaceId={workspace.id}
          datasets={datasets}
          loading={datasetsQuery.isPending}
          actions={actions}
        />
      </div>
    );
  } else if (opened) {
    body = (
      <DossierDetail
        projectId={project.id}
        entry={opened}
        allRuns={runs}
        actions={actions}
        onBack={() => setOpenId(null)}
      />
    );
  } else if (entries.length === 1 && !unmatched.length) {
    body = (
      <DossierSingle
        projectId={project.id}
        entry={entries[0]}
        others={idle}
        actions={actions}
        onOpen={() => setOpenId(entries[0].item.id)}
      />
    );
  } else {
    body = (
      <div className="flex flex-col gap-5">
        {unfinished && <UnfinishedStrip run={unfinished} datasetName={unfinishedDataset ?? null} />}
        {datasetsQuery.isError && (
          <Button variant="outline" className="self-start" onClick={() => void datasetsQuery.refetch()}>
            Retry loading datasets
          </Button>
        )}
        <DossierList entries={entries} actions={actions} onOpen={setOpenId} />
        <OtherRuns runs={unmatched} />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3 sm:px-4">
        <Button asChild size="icon-sm" variant="ghost">
          <Link href={workspacesUrl(project.id)} aria-label="All workspaces">
            <ArrowLeft />
          </Link>
        </Button>
        <span className="text-muted-foreground text-sm">Data /</span>
        <strong className="min-w-0 truncate font-medium text-sm">{workspace.name}</strong>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {busy && (
            <span role="status" className="mr-1 flex min-w-0 items-center gap-2 text-muted-foreground text-xs">
              <Spinner />
              <span className="hidden max-w-48 truncate sm:inline">{busy}</span>
            </span>
          )}
          {canWrite && (
            <>
              <Button
                variant="ghost"
                size="sm"
                disabled={Boolean(busy)}
                aria-expanded={asking}
                onClick={() => setAsking(!asking)}
              >
                <Sparkles data-icon="inline-start" />
                <span className="hidden sm:inline">Find data with Steward</span>
                <span className="sm:hidden">Find</span>
              </Button>
              <Button size="sm" disabled={Boolean(busy)} onClick={() => setTab("library")}>
                <Plus data-icon="inline-start" />
                {empty ? "Add data" : "New run"}
              </Button>
            </>
          )}
        </div>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-7 sm:py-7">
        <div className="mx-auto flex max-w-6xl flex-col gap-5">
          {!opened && (
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h1 className="min-w-0 break-words font-semibold text-[22px] tracking-tight">{workspace.name}</h1>
              {!loading && (
                <p className="flex flex-wrap gap-x-3.5 text-muted-foreground text-xs">
                  {stats.map((stat) => (
                    <span key={stat.text}>
                      <b className="font-semibold text-foreground tabular-nums">{stat.n}</b> {stat.text}
                    </span>
                  ))}
                </p>
              )}
            </div>
          )}
          {asking && canWrite && (
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (prompt.trim())
                  void start({
                    prompt:
                      "Search OpenML and UCI for suitable public datasets and ask me to choose one before importing. My question is " +
                      prompt.trim(),
                  });
              }}
            >
              <Input
                autoFocus
                className="min-w-44 flex-1"
                aria-label="Describe the data you need"
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="What data should Steward look for?"
              />
              <Button type="submit" disabled={!prompt.trim() || Boolean(busy)}>
                Start search <ArrowRight data-icon="inline-end" />
              </Button>
            </form>
          )}
          {!opened && (
            <RunHome
              projectId={project.id}
              runs={runs}
              inputs={entries.map((e) => e.item.name)}
              canWrite={canWrite}
              busy={Boolean(busy)}
              start={(prompt, mode) => void start({ prompt, mode })}
            />
          )}
          <details open={Boolean(opened)}>
            <summary className="cursor-pointer py-3 text-sm font-medium">Dataset library and previous versions</summary>
            {body}
          </details>
        </div>
      </main>
      <DatasetSheet
        item={previewing?.item ?? null}
        initialVersionId={previewing?.versionId}
        onClose={() => setPreviewing(null)}
        props={{
          projectId: project.id,
          workspaceId: workspace.id,
          canWrite,
          busy: Boolean(busy),
          onStart: (selection) => void start({ selection }),
          renderRuns: (versionId) => {
            const matched = runs.filter((run) => run.versionId === versionId);
            return matched.length ? (
              <OtherRuns runs={matched} title={null} />
            ) : (
              <p className="text-muted-foreground text-xs">No runs for this version yet.</p>
            );
          },
        }}
      />
      <AddDataDialog
        project={project}
        userId={userId}
        workspaceId={workspace.id}
        canWrite={canWrite}
        open={tab !== null}
        initialTab={tab ?? "library"}
        onOpenChange={(open) => {
          if (!open) setTab(null);
        }}
        onLoad={(selection) => void start({ selection })}
      />
    </div>
  );
}
