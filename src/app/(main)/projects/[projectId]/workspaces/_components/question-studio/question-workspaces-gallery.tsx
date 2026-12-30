"use client";

import { useMemo, useState } from "react";

import Link from "next/link";

import { useQueries } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowRight, CheckCircle2, HelpCircle, LayoutGrid, List, Lock, Plus, Search } from "lucide-react";

import { EmptyState } from "@/components/affectui/empty-state-clean";
import { SegmentedControl } from "@/components/affectui/segmented-control-clean";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { hswRootKey } from "@/hooks/use-hsw-workflow";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import { hswApi, type QuestionPhasesResponse, type QuestionProgressResponse } from "@/lib/api/services/hsw";
import { projectRefOf } from "@/lib/projects/project-ref";
import { workspaceUrl } from "@/lib/projects/project-url";

type ViewMode = "grid" | "list";
type QuestionGalleryFilter = "blocked" | "all" | "active" | "draft" | "handed";

const PAGE_SIZE = 9;
const SILENT_CODES = ["NOT_FOUND", "FORBIDDEN", "QUESTION_REFUSED", "REVIEW_REQUIRED", "NOT_A_QUESTION_WORKSPACE"];

interface EnrichedQuestionWorkspace {
  workspace: ProjectWorkspace;
  loading: boolean;
  phases?: QuestionPhasesResponse;
  progress?: QuestionProgressResponse;
  status: "active" | "draft" | "handed";
  stepNum: number;
  stepLabel: string;
  donePhases: number;
  questionsCount: number;
  hypothesesCount: number;
  primaryQuestion: string | null;
  readiness: string | null;
  unseenRows: number | null;
  pinned: boolean;
}

function MiniSevenStepProgress({
  currentStep,
  doneCount,
  completed,
  blocked,
  phases,
}: {
  currentStep: number;
  doneCount: number;
  completed: boolean;
  blocked: boolean;
  phases?: QuestionPhasesResponse["phases"];
}) {
  if (phases && phases.length > 0) {
    return (
      <div
        role="img"
        className="flex items-center gap-1"
        aria-label={completed ? `All ${phases.length} steps complete` : `Step ${currentStep} of ${phases.length}`}
      >
        {phases.map((p) => (
          <span
            key={p.key}
            title={`${p.name}: ${p.state}`}
            className={cn(
              "h-1.5 flex-1 rounded-full transition-colors",
              completed || p.state === "done"
                ? "bg-emerald-500/80"
                : p.current
                  ? blocked
                    ? "bg-amber-500"
                    : "bg-sky-500"
                  : "bg-muted",
            )}
          />
        ))}
      </div>
    );
  }

  return (
    <div
      role="img"
      className="flex items-center gap-1"
      aria-label={completed ? "All 7 steps complete" : `Step ${currentStep} of 7`}
    >
      {Array.from({ length: 7 }, (_, idx) => {
        const step = idx + 1;
        const done = completed || step <= doneCount;
        const current = !completed && step === currentStep;
        return (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed 7-step bar
            key={idx}
            className={cn(
              "h-1.5 flex-1 rounded-full transition-colors",
              done ? "bg-emerald-500/80" : current ? (blocked ? "bg-amber-500" : "bg-sky-500") : "bg-muted",
            )}
          />
        );
      })}
    </div>
  );
}

function QuestionStatusBadge({ status }: { status: EnrichedQuestionWorkspace["status"] }) {
  if (status === "handed") {
    return (
      <Badge
        variant="outline"
        className="border-emerald-600/30 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300"
      >
        Handed off
      </Badge>
    );
  }
  if (status === "active") {
    return (
      <Badge variant="outline" className="border-sky-600/30 bg-sky-500/12 text-sky-800 dark:text-sky-300">
        Active
      </Badge>
    );
  }
  return <Badge variant="secondary">Draft</Badge>;
}

