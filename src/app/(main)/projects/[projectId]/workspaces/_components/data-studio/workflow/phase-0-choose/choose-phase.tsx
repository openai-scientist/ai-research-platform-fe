"use client";

import { useMemo, useRef, useState } from "react";

import Link from "next/link";

import { cn } from "cn";
import { ArrowRight, AtSign, CheckCircle2, ExternalLink, Paperclip, Table2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useDatasetsQuery } from "@/hooks/use-datasets-query";
import { type DatasetItem, datasetApproval } from "@/lib/api/services/fetch-datasets";

import { datasetDetailHref } from "../../data-studio-errors";
import type { CatalogueCandidate, DatasetChoiceArtifact, WorkflowPhaseProps } from "../types";

const numFmt = new Intl.NumberFormat("en-US");

const EXAMPLE_PROMPTS = [
  "Student exam scores with study habits, 1,000+ rows",
  "Credit risk with a binary outcome, open licence",
  "Hospital readmissions with patient features",
] as const;

interface FitTag {
  ok: boolean;
  label: string;
}

interface RankedCandidate {
  candidate: CatalogueCandidate;
  sourceLabel: string;
  meta: string;
  fits: FitTag[];
  scoreLabel: string | null;
  numericScore: number | null;
  chosen: boolean;
}

function deriveFitAndScore(
  candidate: CatalogueCandidate,
  choice: DatasetChoiceArtifact | null,
): { fits: FitTag[]; scoreLabel: string | null; numericScore: number | null } {
  const rowScores = choice?.scores[candidate.key];
  const fits: FitTag[] = [];
  const nums: number[] = [];

  if (rowScores && Object.keys(rowScores).length > 0) {
    for (const [criterion, rawVal] of Object.entries(rowScores)) {
      const label = criterion.replaceAll("_", " ");
      if (typeof rawVal === "number" && Number.isFinite(rawVal)) {
        const normalized = rawVal > 1 ? Math.min(1, rawVal / 100) : rawVal;
        nums.push(normalized);
        fits.push({ ok: normalized >= 0.6, label: `${label} (${rawVal})` });
      } else if (typeof rawVal === "string" && rawVal.trim()) {
        const lower = rawVal.toLowerCase();
        const negative =
          lower.startsWith("no") ||
          lower.includes("missing") ||
          lower.includes("fail") ||
          lower.includes("low") ||
          lower.includes("small");
        fits.push({ ok: !negative, label: `${label}: ${rawVal}` });
      }
    }
  } else {
    if (candidate.rows !== null) {
      fits.push({ ok: candidate.rows >= 500, label: `${numFmt.format(candidate.rows)} rows` });
    }
    if (candidate.columns !== null) {
      fits.push({ ok: candidate.columns >= 3, label: `${numFmt.format(candidate.columns)} columns` });
    }
    if (candidate.licence) {
      fits.push({ ok: true, label: candidate.licence });
    }
  }

  const numericScore = nums.length > 0 ? nums.reduce((acc, n) => acc + n, 0) / nums.length : null;
  return {
    fits: fits.slice(0, 4),
    scoreLabel: numericScore !== null ? numericScore.toFixed(2) : null,
    numericScore,
  };
}

function formatCandidateSource(candidate: CatalogueCandidate): string {
  if (candidate.source && candidate.key.includes(":")) {
    const idPart = candidate.key.split(":")[1];
    return `${candidate.source.toUpperCase()} · id ${idPart}`;
  }
  return candidate.source ? `${candidate.source.toUpperCase()} · ${candidate.key}` : candidate.key;
}

