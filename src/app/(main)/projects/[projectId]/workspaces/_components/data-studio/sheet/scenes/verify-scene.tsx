"use client";

import { useMemo, useState } from "react";

import { cn } from "cn";
import { AlertCircle, Check, ChevronRight, LockKeyhole, Play, XCircle } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";
import { useApiQuery } from "@/hooks/use-api";
import { dswCritiqueKey } from "@/hooks/use-dsw-workflow";
import {
  dswFindingsCoverageCardsCritique,
  formatReadinessLevelLabel,
  type StudioCheckStatus,
  type StudioLimitationItem,
  type StudioReadinessCheckItem,
  type StudioReadinessTier,
  type StudioReviewSummary,
} from "@/lib/api/services/dsw";

import { stripInternalIdsFromCopy } from "../../timeline-reducer";
import { CritiquePanel } from "../../workflow/phase-4-diagnose/critique-panel";
import { stepKindLabel } from "../../workflow/phase-5-treat/treat-model";
import { splitLabel, viewLimitations } from "../../workflow/phase-7-verify/verify-model";
import { DswLiveActionStrip, DswLiveScanBeam, DswPhaseBlueprint } from "../dsw-live-blueprints";
import type { LiveAgentChoreography } from "../live-agent-choreography";
import type { DataSheetWorkspaceController } from "../use-data-sheet-workspace";
import { SceneDetailDialog, SceneNotice, SceneSectionBox } from "./scene-shared";

const CHECK_LABELS: Record<string, string> = {
  findings: "Each finding has a recorded decision",
  steps: "Cleaning steps follow the data handling rules",
  rebuild: "Rebuilding from the source produces the same data",
  rerun: "Repeat checks find no new unresolved issues",
  data_version: "Original dataset verified",
  outcome_named: "Target column defined",
  verified_clean: "Cleaning verification",
  outcome_checked: "Target inspected only after sealing the holdout",
  outcome_declared_first: "Target declared before code execution",
  leakage_checked: "Leakage check completed",
  phase_exits_met: "Workflow requirements met",
  timing_answered: "Inputs available at prediction time",
  confirmatory_seal: "Confirmatory holdout sealed",
  seal_before_looks: "Holdout sealed before exploration",
  unit_known: "Unit of observation defined",
  seal_fits_time_order: "Time-ordered split respected",
  units_kept_together: "Groups kept intact across split",
};

function cleaningFacts(controller: DataSheetWorkspaceController) {
  const facts = controller.verifyConditions.find((condition) => condition.name === "steps")?.facts;
  if (facts?.length) return facts;

  // Saved runs may expose the change counts only in the recorded verification label.
  const blocker = controller.studioSummary?.review.blockers.readiness.find((check) => check.name === "verified_clean");
  const changed = splitLabel(controller.verifyEarlier?.label ?? "").changed ?? splitLabel(blocker?.why ?? "").changed;
  const match =
    changed &&
    /([\d,]+) rows? dropped, ([\d,]+) cells? changed, ([\d,]+) columns? dropped by ([\d,]+) steps?/.exec(changed);
  if (!match) return [];
  return ["Rows dropped", "Cells changed", "Columns dropped", "Steps in recipe"].map((label, index) => ({
    label,
    value: match[index + 1],
  }));
}

function humanizeCheck(name: string): string {
  return (
    CHECK_LABELS[name] ??
    name
      .replaceAll("_", " ")
      .replace(/^\w/, (c) => c.toUpperCase())
      .trim()
  );
}

function tierLabel(level: string): string {
  const lower = level.toLowerCase();
  if (lower.startsWith("explor")) return "Exploration";
  if (lower.startsWith("analy")) return "Analysis";
  if (lower.startsWith("confirm")) return "Confirmation";
  return level.replace(/^\w/, (c) => c.toUpperCase());
}

const LIMITATION_CHECK_LABELS: Record<string, string> = {
  mcd: "MCD outlier check",
  isolation_forest: "Isolation forest",
  sorted_by_outcome: "Row ordering",
  key_candidates: "Unique key check",
  exact_duplicates: "Duplicate rows",
  out_of_range: "Range bounds",
  missing_word: "Missing-value tokens",
};

interface GroupedLimitation {
  key: string;
  title: string;
  sourceLabel: string;
  count: number;
  methods: string[];
  columns: string[];
  notRechecked: boolean;
}

