"use client";

import { useDeferredValue, useMemo, useRef, useState } from "react";

import Link from "next/link";

import { cn } from "cn";
import {
  ArrowRight,
  AtSign,
  CheckCircle2,
  ExternalLink,
  Eye,
  Globe,
  Paperclip,
  Plug,
  Search,
  Table2,
  Upload,
} from "lucide-react";
import { useReducedMotion } from "motion/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useInfiniteDatasets } from "@/hooks/use-datasets-query";
import { type DatasetItem, datasetApproval } from "@/lib/api/services/fetch-datasets";

import { dataSteps, StudioStepPage } from "../../../studio-steps";
import type { LoadWorkspaceSelection } from "../../add-data-dialog";
import { datasetDetailHref } from "../../data-studio-errors";
import { DatasetPreview } from "../../setup-dataset-preview";
import { deriveLiveChoreography, FollowAgentBanner, LiveWorkstreamBanner } from "../../sheet/live-agent-choreography";
import { dswTone } from "../../studio-tone";
import type { LiveThinkingStep, TimelineActor } from "../../timeline-reducer";
import { WORKFLOW_PHASES } from "../phase-definitions";
import type {
  CatalogueCandidate,
  DatasetChoiceArtifact,
  DerivedPhaseState,
  WorkflowPhaseKey,
  WorkflowPhaseProps,
} from "../types";
import { ConfigureDatasetDialog } from "./configure-dataset-dialog";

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