function formatDatasetMeta(dataset: DatasetItem): string {
  const v = dataset.latest_version;
  if (!v) return "No version uploaded yet";
  const parts: string[] = [];
  if (typeof v.row_count === "number") parts.push(`${numFmt.format(v.row_count)} rows`);
  if (Array.isArray(v.column_names) && v.column_names.length > 0) {
    parts.push(`${numFmt.format(v.column_names.length)} columns`);
  }
  const ext = v.original_filename?.split(".").pop()?.toUpperCase();
  if (ext && ext.length <= 5) parts.push(ext);
  else if (v.source_type) parts.push(v.source_type);
  parts.push(`v${v.version_number}`);
  return parts.join(" · ");
}

/**
 * Phase 01 — Choose (`choose`), matching the approved Studio2 CHOOSE state:
 * Serif question "What do you want to study?", big composer with Attach / @ Project data /
 * "Search with the data agent", example chips, ranked agent search results with fit ✓/✗ and score,
 * "Already in this project" real dataset list, and bring-new-data links.
 */
type ChooseProps = WorkflowPhaseProps & { homeHref?: string };

export function ChoosePhase({
  homeHref,
  project,
  canWrite,
  progress,
  datasetInfo,
  onSelectPhase,
  onOpenAddData,
  onRunChecks,
  isChecking,
  chooseArtifacts,
  onAskAgent,
  onPickCandidate,
  agentBusy = false,
}: ChooseProps) {
  const [query, setQuery] = useState("");
  const [compare, setCompare] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const projectListRef = useRef<HTMLElement>(null);

  const datasetsQuery = useDatasetsQuery(
    project.id,
    { limit: 50 },
    { enabled: Boolean(project.id), silentErrorCodes: ["FORBIDDEN", "NOT_FOUND"] },
  );
  const projectDatasets = datasetsQuery.data?.data ?? [];

  const checked = Boolean(progress.clean_version);
  const searches = chooseArtifacts?.searches ?? [];
  const choices = chooseArtifacts?.choices ?? [];
  const latestSearch = searches.length > 0 ? searches[searches.length - 1] : null;
  const latestChoice = choices.length > 0 ? choices[choices.length - 1] : null;
  const hasPendingChoiceQuestion = chooseArtifacts?.hasPendingChoiceQuestion ?? false;

  const rankedCandidates = useMemo<RankedCandidate[]>(() => {
    const raw = latestSearch?.candidates ?? latestChoice?.candidates ?? [];
    const list = raw.map((candidate) => {
      const { fits, scoreLabel, numericScore } = deriveFitAndScore(candidate, latestChoice);
      const metaParts = [
        candidate.rows !== null ? `${numFmt.format(candidate.rows)} rows` : null,
        candidate.columns !== null ? `${numFmt.format(candidate.columns)} columns` : null,
        candidate.version !== null && candidate.version !== "" ? `v${candidate.version}` : null,
        candidate.licence,
      ].filter(Boolean);
      return {
        candidate,
        sourceLabel: formatCandidateSource(candidate),
        meta: metaParts.join(" · ") || "Public catalogue dataset",
        fits,
        scoreLabel,
        numericScore,
        chosen: latestChoice?.chosen === candidate.key,
      };
    });
    return list.sort((a, b) => (b.numericScore ?? -1) - (a.numericScore ?? -1));
  }, [latestChoice, latestSearch]);

  const canSubmitSearch = canWrite && Boolean(onAskAgent) && !agentBusy && query.trim().length > 0;

  const handleSearch = () => {
    const trimmed = query.trim();
    if (!canSubmitSearch || !onAskAgent) return;
    onAskAgent(
      `Find candidate public datasets on OpenML and UCI for this need, score them against clear criteria, and ask me which one to download: ${trimmed}`,
    );
    setQuery("");
  };

  const handleUseProjectDataset = (dataset: DatasetItem) => {
    const v = dataset.latest_version;
    if (!v || !canWrite || isChecking) return;
    void onRunChecks({
      datasetId: dataset.id,
      datasetName: dataset.name,
      versionId: v.id,
      versionNumber: v.version_number,
      sourceType: v.source_type,
      outcome: null,
      rowCount: v.row_count,
      columnCount: v.column_names.length,
    });
  };

  const handlePickCatalogueCandidate = (cand: CatalogueCandidate) => {
    if (!canWrite) return;
    if (onPickCandidate) {
      onPickCandidate(cand.key, cand.name);
      return;
    }
    if (onAskAgent) {
      onAskAgent(`Use ${cand.key} (${cand.name}) and take it in through platform intake.`);
    }
  };

  if (checked && homeHref) {
    return (
      <section className="mx-auto flex max-w-[820px] flex-col gap-4 rounded-md border bg-card p-6 shadow-sm">
        <p className="font-mono text-muted-foreground text-xs uppercase tracking-wider">01 · Selected data</p>
        <h1 className="break-words font-[family-name:var(--font-lora)] text-2xl">
          {datasetInfo?.datasetName ?? datasetInfo?.filename ?? "Current dataset"}
          {datasetInfo?.versionNumber != null && " · v" + datasetInfo.versionNumber}
        </h1>
        <p className="text-muted-foreground text-sm">Start a new run from Home to work with a different dataset.</p>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href={homeHref}>Workspace home</Link>
          </Button>
          <Button onClick={() => onSelectPhase("intake")}>
            Open Intake <ArrowRight data-icon="inline-end" />
          </Button>
        </div>
      </section>
    );
  }

  return (
    <div className="relative mx-auto w-full max-w-[820px] rounded-md border bg-card px-4 py-6 shadow-sm sm:p-9">
      <section className="relative">
        <p className="font-mono text-[11px] text-muted-foreground uppercase tracking-wider">01 · Choose the data</p>

        <h1 className="mt-3 font-[family-name:var(--font-lora)] font-normal text-3xl text-foreground leading-[1.28] tracking-[-0.01em] sm:text-[34px]">
          What do you want to study?
        </h1>

        <p className="mt-2.5 max-w-[60ch] text-[14.5px] text-muted-foreground leading-relaxed">
          Pick project data or describe your question to find a public dataset.
        </p>

        {checked && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-500/10 px-3.5 py-2.5 text-xs ring-1 ring-emerald-500/25">
            <span className="flex min-w-0 items-center gap-2 font-medium text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
              <span className="truncate">
                Active table: {datasetInfo?.datasetName ?? datasetInfo?.filename ?? "Workspace dataset"}
                {datasetInfo?.versionNumber !== null && datasetInfo?.versionNumber !== undefined
                  ? ` · v${datasetInfo.versionNumber}`
                  : ""}
              </span>
            </span>
            <Button
              type="button"
              size="xs"
              variant="secondary"
              onClick={() => onSelectPhase("intake")}
              className="shrink-0 whitespace-nowrap"
            >
              Open data sheet
              <ArrowRight data-icon="inline-end" />
            </Button>
          </div>
        )}

        {/* Composer box */}
        <div className="mt-6 rounded-2xl bg-card shadow-sm ring-1 ring-border transition-shadow focus-within:ring-2 focus-within:ring-ring/50">
          <label className="relative block px-4.5 pt-4 pb-1.5">
            <span className="sr-only">Describe the data you need</span>
            <input
              type="text"
              value={query}
              disabled={!canWrite || !onAskAgent || agentBusy}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  handleSearch();
                }
              }}
              placeholder="Describe the data you need, e.g. student exam scores with study habits, 1,000+ rows"
              className="w-full border-0 bg-transparent text-[15px] text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-60"
            />
          </label>
          <div className="flex flex-wrap items-center gap-1.5 px-3 pt-2 pb-2.5">
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={!canWrite || isChecking}
              onClick={() => onOpenAddData("upload")}
              className="h-7.5 whitespace-nowrap px-2.5 font-normal text-muted-foreground text-xs hover:text-foreground"
            >
              <Paperclip data-icon="inline-start" />
              Attach a file
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => {
                if (projectListRef.current) {
                  projectListRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
                } else {
                  onOpenAddData("library");
                }
              }}
              className="h-7.5 whitespace-nowrap px-2.5 font-normal text-muted-foreground text-xs hover:text-foreground"
            >
              <AtSign data-icon="inline-start" />
              Project data
            </Button>
            <span className="flex-1" />
            <Button
              type="button"
              size="sm"
              disabled={!canSubmitSearch}
              onClick={handleSearch}
              className="h-8.5 whitespace-nowrap rounded-lg px-3.5 text-[13px]"
            >
              Search with the data agent
              <ArrowRight data-icon="inline-end" />
            </Button>
          </div>
        </div>

        {/* Example chips */}
        <div className="mt-3 flex flex-wrap gap-2">
          {EXAMPLE_PROMPTS.map((example) => (
            <button
              key={example}
              type="button"
              disabled={!canWrite || agentBusy}
              onClick={() => setQuery(example)}
              className="inline-flex h-7 cursor-pointer items-center rounded-full bg-muted px-3 text-muted-foreground text-xs transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              {example}
            </button>
          ))}
        </div>

        {!canWrite && (
          <p className="mt-3 text-muted-foreground text-xs">
            Read-only access: a project writer can choose a dataset or ask the data agent to search public catalogues.
          </p>
        )}
      </section>

      {/* Searching skeleton */}
      {agentBusy && rankedCandidates.length === 0 && (
        <section role="status" aria-label="Searching public datasets" className="mt-10 border-t pt-5">
          <p className="flex items-center gap-2 text-sky-700 text-xs dark:text-sky-400">
            <span className="inline-flex items-center gap-1" aria-hidden="true">
              <span className="size-1.5 animate-pulse rounded-full bg-current" />
              <span className="size-1.5 animate-pulse rounded-full bg-current [animation-delay:150ms]" />
              <span className="size-1.5 animate-pulse rounded-full bg-current [animation-delay:300ms]" />
            </span>
            The data agent is searching OpenML and UCI…
          </p>
          <div className="mt-4 flex flex-col gap-3.5">
            {[1, 2, 3].map((row) => (
              <div key={row} className="flex flex-col gap-2 border-b pb-3.5">
                <Skeleton className="h-3.5 w-2/5" />
                <Skeleton className="h-2.5 w-3/5" />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Ranked public dataset search results */}
      {rankedCandidates.length > 0 && (
        <section className="mt-10 border-t pt-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold text-foreground text-sm">Public datasets that fit</h2>
            <span className="text-muted-foreground text-xs">
              searched OpenML and UCI · ranked by fit to your description
            </span>
          </div>

          {hasPendingChoiceQuestion && (
            <p className="mt-2 rounded-lg bg-amber-500/10 px-3 py-2 text-amber-900 text-xs ring-1 ring-amber-500/30 dark:text-amber-200">
              The data agent is waiting for your choice — pick a dataset below or answer in the timeline.
            </p>
          )}

          <ol className="mt-2.5 divide-y">
            {rankedCandidates.map(({ candidate, sourceLabel, meta, fits, scoreLabel, chosen }) => (
              <li
                key={candidate.key}
                className={cn(
                  "grid grid-cols-[minmax(0,1fr)_auto] gap-x-5 gap-y-1.5 py-4",
                  chosen && "-mx-3 rounded-lg bg-emerald-500/8 px-3",
                )}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-2.5">
                    <span className="font-semibold text-[15px] text-foreground">{candidate.name}</span>
                    <span className="font-mono text-[11px] text-muted-foreground">{sourceLabel}</span>
                    {candidate.url && (
                      <a
                        href={candidate.url}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Open ${candidate.name} source page`}
                        className="inline-flex text-muted-foreground hover:text-foreground"
                      >
                        <ExternalLink className="size-3" />
                      </a>
                    )}
                    {chosen && (
                      <Badge
                        variant="outline"
                        className="border-emerald-500/40 bg-emerald-500/12 text-[10px] text-emerald-700 dark:text-emerald-300"
                      >
                        Chosen
                      </Badge>
                    )}
                  </div>
                  <p className="mt-1 text-muted-foreground text-xs">{meta}</p>
                  {fits.length > 0 && (
                    <p className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-xs">
                      {fits.map((fit) => (
                        <span
                          key={fit.label}
                          className={
                            fit.ok ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"
                          }
                        >
                          {fit.ok ? "✓" : "✗"} {fit.label}
                        </span>
                      ))}
                    </p>
                  )}
                </div>

                <div className="flex flex-col items-end justify-between gap-2">
                  {scoreLabel && (
                    <span className="font-mono font-medium text-[22px] text-foreground leading-none tabular-nums">
                      {scoreLabel}
                    </span>
                  )}
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={!canWrite || agentBusy}
                    onClick={() => handlePickCatalogueCandidate(candidate)}
                    className="h-7.5 whitespace-nowrap px-3 text-xs"
                  >
                    Use this
                  </Button>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Already in this project */}
      <section ref={projectListRef} id="choose-project-data" className="mt-7">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold text-foreground text-sm">Already in this project</h2>
          {projectDatasets.length > 1 && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="ml-auto"
              aria-pressed={compare}
              onClick={() => setCompare(!compare)}
            >
              {compare ? "Hide comparison" : "Compare fields"}
            </Button>
          )}
          <span className="text-muted-foreground text-xs">
            {datasetsQuery.isPending
              ? "Loading…"
              : `${projectDatasets.length} ${projectDatasets.length === 1 ? "dataset" : "datasets"}`}
          </span>
        </div>

        {datasetsQuery.isPending ? (
          <div className="mt-3 flex flex-col gap-3" role="status" aria-label="Loading project datasets">
            <Skeleton className="h-12 w-full rounded-lg" />
            <Skeleton className="h-12 w-full rounded-lg" />
          </div>
        ) : datasetsQuery.isError ? (
          <Button type="button" variant="outline" size="sm" onClick={() => void datasetsQuery.refetch()}>
            Couldn’t load datasets. Retry
          </Button>
        ) : projectDatasets.length === 0 ? (
          <p className="mt-3 text-muted-foreground text-xs">No datasets in this project yet.</p>
        ) : (
          <ul className="mt-3 divide-y rounded-xl border">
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
                <li key={dataset.id} className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-2 p-3">
                  <span className="grid size-7 place-items-center rounded-md bg-muted text-muted-foreground">
                    <Table2 className="size-3.5" aria-hidden="true" />
                  </span>
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <button
                      type="button"
                      disabled={!version || compare}
                      className="truncate text-left font-medium text-sm enabled:hover:underline"
                      title={dataset.name}
                      aria-expanded={compare || expandedId === dataset.id}
                      onClick={() => setExpandedId(expandedId === dataset.id ? null : dataset.id)}
                    >
                      {dataset.name}
                    </button>
                    <span className="text-muted-foreground text-xs">{formatDatasetMeta(dataset)}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className={cn("hidden whitespace-nowrap text-xs sm:inline", statusClass)}>{statusText}</span>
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
        )}

        <p className="mt-4 text-muted-foreground text-xs">
          Or bring new data:{" "}
          <button
            type="button"
            disabled={!canWrite}
            onClick={() => onOpenAddData("upload")}
            className="cursor-pointer font-medium text-sky-700 underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:opacity-50 dark:text-sky-400"
          >
            upload a CSV or Excel file
          </button>{" "}
          ·{" "}
          <button
            type="button"
            disabled={!canWrite}
            onClick={() => onOpenAddData("connection")}
            className="cursor-pointer font-medium text-sky-700 underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:opacity-50 dark:text-sky-400"
          >
            connect Google Sheets, BigQuery, PostgreSQL or MySQL
          </button>
        </p>
      </section>
    </div>
  );
}