function sourceDisplayLabel(source: string): string {
  if (source === "verification") return "Verification";
  if (source === "critique") return "Critique";
  return source.replace(/^\w/, (c) => c.toUpperCase());
}

function groupLimitations(items: StudioLimitationItem[]): GroupedLimitation[] {
  const map = new Map<string, GroupedLimitation>();

  for (const item of items) {
    const source = item.source || "verification";
    const sourceLabel = sourceDisplayLabel(source);
    const detail = item.detail;

    let title = "Recorded limitation";
    let method: string | null = null;
    let columns: string[] = [];
    let notRechecked = false;

    if (typeof detail === "string" && detail.trim()) {
      title = detail.trim();
    } else if (detail && typeof detail === "object" && !Array.isArray(detail)) {
      const rec = detail as Record<string, unknown>;
      columns = Array.isArray(rec.columns) ? rec.columns.map((c) => String(c)).filter(Boolean) : [];
      const rawCheck = typeof rec.check === "string" ? rec.check : null;
      notRechecked = Boolean(rec.note);

      if (rec.kind === "finding" || rec.kind === "coverage" || rec.kind === "limitation") {
        const parsed = viewLimitations([rec])[0];
        if (parsed) {
          title = parsed.title
            .replace(/\s+left unresolved$/i, "")
            .replaceAll("_", " ")
            .trim()
            .replace(/^\w/, (c) => c.toUpperCase());
          const checkText = rawCheck ? (LIMITATION_CHECK_LABELS[rawCheck] ?? humanizeCheck(rawCheck)) : null;
          if (checkText && checkText.toLowerCase() !== title.toLowerCase()) {
            method = checkText;
          }
        }
      } else {
        const candidate = rec.text ?? rec.message ?? rec.reason ?? rec.summary ?? rec.label;
        if (typeof candidate === "string" && candidate.trim()) {
          title = candidate.trim();
        }
      }
    }

    const groupKey = `${source}::${title.toLowerCase()}`;
    const existing = map.get(groupKey);
    if (existing) {
      existing.count += 1;
      if (method && !existing.methods.includes(method)) existing.methods.push(method);
      for (const col of columns) {
        if (!existing.columns.includes(col)) existing.columns.push(col);
      }
      if (notRechecked) existing.notRechecked = true;
    } else {
      map.set(groupKey, {
        key: groupKey,
        title,
        sourceLabel,
        count: 1,
        methods: method ? [method] : [],
        columns: [...columns],
        notRechecked,
      });
    }
  }

  return Array.from(map.values());
}

function CheckResult({ status }: { status: StudioCheckStatus }) {
  return (
    <span
      className={cn(
        "inline-flex min-w-20 items-center justify-center gap-1 rounded-md px-2 py-1 font-medium text-xs",
        status === "passed"
          ? "bg-teal-500/10 text-teal-800 dark:text-teal-300"
          : status === "blocked"
            ? "bg-rose-500/10 text-rose-800 dark:text-rose-300"
            : "bg-muted text-muted-foreground",
      )}
    >
      {status === "passed" && <Check className="size-3" aria-hidden />}
      {status === "blocked" && <AlertCircle className="size-3" aria-hidden />}
      {status === "passed" ? "Passed" : status === "blocked" ? "Blocked" : "Unavailable"}
    </span>
  );
}

function CheckList({ checks }: { checks: StudioReviewSummary["verification"]["checks"] }) {
  return (
    <ul className="divide-y divide-border/60">
      {checks.map((item) => (
        <li key={item.name} className="flex items-start justify-between gap-3 py-2 text-sm">
          <div className="min-w-0 [overflow-wrap:anywhere]">
            {humanizeCheck(item.name)}
            {item.why && (
              <p className="text-muted-foreground text-xs leading-relaxed">{stripInternalIdsFromCopy(item.why)}</p>
            )}
          </div>
          <CheckResult status={item.status} />
        </li>
      ))}
    </ul>
  );
}

function formatBlockedCheckCopy(item: StudioReadinessCheckItem, repeatedFailed: boolean): string {
  if (item.name === "verified_clean" && repeatedFailed) {
    return "Repeat check failed after cleaning";
  }
  if (item.name === "timing_answered") {
    const count = item.why?.match(/^(\d+) timing questions? open/i)?.[1];
    return count
      ? `${count} prediction timing ${count === "1" ? "question" : "questions"} open`
      : "Confirm which inputs are available at prediction time";
  }
  return humanizeCheck(item.name);
}