function catalogueSourceUrl(candidate: CatalogueCandidate): string | null {
  if (candidate.url) return candidate.url;
  const uciMatch = /^uci:(\d+)$/i.exec(candidate.key.trim());
  if (uciMatch) return `https://archive.ics.uci.edu/dataset/${uciMatch[1]}`;
  const openmlMatch = /^openml:(\d+)$/i.exec(candidate.key.trim());
  if (openmlMatch) return `https://www.openml.org/d/${openmlMatch[1]}`;
  return null;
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
type ChooseProps = WorkflowPhaseProps & {
  phaseStates: readonly DerivedPhaseState[];
  homeHref?: string;
  activeActor?: TimelineActor | null;
  activeLiveStep?: LiveThinkingStep | null;
  workingPhase?: WorkflowPhaseKey | null;
  onFollowAgent?: (targetPhase?: WorkflowPhaseKey) => void;
};

export function ChoosePhase({
  homeHref,
  project,
  canWrite,
  phaseStates,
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
  activeActor = null,
  activeLiveStep = null,
  workingPhase = null,
  onFollowAgent,
}: ChooseProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const [query, setQuery] = useState("");
  const [projectSearch, setProjectSearch] = useState("");
  const deferredSearch = useDeferredValue(projectSearch.trim());
  const [compare, setCompare] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{
    selection: LoadWorkspaceSelection;
    dataset?: DatasetItem;
  } | null>(null);
  const [configureTarget, setConfigureTarget] = useState<LoadWorkspaceSelection | null>(null);
  const projectListRef = useRef<HTMLElement>(null);

  const datasetsQuery = useInfiniteDatasets(project.id, {
    pageSize: 20,
    filters: deferredSearch ? { q: deferredSearch } : undefined,
    enabled: Boolean(project.id),
    silentErrorCodes: ["FORBIDDEN", "NOT_FOUND"],
  });
  const projectDatasets = datasetsQuery.datasets;
  const totalProjectDatasets = datasetsQuery.totalItems ?? projectDatasets.length;

  const checked = Boolean(progress.clean_version);
  const liveWorking = Boolean(agentBusy) || Boolean(isChecking);
  const liveChoreography = useMemo(
    () =>
      deriveLiveChoreography({
        activePhase: "choose",
        working: liveWorking,
        activeLiveStep,
        activeActor,
        fallbackAction: isChecking
          ? `Loading & checking ${datasetInfo?.datasetName ?? datasetInfo?.filename ?? "dataset"}`
          : "Searching public catalogues and preparing dataset intake",
        columns: [],
      }),
    [activeActor, activeLiveStep, datasetInfo?.datasetName, datasetInfo?.filename, isChecking, liveWorking],
  );
  const shouldShowFollowBanner = liveWorking && checked && Boolean(workingPhase) && workingPhase !== "choose";
  const workingPhaseLabel = workingPhase
    ? (WORKFLOW_PHASES.find((phase) => phase.key === workingPhase)?.shortLabel ?? workingPhase)
    : "Intake";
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
    setConfigureTarget({
      datasetId: dataset.id,
      datasetName: dataset.name,
      versionId: v.id,
      versionNumber: v.version_number,
      sourceType: v.source_type,
      outcome: null,
      rowCount: v.row_count,
      columnCount: v.column_names.length,
      columnNames: v.column_names,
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

  const liveBanner = liveWorking ? (
    shouldShowFollowBanner ? (
      <FollowAgentBanner
        choreography={liveChoreography}
        workingPhaseLabel={workingPhaseLabel}
        onFollow={() => {
          if (onFollowAgent) onFollowAgent(workingPhase ?? undefined);
          else if (workingPhase) onSelectPhase(workingPhase);
        }}
        reducedMotion={reducedMotion}
      />
    ) : (
      <LiveWorkstreamBanner choreography={liveChoreography} reducedMotion={reducedMotion} />
    )
  ) : null;

  if (checked && homeHref) {
    return (
      <StudioStepPage
        steps={dataSteps(phaseStates)}
        onSelect={onSelectPhase}
        active="choose"
        title={datasetInfo?.datasetName ?? datasetInfo?.filename ?? "Current dataset"}
        detail={datasetInfo?.versionNumber != null ? "v" + datasetInfo.versionNumber : undefined}
        purpose="Start a new run from Home to work with a different dataset."
      >
        {liveBanner}
        <div>
          <Button asChild variant="outline">
            <Link href={homeHref}>Workspace home</Link>
          </Button>
        </div>
      </StudioStepPage>
    );
  }
  return (
    <StudioStepPage
      steps={dataSteps(phaseStates)}
      onSelect={onSelectPhase}
      active="choose"
      title="What do you want to study?"
      purpose="Pick project data or describe your question to find a public dataset."
    >
      {liveBanner}
      <section className="relative">
        {isChecking ? (
          <div
            role="status"
            aria-live="polite"
            className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sky-500/10 px-3.5 py-2.5 text-xs ring-1 ring-sky-500/25"
          >
            <span className="flex min-w-0 items-center gap-2 font-medium text-sky-900 dark:text-sky-200">
              <Spinner className="size-3.5 shrink-0" />
              <span className="truncate">
                Loading &amp; checking {datasetInfo?.datasetName ?? datasetInfo?.filename ?? "dataset"}…
              </span>
            </span>
            <span className="shrink-0 text-muted-foreground text-xs">Stay here to confirm before moving to Step 2</span>
          </div>
        ) : (
          checked && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-500/10 px-3.5 py-2.5 text-xs ring-1 ring-emerald-500/25">
              <span className="flex min-w-0 items-center gap-2 font-medium text-emerald-800 dark:text-emerald-200">
                <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  Loaded: {datasetInfo?.datasetName ?? datasetInfo?.filename ?? "Workspace dataset"}
                  {datasetInfo?.versionNumber !== null && datasetInfo?.versionNumber !== undefined
                    ? ` · v${datasetInfo.versionNumber}`
                    : ""}
                </span>
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                {datasetInfo?.datasetId && datasetInfo?.versionId && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() =>
                      setPreviewTarget({
                        selection: {
                          datasetId: datasetInfo.datasetId as string,
                          datasetName: datasetInfo.datasetName ?? datasetInfo.filename ?? "Workspace dataset",
                          versionId: datasetInfo.versionId as string,
                          versionNumber: datasetInfo.versionNumber ?? 1,
                          sourceType: datasetInfo.sourceType ?? "upload",
                          outcome: null,
                          rowCount: datasetInfo.rows ?? null,
                          columnCount: datasetInfo.columns ?? null,
                        },
                      })
                    }
                    className="shrink-0 whitespace-nowrap bg-background/80"
                  >
                    <Eye data-icon="inline-start" className="size-3.5" />
                    Preview
                  </Button>
                )}
                <Button
                  type="button"
                  size="xs"
                  onClick={() => onSelectPhase("intake")}
                  className="shrink-0 whitespace-nowrap"
                >
                  Continue to Step 2: Intake
                  <ArrowRight data-icon="inline-end" />
                </Button>
              </div>
            </div>
          )
        )}

        {/* Composer box */}
        <div className="mt-6 rounded-2xl bg-card shadow-sm ring-1 ring-border transition-shadow focus-within:ring-2 focus-within:ring-ring/50">
          <label className="relative block px-4.5 pt-4 pb-1.5">
            <span className="sr-only">Describe the data you need</span>
            <textarea
              rows={2}
              value={query}
              disabled={!canWrite || !onAskAgent || agentBusy}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  handleSearch();
                }
              }}
              placeholder="Describe the data you need, e.g. student exam scores with study habits, 1,000+ rows"
              className="field-sizing-content max-h-44 min-h-11 w-full resize-none border-0 bg-transparent text-[15px] text-foreground leading-relaxed outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-60"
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
              disabled={!canWrite || isChecking}
              onClick={() => onOpenAddData("connection")}
              className="h-7.5 whitespace-nowrap px-2.5 font-normal text-muted-foreground text-xs hover:text-foreground"
            >
              <Plug data-icon="inline-start" />
              Connect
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
            <Button
              variant="ghost"
              size="sm"
              key={example}
              type="button"
              disabled={!canWrite || agentBusy}
              onClick={() => setQuery(example)}
              className="max-w-full truncate"
            >
              {example}
            </Button>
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
        <section role="status" aria-label="Searching public datasets" className="mt-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-foreground text-sm">Public datasets that fit</h2>
            <p className="flex items-center gap-2 text-sky-700 text-xs dark:text-sky-400">
              <span className="inline-flex items-center gap-1" aria-hidden="true">
                <span className="size-1.5 animate-pulse rounded-full bg-current" />
                <span className="size-1.5 animate-pulse rounded-full bg-current [animation-delay:150ms]" />
                <span className="size-1.5 animate-pulse rounded-full bg-current [animation-delay:300ms]" />
              </span>
              Searching OpenML and UCI…
            </p>
          </div>
          <div className="mt-3 divide-y rounded-xl border bg-card">
            {[1, 2, 3].map((row) => (
              <div key={row} className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-3 p-3">
                <Skeleton className="size-7 rounded-md" />
                <div className="flex flex-col gap-1.5">
                  <Skeleton className="h-3.5 w-2/5" />
                  <Skeleton className="h-2.5 w-3/5" />
                </div>
                <Skeleton className="h-7.5 w-20 rounded-md" />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Ranked public dataset search results */}
      {rankedCandidates.length > 0 && (
        <section className="mt-7">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-baseline gap-2">
              <h2 className="font-semibold text-foreground text-sm">Public datasets that fit</h2>
              <span className="text-muted-foreground text-xs tabular-nums">
                {rankedCandidates.length} {rankedCandidates.length === 1 ? "dataset" : "datasets"}
              </span>
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {hasPendingChoiceQuestion && (
                <Badge
                  variant="outline"
                  className="border-amber-500/40 bg-amber-500/10 font-medium text-[11px] text-amber-800 dark:text-amber-300"
                >
                  Waiting for your choice
                </Badge>
              )}
              <span className="text-muted-foreground text-xs">OpenML &amp; UCI · ranked by fit</span>
            </div>
          </div>

          <ol className="mt-3 divide-y overflow-hidden rounded-xl border bg-card">
            {rankedCandidates.map(({ candidate, sourceLabel, meta, fits, scoreLabel, chosen }) => {
              const keyNeedle = `(${candidate.key.toLowerCase()})`;
              const downloaded = projectDatasets.find(
                (ds) => ds.latest_version && ds.name.toLowerCase().includes(keyNeedle),
              );
              const sourceUrl = catalogueSourceUrl(candidate);
              return (
                <li
                  key={candidate.key}
                  className={cn(
                    "grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-3 p-3 transition-colors hover:bg-muted/30",
                    chosen && "bg-emerald-500/8",
                  )}
                >
                  <span className={`grid size-7 shrink-0 place-items-center rounded-md border ${dswTone.analysis}`}>
                    <Globe className="size-3.5" aria-hidden="true" />
                  </span>
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium text-foreground text-sm">{candidate.name}</span>
                      <Badge variant="secondary" className="h-5 px-1.5 font-mono font-normal text-[10.5px]">
                        {sourceLabel}
                      </Badge>
                      {chosen && (
                        <Badge
                          variant="outline"
                          className="h-5 border-emerald-500/40 bg-emerald-500/12 px-1.5 text-[10.5px] text-emerald-700 dark:text-emerald-300"
                        >
                          Chosen
                        </Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-muted-foreground text-xs">
                      <span>{meta}</span>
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
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {scoreLabel && (
                      <span className="hidden font-mono font-medium text-muted-foreground text-xs tabular-nums sm:inline">
                        Fit {scoreLabel}
                      </span>
                    )}
                    {downloaded?.latest_version ? (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          const v = downloaded.latest_version;
                          if (!v) return;
                          setPreviewTarget({
                            dataset: downloaded,
                            selection: {
                              datasetId: downloaded.id,
                              datasetName: downloaded.name,
                              versionId: v.id,
                              versionNumber: v.version_number,
                              sourceType: v.source_type,
                              outcome: null,
                              rowCount: v.row_count,
                              columnCount: v.column_names.length,
                              columnNames: v.column_names,
                            },
                          });
                        }}
                        className="h-7.5 whitespace-nowrap px-2.5 text-xs"
                      >
                        <Eye data-icon="inline-start" className="size-3.5" />
                        Preview
                      </Button>
                    ) : (
                      sourceUrl && (
                        <Button asChild size="xs" variant="outline" className="h-7.5 whitespace-nowrap px-2.5 text-xs">
                          <a href={sourceUrl} target="_blank" rel="noreferrer">
                            Source
                            <ExternalLink data-icon="inline-end" className="size-3" />
                          </a>
                        </Button>
                      )
                    )}
                    <Button
                      type="button"
                      size="xs"
                      variant={chosen ? "secondary" : "default"}
                      disabled={!canWrite || agentBusy}
                      onClick={() => handlePickCatalogueCandidate(candidate)}
                      className="h-7.5 whitespace-nowrap px-3 text-xs"
                    >
                      {chosen ? "Selected" : "Use dataset"}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {/* Already in this project */}
      <section ref={projectListRef} id="choose-project-data" className="mt-7">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-baseline gap-2">
            <h2 className="font-semibold text-foreground text-sm">Already in this project</h2>
            <span className="text-muted-foreground text-xs tabular-nums">
              {datasetsQuery.isPending
                ? "Loading…"
                : `${totalProjectDatasets} ${totalProjectDatasets === 1 ? "dataset" : "datasets"}`}
            </span>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {projectDatasets.length > 1 && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                aria-pressed={compare}
                onClick={() => setCompare(!compare)}
              >
                {compare ? "Hide comparison" : "Compare fields"}
              </Button>
            )}
            {canWrite && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={isChecking}
                  onClick={() => onOpenAddData("upload")}
                >
                  <Upload data-icon="inline-start" className={dswTone.dataIcon} />
                  Upload file
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={isChecking}
                  onClick={() => onOpenAddData("connection")}
                >
                  <Plug data-icon="inline-start" className={dswTone.dataIcon} />
                  Connect
                </Button>
              </>
            )}
          </div>
        </div>

        {(projectDatasets.length > 0 || projectSearch.length > 0) && (
          <div className="relative mt-3">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={projectSearch}
              onChange={(event) => setProjectSearch(event.target.value)}
              placeholder="Search project datasets…"
              aria-label="Search project datasets"
              className="h-8 pl-8 text-xs"
            />
          </div>
        )}

        {datasetsQuery.isPending ? (
          <div className="mt-3 flex flex-col gap-3" role="status" aria-label="Loading project datasets">
            <Skeleton className="h-12 w-full rounded-lg" />
            <Skeleton className="h-12 w-full rounded-lg" />
          </div>
        ) : datasetsQuery.isError ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => void datasetsQuery.refetch()}
          >
            Couldn’t load datasets. Retry
          </Button>
        ) : projectDatasets.length === 0 ? (
          <p className="mt-3 text-muted-foreground text-xs">
            {deferredSearch ? `No datasets matching "${deferredSearch}".` : "No datasets in this project yet."}
          </p>
        ) : (
          <>
            <ul className="mt-3 divide-y overflow-hidden rounded-xl border bg-card">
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
                  <li
                    key={dataset.id}
                    className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-3 p-3 transition-colors hover:bg-muted/30"
                  >
                    <span className={`grid size-7 place-items-center rounded-md border ${dswTone.data}`}>
                      <Table2 className="size-3.5" aria-hidden="true" />
                    </span>
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        type="button"
                        disabled={!version || compare}
                        className="h-auto w-fit max-w-full justify-start truncate px-0 py-0 text-left font-medium text-sm hover:bg-transparent enabled:hover:underline"
                        title={dataset.name}
                        aria-expanded={compare || expandedId === dataset.id}
                        onClick={() => setExpandedId(expandedId === dataset.id ? null : dataset.id)}
                      >
                        {dataset.name}
                      </Button>
                      <span className="text-muted-foreground text-xs">{formatDatasetMeta(dataset)}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className={cn("hidden whitespace-nowrap text-xs sm:inline", statusClass)}>
                        {statusText}
                      </span>
                      {ready && version && (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() =>
                            setPreviewTarget({
                              dataset,
                              selection: {
                                datasetId: dataset.id,
                                datasetName: dataset.name,
                                versionId: version.id,
                                versionNumber: version.version_number,
                                sourceType: version.source_type,
                                outcome: null,
                                rowCount: version.row_count,
                                columnCount: version.column_names.length,
                                columnNames: version.column_names,
                              },
                            })
                          }
                          className="h-7.5 whitespace-nowrap px-2.5 text-xs"
                        >
                          <Eye data-icon="inline-start" className="size-3.5" />
                          Preview
                        </Button>
                      )}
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

            {datasetsQuery.hasNextPage && (
              <div className="mt-3 flex items-center justify-between gap-3">
                <span className="text-muted-foreground text-xs tabular-nums">
                  Showing {projectDatasets.length} of {totalProjectDatasets} datasets
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={datasetsQuery.isFetchingNextPage}
                  onClick={() => void datasetsQuery.loadMore()}
                >
                  {datasetsQuery.isFetchingNextPage ? "Loading more…" : "Load more"}
                </Button>
              </div>
            )}
          </>
        )}
      </section>

      <Dialog open={previewTarget !== null} onOpenChange={(open) => !open && setPreviewTarget(null)}>
        <DialogContent className="flex h-[80dvh] max-h-[85dvh] flex-col gap-3 sm:max-w-5xl">
          {previewTarget && (
            <>
              <DialogHeader className="shrink-0">
                <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
                  <DialogTitle className="flex min-w-0 items-center gap-2">
                    <Table2 className={`size-4 shrink-0 ${dswTone.dataIcon}`} aria-hidden="true" />
                    <span className="truncate">{previewTarget.selection.datasetName}</span>
                    <Badge variant="secondary" className={`shrink-0 font-mono text-[11px] ${dswTone.data}`}>
                      v{previewTarget.selection.versionNumber}
                    </Badge>
                  </DialogTitle>
                  {previewTarget.dataset && canWrite && (
                    <Button
                      type="button"
                      size="xs"
                      disabled={isChecking || agentBusy}
                      onClick={() => {
                        const ds = previewTarget.dataset;
                        setPreviewTarget(null);
                        if (ds) handleUseProjectDataset(ds);
                      }}
                    >
                      Use dataset
                    </Button>
                  )}
                </div>
                <DialogDescription>
                  {[
                    previewTarget.selection.rowCount !== null
                      ? `${numFmt.format(previewTarget.selection.rowCount)} rows`
                      : null,
                    previewTarget.selection.columnCount !== null
                      ? `${numFmt.format(previewTarget.selection.columnCount)} columns`
                      : null,
                    "Showing sample preview rows.",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </DialogDescription>
              </DialogHeader>
              <DatasetPreview projectId={project.id} selection={previewTarget.selection} sample={false} />
            </>
          )}
        </DialogContent>
      </Dialog>
      <ConfigureDatasetDialog
        projectId={project.id}
        selection={configureTarget}
        busy={isChecking || agentBusy}
        onOpenChange={(open) => {
          if (!open) setConfigureTarget(null);
        }}
        onPreview={(selection) => {
          const matchedDataset = projectDatasets.find((d) => d.id === selection.datasetId);
          setConfigureTarget(null);
          setPreviewTarget({ selection, dataset: matchedDataset });
        }}
        onConfirm={(configured) => {
          setConfigureTarget(null);
          void onRunChecks(configured);
        }}
      />
    </StudioStepPage>
  );
}