export function QuestionWorkspacesGallery({
  projectId,
  workspaces,
  loading,
  canWrite,
  onCreate,
}: {
  projectId: string;
  workspaces: ProjectWorkspace[];
  loading: boolean;
  canWrite: boolean;
  onCreate: () => void;
}) {
  const [filter, setFilter] = useState<QuestionGalleryFilter>("all");
  const [query, setQuery] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [page, setPage] = useState(1);

  const phaseQueries = useQueries({
    queries: workspaces.map((ws) => ({
      queryKey: [...hswRootKey(projectId, ws.id), "phases"],
      queryFn: async ({ signal }: { signal: AbortSignal }) => (await hswApi.getPhases(projectId, ws.id, signal)).data,
      staleTime: 30_000,
      retry: false,
      meta: { silentErrorCodes: SILENT_CODES },
    })),
  });

  const progressQueries = useQueries({
    queries: workspaces.map((ws) => ({
      queryKey: [...hswRootKey(projectId, ws.id), "progress"],
      queryFn: async ({ signal }: { signal: AbortSignal }) => (await hswApi.getProgress(projectId, ws.id, signal)).data,
      staleTime: 30_000,
      retry: false,
      meta: { silentErrorCodes: SILENT_CODES },
    })),
  });

  const enriched: EnrichedQuestionWorkspace[] = useMemo(
    () =>
      workspaces.map((ws, idx) => {
        const ph = phaseQueries[idx]?.data;
        const pr = progressQueries[idx]?.data;
        const isPending = Boolean(phaseQueries[idx]?.isPending || progressQueries[idx]?.isPending);

        const phaseList = ph?.phases ?? [];
        const donePhases = phaseList.filter((p) => p.state === "done").length;
        const currentPhase = phaseList.find((p) => p.current) ?? phaseList[0];
        const stepNum = currentPhase ? currentPhase.phase + 1 : 1;
        const stepLabel = currentPhase ? (currentPhase.name.split(":")[0] ?? currentPhase.key) : "Context";

        const questions = pr?.questions ?? [];
        const hypotheses = pr?.hypotheses ?? [];
        const primary = questions.find((q) => Boolean(q.chosen || q.chosen_by)) ?? null;

        const status: EnrichedQuestionWorkspace["status"] =
          donePhases >= 7 ? "handed" : questions.length > 0 || donePhases > 0 ? "active" : "draft";

        return {
          workspace: ws,
          loading: isPending,
          phases: ph,
          progress: pr,
          status,
          stepNum,
          stepLabel,
          donePhases,
          questionsCount: questions.length,
          hypothesesCount: hypotheses.length,
          primaryQuestion: primary?.text ?? null,
          readiness: pr?.data?.readiness ?? null,
          unseenRows: pr?.data?.held_out?.rows ?? null,
          pinned: Boolean(pr?.data?.workspace_id),
        };
      }),
    [workspaces, phaseQueries, progressQueries],
  );

  const counts = useMemo(
    () => ({
      all: enriched.length,
      blocked: enriched.filter((item) => item.progress?.open_blockers?.length).length,
      active: enriched.filter((e) => e.status === "active").length,
      draft: enriched.filter((e) => e.status === "draft").length,
      handed: enriched.filter((e) => e.status === "handed").length,
    }),
    [enriched],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enriched.filter((item) => {
      if (filter === "blocked" ? !item.progress?.open_blockers?.length : filter !== "all" && item.status !== filter)
        return false;
      if (!q) return true;
      return (
        item.workspace.name.toLowerCase().includes(q) ||
        item.progress?.questions.some((question) => question.text.toLowerCase().includes(q)) ||
        (item.primaryQuestion ?? "").toLowerCase().includes(q) ||
        (item.readiness ?? "").toLowerCase().includes(q)
      );
    });
  }, [enriched, filter, query]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visible = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <div className="flex flex-col gap-6">
      {/* Header matching DataWorkspaces gallery */}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="font-heading text-3xl tracking-tight">Hypothesis workspaces</h1>
          <p className="text-muted-foreground text-sm">
            Frame research questions, review literature evidence, and build falsifiable hypotheses from your Data Cards.
          </p>
        </div>
        {canWrite && (
          <Button onClick={onCreate}>
            <Plus data-icon="inline-start" />
            New workspace
          </Button>
        )}
      </header>

      {/* Filter pills + Search + Card/List view toggle */}
      {workspaces.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter hypothesis workspaces">
            {(
              [
                { key: "all", label: `All (${counts.all})` },
                { key: "active", label: `Active (${counts.active})` },
                { key: "blocked", label: `Open blockers (${counts.blocked})` },
                { key: "draft", label: `Drafts (${counts.draft})` },
                { key: "handed", label: `Handed off (${counts.handed})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={filter === tab.key}
                onClick={() => {
                  setFilter(tab.key);
                  setPage(1);
                }}
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-medium transition-colors",
                  filter === tab.key
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative w-64 max-w-full">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search workspaces or questions…"
                className="h-8 pl-8 text-xs"
              />
            </div>

            <SegmentedControl
              aria-label="Gallery layout"
              value={viewMode}
              onChange={setViewMode}
              options={[
                { value: "grid", label: <LayoutGrid className="size-3.5" aria-label="Card view" /> },
                { value: "list", label: <List className="size-3.5" aria-label="List view" /> },
              ]}
            />
          </div>
        </div>
      )}

      {/* Body */}
      {loading && workspaces.length === 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Skeleton className="h-48 rounded-xl" />
          <Skeleton className="h-48 rounded-xl" />
          <Skeleton className="h-48 rounded-xl" />
        </div>
      ) : workspaces.length === 0 ? (
        <EmptyState
          icon={<HelpCircle className="size-6" />}
          title="No hypothesis workspaces yet"
          text="Create a Hypothesis workspace to frame research questions and falsifiable hypotheses from your Data Cards."
          action={
            canWrite ? (
              <Button onClick={onCreate}>
                <Plus data-icon="inline-start" />
                Create your first workspace
              </Button>
            ) : undefined
          }
        />
      ) : visible.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center text-muted-foreground text-sm">
          No hypothesis workspaces match your current filter.
        </div>
      ) : viewMode === "grid" ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((item) => {
            if (item.loading) return <Skeleton key={item.workspace.id} className="h-48 w-full rounded-xl" />;
            const href = workspaceUrl(projectRefOf(projectId), item.workspace.id);
            return (
              <Link
                key={item.workspace.id}
                href={href}
                className="group flex flex-col justify-between gap-4 rounded-xl border bg-card p-5 text-sm transition-all hover:border-foreground/25 hover:shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex flex-col gap-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate font-semibold text-base text-foreground tracking-tight">
                        {item.workspace.name}
                      </h2>
                      <p className="mt-0.5 truncate text-muted-foreground text-xs">Run #001 · {item.stepLabel}</p>
                    </div>
                    <QuestionStatusBadge status={item.status} />
                  </div>

                  {/* Linked Data Card & Questions box (mirrors DSW dataset card) */}
                  <div className="flex items-start gap-2.5 rounded-lg bg-muted/35 px-3 py-2.5">
                    <HelpCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-emerald-700 dark:text-emerald-300" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-xs text-foreground">
                        {item.primaryQuestion ?? "No primary question selected"}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                        <span>
                          {item.questionsCount} {item.questionsCount === 1 ? "question" : "questions"} ·{" "}
                          {item.hypothesesCount} {item.hypothesesCount === 1 ? "hypothesis" : "hypotheses"}
                        </span>
                        {item.pinned && (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                            <Lock className="size-3" aria-hidden />
                            {item.readiness ? `${item.readiness}` : "Pinned"}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 7-step progress bar */}
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1",
                          item.status === "handed"
                            ? "font-medium text-emerald-700 dark:text-emerald-400"
                            : "text-muted-foreground",
                        )}
                      >
                        {item.status === "handed" && <CheckCircle2 className="size-3.5 shrink-0" aria-hidden />}
                        {item.status === "handed" ? "Handed off · All steps done" : item.stepLabel}
                      </span>
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {item.status === "handed" ? "7 / 7 done" : `Step ${item.stepNum} of 7`}
                      </span>
                    </div>
                    <MiniSevenStepProgress
                      currentStep={item.stepNum}
                      doneCount={item.donePhases}
                      completed={item.status === "handed"}
                      blocked={Boolean(item.progress?.open_blockers?.length)}
                      phases={item.phases?.phases}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between border-t pt-3 text-xs">
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {item.unseenRows != null
                      ? `${item.unseenRows} holdout rows`
                      : item.pinned
                        ? "Holdout count unavailable"
                        : "No Data Card pinned"}
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium text-foreground transition-transform group-hover:translate-x-0.5">
                    Open studio
                    <ArrowRight className="size-3.5" aria-hidden />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      ) : (
        /* List view matching DataWorkspaces list view */
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b bg-muted/25 text-[10.5px] font-medium text-muted-foreground uppercase tracking-wider">
                <th className="px-4 py-2.5 font-medium">Workspace</th>
                <th className="px-4 py-2.5 font-medium">Primary question</th>
                <th className="px-4 py-2.5 font-medium">Progress</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {visible.map((item) => (
                <tr key={item.workspace.id} className="transition-colors hover:bg-muted/30">
                  <td className="px-4 py-3 font-medium text-foreground">
                    <Link href={workspaceUrl(projectRefOf(projectId), item.workspace.id)} className="hover:underline">
                      {item.workspace.name}
                    </Link>
                  </td>
                  <td className="max-w-md truncate px-4 py-3 text-muted-foreground">{item.primaryQuestion ?? "—"}</td>
                  <td className="min-w-44 px-4 py-3">
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                        <span className="truncate font-sans text-foreground/90">
                          {item.status === "handed" ? "Handed off" : item.stepLabel}
                        </span>
                        <span className="shrink-0">{item.status === "handed" ? "7/7" : `${item.stepNum}/7`}</span>
                      </div>
                      <MiniSevenStepProgress
                        currentStep={item.stepNum}
                        doneCount={item.donePhases}
                        completed={item.status === "handed"}
                        blocked={Boolean(item.progress?.open_blockers?.length)}
                        phases={item.phases?.phases}
                      />
                      <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                        {item.questionsCount} {item.questionsCount === 1 ? "question" : "questions"} ·{" "}
                        {item.hypothesesCount} {item.hypothesesCount === 1 ? "hypothesis" : "hypotheses"}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <QuestionStatusBadge status={item.status} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      href={workspaceUrl(projectRefOf(projectId), item.workspace.id)}
                      className="inline-flex items-center gap-1 font-medium text-foreground hover:underline"
                    >
                      Open
                      <ArrowRight className="size-3" aria-hidden />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className="font-mono tabular-nums">
            Page {safePage} of {totalPages} ({filtered.length} workspaces)
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
