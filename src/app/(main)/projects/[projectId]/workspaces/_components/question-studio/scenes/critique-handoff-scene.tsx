"use client";

import { useMemo, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { AlertCircle, Check, ChevronRight, Play } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { invalidateHswWorkspace, useHswMutationScope } from "@/hooks/use-hsw-workflow";
import {
  type HswStudioCritiqueObjection,
  type HswStudioExitCheck,
  type HswStudioSummary,
  hswApi,
  type QuestionPhaseKey,
} from "@/lib/api/services/hsw";

import type { LiveAgentChoreography } from "../../data-studio/sheet/live-agent-choreography";
import { stripInternalIdsFromCopy } from "../../data-studio/timeline-reducer";
import {
  extractRecordText,
  formatClaimCeiling,
  formatMaybeInt,
  HswDetailDialog,
  HswNotice,
  HswRingCard,
  HswSection,
  humanizeHswKey,
} from "./scene-shared";

type ObjectionFilter = "all" | "open" | "answered" | "blocking";

const STEP_LABELS: Record<string, string> = {
  context: "Context",
  question: "Question",
  literature: "Literature",
  synthesis: "Synthesis",
  hypothesis: "Hypothesis",
  critique: "Critique",
  handoff: "Handoff",
};

function countApplicableChecks(checks: readonly HswStudioExitCheck[]) {
  let passed = 0;
  let applicable = 0;
  let failed = 0;
  let unknown = 0;
  for (const c of checks) {
    if (c.state === "na") continue;
    applicable += 1;
    if (c.state === "pass") passed += 1;
    else if (c.state === "fail") failed += 1;
    else unknown += 1;
  }
  return { passed, applicable, failed, unknown, pending: applicable - passed };
}

function checkStateBadge(state: string): { label: string; dotClass: string; badgeClass: string } {
  if (state === "pass") {
    return {
      label: "Met",
      dotClass: "bg-teal-600 dark:bg-teal-400",
      badgeClass: "border-teal-600/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300",
    };
  }
  if (state === "fail") {
    return {
      label: "Not met",
      dotClass: "bg-rose-600 dark:bg-rose-400",
      badgeClass: "border-rose-500/35 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:text-rose-300",
    };
  }
  if (state === "na") {
    return {
      label: "N/A",
      dotClass: "bg-muted-foreground/40",
      badgeClass: "border-border bg-muted/40 text-muted-foreground",
    };
  }
  return {
    label: "Pending",
    dotClass: "bg-amber-500 dark:bg-amber-400",
    badgeClass: "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
  };
}

function objectionOutcomeBadge(item: HswStudioCritiqueObjection): { label: string; className: string } {
  const outcome = item.resolution?.outcome?.trim();
  if (outcome) {
    const lower = outcome.toLowerCase();
    return {
      label: humanizeHswKey(outcome),
      className:
        lower === "fixed" || lower === "resolved" || lower === "addressed"
          ? "border-teal-600/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
          : "border-sky-600/30 bg-sky-500/10 text-sky-800 dark:border-sky-400/35 dark:text-sky-300",
    };
  }
  if ((item.status ?? "").toLowerCase() === "rejected") {
    return {
      label: "Rejected",
      className: "border-border bg-muted/50 text-muted-foreground",
    };
  }
  return {
    label: item.blocking ? "Blocking" : "Open",
    className: item.blocking
      ? "border-rose-500/35 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:text-rose-300"
      : "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
  };
}

const REVIEW_LABELS: Record<string, string> = {
  missed_study: "Missing study",
  refutable: "Test criteria",
  chain: "Supporting evidence",
  confounder: "Alternative explanation",
  claim: "Research focus",
  measure: "Measurement",
  critique: "Independent review",
  resolved: "Review responses",
  feasible: "Test feasibility",
  chosen: "Question and hypothesis selection",
  package: "Handoff brief",
  ready: "Experiment Design readiness",
  ethics: "Ethics review",
};

function reviewCopy(text: string) {
  return stripInternalIdsFromCopy(
    text.replace(
      /\b(run|question|hypothesis|protocol|sourcecard|decision|challengecheck|analysis|pattern|finding|claim|card|job|step)-[a-f0-9]{8,}(?:@\d+)?\b/gi,
      (_, type: string) => {
        const label = type.toLowerCase();
        if (label === "sourcecard") return "the source";
        if (label === "challengecheck") return "the review";
        if (["run", "question", "hypothesis", "protocol", "decision"].includes(label)) return `the ${label}`;
        return "the record";
      },
    ),
  )
    .replace(/\bthe the\b/gi, "the")
    .replace(/\bthe record and the record\b/gi, "the records")
    .replace(/\brefuted_if\b/g, "refutation")
    .replace(/\bsesoi is null\b/gi, "no minimum effect was set")
    .replace(/\bprediction(?: is)?\s*!=\s*0\b(?!\.\d)/gi, "prediction is nonzero");
}

function objectionPreview(item: HswStudioCritiqueObjection) {
  if (item.check === "refutable" && /\bsesoi is null\b/i.test(item.text)) {
    return "No minimum effect was set, so it is unclear what result would disprove this hypothesis.";
  }
  const text = reviewCopy(item.text)
    .replace(/^The reviewer expects (.+?) \(doi [^)]+\) in this review.*$/i, "$1")
    .replace(/\s*\(doi\s+10\.[^)]+\)/gi, "");
  return text.split(/(?<=[.!?])\s+(?=[A-Z])/)[0];
}

