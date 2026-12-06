"use client";

import { type ComponentProps, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import {
  ArrowRight,
  Check,
  FlaskConical,
  GitBranch,
  LockKeyhole,
  Maximize2,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { AgentRole } from "@/lib/run-stream/contract";

import { wideColumns } from "../dataset/scene-ui";
import { AgentAvatar, AgentCursor, WorkOrb } from "../run-bits";
import { useReveal } from "../workspace-context";
import { Meter } from "../writing/live/stage-visual";
import {
  executionSessionFinished,
  executionStepTitle,
  executionTasks,
  resolveExecutionStepStates,
} from "./execution-activity";
import { type FigureSlot, figureSection, ReportFigure, type ReportFigureSet, reportFigures } from "./execution-figures";
import {
  type ExecutionModel,
  type ExecutionRecord,
  type ExecutionTreeNode,
  type ExecutionView,
  executionActivitiesForFeed,
  executionGateView,
  executionViews,
} from "./execution-model";
import { ExperimentReport } from "./execution-report";
import {
  type AnalysisVariant,
  analysisCells,
  analysisKind,
  analysisVariants,
  FingerprintTiles,
  ForestPlot,
  type ForestRow,
  flagWords,
  formatClock,
  formatNumber,
  groupLimits,
  HypothesisTag,
  LatestAction,
  type LimitGroup,
  readerLimit,
  SealedBoard,
  StepTakeaway,
  sortKinds,
  type TakeawayStat,
  type TakeawayTone,
  TestDiagram,
  VerdictBadge,
  variantOf,
} from "./execution-visuals";
import { Bone, Bones, PendingLines, Placeholder, TypeText, useTyping } from "./scene-ui";
import {
  FlatSection,
  FlowStepper,
  KeyValueList,
  LiveWritesPill,
  RunningBar,
  ScanSweep,
  SealStamp,
  SoftPill,
  type SoftTone,
} from "./stage-live-ui";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function rows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.flatMap((row) => {
        const parsed = asRecord(row);
        return parsed ? [parsed] : [];
      })
    : [];
}

function valueText(value: unknown) {
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

function human(value: string) {
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function finite(value: number | null): value is number {
  return value !== null && Number.isFinite(value);
}

function displayNumber(value: number) {
  return new Intl.NumberFormat("en-US", { maximumSignificantDigits: 4 }).format(value);
}

/** A p value as a reader compares it: small ones in scientific notation, the rest to three significant digits. */
function pText(value: number) {
  return value < 0.001 ? value.toExponential(2) : formatNumber(value);
}

function statText(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? formatNumber(value) : valueText(value);
}

/** The recorded facts of one exploratory try, rounded for reading; the agent's code last, for a reader who checks it. */
function exploreNodeRows(node: ExecutionTreeNode) {
  const estimate = node.estimate ?? {};
  const rows: { label: string; value: string; mono?: boolean }[] = [
    { label: "Estimate", value: statText(estimate.value), mono: true },
  ];
  if (estimate.ci_low !== undefined && estimate.ci_high !== undefined)
    rows.push({
      label: "95% interval",
      value: `${statText(estimate.ci_low)} to ${statText(estimate.ci_high)}`,
      mono: true,
    });
  if (typeof estimate.n_used === "number")
    rows.push({ label: "Rows used", value: estimate.n_used.toLocaleString("en-US"), mono: true });
  if (finite(node.pAdjusted)) rows.push({ label: "Adjusted p (BH)", value: pText(node.pAdjusted), mono: true });
  if (node.measure) rows.push({ label: "Measure", value: human(node.measure) });
  rows.push({ label: "Adjusted for", value: node.adjustedFor.length ? node.adjustedFor.join(", ") : "Nothing" });
  if (node.computedBy)
    rows.push({
      label: "Computed by",
      value: node.computedBy === "code" ? "The engineer's own code" : "A planned analysis family",
    });
  if (node.code) rows.push({ label: "Code returns", value: node.code, mono: true });
  return rows;
}

function formatTimestamp(value: string) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toLocaleString() : value;
}

const STEP_META: Record<
  ExecutionView,
  {
    reads: string;
    writes: string;
    orbStep: string;
    cast: readonly AgentRole[];
    workingAction: string;
    workingDetail: string;
  }
> = {
  verify: {
    reads: "Locked analysis plan",
    writes: "Verified execution specification",
    orbStep: "check",
    cast: ["methodologist", "code"],
    workingAction: "Verifying locked plan hashes and program specs",
    workingDetail: "Confirming the execution sandbox uses the exact locked specification without changes.",
  },
  analyze: {
    reads: "Planned analysis programs",
    writes: "Sealed Platform receipts",
    orbStep: "solving",
    cast: ["methodologist", "code"],
    workingAction: "Executing planned statistical programs in the sandbox",
    workingDetail: "Running each locked program against the dataset split and sealing receipts on the Platform.",
  },
  evidence: {
    reads: "Sealed results & your decision to open them",
    writes: "Verified estimates & integrity checks",
    orbStep: "evaluate",
    cast: ["interpreter", "skeptic"],
    workingAction: "Comparing released estimates, confidence intervals, and diagnostics",
    workingDetail: "Checking every reported number, interval, rerun integrity hash, and independent second path.",
  },
  interpret: {
    reads: "Evidence records & limitations",
    writes: "Interpretations & claim decisions",
    orbStep: "reasoning",
    cast: ["interpreter", "pi"],
    workingAction: "Turning evidence records into plain-language verdicts and decisions",
    workingDetail:
      "Attaching recorded interpretations, claim acceptances, and documented limitations to each hypothesis.",
  },
  report: {
    reads: "Verified evidence & decisions",
    writes: "Published Results & Findings",
    orbStep: "write",
    cast: ["reporter"],
    workingAction: "Assembling the Results and Findings reports",
    workingDetail: "Compiling published prose with direct reference links back to each hypothesis’s evidence.",
  },
  explore: {
    reads: "Exploratory analysis plan",
    writes: "Exploration tree & estimates",
    orbStep: "searching",
    cast: ["methodologist", "skeptic"],
    workingAction: "Exploring branches and testing candidate specifications",
    workingDetail: "Recording each exploratory branch, parent link, and aggregate estimate as it finishes.",
  },
};

function executionStepDescription(model: ExecutionModel, view: ExecutionView) {
  if (model.explore) {
    if (view === "explore") {
      return "Follow recorded exploratory branches, parent links, and aggregate estimates.";
    }
    if (view === "interpret") {
      return "Review the exploratory findings choice or researcher gate recorded for this attempt.";
    }
    return "Read the published exploratory Results and Findings documents.";
  }
  const descriptions: Record<ExecutionView, string> = {
    verify: "Confirm the locked specification and hypotheses before interpreting any confirmatory value.",
    analyze: "Follow each planned statistical program from its start in the sandbox to its Platform receipt.",
    evidence: "Open the sealed results, then compare estimates, intervals, verdicts and checks.",
    interpret: "Review each recorded interpretation, claim acceptance, and documented limitation.",
    report: "Read the published Results and Findings documents with direct links back to their evidence.",
    explore: "Follow recorded exploratory nodes and their parent links.",
  };
  return descriptions[view];
}

function executionStepStatus(
  model: ExecutionModel,
  view: ExecutionView,
  live: boolean,
): { label: string; tone: SoftTone; working: boolean; waiting: boolean; sealed: boolean; ready: boolean } {
  const { workingView, sessionFinished } = resolveExecutionStepStates(model, live);
  const effectiveLive = live && !sessionFinished;
  const tasks = executionTasks(model, view, effectiveLive);
  if (model.openGate && executionGateView(model.openGate.action) === view) {
    return { label: "Needs you", tone: "warn", working: false, waiting: true, sealed: false, ready: false };
  }
  if (!model.explore && !model.releasedAt && ["evidence", "interpret", "report"].includes(view)) {
    return {
      label: "Sealed",
      tone: "neutral",
      working: false,
      waiting: false,
      sealed: true,
      ready: false,
    };
  }
  const active = effectiveLive ? tasks.find((task) => task.tone === "active") : undefined;
  if (active || (effectiveLive && workingView === view)) {
    return { label: "In progress", tone: "live", working: true, waiting: false, sealed: false, ready: false };
  }
  const completed = tasks.find((task) => task.tone === "complete");
  if (completed) {
    return {
      label: "Done",
      tone: "ok",
      working: false,
      waiting: false,
      sealed: false,
      ready: true,
    };
  }
  const recorded = tasks.find((task) => task.tone === "recorded");
  if (recorded) {
    return { label: "Done", tone: "ok", working: false, waiting: false, sealed: false, ready: true };
  }

  if (view === "verify") {
    if (model.plan && model.lock) {
      return { label: "Verified", tone: "ok", working: false, waiting: false, sealed: false, ready: true };
    }
    if (model.plan) {
      return { label: "Plan disclosed", tone: "live", working: false, waiting: false, sealed: false, ready: true };
    }
    return {
      label: model.loading ? "Loading" : "Pending",
      tone: "neutral",
      working: model.loading,
      waiting: false,
      sealed: false,
      ready: false,
    };
  }
  if (view === "analyze") {
    if (model.receipts.length) {
      return { label: "Done", tone: "ok", working: false, waiting: false, sealed: false, ready: true };
    }
    if (sessionFinished) {
      const raised = model.stageEvents.some((event) => event.type === "execution.request_raised");
      return {
        label: raised ? "Needs input" : "Finished",
        tone: raised ? "warn" : "neutral",
        working: false,
        waiting: raised,
        sealed: false,
        ready: false,
      };
    }
    if (model.progressEvents.length) {
      return {
        label: effectiveLive ? "In progress" : "Started",
        tone: "live",
        working: effectiveLive,
        waiting: false,
        sealed: false,
        ready: false,
      };
    }
    return {
      label: effectiveLive ? "In progress" : "Pending",
      tone: effectiveLive ? "live" : "neutral",
      working: effectiveLive,
      waiting: false,
      sealed: false,
      ready: false,
    };
  }
  if (view === "explore" && model.treeNodes.length) {
    return {
      label: effectiveLive ? "Exploring" : "Done",
      tone: effectiveLive ? "live" : "ok",
      working: effectiveLive,
      waiting: false,
      sealed: false,
      ready: true,
    };
  }
  return {
    label: effectiveLive ? "Pending" : "Not recorded",
    tone: "neutral",
    working: false,
    waiting: false,
    sealed: false,
    ready: false,
  };
}

/** A part of the step before its data comes: what it is doing now, then one row per hypothesis with the fields the
 * part will fill, so its shape is there from the start. */
function PendingStream({
  label,
  hypotheses = [],
  fields,
}: {
  label: string;
  hypotheses?: { id: string; statement?: string | null }[];
  fields: string[];
}) {
  const rows = hypotheses.length
    ? hypotheses
    : Array.from({ length: 2 }, (_, i) => ({ id: `H${i + 1}`, statement: null }));
  return (
    <div role="status" aria-label={label} className="flex min-w-0 flex-col gap-3">
      <div className="flex items-center gap-2 text-muted-foreground text-xs">
        <span aria-hidden className="size-2 shrink-0 rounded-full bg-sky-500 motion-safe:animate-pulse" />
        <span>{label}</span>
      </div>
      <RunningBar active accent="sky" />
      <ol className="grid min-w-0 gap-3">
        {rows.map((row, i) => (
          <li
            key={row.id}
            className="flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-card p-4 text-card-foreground shadow-xs"
          >
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 inline-flex h-5 shrink-0 items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
                {row.id}
              </span>
              {row.statement ? (
                <p className="max-w-[80ch] text-pretty font-serif text-foreground/80 text-sm leading-relaxed">
                  {row.statement}
                </p>
              ) : (
                <Bones n={2} active={i === 0} last="w-3/5" className="flex-1" />
              )}
            </div>
            <dl
              className="grid gap-x-6 gap-y-2.5 border-border border-t pt-3 sm:pl-9"
              style={{ gridTemplateColumns: `repeat(${fields.length}, minmax(0, 1fr))` }}
            >
              {fields.map((field, k) => (
                <div key={field} className="min-w-0">
                  <dt className="text-[11px] text-muted-foreground">{field}</dt>
                  <dd>
                    <Bone active={i === 0} delay={k * 0.12} className="mt-1.5 w-4/5" />
                  </dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ol>
    </div>
  );
}

function SealedFlowBanner({
  model,
  live,
  title,
  detail,
  onOpenRelease,
}: {
  model: ExecutionModel;
  live: boolean;
  title: string;
  detail: string;
  onOpenRelease(): void;
}) {
  const hasReceipts = model.receipts.length > 0 || model.progressEvents.length > 0;
  const gateOpen = Boolean(model.openGate && executionGateView(model.openGate.action) === "evidence");

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <StepTakeaway
        tone={gateOpen ? "warn" : "sealed"}
        title={title}
        detail={detail}
        action={
          <Button type="button" variant={gateOpen ? "default" : "outline"} size="sm" onClick={onOpenRelease}>
            {gateOpen ? "Decide in Check evidence" : "Go to Check evidence"}
            <ArrowRight aria-hidden />
          </Button>
        }
      />
      <FlowStepper
        accent="sky"
        title="How results open"
        steps={[
          {
            key: "sealed",
            label: "Run under seal",
            sub: hasReceipts ? "Analyses ran, numbers held back" : "Running the locked analyses",
            state: hasReceipts && !live ? "done" : live ? "active" : "pending",
          },
          {
            key: "authorize",
            label: "You open them",
            sub: gateOpen ? "Waiting for your decision" : "Only you can open the results",
            state: gateOpen ? "waiting" : "pending",
          },
          {
            key: "unsealed",
            label: "Results shown",
            sub: "Evidence, verdicts and report appear",
            state: "pending",
          },
        ]}
      />
    </div>
  );
}

function LimitList({ items }: { items: readonly { text: string; count: number }[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {items.map((item) => (
        <li key={item.text} className="border-amber-500 border-l-2 pl-3 text-foreground/85 text-sm leading-relaxed">
          {item.text}
          {item.count > 1 && <span className="text-foreground/60"> · {item.count} analyses</span>}
        </li>
      ))}
    </ul>
  );
}

function LimitGroups({ groups }: { groups: readonly LimitGroup[] }) {
  return (
    <div className="flex flex-col gap-5">
      {groups.map((group) => (
        <section key={group.key} className="min-w-0">
          <h4 className="mb-2 flex items-center gap-2 font-semibold text-foreground text-sm">
            {group.key === "plan" ? group.label : <HypothesisTag id={group.key} />}
            <span className="font-normal text-foreground/60 text-xs">
              {group.items.length} {group.items.length === 1 ? "limit" : "limits"}
            </span>
          </h4>
          <LimitList items={group.items} />
        </section>
      ))}
    </div>
  );
}

function VerifyPlan({
  model,
  question,
  working,
}: {
  model: ExecutionModel;
  question: string | null;
  working: boolean;
}) {
  const lock = model.lock;
  const lc = model.liveChecks;
  const lockedAt = formatClock(valueText(lock?.locked_at));
  const cells = analysisCells(model, null);
  const variants = useMemo(() => analysisVariants(model.plan), [model.plan]);
  const differs = lc.lockIssues !== null && lc.lockIssues > 0;

  const takeaway: { tone: TakeawayTone; title: string; detail: string } = !model.plan
    ? {
        tone: model.loading ? "live" : "neutral",
        title: model.loading ? "Reading the locked plan…" : "The locked plan is not available yet",
        detail: "This step compares the run with the plan you locked before any result existed.",
      }
    : !lock
      ? {
          tone: "warn",
          title: "This plan has no lock record",
          detail: "Without a lock, the results cannot count as a confirmatory test of the plan.",
        }
      : differs
        ? {
            tone: "bad",
            title: `The run differs from the locked plan in ${lc.lockIssues} ${lc.lockIssues === 1 ? "place" : "places"}`,
            detail: "A confirmatory result must come from the plan exactly as it was locked.",
          }
        : working
          ? {
              tone: "live",
              title: "Checking the run against the locked plan…",
              detail: "Every analysis is compared with the fingerprints taken when you locked the plan.",
            }
          : {
              tone: "ok",
              title: "The plan is exactly as you locked it",
              detail: "Nothing changed since the lock, so the results will answer the questions you approved.",
            };

  const stats: TakeawayStat[] = [
    { label: "Hypotheses", value: model.hypotheses.length },
    ...(cells.length ? [{ label: "Analyses", value: cells.length }] : []),
    ...(lc.rehearsalCount > 0
      ? [{ label: "Practice runs matched", value: `${lc.rehearsalPassed}/${lc.rehearsalCount}` }]
      : []),
    ...(lockedAt
      ? [{ label: "Locked", value: lockedAt, hint: `by ${valueText(lock?.locked_by) || "researcher"}` }]
      : []),
  ];

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <StepTakeaway tone={takeaway.tone} title={takeaway.title} detail={takeaway.detail} stats={stats} />

      {lock && (
        <section aria-label="Lock fingerprints" className="min-w-0">
          <h3 className="mb-1 font-semibold text-base text-foreground">Four fingerprints, checked</h3>
          <p className="mb-3 max-w-[80ch] text-foreground/75 text-sm">
            Each code was taken when you locked the plan. If anything it covers changed by even one character, its code
            would change too.
          </p>
          <FingerprintTiles
            state={differs ? "differs" : working ? "checking" : "match"}
            items={[
              {
                label: "Plan",
                means: "The hypotheses and how each is tested",
                value: valueText(lock.spec_hash).slice(0, 12),
              },
              {
                label: "Analyses",
                means: "The code of every analysis",
                value: valueText(lock.program_hash).slice(0, 12),
              },
              {
                label: "Row split",
                means: "Which rows are kept for the confirmation",
                value: valueText(lock.split_digest).slice(0, 12),
              },
              {
                label: "Data version",
                means: "The exact table the analyses read",
                value: valueText(lock.snapshot_version),
              },
            ]}
          />
        </section>
      )}

      {question && !model.explore && (
        <section className="min-w-0 rounded-xl bg-muted/60 px-5 py-4">
          <p className="font-semibold text-foreground/70 text-xs uppercase tracking-wider">Research question</p>
          <p className="mt-1.5 max-w-[80ch] text-pretty font-serif text-foreground text-lg leading-relaxed sm:text-xl">
            {question}
          </p>
        </section>
      )}

      <section aria-label="What will be tested" className="relative min-w-0">
        <h3 className="mb-3 font-semibold text-base text-foreground">What will be tested</h3>
        <ScanSweep active={working} accent="sky" />
        {model.hypotheses.length ? (
          <ol className="grid min-w-0 gap-4">
            {model.hypotheses.map((hypothesis) => {
              const mine = cells.filter((cell) => cell.hypothesisId === hypothesis.id);
              const order = sortKinds(mine.map((cell) => cell.kind));
              const own = mine
                .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
                .map((cell) => ({ cell, variant: variantOf(variants, cell.entryId, hypothesis.id) }));
              return (
                <li
                  key={hypothesis.id}
                  data-cursor={`hyp:${hypothesis.id}`}
                  className="min-w-0 rounded-2xl border border-border bg-card p-4 text-card-foreground shadow-xs sm:p-5"
                >
                  <header className="mb-4 flex min-w-0 items-start gap-3">
                    <HypothesisTag id={hypothesis.id} />
                    <p className="min-w-0 flex-1 text-pretty font-serif text-[15px] text-foreground leading-relaxed">
                      {hypothesis.statement || "Hypothesis statement unavailable."}
                    </p>
                    {lock && !working && !differs && (
                      <span className="mt-0.5 hidden shrink-0 items-center gap-1 font-medium text-emerald-700 text-xs sm:inline-flex dark:text-emerald-300">
                        <Check className="size-3.5" aria-hidden />
                        Matches lock
                      </span>
                    )}
                  </header>
                  <TestDiagram hypothesis={hypothesis} />
                  {own.length > 1 && (
                    <div className="mt-4 border-border border-t pt-3">
                      <p className="font-medium text-foreground text-sm">
                        Tested {own.length} ways
                        <span className="font-normal text-foreground/70">
                          {" "}
                          · the main test decides, the others check that the answer holds
                        </span>
                      </p>
                      <ul className="mt-2 flex flex-wrap gap-1.5">
                        {own.map(({ cell, variant }) => (
                          <li
                            key={cell.entryId}
                            title={variant.change || undefined}
                            className={cn(
                              "rounded-md px-2 py-0.5 font-medium text-xs",
                              cell.kind === "main"
                                ? "bg-foreground text-background"
                                : "bg-muted text-foreground ring-1 ring-border ring-inset",
                            )}
                          >
                            {variant.label}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        ) : model.loading ? (
          <PendingStream
            label="Loading the locked plan…"
            fields={["Main test", "Checks of the answer", "Decision rule"]}
          />
        ) : (
          <Placeholder icon={<FlaskConical className="size-4" />}>
            The plan has not been shared with this run yet.
          </Placeholder>
        )}
      </section>
    </div>
  );
}

function AnalysisPrograms({ model, live }: { model: ExecutionModel; live: boolean }) {
  const progress = model.progress;
  const sessionFinished = executionSessionFinished(model);
  const stageActive = Boolean(live && !model.openGate && !sessionFinished);
  const runningEntry =
    stageActive && progress && !model.receipts.some((receipt) => receipt.entryId === progress.entryId)
      ? progress.entryId
      : null;
  const cells = analysisCells(model, runningEntry);
  const variants = useMemo(() => analysisVariants(model.plan), [model.plan]);
  const sealedCount = cells.filter((cell) => cell.state === "sealed").length;
  const total = Math.max(cells.length, progress?.total ?? 0);
  const lastSealed = formatClock(
    model.receipts
      .map((receipt) => receipt.receivedAt)
      .filter((value): value is string => Boolean(value))
      .sort()
      .at(-1),
  );
  const raisedRequest = useMemo(() => {
    const event = model.stageEvents.findLast((item) => item.type === "execution.request_raised");
    if (!event) return null;
    const reasons = Array.isArray(event.payload?.reasons) ? event.payload.reasons : [];
    const first = typeof reasons[0] === "string" ? reasons[0] : event.summary;
    return first?.trim() || null;
  }, [model.stageEvents]);
  const opened = formatClock(model.releasedAt);

  const takeaway: { tone: TakeawayTone; title: string; detail: string } =
    total > 0 && sealedCount === total
      ? {
          tone: "ok",
          title: `All ${total} analyses ran and were sealed`,
          detail: opened
            ? `Nobody saw a number until you opened them on ${opened}. Read them in Check evidence.`
            : "Their numbers exist but stay locked until you open them, so nobody can tune the plan after seeing a result.",
        }
      : raisedRequest && !stageActive
        ? { tone: "warn", title: "The run stopped and needs your input", detail: raisedRequest }
        : stageActive
          ? {
              tone: "live",
              title: progress
                ? `Running analysis ${progress.place} of ${progress.total}`
                : "Starting the locked analyses…",
              detail: "Each analysis runs on the confirmation rows and is sealed the moment it finishes.",
            }
          : {
              tone: "neutral",
              title: total ? `${sealedCount} of ${total} analyses sealed` : "No analysis has run yet",
              detail: "Analyses run on the confirmation rows and are sealed as they finish.",
            };

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <StepTakeaway
        tone={takeaway.tone}
        title={takeaway.title}
        detail={takeaway.detail}
        action={stageActive ? <LatestAction model={model} /> : undefined}
        stats={[
          ...(total ? [{ label: "Sealed", value: `${sealedCount}/${total}` }] : []),
          { label: "Hypotheses", value: model.hypotheses.length },
          ...(lastSealed ? [{ label: "Last sealed", value: lastSealed }] : []),
        ]}
      />

      {cells.length ? (
        <section aria-label="The sealed analyses" className="min-w-0">
          <div className="mb-4 flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <h3 className="font-semibold text-base text-foreground">
                {model.releasedAt ? "What each analysis found" : "The sealed analyses"}
              </h3>
              <p className="mt-0.5 max-w-[80ch] text-foreground/75 text-sm">
                {model.releasedAt
                  ? "One tile per analysis, coloured by what it found: green supported, red not supported, amber not computed, grey no verdict. The outlined tile is the main test and decides the verdict; each other tile changes one choice to see whether the answer holds."
                  : "One tile per analysis. A dark tile is sealed: its number exists, but nobody can read it until you open the results. The gold-edged tile is the main test."}
              </p>
            </div>
            <div className="w-full shrink-0 sm:w-56">
              <Meter
                value={sealedCount}
                max={Math.max(total, 1)}
                tone={total > 0 && sealedCount === total ? "ok" : "none"}
                label="Analyses sealed"
              />
            </div>
          </div>
          <SealedBoard model={model} cells={cells} variants={variants} />
        </section>
      ) : model.loading || live ? (
        <PendingStream
          label="Starting the locked analyses…"
          hypotheses={model.hypotheses}
          fields={["Main test", "Checks of the answer", "Sealed"]}
        />
      ) : (
        <Placeholder icon={<FlaskConical className="size-4" />}>The plan lists no analysis to run.</Placeholder>
      )}
    </div>
  );
}

/** Check evidence before the results are open: the researcher's decision to open them. */
function OpenDecision({ model, live }: { model: ExecutionModel; live: boolean }) {
  const gate = model.openGate && executionGateView(model.openGate.action) === "evidence" ? model.openGate : null;
  const hasReceipts = model.receipts.length > 0 || model.progressEvents.length > 0;
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {gate ? (
        <StepTakeaway
          tone="warn"
          title={gate.header ?? "Your decision: open the results?"}
          detail={gate.prompt ?? "Once opened, the numbers can be read, and the plan can no longer change."}
          action={
            <p className="font-medium text-foreground text-sm">
              Answer in the decision panel at the bottom of the screen.
            </p>
          }
        />
      ) : (
        <StepTakeaway
          tone="sealed"
          title={live ? "The results stay sealed while the analyses run" : "The results are still sealed"}
          detail="When every analysis is sealed, you decide when to open them. Until then nobody sees an estimate or a verdict, the agent included."
        />
      )}
      <FlowStepper
        accent="sky"
        title="How results open"
        steps={[
          {
            key: "sealed",
            label: "Run under seal",
            sub: hasReceipts ? "Numbers held back" : "Analyses run without peeking",
            state: hasReceipts && !live ? "done" : live ? "active" : "pending",
          },
          {
            key: "gate",
            label: "You open them",
            sub: gate ? "Waiting for your decision" : "Asked once every analysis is sealed",
            state: gate ? "waiting" : "pending",
          },
          { key: "open", label: "Evidence shown", sub: "Estimates, checks and verdicts appear here", state: "pending" },
        ]}
      />
    </div>
  );
}

function mainRecord(records: readonly ExecutionRecord[], hypothesisId: string) {
  return (
    records.find((record) => record.analysisId === `${hypothesisId}-main`) ??
    records.find((record) => ["primary", "secondary"].includes(record.role)) ??
    records[0] ??
    null
  );
}

function secondPathWords(value: string | null) {
  if (!value) return null;
  if (value === "equal") return "Matches";
  if (value === "differs" || value === "different") return "Differs";
  return human(value);
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-foreground/65 text-xs">{label}</dt>
      <dd className="mt-0.5 truncate font-medium font-mono text-foreground text-sm tabular-nums">{value}</dd>
    </div>
  );
}

function HypothesisEvidence({
  hypothesis,
  records,
  variants,
  live,
  domain,
  rerun,
}: {
  hypothesis: ExecutionModel["hypotheses"][number];
  records: ExecutionRecord[];
  variants: ReadonlyMap<string, AnalysisVariant>;
  live: boolean;
  domain?: [number, number];
  rerun: string | null;
}) {
  const main = mainRecord(records, hypothesis.id);
  const others = records.filter((record) => record !== main);
  const ordered = sortKinds(others.map((record) => analysisKind(record.analysisId, hypothesis.id))).flatMap((kind) =>
    others.filter((record) => analysisKind(record.analysisId, hypothesis.id) === kind),
  );
  const forestRows: ForestRow[] = [
    ...(main ? [{ key: main.analysisId, label: "Main test", record: main, main: true }] : []),
    ...ordered.map((record) => ({
      key: record.analysisId,
      label: variantOf(variants, record.analysisId, hypothesis.id).label,
      record,
      main: false,
    })),
  ];
  const flags = [...new Set(main?.flags ?? [])];
  const reason = main?.assessment?.reason ? readerLimit(main.assessment.reason) : null;

  return (
    <section
      id={`evidence-${hypothesis.id}`}
      data-cursor={`hyp:${hypothesis.id}`}
      className="min-w-0 scroll-mt-4 rounded-xl border border-border bg-card p-4 text-card-foreground sm:p-5"
    >
      <header className="flex flex-wrap items-center gap-2.5">
        <HypothesisTag id={hypothesis.id} />
        {main ? (
          <VerdictBadge verdict={main.verdict} />
        ) : (
          <SoftPill tone="live" pulse>
            Checking
          </SoftPill>
        )}
        {main?.grade && (
          <span className="text-foreground/75 text-sm">
            Evidence grade <b className="font-semibold text-foreground">{main.grade}</b>
          </span>
        )}
      </header>
      <p className="mt-2.5 max-w-[80ch] text-pretty font-serif text-[15px] text-foreground/90 leading-relaxed">
        {hypothesis.statement}
      </p>

      {rerun && (
        <div className="mt-3 rounded-md bg-sky-600/10 px-3 py-2 text-sky-900 text-sm dark:text-sky-200" role="status">
          Re-running {rerun} to confirm the sealed number
          <RunningBar active accent="sky" className="mt-1.5" />
        </div>
      )}

      {main && main.estimate !== null && (
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 border-border border-y py-3 sm:grid-cols-3 lg:grid-cols-5">
          <Fact label={main.metric ? human(main.metric) : "Estimate"} value={displayNumber(main.estimate)} />
          {main.low !== null && main.high !== null && (
            <Fact label="95% interval" value={`${displayNumber(main.low)} to ${displayNumber(main.high)}`} />
          )}
          {main.pAdjusted !== null && <Fact label="Adjusted p" value={formatNumber(main.pAdjusted, 2)} />}
          {main.rows !== null && <Fact label="Rows used" value={main.rows.toLocaleString("en-US")} />}
          {main.secondPath && <Fact label="Second computation" value={secondPathWords(main.secondPath)} />}
        </dl>
      )}

      {forestRows.length > 0 && (
        <div className="mt-4">
          <ForestPlot
            rows={forestRows}
            sesoi={main?.sesoi ?? null}
            metric={main?.metric ?? null}
            live={live}
            domain={domain}
          />
        </div>
      )}

      {(reason || flags.length > 0) && (
        <div className="mt-4 flex flex-col gap-2">
          {reason && (
            <p className="max-w-[90ch] text-foreground/85 text-sm leading-relaxed">
              <b className="font-semibold text-foreground">What the claim can say. </b>
              {reason}
            </p>
          )}
          {flags.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {flags.map((flag) => (
                <li
                  key={flag}
                  className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/15 px-2 py-1 font-medium text-amber-900 text-xs dark:text-amber-200"
                >
                  <TriangleAlert className="size-3.5" aria-hidden />
                  {flagWords(flag)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function CheckEvidence({ model, live }: { model: ExecutionModel; live: boolean }) {
  const progress = model.progress;
  const sessionFinished = executionSessionFinished(model);
  const stageActive = Boolean(live && !model.openGate && !sessionFinished);
  const rerunning = Boolean(progress?.phase === "rerun" && stageActive);
  const report = asRecord(model.bundle?.replicator_report);
  const reruns = rows(report?.entries);
  const reproduction = asRecord(model.bundle?.replication_package);
  const programs = rows(reproduction?.programs);
  const variants = useMemo(() => analysisVariants(model.plan), [model.plan]);
  const opened = formatClock(model.releasedAt);

  if (!model.releasedAt) return <OpenDecision model={model} live={live} />;

  const ids = new Set(model.hypotheses.map((hypothesis) => hypothesis.id));
  const byHypothesis = model.hypotheses.map((hypothesis) => {
    const records = model.records.filter((record) => record.hypothesisIds.includes(hypothesis.id));
    return { hypothesis, records, main: mainRecord(records, hypothesis.id) };
  });
  const mains = byHypothesis.flatMap((item) => (item.main ? [item.main] : []));
  const count = (verdict: string) => mains.filter((record) => record.verdict === verdict).length;
  const supported = count("supported");
  const notSupported = count("not_supported");
  const notTested = mains.length - supported - notSupported;
  const checks = byHypothesis.flatMap((item) =>
    item.records.filter((record) => record !== item.main).map((record) => ({ record, main: item.main })),
  );
  const computedChecks = checks.filter((check) => check.record.state === "computed");
  const agreeing = computedChecks.filter((check) => check.main && check.record.verdict === check.main.verdict).length;
  const notComputed = model.records.filter((record) => record.state && record.state !== "computed").length;
  const metrics = new Set(model.records.map((record) => record.metric).filter(Boolean));
  const bounds = model.records.flatMap((record) =>
    record.low !== null && record.high !== null ? [record.low, record.high] : [],
  );
  const sesoi = mains.find((record) => record.sesoi !== null)?.sesoi ?? null;
  const domain: [number, number] | undefined =
    metrics.size === 1 && bounds.length
      ? [Math.min(0, ...bounds, sesoi ? -sesoi : 0), Math.max(0, ...bounds, sesoi ? sesoi : 0)]
      : undefined;
  const loose = model.records.filter((record) => !record.hypothesisIds.some((id) => ids.has(id)));

  const takeaway: { tone: TakeawayTone; title: string; detail: string } = mains.length
    ? {
        tone: supported === mains.length ? "ok" : supported === 0 ? "bad" : "warn",
        title: `${supported} of ${mains.length} ${mains.length === 1 ? "hypothesis" : "hypotheses"} supported`,
        detail: `${opened ? `You opened the results on ${opened}. ` : ""}Each verdict comes from the main test. The other rows run it again with one choice changed; when they agree, the answer does not hinge on that choice.`,
      }
    : {
        tone: "live",
        title: "Checking the released numbers…",
        detail: "Each released estimate is checked against the plan, computed a second way and graded.",
      };

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <StepTakeaway
        tone={takeaway.tone}
        title={takeaway.title}
        detail={takeaway.detail}
        action={stageActive ? <LatestAction model={model} /> : undefined}
        stats={
          mains.length
            ? [
                { label: "Supported", value: supported },
                { label: "Not supported", value: notSupported },
                ...(notTested > 0 ? [{ label: "Not tested", value: notTested }] : []),
                ...(computedChecks.length
                  ? [{ label: "Checks that agree", value: `${agreeing}/${computedChecks.length}` }]
                  : []),
                ...(notComputed > 0 ? [{ label: "Not computed", value: notComputed }] : []),
              ]
            : []
        }
      />

      <IntegrityChecks reruns={reruns} mains={mains} packaged={programs.length} />

      {model.records.length || rerunning ? (
        <div className="relative flex flex-col gap-4">
          <ScanSweep active={rerunning} accent="sky" />
          {byHypothesis.map(({ hypothesis, records }) => (
            <HypothesisEvidence
              key={hypothesis.id}
              hypothesis={hypothesis}
              records={records}
              variants={variants}
              live={live}
              domain={domain}
              rerun={rerunning && progress?.hypothesisId === hypothesis.id ? (progress?.entryId ?? null) : null}
            />
          ))}
          {loose.length > 0 && (
            <FlatSection title="Other checks">
              <ForestPlot
                rows={loose.map((record) => ({
                  key: record.analysisId,
                  label: human(record.analysisId),
                  record,
                  main: false,
                }))}
                sesoi={null}
                metric={loose[0]?.metric ?? null}
                live={live}
              />
            </FlatSection>
          )}
        </div>
      ) : model.loading || live ? (
        <PendingStream
          label="Loading the released evidence…"
          hypotheses={model.hypotheses}
          fields={["Estimate", "95% interval", "Verdict"]}
        />
      ) : (
        <Placeholder icon={<ShieldCheck className="size-4" />}>
          The results are open, but no evidence record has been published yet.
        </Placeholder>
      )}
    </div>
  );
}

/** How the numbers were checked, as three tiles; a list only of what did not match. */
function IntegrityChecks({
  reruns,
  mains,
  packaged,
}: {
  reruns: readonly Record<string, unknown>[];
  mains: readonly ExecutionRecord[];
  packaged: number;
}) {
  const differ = reruns.filter((entry) => entry.equal === false).map((entry) => valueText(entry.entry_id));
  const rerunMatched = reruns.filter((entry) => entry.equal === true).length;
  const secondMatched = mains.filter((record) => record.secondPath === "equal").length;
  const tiles = [
    ...(reruns.length
      ? [
          {
            key: "rerun",
            ok: differ.length === 0 && rerunMatched === reruns.length,
            value: `${rerunMatched}/${reruns.length}`,
            title: "Run again, same result",
            detail: differ.length
              ? `Differs: ${differ.join(", ")}`
              : "Each analysis was run a second time on the same rows and gave the sealed result again.",
          },
        ]
      : []),
    ...(mains.length
      ? [
          {
            key: "second",
            ok: secondMatched === mains.length,
            value: `${secondMatched}/${mains.length}`,
            title: "Computed by separate code",
            detail:
              "Each main estimate was computed again by an independent piece of code that shares none of the first.",
          },
        ]
      : []),
    ...(packaged
      ? [
          {
            key: "package",
            ok: true,
            value: String(packaged),
            title: "Analyses packaged to repeat",
            detail: "Code, seeds and library versions, so anyone can run them again elsewhere.",
          },
        ]
      : []),
  ];
  if (!tiles.length) return null;
  return (
    <section aria-label="How the numbers were checked" className="min-w-0">
      <h3 className="mb-2.5 font-semibold text-base text-foreground">How the numbers were checked</h3>
      <ul className="grid min-w-0 gap-2.5 sm:grid-cols-3">
        {tiles.map((tile) => (
          <li key={tile.key} className="flex min-w-0 gap-3 rounded-xl border border-border bg-card p-3.5">
            <span
              className={cn(
                "grid size-8 shrink-0 place-items-center rounded-full",
                tile.ok
                  ? "bg-emerald-600 text-white dark:bg-emerald-500 dark:text-emerald-950"
                  : "bg-rose-600 text-white dark:bg-rose-500 dark:text-rose-950",
              )}
            >
              {tile.ok ? <Check className="size-4" aria-hidden /> : <TriangleAlert className="size-4" aria-hidden />}
            </span>
            <div className="min-w-0">
              <p className="font-semibold text-foreground text-sm">
                <span className="mr-1.5 font-mono tabular-nums">{tile.value}</span>
                {tile.title}
              </p>
              <p className="mt-0.5 text-foreground/75 text-xs leading-relaxed">{tile.detail}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

const DECISION_KIND_WORDS: Record<string, string> = {
  question_column: "Question column",
  column_time: "When a column was measured",
  column_type: "Column type",
  column_measure: "How a column is measured",
  column_role: "Column role",
  column_meaning: "What a column means",
  column_unit: "Column unit",
  adjustment_set: "Columns held fixed",
  covariate_role: "Why a column is held fixed",
  margin: "Smallest effect that matters",
  direction: "Expected direction",
  question_kind: "Kind of question",
  family: "Method",
  claim: "Claim",
  fitness: "Data fit for the question",
};

function decisionKind(kind: string) {
  return DECISION_KIND_WORDS[kind] ?? human(kind || "decision");
}

function decisionValue(value: unknown) {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.filter((item) => typeof item === "string").join(", ");
  return "";
}

/** The researcher's own decisions in full; the many the agent and code made, as counts by kind. */
function DecisionSummary({ decisions }: { decisions: readonly Record<string, unknown>[] }) {
  // a decision carried through several stages comes back once per stage: show each choice once
  const seen = new Set<string>();
  const yours = decisions.filter((decision) => {
    if (decision.by !== "researcher") return false;
    const key = [decision.kind, decision.subject, decisionValue(decision.value)].map(valueText).join("|");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const others = decisions.filter((decision) => decision.by !== "researcher");
  const byKind = new Map<string, number>();
  for (const decision of others) {
    const kind = decisionKind(valueText(decision.kind));
    byKind.set(kind, (byKind.get(kind) ?? 0) + 1);
  }
  const kinds = [...byKind.entries()].sort((a, b) => b[1] - a[1]);
  const agent = others.filter((decision) => decision.by === "agent").length;
  const code = others.filter((decision) => decision.by === "code").length;
  return (
    <FlatSection
      title="Decisions behind these results"
      subtitle={`${decisions.length} decisions were recorded across the stages. Yours are listed; the rest are counted.`}
    >
      <div className="flex min-w-0 flex-col gap-4">
        {yours.length > 0 && (
          <section className="min-w-0">
            <h4 className="mb-1.5 font-semibold text-foreground text-sm">Your decisions ({yours.length})</h4>
            <ul className="divide-y divide-border">
              {yours.map((decision, index) => {
                const value = decisionValue(decision.value);
                return (
                  <li key={`${valueText(decision.id)}-${index}`} className="py-2 text-sm leading-snug">
                    <span className="font-medium text-foreground">{decisionKind(valueText(decision.kind))}</span>
                    {valueText(decision.subject) && (
                      <span className="text-foreground/80"> · {valueText(decision.subject).replace(/^\w+:/, "")}</span>
                    )}
                    {value && <span className="text-foreground/80">: {value}</span>}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {others.length > 0 && (
          <section className="min-w-0">
            <h4 className="mb-1 font-semibold text-foreground text-sm">Made for you ({others.length})</h4>
            <p className="mb-2 text-foreground/70 text-xs">
              {agent} by the agent and {code} by code, each kept with its reason in the run record.
            </p>
            <ul className="flex flex-wrap gap-1.5">
              {kinds.map(([kind, total]) => (
                <li
                  key={kind}
                  className="inline-flex items-center gap-1.5 rounded-md bg-muted px-2 py-1 text-foreground text-xs ring-1 ring-border ring-inset"
                >
                  {kind}
                  <span className="font-mono text-foreground/70 tabular-nums">{total}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </FlatSection>
  );
}

function interpretationText(value: unknown) {
  if (typeof value === "string") return value;
  const row = asRecord(value);
  if (!row) return "";
  return [row.interpretation, row.reading, row.summary, row.reason, row.limitation]
    .filter((item): item is string => typeof item === "string" && Boolean(item.trim()))
    .join(" ");
}

type Reading = {
  answer: string;
  size: string | null;
  earlier: string | null;
  change: string | null;
  explanations: { kind: string; statement: string }[];
};

/** The computed facts a reading cites, by key, as the text that replaces ``{{key}}``. */
function readingFacts(interpretation: Record<string, unknown> | null) {
  const facts = new Map<string, string>();
  for (const fact of rows(interpretation?.facts)) {
    const key = valueText(fact.key);
    if (!key) continue;
    facts.set(key, typeof fact.value === "number" ? displayNumber(fact.value) : valueText(fact.value));
  }
  return facts;
}

function filled(text: string, facts: Map<string, string>) {
  return text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_match, key: string) => {
    const value = facts.get(key);
    return value ? value : "(not computed)";
  });
}

/** The reading of one hypothesis: its numbers come from the facts code computed, never from the text. */
function readingFor(interpretation: Record<string, unknown> | null, hypothesisId: string): Reading | null {
  const legacy = interpretationText(interpretation?.[hypothesisId]);
  if (legacy) return { answer: legacy, size: null, earlier: null, change: null, explanations: [] };
  const row = rows(interpretation?.readings).find((item) => item.hypothesis_id === hypothesisId);
  if (!row) return null;
  const facts = readingFacts(interpretation);
  const part = (value: unknown) => {
    const text = valueText(asRecord(value)?.text);
    return text ? filled(text, facts) : null;
  };
  const answer = part(row.answer);
  if (!answer) return null;
  return {
    answer,
    size: part(row.size),
    earlier: part(row.against_known),
    change: part(row.would_change),
    explanations: rows(row.explanations).flatMap((item) => {
      const statement = valueText(item.statement);
      return statement ? [{ kind: human(valueText(item.kind) || "other"), statement: filled(statement, facts) }] : [];
    }),
  };
}

function ReadingBlock({ reading }: { reading: Reading }) {
  return (
    <div className="mt-1 flex flex-col gap-3">
      <p className="max-w-[80ch] text-[15px] text-foreground leading-relaxed">{reading.answer}</p>
      {reading.size && (
        <p className="max-w-[80ch] text-foreground/85 text-sm leading-relaxed">
          <b className="font-semibold text-foreground">How large. </b>
          {reading.size}
        </p>
      )}
      {(reading.explanations.length > 0 || reading.earlier !== null || reading.change !== null) && (
        <div className="grid gap-x-6 gap-y-3 border-border border-t pt-3 lg:grid-cols-2">
          {reading.explanations.length > 0 && (
            <div className="min-w-0">
              <p className="font-semibold text-foreground text-sm">Other explanations</p>
              <ul className="mt-1 flex flex-col gap-1.5">
                {reading.explanations.map((item) => (
                  <li key={`${item.kind}-${item.statement}`} className="text-foreground/85 text-sm leading-relaxed">
                    <span className="font-medium text-foreground">{item.kind}: </span>
                    {item.statement}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex min-w-0 flex-col gap-3">
            {reading.earlier && (
              <div>
                <p className="font-semibold text-foreground text-sm">Against earlier studies</p>
                <p className="mt-1 text-foreground/85 text-sm leading-relaxed">{reading.earlier}</p>
              </div>
            )}
            {reading.change && (
              <div>
                <p className="font-semibold text-foreground text-sm">What would change this</p>
                <p className="mt-1 text-foreground/85 text-sm leading-relaxed">{reading.change}</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function recordLimits(
  records: readonly ExecutionRecord[],
  hypothesisId: string,
  variants: ReadonlyMap<string, AnalysisVariant>,
) {
  const counts = new Map<string, number>();
  for (const record of records) {
    const missed = record.state !== null && record.state !== "computed";
    const name = variantOf(variants, record.analysisId, hypothesisId).label;
    const texts = missed
      ? [
          `${name} could not be computed${record.stateReason ? ` (${readerLimit(record.stateReason).toLowerCase()})` : ""}`,
        ]
      : [
          ...record.flags.map(flagWords),
          ...record.gradeReasons.map(readerLimit),
          ...record.deviations.map(readerLimit),
        ];
    for (const text of new Set(texts)) if (text) counts.set(text, (counts.get(text) ?? 0) + 1);
  }
  return [...counts.entries()].map(([text, count]) => ({ text, count }));
}

function InterpretAndDecide({
  model,
  live,
  onOpenRelease,
}: {
  model: ExecutionModel;
  live: boolean;
  onOpenRelease(): void;
}) {
  if (!model.explore && !model.releasedAt) {
    return (
      <SealedFlowBanner
        model={model}
        live={live}
        title="Readings and claims wait for the results"
        detail="The agent writes a reading of each result and you decide on each claim once the results are open."
        onOpenRelease={onOpenRelease}
      />
    );
  }

  const variants = analysisVariants(model.plan);
  const acceptances = rows(model.bundle?.claim_acceptances);
  const interpretation = asRecord(model.bundle?.interpretation);
  const decisions = rows(model.bundle?.decisions);
  const deviations = rows(model.bundle?.deviation_log);
  const gateOpen = Boolean(model.openGate && executionGateView(model.openGate.action) === "interpret");
  const sessionFinished = executionSessionFinished(model);
  const stageActive = Boolean(live && !sessionFinished);

  if (model.explore) {
    return (
      <div className="flex min-w-0 flex-col gap-5">
        <StepTakeaway
          tone={model.chosenFindings.length ? "ok" : gateOpen ? "warn" : "neutral"}
          title={
            model.chosenFindings.length
              ? `${model.chosenFindings.length} exploratory ${model.chosenFindings.length === 1 ? "finding" : "findings"} carried forward`
              : gateOpen
                ? "Your decision: which findings to carry forward"
                : "No finding has been chosen yet"
          }
          detail={
            gateOpen
              ? "Answer in the decision panel at the bottom of the screen."
              : "Exploratory findings suggest what to test next; they are not confirmed results."
          }
        />
        {model.chosenFindings.length > 0 && (
          <FlatSection title="Chosen findings" aside={<span>{model.chosenFindings.length}</span>}>
            <ol className="divide-y divide-border">
              {model.chosenFindings.map((finding) => (
                <li key={finding.nodeId} className="flex items-start gap-3 py-3.5 first:pt-1 last:pb-0">
                  <HypothesisTag id={finding.hypothesisId} />
                  <p className="font-serif text-[15px] text-foreground leading-relaxed">{finding.line}</p>
                </li>
              ))}
            </ol>
          </FlatSection>
        )}
      </div>
    );
  }

  const ids = model.hypotheses.map((hypothesis) => hypothesis.id);
  const planGroups = groupLimits(
    rows(model.plan?.open_gaps).map((gap) => valueText(gap.text) || valueText(gap.field)),
    ids,
  );
  const planWide = planGroups.find((group) => group.key === "plan")?.items ?? [];
  const departures = deviations.map((deviation) => ({
    text:
      [valueText(deviation.what), valueText(deviation.why)].filter(Boolean).join(": ") || "A departure was recorded.",
    count: 1,
  }));
  const written = model.hypotheses.filter((hypothesis) => readingFor(interpretation, hypothesis.id)).length;
  const accepted = acceptances.filter((entry) => entry.accepted === true).length;

  const takeaway: { tone: TakeawayTone; title: string; detail: string } = gateOpen
    ? {
        tone: "warn",
        title: "Your decision: accept the claims",
        detail:
          "Read the reading of each hypothesis below, then answer in the decision panel at the bottom of the screen.",
      }
    : acceptances.length
      ? {
          tone: "ok",
          title: `You accepted ${accepted} of ${acceptances.length} ${acceptances.length === 1 ? "claim" : "claims"}`,
          detail: "Only accepted claims go into the report as findings; the rest are reported with their limits.",
        }
      : stageActive && written > 0 && written === model.hypotheses.length
        ? {
            tone: "live",
            title: "Every result has a reading; your decision on each claim comes next",
            detail: "Read each reading below. You will be asked to accept or decline each claim in your own words.",
          }
        : stageActive
          ? {
              tone: "live",
              title: "The agent is writing a reading of each result",
              detail: "A reading says in plain words what the numbers show and what they cannot show.",
            }
          : {
              tone: "neutral",
              title: "No reading is recorded yet",
              detail: "A reading says in plain words what the numbers show and what they cannot show.",
            };

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <StepTakeaway
        tone={takeaway.tone}
        title={takeaway.title}
        detail={takeaway.detail}
        stats={[
          { label: "Readings written", value: `${written}/${model.hypotheses.length}` },
          ...(acceptances.length ? [{ label: "Claims accepted", value: `${accepted}/${acceptances.length}` }] : []),
        ]}
      />

      <div className={wideColumns}>
        <div className="relative flex min-w-0 flex-col gap-4">
          <ScanSweep active={stageActive && written < model.hypotheses.length} accent="sky" />
          {model.hypotheses.map((hypothesis) => {
            const reading = readingFor(interpretation, hypothesis.id);
            const records = model.records.filter((entry) => entry.hypothesisIds.includes(hypothesis.id));
            const main = mainRecord(records, hypothesis.id);
            const acceptance = acceptances.find((entry) => entry.hypothesis_id === hypothesis.id);
            const drafting = stageActive && !reading;
            const limits = [
              ...(planGroups.find((group) => group.key === hypothesis.id)?.items ?? []),
              ...recordLimits(records, hypothesis.id, variants),
            ];
            return (
              <article
                key={hypothesis.id}
                data-cursor={`hyp:${hypothesis.id}`}
                className="min-w-0 rounded-xl border border-border bg-card p-4 text-card-foreground sm:p-5"
              >
                <header className="flex flex-wrap items-center gap-2.5">
                  <HypothesisTag id={hypothesis.id} />
                  {main && <VerdictBadge verdict={main.verdict} size="sm" />}
                  <span className="ml-auto">
                    {acceptance ? (
                      <SoftPill tone={acceptance.accepted === true ? "ok" : "neutral"}>
                        {acceptance.accepted === true ? "Claim accepted" : "Claim not accepted"}
                      </SoftPill>
                    ) : gateOpen ? (
                      <SoftPill tone="warn">Waiting for you</SoftPill>
                    ) : drafting ? (
                      <SoftPill tone="live" pulse>
                        Writing
                      </SoftPill>
                    ) : null}
                  </span>
                </header>
                <p className="mt-2.5 max-w-[80ch] text-pretty font-serif text-foreground/80 text-sm leading-relaxed">
                  {hypothesis.statement}
                </p>

                <div className="mt-3 border-border border-t pt-3">
                  <p className="font-semibold text-foreground/65 text-xs uppercase tracking-wider">Reading</p>
                  {reading ? (
                    <ReadingBlock reading={reading} />
                  ) : drafting ? (
                    <div className="mt-1.5 flex flex-col gap-2">
                      <div className="flex items-center gap-2 text-foreground/75 text-sm">
                        <AgentAvatar agent="interpreter" size="sm" />
                        The interpreter is writing this reading from the released numbers…
                      </div>
                      <RunningBar active accent="sky" className="max-w-sm" />
                    </div>
                  ) : (
                    <p className="mt-1 text-foreground/70 text-sm">No reading is recorded for this hypothesis.</p>
                  )}
                </div>

                {acceptance && typeof acceptance.teach_back === "string" && (
                  <div className="mt-3 border-emerald-600 border-l-2 pl-3">
                    <p className="font-semibold text-foreground/65 text-xs uppercase tracking-wider">In your words</p>
                    <p className="mt-1 text-foreground text-sm leading-relaxed">{acceptance.teach_back}</p>
                    <p className="mt-1 text-foreground/60 text-xs">
                      {valueText(acceptance.by) || "Researcher"}
                      {valueText(acceptance.at) ? ` · ${formatTimestamp(valueText(acceptance.at))}` : ""}
                    </p>
                  </div>
                )}

                {limits.length > 0 && (
                  <div className="mt-3">
                    <p className="mb-1.5 font-semibold text-foreground/65 text-xs uppercase tracking-wider">
                      Limits to state ({limits.length})
                    </p>
                    <LimitList items={limits} />
                  </div>
                )}
              </article>
            );
          })}
        </div>

        <aside className="flex min-w-0 flex-col gap-4 xl:sticky xl:top-4">
          {(planWide.length > 0 || departures.length > 0) && (
            <FlatSection
              title="Limits of the whole plan"
              aside={<SoftPill tone="warn">{planWide.length + departures.length}</SoftPill>}
            >
              <LimitList items={[...planWide, ...departures]} />
            </FlatSection>
          )}
          {decisions.length > 0 && <DecisionSummary decisions={decisions} />}
        </aside>
      </div>
    </div>
  );
}

/* ---------- Exploratory Search Tree (horizontal SVG Bezier curves matching Popper .tree & experiment-scene.tsx) ---------- */
const NODE_W = 196;
const NODE_H = 74;
const GAP_X = 48;
const GAP_Y = 12;

function layoutExploreTree(nodes: ExecutionTreeNode[]) {
  const pos = new Map<string, { depth: number; row: number }>();
  const kids = new Map<string, number>();
  let maxRow = -1;
  const placed: { node: ExecutionTreeNode; x: number; y: number; index: number }[] = [];

  nodes.forEach((node, index) => {
    const parent = node.parentId ? pos.get(node.parentId) : undefined;
    let depth = 0;
    let row: number;
    if (!parent || !node.parentId) {
      row = ++maxRow;
    } else {
      const k = kids.get(node.parentId) ?? 0;
      depth = parent.depth + 1;
      row = k === 0 ? parent.row : ++maxRow;
      kids.set(node.parentId, k + 1);
    }
    pos.set(node.id, { depth, row });
    placed.push({ node, x: depth * (NODE_W + GAP_X), y: row * (NODE_H + GAP_Y), index });
  });

  const width = Math.max(NODE_W, ...placed.map((item) => item.x + NODE_W));
  const height = Math.max(NODE_H, (maxRow + 1) * (NODE_H + GAP_Y) - GAP_Y);
  return { placed, pos, width, height };
}

function ExploreTree({
  model,
  live,
  linkedNodeId,
}: {
  model: ExecutionModel;
  live: boolean;
  linkedNodeId: string | null;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pinned, setPinned] = useState(false);
  const newestRef = useRef<HTMLButtonElement | null>(null);
  const treeScrollRef = useRef<HTMLDivElement | null>(null);
  const reducedMotion = useReducedMotion();
  const { treeNodes } = model;

  useEffect(() => {
    if (!linkedNodeId) return;
    setSelectedId(linkedNodeId);
    setPinned(true);
    window.requestAnimationFrame(() => {
      document.getElementById(`exploration-${linkedNodeId}`)?.scrollIntoView({
        block: "center",
        inline: "center",
        behavior: reducedMotion ? "auto" : "smooth",
      });
    });
  }, [linkedNodeId, reducedMotion]);

  const { placed, pos, width, height } = useMemo(() => layoutExploreTree(treeNodes), [treeNodes]);
  // Unpinned, the newest node is the selected one; deriving it here keeps an effect from setting state on every event.
  const selected = (pinned ? treeNodes.find((node) => node.id === selectedId) : undefined) ?? treeNodes.at(-1) ?? null;
  const positions = useMemo(() => new Map(treeNodes.map((node, index) => [node.id, index + 1])), [treeNodes]);
  useReveal(newestRef, treeNodes.at(-1)?.seq, live && !pinned);

  useEffect(() => {
    if (!pinned && live && treeScrollRef.current) {
      treeScrollRef.current.scrollTo({ left: width, behavior: reducedMotion ? "auto" : "smooth" });
    }
  }, [live, pinned, reducedMotion, width]);

  if (!treeNodes.length) {
    return model.loading || live ? (
      <PendingStream
        label="Exploring analysis branches…"
        hypotheses={model.hypotheses}
        fields={["Branch", "Estimate", "Kept"]}
      />
    ) : (
      <Placeholder icon={<GitBranch className="size-4" />}>
        No exploration nodes or saved research tree are available for this attempt.
      </Placeholder>
    );
  }

  return (
    <div className="grid min-w-0 items-start gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(20rem,0.75fr)]">
      <FlatSection
        title="Exploration search tree"
        subtitle="Each node branches from its parent. Click any node to inspect its recorded estimate."
        aside={`${treeNodes.length} ${treeNodes.length === 1 ? "branch" : "branches"}`}
      >
        <div ref={treeScrollRef} className="overflow-x-auto pb-3">
          <div className="relative" style={{ width, height }}>
            <svg
              className="pointer-events-none absolute top-0 left-0 overflow-visible"
              width={width}
              height={height}
              aria-hidden
            >
              {placed.map(({ node, x, y }) => {
                const parent = node.parentId ? pos.get(node.parentId) : undefined;
                if (!parent) return null;
                const x1 = parent.depth * (NODE_W + GAP_X) + NODE_W;
                const y1 = parent.row * (NODE_H + GAP_Y) + NODE_H / 2;
                const y2 = y + NODE_H / 2;
                return (
                  <motion.path
                    key={`edge-${node.id}`}
                    d={`M${x1} ${y1} C ${x1 + 24} ${y1}, ${x - 24} ${y2}, ${x} ${y2}`}
                    className="fill-none stroke-foreground/25"
                    strokeWidth={1.5}
                    initial={live && !reducedMotion ? { pathLength: 0 } : false}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: 0.45 }}
                  />
                );
              })}
            </svg>

            {placed.map(({ node, x, y, index }) => {
              const isNewest = index === treeNodes.length - 1;
              const isSelected = node.id === selected?.id;
              const isOpen = node.status === "open" && live;
              return (
                <motion.button
                  key={node.id}
                  ref={isNewest ? newestRef : undefined}
                  id={`exploration-${node.id}`}
                  data-cursor={`node:${node.id}`}
                  type="button"
                  initial={isNewest && live && !reducedMotion ? { opacity: 0, x: -8, scale: 0.96 } : false}
                  animate={{ opacity: 1, x: 0, scale: 1 }}
                  transition={{ duration: reducedMotion ? 0 : 0.3 }}
                  onClick={() => {
                    setSelectedId(node.id);
                    setPinned(true);
                  }}
                  aria-pressed={isSelected}
                  style={{ left: x, top: y, width: NODE_W, height: NODE_H }}
                  className={cn(
                    "absolute flex flex-col justify-between rounded-lg bg-muted/45 px-2.5 py-2 text-left transition-colors hover:bg-muted/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isSelected && "bg-sky-500/12 ring-2 ring-sky-500/50",
                  )}
                >
                  <div className="flex items-center justify-between gap-1 text-[10.5px]">
                    <span className="font-mono font-semibold text-foreground/85">
                      Try {index + 1}
                      {node.hypothesisId ? ` · ${node.hypothesisId}` : ""}
                    </span>
                    <span
                      className={cn(
                        "font-medium",
                        node.status === "good" || node.status === "chosen"
                          ? "text-emerald-700 dark:text-emerald-300"
                          : isOpen
                            ? "text-sky-700 dark:text-sky-300"
                            : "text-muted-foreground",
                      )}
                    >
                      {human(node.status)}
                    </span>
                  </div>
                  <p className="line-clamp-1 text-foreground text-xs" title={node.title}>
                    {node.title}
                  </p>
                  {isOpen ? (
                    <RunningBar active accent="sky" />
                  ) : (
                    <span className="font-mono text-[10px] text-muted-foreground">{human(node.kind)}</span>
                  )}
                </motion.button>
              );
            })}
          </div>
        </div>
      </FlatSection>

      <aside aria-label="Selected exploration node" className="min-w-0 xl:sticky xl:top-4">
        {selected && (
          <div className="rounded-xl bg-muted/35 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-5 items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
                  Try {positions.get(selected.id) ?? 1}
                </span>
                {selected.hypothesisId && (
                  <span className="font-mono text-muted-foreground text-xs">{selected.hypothesisId}</span>
                )}
              </div>
              {pinned ? (
                <Button type="button" variant="ghost" size="xs" onClick={() => setPinned(false)}>
                  Follow live
                </Button>
              ) : live ? (
                <SoftPill tone="live" pulse>
                  Following
                </SoftPill>
              ) : null}
            </div>
            <p className="mt-3 font-medium text-sm leading-relaxed">
              <TypeText key={selected.id} text={selected.title} live={!reducedMotion} speed={120} />
            </p>
            {selected.parentId && (
              <p className="mt-1.5 text-muted-foreground text-xs">
                Parent · Try {positions.get(selected.parentId) ?? "earlier node"}
              </p>
            )}
            <div className="mt-4">
              <p className="mb-1 font-medium text-muted-foreground text-xs">Recorded exploratory evidence</p>
              {selected.estimate ? (
                <KeyValueList rows={exploreNodeRows(selected)} />
              ) : (
                <p className="mt-1 text-muted-foreground text-xs">
                  {selected.failure
                    ? `Not computed: ${selected.failure}.`
                    : "This recorded node has no released estimate."}
                </p>
              )}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}

function markdownWithEvidence(text: string, availableEvidence: Set<string>) {
  return text.replace(/\{\{ref:([A-Za-z]\d+)\.([a-zA-Z0-9_-]+)\}\}/g, (_match, hypothesis: string) =>
    availableEvidence.has(hypothesis) ? `[${hypothesis} evidence](#evidence-${hypothesis})` : hypothesis,
  );
}

const REPORT_PROSE =
  "font-serif text-foreground [&_blockquote]:border-foreground/50 [&_blockquote]:border-l-2 [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground [&_h1]:font-serif [&_h1]:font-semibold [&_h1]:text-2xl [&_h1]:leading-tight [&_h2]:mt-7 [&_h2]:font-sans [&_h2]:font-semibold [&_h2]:text-muted-foreground [&_h2]:text-xs [&_h2]:uppercase [&_h2]:tracking-wider [&_h3]:mt-5 [&_h3]:font-serif [&_h3]:font-semibold [&_h3]:text-lg [&_li]:ml-5 [&_li]:list-disc [&_ol>li]:list-decimal [&_p]:mb-3 [&_p]:whitespace-pre-wrap [&_table]:my-4 [&_table]:w-full [&_table]:border-collapse [&_table]:font-sans [&_table]:text-xs [&_td]:border-border/60 [&_td]:border-b [&_td]:py-2 [&_td]:pr-3 [&_th]:border-border [&_th]:border-b [&_th]:py-2 [&_th]:pr-3 [&_th]:text-left [&_th]:font-medium [&_th]:text-muted-foreground";

/** The report's Markdown cut at its ``##`` sections, with the plan's figures placed under the section they belong to. */
function ReportBody({
  markdown,
  proseClassName,
  figures,
  complete,
  onEvidence,
}: {
  markdown: string;
  proseClassName: string;
  figures: ReportFigureSet | null;
  complete: boolean;
  onEvidence(hypothesisId: string): void;
}) {
  const sections = markdown.split(/\n(?=## )/);
  const headingOf = (section: string) => /^## (.+)$/m.exec(section)?.[1]?.trim() ?? null;
  const headings = new Set(sections.map(headingOf).filter((heading): heading is string => heading !== null));
  const placedIn = (slot: FigureSlot) => {
    const target = figureSection(slot);
    return target && headings.has(target) ? target : null;
  };
  const trailing = figures?.slots.filter((slot) => placedIn(slot) === null) ?? [];
  // figures are numbered in the order a reader meets them
  const order = [
    ...sections.flatMap((section) => {
      const heading = headingOf(section);
      return heading === null ? [] : (figures?.slots.filter((slot) => placedIn(slot) === heading) ?? []);
    }),
    ...trailing,
  ];
  const numbered = (slot: FigureSlot) => ({ ...slot, number: order.indexOf(slot) + 1 });
  const link = ({ href, children, ...props }: ComponentProps<"a">) => (
    <a
      {...props}
      href={href}
      className="rounded bg-sky-500/10 px-1 py-0.5 font-sans font-medium text-sky-700 text-xs no-underline hover:bg-sky-500/20 dark:text-sky-300"
      onClick={(event) => {
        const match = /^#evidence-([A-Za-z]\d+)$/.exec(href ?? "");
        if (!match) return;
        event.preventDefault();
        onEvidence(match[1]);
      }}
    >
      {children}
    </a>
  );
  return (
    <div className="min-w-0">
      {sections.map((section, index) => {
        const heading = headingOf(section);
        const here = figures?.slots.filter((slot) => heading !== null && placedIn(slot) === heading) ?? [];
        // a section's figures sit after its own text and before its first sub-section
        const cut = here.length ? section.search(/\n### /) : -1;
        const parts = cut > 0 ? [section.slice(0, cut), section.slice(cut + 1)] : [section];
        const prose = (text: string) => (
          <article className={cn(REPORT_PROSE, proseClassName)}>
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: link }}>
              {text}
            </ReactMarkdown>
          </article>
        );
        return (
          <div key={`${heading ?? "start"}-${index}`} className="min-w-0">
            {prose(parts[0])}
            {figures && here.map((slot) => <ReportFigure key={slot.id} slot={numbered(slot)} set={figures} />)}
            {parts[1] !== undefined && prose(parts[1])}
          </div>
        );
      })}
      {figures &&
        complete &&
        trailing.map((slot) => <ReportFigure key={slot.id} slot={numbered(slot)} set={figures} />)}
    </div>
  );
}

function ReadReports({
  model,
  question,
  live,
  working,
  onEvidence,
  onOpenRelease,
}: {
  model: ExecutionModel;
  question: string | null;
  live: boolean;
  working: boolean;
  onEvidence(hypothesisId: string): void;
  onOpenRelease(): void;
}) {
  const [activeDoc, setActiveDoc] = useState<"report" | "results" | "findings">(() =>
    model.explore ? (model.resultsMarkdown || !model.findingMarkdown ? "results" : "findings") : "report",
  );
  const reducedMotion = useReducedMotion();
  const [showFullDoc, setShowFullDoc] = useState(false);
  const [expandedDoc, setExpandedDoc] = useState(false);
  const evidenceAllowed = model.explore || Boolean(model.releasedAt);
  const availableEvidence = new Set(
    model.explore
      ? model.treeNodes.flatMap((node) => (node.hypothesisId ? [node.hypothesisId] : []))
      : model.hypotheses
          .filter((hypothesis) => model.records.some((record) => record.hypothesisIds.includes(hypothesis.id)))
          .map((hypothesis) => hypothesis.id),
  );
  const shownDoc =
    activeDoc === "report"
      ? "report"
      : activeDoc === "results" && !model.resultsMarkdown && model.findingMarkdown
        ? "findings"
        : activeDoc === "findings" && !model.findingMarkdown && model.resultsMarkdown
          ? "results"
          : activeDoc;
  const content = shownDoc === "report" ? null : shownDoc === "results" ? model.resultsMarkdown : model.findingMarkdown;
  const figures = useMemo(() => reportFigures(model), [model]);
  const markdown = evidenceAllowed && content ? markdownWithEvidence(content, availableEvidence) : "";
  const typedLen = useTyping(markdown, markdown.length, !reducedMotion && !showFullDoc && Boolean(markdown), 420);
  const typingReport = !reducedMotion && !showFullDoc && Boolean(markdown) && typedLen < markdown.length;
  const visibleMarkdown = typingReport ? `${markdown.slice(0, typedLen).replace(/\s+\S*$/, "")} ▍` : markdown;

  useEffect(() => {
    void shownDoc;
    setShowFullDoc(false);
  }, [shownDoc]);

  if (!evidenceAllowed) {
    return (
      <SealedFlowBanner
        model={model}
        live={live}
        title="The report waits for the results"
        detail="The Results and Findings documents are written once you open the sealed results in Check evidence."
        onOpenRelease={onOpenRelease}
      />
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {/* Clean Popper-style underline tabs to switch between Results and Findings */}
      <div
        className="flex flex-wrap items-center gap-4 border-border/60 border-b"
        role="tablist"
        aria-label="Published reports"
      >
        {(
          [
            ...(model.explore ? [] : [{ key: "report" as const, label: "Report", ready: model.records.length > 0 }]),
            { key: "results", label: "Results document", ready: Boolean(model.resultsMarkdown) },
            { key: "findings", label: "Findings document", ready: Boolean(model.findingMarkdown) },
          ] as const
        ).map((tab) => {
          const on = shownDoc === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setActiveDoc(tab.key)}
              className={cn(
                "relative flex items-center gap-2 pb-2.5 font-medium text-sm outline-none transition-colors",
                on ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
              {tab.ready && <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />}
              {on && <span className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-foreground" />}
            </button>
          );
        })}
        {content && (
          <div className="ml-auto flex items-center gap-2 pb-1.5">
            {typingReport && (
              <Button type="button" size="xs" variant="ghost" onClick={() => setShowFullDoc(true)}>
                Show full text
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setExpandedDoc(true)}
              aria-label={`Expand ${shownDoc === "results" ? "Results" : "Findings"} report`}
            >
              <Maximize2 aria-hidden />
              Expand
            </Button>
          </div>
        )}
      </div>

      {/* Editorial document surface */}
      {shownDoc === "report" ? (
        model.records.length > 0 ? (
          <ExperimentReport model={model} question={question} figures={figures} onEvidence={onEvidence} />
        ) : (
          <StepTakeaway
            tone="neutral"
            title="The report is not ready yet"
            detail="It is laid out once the results are computed and opened."
          />
        )
      ) : content ? (
        <div className="mx-auto w-full max-w-3xl">
          <ReportBody
            markdown={visibleMarkdown}
            proseClassName="py-2 text-[15.5px] leading-[1.75]"
            figures={null}
            complete={!typingReport}
            onEvidence={onEvidence}
          />

          <Dialog open={expandedDoc} onOpenChange={setExpandedDoc}>
            <DialogContent className="flex max-h-[88vh] w-[min(94vw,68rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
              <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12 sm:px-6">
                <DialogTitle>{shownDoc === "results" ? "Results report" : "Findings report"}</DialogTitle>
                <DialogDescription className="sr-only">
                  Full view of the published {shownDoc === "results" ? "Results" : "Findings"} report.
                </DialogDescription>
              </DialogHeader>
              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-8 sm:py-6">
                <div className="mx-auto max-w-4xl">
                  <ReportBody
                    markdown={markdown}
                    proseClassName="text-[16px] leading-[1.8]"
                    figures={null}
                    complete
                    onEvidence={(id) => {
                      setExpandedDoc(false);
                      onEvidence(id);
                    }}
                  />
                </div>
              </div>
              <DialogFooter className="mx-0 mb-0 shrink-0 border-t bg-muted/40 px-5 py-3 sm:px-6">
                <Button type="button" variant="outline" size="sm" onClick={() => setExpandedDoc(false)}>
                  Close
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      ) : working ? (
        <div data-cursor={`doc:${shownDoc}`} className="flex flex-col gap-4">
          <StepTakeaway
            tone="live"
            title={`Writing the ${shownDoc === "results" ? "Results" : "Findings"} report…`}
            detail="Every number in it links back to the evidence it comes from."
          />
          <RunningBar active accent="sky" />
        </div>
      ) : (
        <StepTakeaway
          tone="neutral"
          title={`The ${shownDoc === "results" ? "Results" : "Findings"} report is not written yet`}
          detail={
            live
              ? "The reports are written once every claim has your decision."
              : "No report was published for this attempt."
          }
        />
      )}
    </div>
  );
}

export function ExecutionScene({
  model,
  view,
  question,
  live,
  onViewChange,
}: {
  model: ExecutionModel;
  view: ExecutionView;
  question: string | null;
  live: boolean;
  interactionMode?: "light" | "auto" | null;
  onViewChange(view: ExecutionView): void;
}) {
  const [linkedTreeNodeId, setLinkedTreeNodeId] = useState<string | null>(null);
  const sceneRef = useRef<HTMLDivElement | null>(null);
  const reducedMotion = useReducedMotion();

  const onMarkdownEvidence = (id: string) => {
    if (model.explore) {
      const node = model.treeNodes.findLast((item) => item.hypothesisId === id);
      if (!node) return;
      setLinkedTreeNodeId(node.id);
      onViewChange("explore");
      return;
    }
    onViewChange("evidence");
    window.setTimeout(() => {
      document.getElementById(`evidence-${id}`)?.scrollIntoView({
        behavior: reducedMotion ? "auto" : "smooth",
        block: "center",
      });
    }, 0);
  };

  const views = executionViews(model.explore);
  const stepNumber = Math.max(0, views.indexOf(view)) + 1;
  const stepStatus = executionStepStatus(model, view, live);
  const meta = STEP_META[view];
  const openRelease = () => onViewChange("evidence");
  const viewActivities = useMemo(() => executionActivitiesForFeed(model.stageEvents, view), [model.stageEvents, view]);
  const latestViewLive = useMemo(
    () => model.stageEvents.findLast((event) => event.type === "execution.live.view" && event.payload.view === view),
    [model.stageEvents, view],
  );

  const firstExecutionHypId = model.hypotheses[0]?.id ?? null;
  const preferredCursor =
    live && view === "analyze" && model.progress
      ? `prog:${model.progress.entryId}`
      : live && view === "evidence" && model.progress?.phase === "rerun"
        ? `rec:${model.progress.entryId}`
        : live && view === "explore" && model.treeNodes.at(-1)
          ? `node:${model.treeNodes.at(-1)?.id}`
          : live && (view === "verify" || view === "evidence" || view === "interpret") && firstExecutionHypId
            ? `hyp:${firstExecutionHypId}`
            : live && view === "report"
              ? `doc:${model.resultsMarkdown ? "findings" : "results"}`
              : null;
  const [cursorTarget, setCursorTarget] = useState<string | null>(null);
  const cursorClickKey =
    model.progress?.seq ?? model.treeNodes.at(-1)?.seq ?? latestViewLive?.seq ?? viewActivities.at(-1)?.id ?? 0;
  const cursorVersion = `${view}:${cursorClickKey}:${preferredCursor ?? ""}`;

  useLayoutEffect(() => {
    void cursorVersion;
    if (!stepStatus.working || reducedMotion) {
      setCursorTarget(null);
      return;
    }
    const host = sceneRef.current;
    if (!host) {
      setCursorTarget(null);
      return;
    }
    if (preferredCursor && host.querySelector(`[data-cursor="${CSS.escape(preferredCursor)}"]`)) {
      setCursorTarget(preferredCursor);
      return;
    }
    setCursorTarget("scene-primary");
  }, [cursorVersion, preferredCursor, reducedMotion, stepStatus.working]);

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain">
        <div
          ref={sceneRef}
          className="relative mx-auto flex w-full min-w-0 max-w-[1600px] flex-col gap-5 px-4 pt-5 pb-24 md:px-8"
        >
          <AgentCursor
            agent={stepStatus.working && !reducedMotion ? meta.cast[0] : null}
            container={sceneRef}
            target={cursorTarget}
            version={cursorVersion}
            clickKey={cursorClickKey}
          />

          <header className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3.5 gap-y-2 border-border/70 border-b pb-4 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
            <span className="pt-1 font-mono text-muted-foreground text-xs">
              {String(stepNumber).padStart(2, "0")}/{String(views.length).padStart(2, "0")}
            </span>
            <div className="min-w-0">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h2 className="font-semibold text-lg tracking-tight">{executionStepTitle(model, view)}</h2>
                <span className="rounded-md bg-muted px-1.5 py-0.5 font-medium font-mono text-[11px] text-muted-foreground">
                  {model.explore ? "Exploratory" : "Confirmatory"}
                </span>
              </div>
              <p className="mt-1 max-w-[68ch] text-muted-foreground text-sm">{executionStepDescription(model, view)}</p>
              <div className="mt-2.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 text-xs">
                <span className="text-muted-foreground">Builds on</span>
                <span className="inline-flex h-6 items-center rounded-md bg-muted px-2 text-foreground/80">
                  {meta.reads}
                </span>
                <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden />
                <span className="text-muted-foreground">Writes</span>
                {stepStatus.sealed ? (
                  <span className="inline-flex h-6 items-center gap-1 rounded-md border border-foreground/20 border-dashed px-2 text-muted-foreground">
                    <LockKeyhole className="size-3" aria-hidden />
                    <span>{meta.writes}</span>
                  </span>
                ) : (
                  <LiveWritesPill label={meta.writes} done={stepStatus.ready} working={stepStatus.working} />
                )}
              </div>
            </div>
            <div className="col-start-2 flex items-center gap-2.5 sm:col-start-3 sm:pt-0.5">
              <div className="flex pl-2">
                {meta.cast.map((role) => (
                  <span key={role} className="-ml-2 rounded-full bg-background p-0.5">
                    <AgentAvatar agent={role} />
                  </span>
                ))}
              </div>
              {!reducedMotion && stepStatus.waiting && <WorkOrb step={meta.orbStep} waiting size={20} />}
              <SoftPill
                tone={stepStatus.tone}
                pulse={stepStatus.working}
                icon={
                  stepStatus.sealed ? (
                    <LockKeyhole className="size-3" aria-hidden />
                  ) : stepStatus.tone === "ok" ? (
                    <Check className="size-3" aria-hidden />
                  ) : undefined
                }
              >
                {stepStatus.label}
              </SoftPill>
            </div>
          </header>

          <motion.div
            id="execution-step-content"
            data-cursor="scene-primary"
            key={`${view}-${model.stageRunId ?? "unresolved"}`}
            className="min-w-0"
            initial={live && !reducedMotion ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: live && !reducedMotion ? 0.22 : 0 }}
          >
            {view === "verify" && <VerifyPlan model={model} question={question} working={stepStatus.working} />}
            {view === "analyze" && <AnalysisPrograms model={model} live={live} />}
            {view === "evidence" && <CheckEvidence model={model} live={live} />}
            {view === "interpret" && <InterpretAndDecide model={model} live={live} onOpenRelease={openRelease} />}
            {view === "explore" && <ExploreTree model={model} live={live} linkedNodeId={linkedTreeNodeId} />}
            {view === "report" && (
              <ReadReports
                model={model}
                question={question}
                live={live}
                working={stepStatus.working}
                onEvidence={onMarkdownEvidence}
                onOpenRelease={openRelease}
              />
            )}
          </motion.div>
        </div>
      </div>
    </div>
  );
}