interface TierScorecardItem {
  tier: StudioReadinessTier;
  index: number;
  purpose: string;
  waiting: boolean;
  ready: boolean;
  blocked: number;
  passed: number;
  available: number;
  unavailable: number;
  showCleaning: boolean;
  waitingLabel: string | null;
}

function tierBadgeClass(blocked: number, waiting: boolean, ready: boolean): string {
  if (blocked > 0) {
    return "border-rose-500/30 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:text-rose-300";
  }
  if (waiting) {
    return "border-border bg-muted/70 text-muted-foreground";
  }
  if (ready) {
    return "border-teal-600/25 bg-teal-500/10 text-teal-800 dark:border-teal-400/30 dark:text-teal-300";
  }
  return "border-border bg-muted/60 text-muted-foreground";
}

function checkSegmentClass(status: StudioCheckStatus, waiting: boolean): string {
  if (status === "blocked") return "bg-rose-500/85 dark:bg-rose-400/85";
  if (status === "passed") {
    return waiting ? "bg-teal-500/35 dark:bg-teal-400/35" : "bg-teal-600/80 dark:bg-teal-400/80";
  }
  return "bg-muted-foreground/25";
}

function tierVerdictCopy(entry: TierScorecardItem, hasNextTier: boolean): string {
  if (entry.ready) {
    return entry.index === 0 ? "Cleared for exploratory work" : "All requirements met";
  }
  if (entry.blocked > 0) {
    const unit = entry.blocked === 1 ? "item" : "items";
    return hasNextTier
      ? `Blocked · fix ${entry.blocked} ${unit} to unlock next gate`
      : `Blocked · ${entry.blocked} ${unit} need review`;
  }
  return entry.waitingLabel ?? "Pending verification";
}

function tierVerdictTone(blocked: number, ready: boolean): string {
  if (blocked > 0) return "text-amber-800 dark:text-amber-300";
  if (ready) return "text-teal-800 dark:text-teal-300";
  return "text-muted-foreground";
}