function reviewLabel(key: string) {
  return REVIEW_LABELS[key] ?? humanizeHswKey(reviewCopy(key));
}

function objectionTitle(item: HswStudioCritiqueObjection, summary: HswStudioSummary | null | undefined) {
  const subject = item.subject?.split("@")[0];
  const h = summary?.hypotheses.findIndex((entry) => entry.detail.id === subject) ?? -1;
  const q = summary?.questions.findIndex((entry) => entry.detail.id === subject) ?? -1;
  const target = h >= 0 ? `H${h + 1}` : q >= 0 ? `Q${q + 1}` : null;
  const topic = item.check ? reviewLabel(item.check) : null;
  if (target) return topic ? `${target} · ${topic}` : target;
  if (topic) return topic;
  const label = stripInternalIdsFromCopy(subject ?? "");
  return label ? humanizeHswKey(label) : "Review note";
}

function formatEvidenceLines(raw: unknown): string[] {
  return (Array.isArray(raw) ? raw : [raw])
    .map((entry) => stripInternalIdsFromCopy(extractRecordText(entry)))
    .filter(Boolean);
}

/* ============================================================================
 * STEP 06 · CRITIQUE V2 SCENE
 * ========================================================================== */
export function CritiqueScene({
  projectId,
  workspaceId,
  canWrite,
  summary,
  liveAgent,
}: {
  projectId: string;
  workspaceId: string;
  canWrite: boolean;
  summary: HswStudioSummary | null | undefined;
  liveAgent?: LiveAgentChoreography | null;
}) {
  const queryClient = useQueryClient();
  const { runId, reportError } = useHswMutationScope(projectId, workspaceId);
  const [filter, setFilter] = useState<ObjectionFilter>("all");
  const [selectedObj, setSelectedObj] = useState<HswStudioCritiqueObjection | null>(null);
  const [runningCritique, setRunningCritique] = useState(false);

  const review = summary?.review;
  const critique = review?.critique;
  const preflight = review?.preflight;
  const objections = critique?.objections ?? [];

  const isStale = (critique?.state ?? "").toLowerCase() === "stale";
  const preflightCounts = useMemo(() => countApplicableChecks(preflight?.checks ?? []), [preflight?.checks]);

  const objCounts = useMemo(() => {
    let open = 0;
    let answered = 0;
    let blocking = 0;
    for (const item of objections) {
      if (item.resolution) answered += 1;
      else if ((item.status ?? "").toLowerCase() !== "rejected") open += 1;
      if (item.blocking && !item.resolution) blocking += 1;
    }
    return { all: objections.length, open, answered, blocking };
  }, [objections]);

  const filteredObjections = useMemo(() => {
    return objections.filter((item) => {
      if (filter === "open") return !item.resolution && (item.status ?? "").toLowerCase() !== "rejected";
      if (filter === "answered") return Boolean(item.resolution);
      if (filter === "blocking") return item.blocking && !item.resolution;
      return true;
    });
  }, [objections, filter]);

  const handleRunCritique = async () => {
    if (!canWrite || runningCritique) return;
    setRunningCritique(true);
    try {
      await hswApi.runCritique(projectId, workspaceId, runId);
      toast.success("Independent critique completed.");
      await invalidateHswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      reportError(err, "Could not run independent critique.");
    } finally {
      setRunningCritique(false);
    }
  };

  const ringTitle =
    preflightCounts.applicable === 0
      ? "Pre-flight checks not yet evaluated"
      : preflightCounts.pending === 0
        ? "All pre-flight checks passed"
        : `${preflightCounts.pending} pre-flight ${preflightCounts.pending === 1 ? "check" : "checks"} pending`;

  const ringSubtitle = [
    objections.length > 0
      ? `${objCounts.answered} of ${objections.length} objections answered`
      : "No critique objections recorded yet",
    (critique?.blockers.length ?? 0) > 0 ? `${critique?.blockers.length} open blockers` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      {/* 1. Preflight Ring Summary */}
      <HswRingCard
        passed={preflightCounts.passed}
        total={preflightCounts.applicable}
        title={ringTitle}
        subtitle={ringSubtitle}
        className={cn(liveAgent?.working && "border-sky-500/40 ring-1 ring-sky-500/15")}
        action={
          canWrite ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-7 gap-1"
              disabled={runningCritique}
              onClick={() => void handleRunCritique()}
            >
              {runningCritique ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <Play data-icon="inline-start" className="size-3" />
              )}
              {runningCritique ? "Running critique…" : critique?.id ? "Re-run critique" : "Run critique"}
            </Button>
          ) : undefined
        }
      />

      {/* 2. Prominent Stale Warning (always shown when critique is stale, even if all prior objections have answers) */}
      {isStale && (
        <HswNotice>
          <strong className="font-semibold">Review out of date.</strong>{" "}
          {canWrite ? "Run the review again before handoff." : "The workspace changed after this review."}
        </HswNotice>
      )}

      {/* 3. Two-column Critique Threads + Pre-flight Checks */}
      <div className="grid grid-cols-1 items-start gap-4 @2xl:grid-cols-[1.35fr_1fr]">
        {/* Left: Review threads */}
        <HswSection
          ariaLabel="Review threads"
          title="Review threads"
          bodyClassName="p-0"
          action={
            objections.length > 0 && (objCounts.answered !== objCounts.all || filter !== "all") ? (
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: "all" as const, label: "All", count: objCounts.all },
                    ...(objCounts.open > 0 ? [{ id: "open" as const, label: "Open", count: objCounts.open }] : []),
                    ...(objCounts.answered > 0
                      ? [{ id: "answered" as const, label: "Answered", count: objCounts.answered }]
                      : []),
                    ...(objCounts.blocking > 0
                      ? [{ id: "blocking" as const, label: "Blocking", count: objCounts.blocking }]
                      : []),
                  ] as const
                ).map((tab) => {
                  const active = filter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFilter(tab.id)}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                        active
                          ? "border-foreground bg-foreground text-background"
                          : "border-border/80 bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                      )}
                    >
                      <span>{tab.label}</span>
                      <span className={cn("font-mono text-[10px] tabular-nums", active ? "opacity-80" : "opacity-65")}>
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : undefined
          }
        >
          {filteredObjections.length === 0 ? (
            <div className="border-border/70 border-t px-4 py-8 text-center text-muted-foreground text-xs">
              {objections.length === 0
                ? "No critique objections recorded yet."
                : "No objections match the current filter."}
            </div>
          ) : (
            <ul className="divide-y divide-border/70 border-border/70 border-t">
              {filteredObjections.map((item) => {
                const badge = objectionOutcomeBadge(item);
                return (
                  <li key={`${critique?.id ?? "critique"}-v${critique?.version ?? 0}-${item.number}`}>
                    <button
                      type="button"
                      onClick={() => setSelectedObj(item)}
                      className="group flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/25"
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-foreground text-xs">{objectionTitle(item, summary)}</span>
                          {item.blocking && !item.resolution && badge.label !== "Blocking" && (
                            <span className="text-destructive text-xs">Blocking</span>
                          )}
                        </div>
                        <p className="line-clamp-2 text-muted-foreground text-xs leading-relaxed">
                          {objectionPreview(item)}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
                        <Badge variant="outline" className={cn("h-5 px-2 font-medium text-[10.5px]", badge.className)}>
                          {badge.label}
                        </Badge>
                        <ChevronRight
                          className="size-3.5 text-muted-foreground/35 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground/70"
                          aria-hidden
                        />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </HswSection>

        {/* Right: Pre-flight Checks */}
        <HswSection
          ariaLabel="Pre-flight checks"
          title="Pre-flight checks"
          subtitle={
            preflight && !preflight.applicable && preflight.why_not
              ? reviewCopy(preflight.why_not)
              : `${preflightCounts.passed}/${preflightCounts.applicable} applicable checks met`
          }
          bodyClassName="p-0"
        >
          {preflight && preflight.checks.length > 0 ? (
            <ul className="divide-y divide-border/60 border-border/70 border-t">
              {preflight.checks.map((check) => {
                const st = checkStateBadge(check.state);
                return (
                  <li key={check.name} className="flex items-start justify-between gap-3 px-4 py-2.5 text-xs">
                    <div className="flex min-w-0 flex-1 items-start gap-2">
                      <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", st.dotClass)} aria-hidden />
                      <div className="min-w-0">
                        <div className="font-medium text-foreground">{reviewLabel(check.name)}</div>
                        {check.why && check.state !== "pass" && (
                          <p className="mt-0.5 text-[11px] text-muted-foreground leading-snug">
                            {reviewCopy(check.why)}
                          </p>
                        )}
                      </div>
                    </div>
                    <Badge variant="outline" className={cn("h-5 shrink-0 px-2 text-[10.5px]", st.badgeClass)}>
                      {st.label}
                    </Badge>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="border-border/70 border-t px-4 py-6 text-center text-muted-foreground text-xs">
              No pre-flight checks recorded yet.
            </div>
          )}
        </HswSection>
      </div>

      {/* Objection Full Detail Modal */}
      <HswDetailDialog
        open={selectedObj !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedObj(null);
        }}
        title={selectedObj ? objectionTitle(selectedObj, summary) : "Objection detail"}
        description={
          selectedObj
            ? [
                selectedObj.severity ? `${humanizeHswKey(selectedObj.severity)} priority` : null,
                selectedObj.blocking ? "Blocking" : "Non-blocking",
                critique?.version ? `Critique v${critique.version}` : null,
              ]
                .filter(Boolean)
                .join(" · ")
            : undefined
        }
        footer={
          <Button type="button" size="sm" variant="outline" onClick={() => setSelectedObj(null)}>
            Close
          </Button>
        }
      >
        {selectedObj && (
          <div className="flex flex-col gap-3.5 text-xs">
            <div>
              <div className="font-medium text-foreground">Objection</div>
              <p className="mt-1 text-foreground/95 leading-relaxed">{reviewCopy(selectedObj.text)}</p>
            </div>

            {selectedObj.clear_when && (
              <div>
                <div className="font-medium text-foreground">Clear when</div>
                <p className="mt-1 text-muted-foreground leading-relaxed">{reviewCopy(selectedObj.clear_when)}</p>
              </div>
            )}

            {formatEvidenceLines(selectedObj.evidence).length > 0 && (
              <div>
                <div className="font-medium text-foreground">Critic evidence</div>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-muted-foreground">
                  {formatEvidenceLines(selectedObj.evidence).map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </div>
            )}

            {selectedObj.resolution ? (
              <div className="rounded-lg border bg-muted/20 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-foreground">Recorded response</span>
                  <Badge variant="outline" className="h-5 px-2 text-[10.5px] capitalize">
                    {humanizeHswKey(selectedObj.resolution.outcome)}
                  </Badge>
                </div>
                {selectedObj.resolution.why && (
                  <p className="mt-1.5 text-muted-foreground leading-relaxed">
                    {reviewCopy(selectedObj.resolution.why)}
                  </p>
                )}
                {formatEvidenceLines(selectedObj.resolution.evidence).length > 0 && (
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-muted-foreground">
                    {formatEvidenceLines(selectedObj.resolution.evidence).map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                )}
              </div>
            ) : selectedObj.rejected_why ? (
              <div className="rounded-lg border bg-muted/20 p-3">
                <div className="font-medium text-foreground">Rejected by safeguard</div>
                <p className="mt-1 text-muted-foreground">{reviewCopy(selectedObj.rejected_why)}</p>
              </div>
            ) : (
              <p className="text-amber-800 dark:text-amber-300">Awaiting response from the researcher or agent.</p>
            )}

            {isStale && (
              <p className="text-[11px] text-amber-800 dark:text-amber-300">
                Note: This critique predates the latest workspace changes.
              </p>
            )}
          </div>
        )}
      </HswDetailDialog>
    </div>
  );
}

/* ============================================================================
 * STEP 07 · HANDOFF V2 SCENE
 * ========================================================================== */
export function HandoffScene({
  summary,
  liveAgent,
  onNavigate,
}: {
  summary: HswStudioSummary | null | undefined;
  liveAgent?: LiveAgentChoreography | null;
  onNavigate: (phase: QuestionPhaseKey) => void;
}) {
  const [limitationsDialogOpen, setLimitationsDialogOpen] = useState(false);

  const ctx = summary?.context;
  const questions = summary?.questions ?? [];
  const hypotheses = summary?.hypotheses ?? [];
  const evidence = summary?.evidence;
  const review = summary?.review;

  const primaryQuestion = useMemo(() => questions.find((q) => q.role === "primary") ?? null, [questions]);

  // Count exit_requirements across applicable steps ONCE (preflight is already the critique step inside exit_requirements).
  const exitStats = useMemo(() => {
    const reqs = review?.exit_requirements ?? [];
    let passed = 0;
    let applicable = 0;
    const openByStep: Array<{ step: QuestionPhaseKey; label: string; pendingCount: number; summary: string }> = [];

    for (const req of reqs) {
      if (!req.applicable) continue;
      const counts = countApplicableChecks(req.checks);
      passed += counts.passed;
      applicable += counts.applicable;
      if (counts.pending > 0) {
        const firstWhy = req.pending[0]?.why || humanizeHswKey(req.pending[0]?.name);
        openByStep.push({
          step: req.step as QuestionPhaseKey,
          label: STEP_LABELS[req.step] ?? humanizeHswKey(req.step),
          pendingCount: counts.pending,
          summary: firstWhy,
        });
      }
    }
    return { passed, applicable, pending: applicable - passed, openByStep };
  }, [review?.exit_requirements]);

  const sealedRows =
    typeof ctx?.data.holdout.rows === "number" && ctx.data.holdout.rows > 0 ? ctx.data.holdout.rows : null;
  const visitedCount = review?.workflow.visited.length ?? 0;

  const verifiedLitCount = evidence?.verified_literature.length ?? 0;
  const dataEntriesCount = evidence?.data_entries.length ?? 0;
  const ethicsItems = review?.ethics?.items ?? [];
  const ethicsReviewed = ethicsItems.filter((item) => item.answered || item.known).length;

  const critiqueState = review?.critique.state ?? null;
  const critiqueStale = (critiqueState ?? "").toLowerCase() === "stale";
  const critiqueObjections = review?.critique.objections ?? [];
  const critiqueAnswered = critiqueObjections.filter((o) => Boolean(o.resolution)).length;

  const latestHandoff = review?.handoff.latest ?? null;
  const carriedLimits = useMemo(
    () => (review?.limitations.carried ?? []).map((item) => extractRecordText(item)).filter(Boolean),
    [review?.limitations.carried],
  );
  const readinessNotes = useMemo(
    () => (review?.limitations.readiness_notes ?? []).map((item) => extractRecordText(item)).filter(Boolean),
    [review?.limitations.readiness_notes],
  );
  const allLimitLines = useMemo(
    () => Array.from(new Set([...carriedLimits, ...readinessNotes])),
    [carriedLimits, readinessNotes],
  );

  const ringTitle =
    exitStats.applicable === 0
      ? "Handoff requirements not yet evaluated"
      : exitStats.pending === 0
        ? "All handoff requirements met"
        : `${exitStats.pending} ${exitStats.pending === 1 ? "requirement remains" : "requirements remain"} across ${exitStats.openByStep.length} ${exitStats.openByStep.length === 1 ? "step" : "steps"}`;

  const ringSubtitle = [
    visitedCount > 0 ? `${visitedCount} steps visited` : null,
    `${questions.length} ${questions.length === 1 ? "question" : "questions"}`,
    `${hypotheses.length} ${hypotheses.length === 1 ? "hypothesis" : "hypotheses"}`,
    sealedRows !== null ? `${formatMaybeInt(sealedRows)} sealed rows` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      {/* 1. Overall Handoff Readiness Ring */}
      <HswRingCard
        passed={exitStats.passed}
        total={exitStats.applicable}
        title={ringTitle}
        subtitle={ringSubtitle}
        className={cn(liveAgent?.working && "border-sky-500/40 ring-1 ring-sky-500/15")}
        action={
          latestHandoff ? (
            <Badge
              variant="outline"
              className={cn(
                "h-6 px-2.5 text-[11px]",
                latestHandoff.current
                  ? "border-teal-600/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                  : "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
              )}
            >
              {latestHandoff.current
                ? `Current handoff v${latestHandoff.version}`
                : `Previous handoff v${latestHandoff.version} (outdated)`}
            </Badge>
          ) : (
            <Badge variant="outline" className="h-6 px-2.5 text-[11px] text-muted-foreground">
              Not handed off yet
            </Badge>
          )
        }
      />

      {critiqueStale && (
        <HswNotice
          action={
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-7 bg-background"
              onClick={() => onNavigate("critique")}
            >
              Review Critique
            </Button>
          }
        >
          <strong className="font-semibold">Review out of date.</strong> Re-run Critique before handing off to
          Experiment Design.
        </HswNotice>
      )}

      {/* 2. Two-column Research Package + Remaining Requirements */}
      <div className="grid grid-cols-1 items-start gap-4 @2xl:grid-cols-[1.35fr_1fr]">
        {/* Left: Assembled Research Package + Package Provenance */}
        <div className="flex min-w-0 flex-col gap-4">
          <HswSection
            ariaLabel="Research package"
            title="Research package"
            bodyClassName="p-0"
            action={
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="h-7 gap-1 text-muted-foreground hover:text-foreground"
                onClick={() => onNavigate("question")}
              >
                Detail
                <ChevronRight data-icon="inline-end" className="size-3" />
              </Button>
            }
          >
            {/* Primary question highlight */}
            <div className="border-border/70 border-t bg-teal-500/[0.05] px-4 py-3.5 dark:bg-teal-400/[0.06]">
              <div className="font-semibold text-foreground text-xs leading-relaxed">
                {primaryQuestion?.question || "No primary research question selected yet."}
              </div>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {formatClaimCeiling(ctx?.claim_ceiling, ctx?.data.readiness)}
              </p>
            </div>

            {/* Hypothesis list */}
            {hypotheses.length > 0 ? (
              <ul className="divide-y divide-border/60 border-border/70 border-t">
                {hypotheses.map((h, index) => {
                  const isRival = h.role === "rival";
                  return (
                    <li key={`${h.detail.id}-v${h.detail.version}`}>
                      <button
                        type="button"
                        onClick={() => onNavigate("hypothesis")}
                        className="group flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-left text-xs transition-colors hover:bg-muted/25"
                      >
                        <span className="shrink-0 rounded-md bg-foreground px-1.5 py-0.5 font-mono text-[11px] font-semibold text-background">
                          H{index + 1}
                        </span>
                        <span className="min-w-0 flex-1 truncate font-medium text-foreground">{h.title}</span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Badge
                            variant="outline"
                            className={cn(
                              "h-5 px-2 text-[10.5px]",
                              isRival
                                ? "border-border bg-muted/40 text-muted-foreground"
                                : "border-teal-600/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300",
                            )}
                          >
                            {isRival ? "Rival" : "Hypothesis"}
                          </Badge>
                          <ChevronRight
                            className="size-3.5 text-muted-foreground/35 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground/70"
                            aria-hidden
                          />
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="border-border/70 border-t px-4 py-5 text-muted-foreground text-xs">
                No hypotheses assembled yet.
              </div>
            )}
          </HswSection>

          {/* Package Provenance Table (strictly separates literature vs data entries) */}
          <HswSection ariaLabel="Package provenance" title="Package provenance" bodyClassName="p-0">
            <Table className="text-xs">
              <TableHeader>
                <TableRow className="border-border/70 bg-muted/25 hover:bg-muted/25">
                  <TableHead className="h-8.5 w-36 pl-4 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Record
                  </TableHead>
                  <TableHead className="h-8.5 pr-4 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Coverage
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow className="border-border/60">
                  <TableCell className="py-2.5 pl-4 font-medium text-foreground">Literature</TableCell>
                  <TableCell className="py-2.5 pr-4 text-muted-foreground">
                    {formatMaybeInt(verifiedLitCount)} verified {verifiedLitCount === 1 ? "source" : "sources"}
                  </TableCell>
                </TableRow>
                <TableRow className="border-border/60">
                  <TableCell className="py-2.5 pl-4 font-medium text-foreground">Data evidence</TableCell>
                  <TableCell className="py-2.5 pr-4 text-muted-foreground">
                    {formatMaybeInt(dataEntriesCount)} {dataEntriesCount === 1 ? "entry" : "entries"}
                  </TableCell>
                </TableRow>
                <TableRow className="border-border/60">
                  <TableCell className="py-2.5 pl-4 font-medium text-foreground">Pinned data</TableCell>
                  <TableCell className="whitespace-normal py-2.5 pr-4 text-muted-foreground">
                    {review?.provenance.pin_status ? humanizeHswKey(review.provenance.pin_status) : "Not pinned"}
                    {review?.provenance.pin_reason ? ` · ${review.provenance.pin_reason}` : ""}
                  </TableCell>
                </TableRow>
                <TableRow className="border-border/60">
                  <TableCell className="py-2.5 pl-4 font-medium text-foreground">Ethics</TableCell>
                  <TableCell className="py-2.5 pr-4 text-muted-foreground">
                    {ethicsItems.length > 0
                      ? `${ethicsReviewed}/${ethicsItems.length} reviewed`
                      : "No checklist recorded"}
                  </TableCell>
                </TableRow>
                <TableRow className="border-border/60">
                  <TableCell className="py-2.5 pl-4 font-medium text-foreground">Critique</TableCell>
                  <TableCell className="py-2.5 pr-4 text-muted-foreground">
                    {critiqueObjections.length > 0
                      ? `${critiqueAnswered}/${critiqueObjections.length} answered`
                      : "Not run"}
                    {critiqueStale ? (
                      <span className="ml-1.5 font-medium text-amber-800 dark:text-amber-300">
                        · Review out of date
                      </span>
                    ) : critiqueState ? (
                      <span> · {humanizeHswKey(critiqueState)}</span>
                    ) : null}
                  </TableCell>
                </TableRow>
                <TableRow className="border-border/60">
                  <TableCell className="py-2.5 pl-4 font-medium text-foreground">Handoff brief</TableCell>
                  <TableCell className="py-2.5 pr-4 text-muted-foreground">
                    {latestHandoff
                      ? `v${latestHandoff.version} · ${latestHandoff.current ? "Current" : "Outdated"}${
                          latestHandoff.document_available ? " · Brief document ready" : " · Brief document pending"
                        }`
                      : "Not assembled yet"}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </HswSection>
        </div>

        {/* Right: Remaining Requirements by Step + Carried Limitations */}
        <div className="flex min-w-0 flex-col gap-4">
          <HswSection
            ariaLabel="Remaining requirements"
            title="Remaining requirements"
            bodyClassName="p-0"
            action={
              <Badge
                variant="outline"
                className={cn(
                  "h-5 px-2 text-[10.5px]",
                  exitStats.pending === 0
                    ? "border-teal-600/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                    : "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300",
                )}
              >
                {exitStats.pending} open
              </Badge>
            }
          >
            {exitStats.openByStep.length === 0 ? (
              <div className="flex items-center gap-2 border-border/70 border-t px-4 py-5 text-teal-800 text-xs dark:text-teal-300">
                <Check className="size-4 shrink-0" aria-hidden />
                <span>All applicable step requirements are met.</span>
              </div>
            ) : (
              <ul className="divide-y divide-border/60 border-border/70 border-t">
                {exitStats.openByStep.map((item) => (
                  <li key={item.step}>
                    <button
                      type="button"
                      onClick={() => onNavigate(item.step)}
                      className="group flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left text-xs transition-colors hover:bg-muted/25"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-foreground">{item.label}</div>
                        <p className="mt-0.5 line-clamp-2 text-muted-foreground leading-snug">{item.summary}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Badge
                          variant="outline"
                          className="h-5 border-amber-500/35 bg-amber-500/10 px-2 font-mono text-[10.5px] text-amber-800 dark:border-amber-400/35 dark:text-amber-300"
                        >
                          {item.pendingCount} open
                        </Badge>
                        <ChevronRight
                          className="size-3.5 text-muted-foreground/35 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground/70"
                          aria-hidden
                        />
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </HswSection>

          {/* Carried Limitations Card */}
          <HswSection
            ariaLabel="Carried limitations"
            title={`${allLimitLines.length} ${allLimitLines.length === 1 ? "limitation" : "limitations"} carried forward`}
            action={
              allLimitLines.length > 0 ? (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  className="h-7 gap-1 text-muted-foreground hover:text-foreground"
                  onClick={() => setLimitationsDialogOpen(true)}
                >
                  Detail
                  <ChevronRight data-icon="inline-end" className="size-3" />
                </Button>
              ) : undefined
            }
          >
            {allLimitLines.length > 0 ? (
              <ul className="flex flex-col gap-2 text-muted-foreground text-xs leading-relaxed">
                {allLimitLines.slice(0, 3).map((line, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
                    <span className="line-clamp-2">{line}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground text-xs">No limitations carried forward.</p>
            )}
          </HswSection>
        </div>
      </div>

      {/* Carried Limitations Full Detail Modal */}
      <HswDetailDialog
        open={limitationsDialogOpen}
        onOpenChange={setLimitationsDialogOpen}
        title="Carried limitations & readiness notes"
        description={`${carriedLimits.length} carried limitations · ${readinessNotes.length} readiness notes`}
        footer={
          <Button type="button" size="sm" variant="outline" onClick={() => setLimitationsDialogOpen(false)}>
            Close
          </Button>
        }
      >
        <div className="flex flex-col gap-4 text-xs">
          {carriedLimits.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <div className="font-semibold text-foreground">Carried limitations ({carriedLimits.length})</div>
              <ul className="divide-y rounded-lg border">
                {carriedLimits.map((line, i) => (
                  <li key={i} className="px-3 py-2 text-foreground/90 leading-relaxed">
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {readinessNotes.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <div className="font-semibold text-foreground">Readiness notes ({readinessNotes.length})</div>
              <ul className="divide-y rounded-lg border">
                {readinessNotes.map((line, i) => (
                  <li key={i} className="px-3 py-2 text-muted-foreground leading-relaxed">
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </HswDetailDialog>
    </div>
  );
}