function AuditScorecardGrid({
  review,
  onInspectTier,
}: {
  review: StudioReviewSummary;
  onInspectTier: (tier: StudioReadinessTier, showCleaning: boolean) => void;
}) {
  const { tiers, level, assessed } = review.readiness;
  const { verification } = review;
  const current = tiers.findIndex((tier) => tierLabel(tier.level) === tierLabel(level ?? ""));
  const cleaning = verification.available ? verification.checks : [];
  const cleaningTier =
    tiers.find((tier) => tier.checks.some((item) => item.name === "verified_clean")) ??
    tiers.find((tier) => tierLabel(tier.level) === "Analysis");
  const repeatedFailed = cleaning.some((item) => item.name === "rerun" && item.status === "blocked");

  if (tiers.length === 0 && cleaning.length === 0) {
    return (
      <div className="border-t px-4 py-6 text-muted-foreground text-sm">
        Readiness checks will appear here once verification runs.
      </div>
    );
  }

  const items: TierScorecardItem[] = tiers.map((tier, index) => {
    const purpose = tierLabel(tier.level);
    const { passed, available, blocked, unavailable } = tier.counts;
    const waiting = assessed && current >= 0 && index > current + 1;
    const ready = assessed && index <= current && tier.reached !== false && !blocked && available > 0;
    const showCleaning = tier === cleaningTier && cleaning.length > 0;
    const nextBlockerTier = current >= 0 && tiers[current + 1] ? tierLabel(tiers[current + 1].level) : null;
    return {
      tier,
      index,
      purpose,
      waiting,
      ready,
      blocked,
      passed,
      available,
      unavailable,
      showCleaning,
      waitingLabel: waiting && nextBlockerTier ? `Waiting for ${nextBlockerTier.toLowerCase()}` : null,
    };
  });

  return (
    <div className="border-t">
      {items.length > 0 && (
        <div
          className={cn(
            "grid grid-cols-1 @2xl:divide-x divide-y @2xl:divide-y-0",
            items.length === 2 ? "@2xl:grid-cols-2" : "@2xl:grid-cols-3",
          )}
        >
          {items.map((entry) => {
            const { tier, index, purpose, waiting, ready, blocked, passed, available, unavailable, showCleaning } =
              entry;
            const blockedChecks = tier.checks.filter((item) => item.status === "blocked");
            const passedChecks = tier.checks.filter((item) => item.status === "passed");
            const unavailableChecks = tier.checks.filter((item) => item.status === "unavailable");

            const visibleBlocked = blockedChecks.slice(0, 3);
            const hiddenBlockedCount = Math.max(0, blockedChecks.length - visibleBlocked.length);
            const visiblePassed = blockedChecks.length === 0 ? passedChecks.slice(0, 2) : [];
            const remainingPassedCount =
              blockedChecks.length === 0
                ? Math.max(0, passedChecks.length - visiblePassed.length)
                : passedChecks.length;

            const hasNextTier = index < items.length - 1;
            const footerVerdict = tierVerdictCopy(entry, hasNextTier);
            const totalChecksCount = tier.checks.length + (showCleaning ? cleaning.length : 0);

            return (
              <div
                key={tier.level}
                className={cn(
                  "flex min-w-0 flex-col gap-3 p-4",
                  blocked > 0 && "bg-amber-500/[0.035] dark:bg-amber-500/[0.05]",
                )}
              >
                {/* Column Header */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="font-mono text-muted-foreground text-xs tabular-nums">{index + 1}.</span>
                      <h4 className="truncate font-semibold text-foreground text-sm">{purpose}</h4>
                    </div>
                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-mono font-semibold text-[11px] tabular-nums",
                        tierBadgeClass(blocked, waiting, ready),
                      )}
                    >
                      {waiting && <LockKeyhole className="size-3" aria-hidden />}
                      {!waiting && ready && <Check className="size-3" aria-hidden />}
                      {available > 0 ? `${passed}/${available}` : "—"}
                    </span>
                  </div>

                  {/* Segmented check bar */}
                  {tier.checks.length > 0 && (
                    <div className="flex gap-1" aria-hidden="true">
                      {tier.checks.map((chk) => (
                        <span
                          key={chk.name}
                          className={cn("h-1.5 flex-1 rounded-full", checkSegmentClass(chk.status, waiting))}
                        />
                      ))}
                    </div>
                  )}
                </div>

                {/* Scannable inline checklist */}
                <ul className="flex flex-1 flex-col gap-2 text-xs leading-snug">
                  {visibleBlocked.map((item) => (
                    <li key={item.name} className="flex items-start gap-2 text-rose-800 dark:text-rose-300">
                      <XCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                      <span className="min-w-0 font-medium [overflow-wrap:anywhere]">
                        {formatBlockedCheckCopy(item, repeatedFailed)}
                      </span>
                    </li>
                  ))}
                  {hiddenBlockedCount > 0 && (
                    <li className="flex items-start gap-2 text-amber-800 dark:text-amber-300">
                      <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                      <span>
                        +{hiddenBlockedCount} more blocked {hiddenBlockedCount === 1 ? "check" : "checks"}
                      </span>
                    </li>
                  )}

                  {visiblePassed.map((item) => (
                    <li key={item.name} className="flex items-start gap-2 text-foreground/90">
                      <Check
                        className={cn(
                          "mt-0.5 size-3.5 shrink-0",
                          waiting ? "text-teal-600/60 dark:text-teal-400/60" : "text-teal-700 dark:text-teal-400",
                        )}
                        aria-hidden
                      />
                      <span className="min-w-0 [overflow-wrap:anywhere]">{humanizeCheck(item.name)}</span>
                    </li>
                  ))}

                  {remainingPassedCount > 0 && (
                    <li className="flex items-start gap-2 text-muted-foreground">
                      <Check className="mt-0.5 size-3.5 shrink-0 text-teal-600/70 dark:text-teal-400/70" aria-hidden />
                      <span>
                        {blockedChecks.length > 0
                          ? `${remainingPassedCount} other ${remainingPassedCount === 1 ? "check" : "checks"} passed`
                          : `+${remainingPassedCount} more ${remainingPassedCount === 1 ? "rule" : "rules"} passed`}
                      </span>
                    </li>
                  )}

                  {unavailable > 0 && (
                    <li className="flex items-start gap-2 text-muted-foreground">
                      <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                      <span>
                        {unavailableChecks.length === 1
                          ? `${humanizeCheck(unavailableChecks[0].name)} (unavailable)`
                          : `${unavailable} checks unavailable`}
                      </span>
                    </li>
                  )}

                  {tier.checks.length === 0 && (
                    <li className="text-muted-foreground">No checks recorded for this tier.</li>
                  )}
                </ul>

                {/* Column Footer */}
                <div className="mt-auto flex items-center justify-between gap-2 border-border/60 border-t pt-2.5">
                  <span
                    className={cn("min-w-0 truncate font-medium text-[11.5px]", tierVerdictTone(blocked, ready))}
                    title={footerVerdict}
                  >
                    {footerVerdict}
                  </span>
                  {totalChecksCount > 0 && (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      className="h-6 shrink-0 whitespace-nowrap px-1.5 text-muted-foreground text-xs hover:text-foreground"
                      onClick={() => onInspectTier(tier, showCleaning)}
                    >
                      All checks
                      <ChevronRight data-icon="inline-end" />
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!cleaningTier && cleaning.length > 0 && (
        <div className="border-t px-4 py-3">
          <h4 className="mb-1 font-semibold text-sm">Cleaning verification</h4>
          <CheckList checks={cleaning} />
        </div>
      )}
    </div>
  );
}

export function VerifyScene({
  controller,
  liveAgent,
}: {
  controller: DataSheetWorkspaceController;
  liveAgent?: LiveAgentChoreography;
}) {
  const { projectId, workspaceId, datasetInfo, activeRunId, canWrite, studioSummary, verifyRunning, handleRunVerify } =
    controller;
  const [inspected, setInspected] = useState<{ tier: StudioReadinessTier; showCleaning: boolean } | null>(null);

  const critiqueQuery = useApiQuery(
    [...dswCritiqueKey(projectId, workspaceId), activeRunId ?? "default"],
    async (signal) => (await dswFindingsCoverageCardsCritique.getCritique(projectId, workspaceId, signal)).data,
    {
      enabled: Boolean(projectId && workspaceId),
      silentErrorCodes: ["DATA_REFUSED", "NOT_SEALED", "DATASET_FILE_MISSING", "PARENT_UNREADABLE", "NOT_FOUND"],
      refetchOnWindowFocus: false,
    },
  );

  const review = studioSummary?.review ?? null;
  const readiness = review?.readiness ?? null;
  const blockers = review?.blockers ?? null;
  const limitations = review?.limitations ?? null;
  const critique = review?.critique ?? null;

  const groupedLimitations = useMemo(() => groupLimitations(limitations?.items ?? []), [limitations?.items]);

  const readinessCounts = readiness?.counts ?? null;
  const isFullyCleared = Boolean(
    readiness?.assessed && readinessCounts && readinessCounts.blocked === 0 && readinessCounts.available > 0,
  );
  const scorePillLabel = readiness?.assessed
    ? [
        formatReadinessLevelLabel(readiness.level, true),
        readinessCounts && readinessCounts.available > 0
          ? `${readinessCounts.passed}/${readinessCounts.available}`
          : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "Not assessed";

  const approved = studioSummary?.treat.steps.filter((step) => step.state === "approved") ?? [];
  const facts = cleaningFacts(controller);
  const diffFacts = facts.filter(
    (fact) => fact.label !== "Steps in recipe" && (fact.label !== "Columns dropped" || fact.value !== "0"),
  );
  const hasProofStrip = diffFacts.length > 0 || approved.length > 0 || (limitations?.total ?? 0) > 0;
  const phaseBlockers = blockers?.phases ?? [];
  const critiqueStale = Boolean(critique?.state?.toLowerCase().includes("stale"));
  const cleaningChecks = review?.verification.available ? review.verification.checks : [];
  const showVerifyBlueprint = (Boolean(liveAgent?.working) || verifyRunning) && !readiness?.assessed;

  return (
    <div className="@container flex min-w-0 flex-col gap-4 text-foreground">
      {showVerifyBlueprint && (
        <DswPhaseBlueprint phase="verify" choreography={liveAgent} reducedMotion={controller.reducedMotion} />
      )}
      {!showVerifyBlueprint && liveAgent?.working && (
        <DswLiveActionStrip choreography={liveAgent} reducedMotion={controller.reducedMotion} />
      )}

      <SceneSectionBox
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span>Dataset audit scorecard</span>
            <span
              className={cn(
                "inline-flex items-center rounded-full border px-2 py-0.5 font-mono font-semibold text-[11px] tabular-nums",
                isFullyCleared
                  ? "border-teal-600/25 bg-teal-500/10 text-teal-800 dark:border-teal-400/30 dark:text-teal-300"
                  : readiness?.assessed
                    ? "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300"
                    : "border-border bg-muted text-muted-foreground",
              )}
            >
              {scorePillLabel}
            </span>
          </span>
        }
        subtitle="Automated readiness and reproducibility audit"
        bodyClassName="p-0"
        className={cn("shadow-xs", liveAgent?.working && "border-sky-500/40 ring-1 ring-sky-500/15")}
        action={
          canWrite ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="whitespace-nowrap"
              disabled={verifyRunning}
              onClick={() => void handleRunVerify()}
            >
              {verifyRunning ? <Spinner data-icon="inline-start" /> : <Play data-icon="inline-start" />}
              {verifyRunning ? "Verifying…" : "Run verification"}
            </Button>
          ) : undefined
        }
      >
        {(Boolean(liveAgent?.working) || verifyRunning) && (
          <DswLiveScanBeam actor={liveAgent?.actor ?? "agent"} reducedMotion={controller.reducedMotion} />
        )}
        {/* Compact Clean Diff & Recipe Proof Ribbon */}
        {hasProofStrip && (
          <div className="flex flex-wrap items-center gap-2 border-t bg-muted/35 px-4 py-2.5 text-xs">
            <span className="font-mono font-semibold text-[10.5px] text-muted-foreground uppercase tracking-wider">
              Audit diff
            </span>

            {diffFacts.map((fact) => (
              <span
                key={fact.label}
                className="inline-flex items-center gap-1.5 rounded-md border border-border/80 bg-card px-2 py-1 text-foreground tabular-nums"
              >
                <strong className="font-mono font-semibold">{fact.value}</strong>
                <span className="text-muted-foreground">{fact.label.toLowerCase()}</span>
              </span>
            ))}

            {approved.length > 0 && (
              <span className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-md border border-border/80 bg-card px-2 py-1 text-foreground">
                <Check className="size-3 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden />
                <span className="font-mono font-semibold tabular-nums">{approved.length}</span>
                <span className="text-muted-foreground">{approved.length === 1 ? "step:" : "steps:"}</span>
                <span className="min-w-0 text-foreground/90">
                  {approved.map((step) => stepKindLabel(step.kind ?? "transform")).join(" · ")}
                </span>
                {approved.some((step) => step.stale) && (
                  <Badge variant="outline" className="ml-0.5 text-[10px]">
                    Out of date
                  </Badge>
                )}
              </span>
            )}

            {limitations && (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-border/80 bg-card px-2 py-1 text-foreground tabular-nums">
                <strong className="font-mono font-semibold">{limitations.total}</strong>
                <span className="text-muted-foreground">
                  {limitations.total === 1 ? "limitation carried" : "limitations carried"}
                </span>
              </span>
            )}
          </div>
        )}

        {review && (
          <AuditScorecardGrid
            key={activeRunId}
            review={review}
            onInspectTier={(tier, showCleaning) => setInspected({ tier, showCleaning })}
          />
        )}
      </SceneSectionBox>

      {phaseBlockers.map((blocker, index) => (
        <SceneNotice key={`${blocker.phase}-${blocker.name}-${index}`}>
          {humanizeCheck(blocker.phase)} ·{" "}
          {stripInternalIdsFromCopy(blocker.why ?? "").replace(
            /^1 patterns still pending in the candidate registry$/i,
            "1 pattern needs review.",
          ) || humanizeCheck(blocker.name)}
        </SceneNotice>
      ))}
      {critiqueStale && <SceneNotice>The independent review predates the current revision.</SceneNotice>}
      <CritiquePanel
        critique={critiqueQuery.data}
        isLoading={critiqueQuery.isPending}
        isError={critiqueQuery.isError}
        error={critiqueQuery.error}
        projectId={projectId}
        workspaceId={workspaceId}
        datasetId={datasetInfo?.datasetId}
        canWrite={canWrite}
        onErrorAction={() => void critiqueQuery.refetch()}
      />

      <Collapsible className="overflow-hidden rounded-xl border border-border/80 bg-card">
        <CollapsibleTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            className="h-11 w-full justify-between rounded-none px-4 hover:bg-muted/40 [&[aria-expanded=true]>svg]:rotate-90"
          >
            <span className="flex items-center gap-2 font-heading font-semibold text-foreground text-sm">
              <span>Recorded limitations</span>
              <span className="rounded-full bg-muted px-2 py-0.5 font-mono font-medium text-[11px] text-muted-foreground tabular-nums">
                {limitations?.total ?? 0}
              </span>
              {groupedLimitations.length > 0 && groupedLimitations.length < (limitations?.total ?? 0) && (
                <span className="font-normal text-muted-foreground text-xs">
                  {groupedLimitations.length} {groupedLimitations.length === 1 ? "area" : "areas"}
                </span>
              )}
            </span>
            <ChevronRight data-icon="inline-end" className="text-muted-foreground transition-transform" />
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="border-t">
          {groupedLimitations.length > 0 ? (
            <ul className="divide-y divide-border/60">
              {groupedLimitations.map((entry) => {
                const visibleCols = entry.columns.slice(0, 2);
                const extraCols = entry.columns.slice(2);
                const subtitleParts = [...entry.methods, entry.notRechecked ? "Not re-checked" : null].filter(Boolean);
                return (
                  <li
                    key={entry.key}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-2.5 text-xs @2xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto]"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-medium text-foreground text-sm">{entry.title}</span>
                      {entry.count > 1 && (
                        <span className="rounded bg-muted px-1.5 py-px font-mono font-medium text-[10.5px] text-muted-foreground tabular-nums">
                          ×{entry.count}
                        </span>
                      )}
                      {subtitleParts.length > 0 && (
                        <span className="truncate text-muted-foreground">{subtitleParts.join(" · ")}</span>
                      )}
                    </div>

                    <div className="col-span-2 flex flex-wrap items-center gap-1 @2xl:col-span-1">
                      {visibleCols.length > 0 ? (
                        <>
                          {visibleCols.map((col) => (
                            <code
                              key={col}
                              className="rounded border border-border/70 bg-muted/45 px-1.5 py-0.5 font-mono text-[11px] text-foreground/90"
                            >
                              {col}
                            </code>
                          ))}
                          {extraCols.length > 0 && (
                            <span
                              className="rounded border border-border/70 bg-muted/30 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
                              title={entry.columns.join(", ")}
                            >
                              +{extraCols.length}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-muted-foreground">Dataset-level</span>
                      )}
                    </div>

                    <span className="col-start-2 row-start-1 shrink-0 text-[11px] text-muted-foreground @2xl:col-start-3">
                      {entry.sourceLabel}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-4 py-3 text-muted-foreground text-sm">No limitations recorded.</p>
          )}

          {readiness && readiness.scoped.length > 0 && (
            <div className="border-t bg-muted/20 px-4 py-2.5 text-xs">
              <div className="mb-1 font-medium text-muted-foreground">
                Scoped readiness notes ({readiness.scoped.length})
              </div>
              <ul className="space-y-1 text-foreground/85">
                {readiness.scoped.map((sc) => {
                  const text = String(sc.why ?? sc.reason ?? sc.text ?? sc.name ?? JSON.stringify(sc));
                  return (
                    <li key={text} className="leading-relaxed">
                      • {text}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </CollapsibleContent>
      </Collapsible>

      <SceneDetailDialog
        open={Boolean(inspected)}
        onOpenChange={(open) => {
          if (!open) setInspected(null);
        }}
        title={
          inspected
            ? `${tierLabel(inspected.tier.level)} checks (${inspected.tier.counts.passed}/${inspected.tier.counts.available})`
            : "Checks"
        }
        description={
          inspected && inspected.tier.counts.blocked > 0
            ? `${inspected.tier.counts.blocked} blocked ${inspected.tier.counts.blocked === 1 ? "requirement" : "requirements"} in this gate.`
            : "Detailed readiness verification results for this tier."
        }
      >
        {inspected && (
          <div className="flex flex-col gap-4">
            <CheckList checks={inspected.tier.checks} />
            {inspected.showCleaning && cleaningChecks.length > 0 && (
              <div className="flex flex-col gap-1.5 border-t pt-3">
                <h4 className="font-semibold text-foreground text-sm">Cleaning verification</h4>
                <CheckList checks={cleaningChecks} />
              </div>
            )}
          </div>
        )}
      </SceneDetailDialog>
    </div>
  );
}
