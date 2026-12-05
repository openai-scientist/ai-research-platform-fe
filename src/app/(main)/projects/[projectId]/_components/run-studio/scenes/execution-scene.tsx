"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import {
  ArrowRight,
  Check,
  CircleCheck,
  FileText,
  Flag,
  FlaskConical,
  GitBranch,
  LockKeyhole,
  Maximize2,
  ShieldCheck,
  Terminal,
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

import { AnimatedNumber } from "../animated-number";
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
import {
  type ExecutionModel,
  type ExecutionRecord,
  type ExecutionTreeNode,
  type ExecutionView,
  executionActivitiesForFeed,
  executionGateView,
  executionViews,
} from "./execution-model";
import { HarnessActivityFeed } from "./harness-live-panel";
import { PendingLines, Placeholder, TypeText, useTyping } from "./scene-ui";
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
  release: {
    reads: "Sealed receipts & researcher authorization",
    writes: "Unsealed confirmatory results",
    orbStep: "select",
    cast: ["pi", "code"],
    workingAction: "Checking release authorization for sealed confirmatory results",
    workingDetail: "Confirmatory estimates remain hidden until the Platform records a matching release event.",
  },
  evidence: {
    reads: "Released confirmatory records",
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
    release: "Review the researcher release checkpoint that unseals confirmatory outputs.",
    evidence: "Compare released estimates, confidence intervals, verdicts, reruns, and diagnostic checks.",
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
      label: "Sealed until release",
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
      label: completed.status === "Results released" ? "Released" : "Done",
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

function stepSummaryLine(model: ExecutionModel, view: ExecutionView): string | null {
  if (view === "verify") {
    if (model.lock && model.hypotheses.length) {
      return `Plan lock verified · ${model.hypotheses.length} planned ${model.hypotheses.length === 1 ? "hypothesis" : "hypotheses"}`;
    }
    return model.hypotheses.length ? `${model.hypotheses.length} planned hypotheses disclosed` : null;
  }
  if (view === "analyze" && model.programs.length) {
    const receipts = model.programs.filter((program) =>
      model.receipts.some((receipt) => receipt.entryId === program.entryId),
    ).length;
    return receipts > 0 ? `${receipts} of ${model.programs.length} program receipts recorded` : null;
  }
  if (view === "release" && model.releaseEvent) {
    return `Confirmatory results released ${formatTimestamp(model.releaseEvent.ts)}`;
  }
  if (view === "evidence" && model.releasedAt && model.records.length) {
    const computed = model.records.filter((record) => record.state === "computed").length;
    return `${computed} of ${model.records.length} evidence ${model.records.length === 1 ? "record" : "records"} computed`;
  }
  if (view === "interpret" && (model.explore || model.releasedAt)) {
    if (model.explore && model.chosenFindings.length) {
      return `${model.chosenFindings.length} exploratory ${model.chosenFindings.length === 1 ? "finding" : "findings"} selected`;
    }
    const acceptances = rows(model.bundle?.claim_acceptances);
    if (acceptances.length) {
      const accepted = acceptances.filter((entry) => entry.accepted === true).length;
      return `${accepted} of ${acceptances.length} claim ${acceptances.length === 1 ? "decision" : "decisions"} accepted`;
    }
  }
  if (view === "report" && (model.explore || model.releasedAt)) {
    const docs = [model.resultsMarkdown ? "Results" : null, model.findingMarkdown ? "Findings" : null].filter(Boolean);
    return docs.length ? `${docs.join(" & ")} published` : null;
  }
  if (view === "explore" && model.treeNodes.length) {
    return `${model.treeNodes.length} exploratory ${model.treeNodes.length === 1 ? "node" : "nodes"} recorded`;
  }
  return null;
}

function PendingStream({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="flex min-w-0 flex-col gap-3 rounded-xl bg-muted/35 p-4">
      <div className="flex items-center gap-2 text-muted-foreground text-xs">
        <span aria-hidden className="size-2 shrink-0 rounded-full bg-sky-500 motion-safe:animate-pulse" />
        <span>{label}</span>
      </div>
      <RunningBar active accent="sky" />
      <PendingLines lines={3} />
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
  const gateOpen = Boolean(model.openGate && executionGateView(model.openGate.action) === "release");

  return (
    <div className="flex min-w-0 flex-col gap-5 rounded-xl bg-muted/35 p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-background text-muted-foreground">
            <LockKeyhole className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <h3 className="font-semibold text-sm">{title}</h3>
            <p className="mt-1 max-w-2xl text-muted-foreground text-sm leading-relaxed">{detail}</p>
          </div>
        </div>
        <Button type="button" variant="outline" size="sm" className="w-fit shrink-0" onClick={onOpenRelease}>
          Go to Open results
          <ArrowRight aria-hidden />
        </Button>
      </div>
      <div className="border-border/60 border-t pt-4">
        <FlowStepper
          accent="sky"
          title="Release pipeline"
          embedded
          steps={[
            {
              key: "sealed",
              label: "Run under seal",
              sub: hasReceipts ? "Programs executed & receipts held" : "Running locked analyses",
              state: hasReceipts && !live ? "done" : live ? "active" : "pending",
            },
            {
              key: "authorize",
              label: "Researcher release",
              sub: gateOpen ? "Waiting for your decision" : "Authorizes opening results",
              state: gateOpen ? "waiting" : "pending",
            },
            {
              key: "unsealed",
              label: "Results unlocked",
              sub: "Evidence, verdicts & report appear",
              state: "pending",
            },
          ]}
        />
      </div>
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
  const reducedMotion = useReducedMotion();
  const typeLive = !reducedMotion;
  const lock = model.lock;
  const plan = model.plan;
  const openGaps = rows(plan?.open_gaps);
  const lc = model.liveChecks;
  const hasLiveChecks = lc.lockIssues !== null || lc.rehearsalCount > 0 || lc.dryRunTotal > 0 || lc.driftCount > 0;

  return (
    <div className="flex min-w-0 flex-col gap-6">
      {question && !model.explore && (
        <blockquote className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
          <span className="font-medium text-[11px] text-muted-foreground uppercase tracking-wider">
            Research question
          </span>
          <p className="mt-1 max-w-[76ch] text-pretty break-words font-serif text-foreground text-lg leading-relaxed lg:text-xl">
            <TypeText text={question} live={typeLive} speed={110} />
          </p>
        </blockquote>
      )}

      {hasLiveChecks && (
        <FlatSection
          title="Pre-execution readiness checks"
          subtitle="Live verification signals recorded before confirmatory programs run."
        >
          <dl className="grid divide-y divide-border/60 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
            {lc.lockIssues !== null && (
              <div className="flex items-center justify-between gap-2 py-2 text-xs lg:py-0.5 lg:pr-4">
                <dt className="text-muted-foreground">Lock specification</dt>
                <dd>
                  <SoftPill tone={lc.lockIssues === 0 ? "ok" : "warn"}>
                    {lc.lockIssues === 0 ? "Matched" : `${lc.lockIssues} ${lc.lockIssues === 1 ? "issue" : "issues"}`}
                  </SoftPill>
                </dd>
              </div>
            )}
            {lc.rehearsalCount > 0 && (
              <div className="flex items-center justify-between gap-2 py-2 text-xs lg:px-4 lg:py-0.5">
                <dt className="text-muted-foreground">Rehearsal checks</dt>
                <dd>
                  <SoftPill tone={lc.rehearsalPassed === lc.rehearsalCount ? "ok" : "live"}>
                    {lc.rehearsalPassed} / {lc.rehearsalCount} passed
                  </SoftPill>
                </dd>
              </div>
            )}
            {lc.dryRunTotal > 0 && (
              <div className="flex items-center justify-between gap-2 py-2 text-xs lg:px-4 lg:py-0.5">
                <dt className="text-muted-foreground">Program dry runs</dt>
                <dd>
                  <SoftPill tone={lc.dryRunReady === lc.dryRunTotal ? "ok" : "warn"}>
                    {lc.dryRunReady} / {lc.dryRunTotal} ready
                  </SoftPill>
                </dd>
              </div>
            )}
            {lc.driftCount > 0 && (
              <div className="flex items-center justify-between gap-2 py-2 text-xs lg:py-0.5 lg:pl-4">
                <dt className="text-muted-foreground">Sample drift check</dt>
                <dd>
                  <SoftPill tone="ok">{lc.driftCount} checked</SoftPill>
                </dd>
              </div>
            )}
          </dl>
        </FlatSection>
      )}

      <div className={wideColumns}>
        <FlatSection
          title="Locked hypotheses and programs"
          subtitle="Exact hypotheses and statistical programs frozen prior to execution."
          aside={model.plan ? <span className="font-mono">{model.hypotheses.length} disclosed</span> : undefined}
        >
          {model.hypotheses.length ? (
            <ol className="relative divide-y divide-border/60">
              <ScanSweep active={working} accent="sky" />
              {model.hypotheses.map((hypothesis) => (
                <li key={hypothesis.id} data-cursor={`hyp:${hypothesis.id}`} className="py-3.5 first:pt-1 last:pb-0">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      <span className="mt-0.5 inline-flex h-5 shrink-0 items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
                        {hypothesis.id}
                      </span>
                      <p className="max-w-[74ch] text-pretty font-serif text-base leading-relaxed">
                        <TypeText
                          text={hypothesis.statement || "Hypothesis statement unavailable."}
                          live={typeLive}
                          speed={120}
                        />
                      </p>
                    </div>
                    <SoftPill tone={working ? "live" : lock ? "ok" : "neutral"} pulse={working}>
                      {working ? "Verifying" : lock ? "Verified" : "Disclosed"}
                    </SoftPill>
                  </div>
                  {working && <RunningBar active accent="sky" className="mt-2 max-w-xs sm:ml-8" />}
                  <div className="mt-2.5 grid gap-x-6 gap-y-2 text-xs sm:grid-cols-3 sm:pl-8">
                    <div>
                      <span className="text-[11px] text-muted-foreground">Planned comparison</span>
                      <p className="mt-0.5 font-mono">
                        {hypothesis.exposure.join(", ") || "Not stated"}{" "}
                        <span className="text-muted-foreground">→</span> {hypothesis.outcome.join(", ") || "Not stated"}
                      </p>
                    </div>
                    <div>
                      <span className="text-[11px] text-muted-foreground">Analysis method</span>
                      <p className="mt-0.5 font-medium">
                        {hypothesis.family ? human(hypothesis.family) : "Not stated"}
                      </p>
                    </div>
                    <div>
                      <span className="text-[11px] text-muted-foreground">Program</span>
                      <p className="mt-0.5 break-all font-mono text-muted-foreground">
                        {hypothesis.programId ?? "Not recorded"}
                      </p>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          ) : model.loading ? (
            <PendingStream label="Loading disclosed analysis plan…" />
          ) : (
            <Placeholder icon={<FlaskConical className="size-4" />}>
              The analysis plan has not been disclosed for this attempt yet.
            </Placeholder>
          )}
        </FlatSection>

        <aside className="flex min-w-0 flex-col gap-6 xl:sticky xl:top-4">
          <FlatSection
            title="Plan lock"
            subtitle="Cryptographic identifiers anchoring this run to the locked plan."
            aside={lock ? <SealStamp label="Locked" /> : <SoftPill>Not recorded</SoftPill>}
          >
            {lock ? (
              <KeyValueList
                rows={[
                  { label: "Locked by", value: valueText(lock.locked_by) },
                  {
                    label: "Locked at",
                    value: valueText(lock.locked_at) ? formatTimestamp(valueText(lock.locked_at)) : "",
                  },
                  { label: "Snapshot version", value: valueText(lock.snapshot_version), mono: true },
                  { label: "Specification hash", value: valueText(lock.spec_hash).slice(0, 16), mono: true },
                  { label: "Program hash", value: valueText(lock.program_hash).slice(0, 16), mono: true },
                  { label: "Split digest", value: valueText(lock.split_digest).slice(0, 16), mono: true },
                ]}
              />
            ) : (
              <p className="text-muted-foreground text-xs leading-relaxed">
                Lock metadata is not available for this attempt. No lock check is inferred from the stage status.
              </p>
            )}
          </FlatSection>

          {openGaps.length > 0 && (
            <FlatSection title="Plan limitations" aside={<SoftPill tone="warn">{openGaps.length}</SoftPill>}>
              <ul className="flex flex-col gap-2 text-sm leading-relaxed">
                {openGaps.map((gap, index) => (
                  <li
                    key={String(gap.field ?? gap.kind ?? index)}
                    className="border-amber-500/60 border-l-2 pl-3 text-xs leading-relaxed"
                  >
                    {valueText(gap.text) || valueText(gap.field) || "A plan limitation was recorded."}
                  </li>
                ))}
              </ul>
            </FlatSection>
          )}
        </aside>
      </div>
    </div>
  );
}

function formatToolArgSummary(rawArgs: unknown): string {
  if (typeof rawArgs !== "string" || !rawArgs.trim()) return "";
  try {
    const parsed = JSON.parse(rawArgs) as Record<string, unknown>;
    const pick = ["name", "entry_id", "hypothesis_id", "fork", "kind", "reason"]
      .map((key) => {
        const val = parsed[key];
        return typeof val === "string" && val.trim() ? `${key}=${val.trim()}` : null;
      })
      .filter(Boolean)
      .slice(0, 2);
    return pick.join(", ");
  } catch {
    return "";
  }
}

function AnalysisPrograms({ model, live }: { model: ExecutionModel; live: boolean }) {
  const progress = model.progress;
  const activeRef = useRef<HTMLLIElement | null>(null);
  const logScrollRef = useRef<HTMLDivElement | null>(null);
  const reducedMotion = useReducedMotion();
  const sessionFinished = executionSessionFinished(model);
  const stageActive = Boolean(live && !model.openGate && !sessionFinished);
  const active = Boolean(stageActive && progress);
  useReveal(activeRef, progress?.seq, active);

  const raisedRequest = useMemo(() => {
    const ev = model.stageEvents.findLast((item) => item.type === "execution.request_raised");
    if (!ev) return null;
    const reasons = Array.isArray(ev.payload?.reasons) ? ev.payload.reasons : [];
    const first = typeof reasons[0] === "string" ? reasons[0] : ev.summary;
    return first?.trim() || null;
  }, [model.stageEvents]);

  const receiptCount = model.programs.filter((program) =>
    model.receipts.some((receipt) => receipt.entryId === program.entryId),
  ).length;

  const latestTurn = useMemo(() => {
    for (let i = model.stageEvents.length - 1; i >= 0; i -= 1) {
      const t = model.stageEvents[i]?.payload?.turn;
      if (typeof t === "number" && Number.isFinite(t)) return t;
    }
    return null;
  }, [model.stageEvents]);

  const latestToolLabel = useMemo(() => {
    for (let i = model.stageEvents.length - 1; i >= 0; i -= 1) {
      const ev = model.stageEvents[i];
      if (ev?.type === "execution.agent.tool" && typeof ev.payload.tool === "string") {
        return human(ev.payload.tool);
      }
      if (ev?.type === "execution.span" && typeof ev.payload.name === "string") {
        return human(ev.payload.name);
      }
    }
    return null;
  }, [model.stageEvents]);

  // Build real-time sandbox log lines from ALL real execution events (spans, tools, progress, receipts, artifacts)
  const streamLines = useMemo(() => {
    const lines: { key: string; kind: "cmd" | "ok" | "warn" | "err" | "note"; text: string }[] = [];
    const seenReceipts = new Set<string>();

    for (const ev of model.stageEvents) {
      const payload = ev.payload ?? {};
      if (ev.type === "execution.span") {
        const name = typeof payload.name === "string" ? payload.name : "span";
        const ms = typeof payload.ms === "number" ? ` (${Math.round(payload.ms)} ms)` : "";
        const result = typeof payload.result === "string" ? payload.result : "";
        const isErr = result === "error" || result === "failed";
        lines.push({
          key: `span-${ev.seq}`,
          kind: isErr ? "err" : "ok",
          text: `${isErr ? "✗" : "✓"} ${name}${ms}${isErr ? " · error" : ""}`,
        });
      } else if (ev.type === "execution.progress") {
        const kind = typeof payload.kind === "string" ? payload.kind.replaceAll("_", " ") : "program";
        const hyp = typeof payload.hypothesis_id === "string" ? payload.hypothesis_id : "";
        const place = typeof payload.place === "number" ? payload.place : null;
        const total = typeof payload.total === "number" ? payload.total : null;
        const counter = place !== null && total !== null ? ` [${place}/${total}]` : "";
        lines.push({
          key: `p-${ev.seq}`,
          kind: "cmd",
          text: `$ run ${kind}${hyp ? ` --hyp ${hyp}` : ""}${counter}`,
        });
      } else if (ev.type === "execution.agent.tool") {
        const tool = typeof payload.tool === "string" ? payload.tool : "tool";
        const argSummary = formatToolArgSummary(payload.args);
        const ms = typeof payload.ms === "number" ? ` · ${Math.round(payload.ms)}ms` : "";
        const ok = payload.ok !== false;
        lines.push({
          key: `tool-${ev.seq}`,
          kind: ok ? "cmd" : "err",
          text: `${ok ? "$" : "✗"} ${tool}(${argSummary})${ms}`,
        });
      } else if (ev.type === "execution.request_raised") {
        const reasons = Array.isArray(payload.reasons) ? payload.reasons : [];
        const first = typeof reasons[0] === "string" ? reasons[0] : (ev.summary ?? "Researcher input requested");
        lines.push({
          key: `req-${ev.seq}`,
          kind: "warn",
          text: `! ${first}`,
        });
      } else if (ev.type === "execution.agent.done") {
        const turns = typeof payload.turns === "number" ? `${payload.turns} turns` : "";
        const wall = typeof payload.wall_ms === "number" ? `${(payload.wall_ms / 1000).toFixed(1)}s` : "";
        const meta = [turns, wall].filter(Boolean).join(" · ");
        lines.push({
          key: `done-${ev.seq}`,
          kind: "ok",
          text: `✓ session finished${meta ? ` (${meta})` : ""}`,
        });
      } else if (ev.type === "artifact.delivered") {
        const schema = typeof payload.schema === "string" ? payload.schema : "artifact";
        lines.push({
          key: `art-${ev.seq}`,
          kind: "ok",
          text: `✓ published ${schema}`,
        });
      }
    }

    for (const receipt of model.receipts) {
      if (seenReceipts.has(receipt.entryId)) continue;
      seenReceipts.add(receipt.entryId);
      lines.push({
        key: `r-${receipt.entryId}`,
        kind: "ok",
        text: `✓ receipt sealed · ${receipt.entryId}${receipt.receivedAt ? ` (${new Date(receipt.receivedAt).toLocaleTimeString()})` : ""}`,
      });
    }

    if (model.releasedAt) {
      lines.push({
        key: "released",
        kind: "ok",
        text: "✓ confirmatory results unsealed by Platform",
      });
    } else if (lines.length > 0 && !model.explore) {
      lines.push({
        key: "sealed-note",
        kind: "note",
        text: "# estimates stay sealed until researcher authorization",
      });
    }

    return lines.slice(-40);
  }, [model.explore, model.receipts, model.releasedAt, model.stageEvents]);

  useEffect(() => {
    void streamLines.length;
    const el = logScrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: reducedMotion ? "auto" : "smooth" });
  }, [reducedMotion, streamLines.length]);

  const fallbackActiveProgramId =
    stageActive && !progress
      ? (model.programs.find((p) => !model.receipts.some((r) => r.entryId === p.entryId))?.entryId ?? null)
      : null;

  return (
    <div className="grid min-w-0 items-stretch gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <FlatSection
        title="Analysis programs"
        subtitle="Each locked program runs in isolation and writes a cryptographic Platform receipt."
        className="flex h-full min-h-[280px] flex-col"
        aside={
          model.programs.length > 0 ? (
            <span className="font-mono tabular-nums">
              <AnimatedNumber value={receiptCount} duration={500} /> / {model.programs.length} receipts
            </span>
          ) : undefined
        }
      >
        {model.programs.length > 0 && (
          <div className="mb-4 flex flex-col gap-2">
            <Meter
              value={receiptCount}
              max={model.programs.length}
              tone={receiptCount === model.programs.length ? "ok" : "none"}
              label="Program receipt completion"
            />
            {stageActive && receiptCount < model.programs.length && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-2">
                  <span aria-hidden className="size-1.5 rounded-full bg-sky-500 motion-safe:animate-ping" />
                  <span>
                    {latestToolLabel
                      ? `Engineer active · ${latestToolLabel}`
                      : "Running locked analysis pipeline in sandbox…"}
                  </span>
                </span>
                {latestTurn !== null && <span className="font-mono text-[11px]">Turn {latestTurn}</span>}
              </div>
            )}
            {!stageActive && raisedRequest && receiptCount === 0 && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.06] px-3 py-2 text-xs leading-relaxed text-amber-900 dark:text-amber-200">
                <span className="font-semibold">Execution halted for researcher input: </span>
                {raisedRequest}
              </div>
            )}
          </div>
        )}

        {!model.programs.length ? (
          <>
            {model.loading || live ? (
              <PendingStream label="Executing planned programs in the sandbox…" />
            ) : (
              <Placeholder icon={<FlaskConical className="size-4" />}>
                No programs are available from the disclosed plan.
              </Placeholder>
            )}
            {progress && (
              <div
                data-cursor={`prog:${progress.entryId}`}
                className={cn(
                  "mt-3 rounded-xl px-4 py-3.5 transition-colors",
                  active ? "bg-sky-500/[0.06]" : "bg-muted/35",
                )}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex h-5 items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
                    {progress.hypothesisId}
                  </span>
                  <span className="font-medium text-sm">{human(progress.kind)} program</span>
                  <div className="ml-auto">
                    <SoftPill tone={active ? "live" : "ok"} pulse={active}>
                      {active ? "Running" : "Start recorded"}
                    </SoftPill>
                  </div>
                </div>
                <p className="mt-1.5 break-all font-mono text-muted-foreground text-xs">{progress.entryId}</p>
                {active && <RunningBar active accent="sky" className="mt-2.5" />}
                <p className="mt-1.5 text-muted-foreground text-xs">
                  {human(progress.phase)} · program {progress.place} of {progress.total}
                </p>
              </div>
            )}
          </>
        ) : (
          <ol className="relative divide-y divide-border/60">
            <ScanSweep active={stageActive && receiptCount < model.programs.length} accent="sky" />
            {model.programs.map((program, index) => {
              const receipt = model.receipts.find((item) => item.entryId === program.entryId);
              const programProgress = model.progressEvents.findLast((item) => item.entryId === program.entryId);
              const isStarted = Boolean(programProgress);
              const isExplicitActive = Boolean(programProgress?.seq === progress?.seq && active);
              const isPreparing = Boolean(!isExplicitActive && !receipt && program.entryId === fallbackActiveProgramId);
              const isRowLive = isExplicitActive || isPreparing;
              return (
                <motion.li
                  key={program.entryId}
                  data-cursor={`prog:${program.entryId}`}
                  ref={isRowLive ? activeRef : undefined}
                  initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reducedMotion ? 0 : 0.28, delay: reducedMotion ? 0 : index * 0.06 }}
                  className={cn(
                    "py-3.5 transition-colors first:pt-1 last:pb-0",
                    isRowLive && "rounded-lg bg-sky-500/[0.06] px-3 -mx-3",
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex h-5 items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
                          {program.hypothesisId}
                        </span>
                        <h4 className="font-semibold text-sm">{program.label}</h4>
                      </div>
                      <p className="mt-1 break-all font-mono text-muted-foreground text-xs">{program.entryId}</p>
                    </div>
                    <SoftPill
                      tone={isRowLive ? "live" : receipt ? "ok" : isStarted ? "live" : "neutral"}
                      pulse={isRowLive}
                      icon={receipt && !isRowLive ? <Check className="size-3" aria-hidden /> : undefined}
                    >
                      {isExplicitActive
                        ? "Running"
                        : isPreparing
                          ? "Preparing"
                          : receipt
                            ? "Receipt sealed"
                            : isStarted
                              ? "Started"
                              : "Queued"}
                    </SoftPill>
                  </div>
                  {isRowLive && <RunningBar active accent="sky" className="mt-2.5" />}
                  {(programProgress || receipt?.receivedAt) && (
                    <p className="mt-2 text-muted-foreground text-xs">
                      {programProgress &&
                        `${human(programProgress.phase)} · program ${programProgress.place} of ${programProgress.total}`}
                      {programProgress && receipt?.receivedAt && " · "}
                      {receipt?.receivedAt && `Receipt recorded ${formatTimestamp(receipt.receivedAt)}`}
                    </p>
                  )}
                </motion.li>
              );
            })}
          </ol>
        )}
      </FlatSection>

      {/* Live Sandbox Log Panel */}
      <aside className="relative flex min-w-0 flex-col">
        <div className="flex flex-1 flex-col overflow-hidden rounded-xl border border-border/60 bg-muted/35 xl:absolute xl:inset-0">
          <header className="flex shrink-0 items-center gap-2 border-border/60 border-b bg-muted/40 px-3.5 py-2.5 font-mono text-xs">
            <Terminal className="size-3.5 text-muted-foreground" aria-hidden />
            <span className="font-semibold">sandbox.log</span>
            <span className="ml-auto inline-flex items-center gap-1.5 font-sans text-[11px] text-muted-foreground">
              {stageActive && (
                <span aria-hidden className="size-1.5 rounded-full bg-sky-500 motion-safe:animate-pulse" />
              )}
              {stageActive
                ? latestTurn !== null
                  ? `streaming · Turn ${latestTurn}`
                  : "streaming"
                : sessionFinished && latestTurn !== null
                  ? `finished · Turn ${latestTurn}`
                  : `${streamLines.length} lines`}
            </span>
          </header>
          <div
            ref={logScrollRef}
            className="min-h-0 max-h-88 flex-1 overflow-y-auto px-3.5 py-3 font-mono text-[11.5px] leading-relaxed xl:max-h-none"
          >
            {streamLines.length > 0 ? (
              <ol className="flex flex-col gap-1.5">
                {streamLines.map((line, index) => {
                  const isNewest = index === streamLines.length - 1;
                  return (
                    <motion.li
                      key={line.key}
                      initial={reducedMotion ? false : { opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: reducedMotion ? 0 : 0.22 }}
                      className={cn(
                        "grid grid-cols-[1.5rem_minmax(0,1fr)] gap-2 rounded px-1 py-0.5 transition-colors",
                        isNewest && stageActive && "bg-sky-500/[0.08]",
                      )}
                    >
                      <span className="select-none text-right text-muted-foreground/60">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <span
                        className={cn(
                          "break-words",
                          line.kind === "ok" && "text-emerald-700 dark:text-emerald-300",
                          line.kind === "warn" && "text-amber-700 dark:text-amber-300",
                          line.kind === "err" && "text-rose-700 dark:text-rose-300",
                          line.kind === "note" && "italic text-muted-foreground",
                          line.kind === "cmd" && "text-foreground/90",
                        )}
                      >
                        <TypeText text={line.text} live={!reducedMotion && isNewest} speed={150} />
                      </span>
                    </motion.li>
                  );
                })}
                {stageActive && (
                  <li className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-2 px-1 pt-0.5 text-sky-600 dark:text-sky-400">
                    <span className="select-none text-right text-muted-foreground/40">›</span>
                    <span className="inline-flex items-center gap-1.5 text-[11px]">
                      <span className="inline-block h-3.5 w-1.5 bg-sky-500 motion-safe:animate-pulse" aria-hidden />
                      <span className="text-muted-foreground">awaiting next sandbox action…</span>
                    </span>
                  </li>
                )}
              </ol>
            ) : (
              <div className="flex flex-col gap-2 text-muted-foreground">
                <p>
                  {live
                    ? "Connecting to execution sandbox stream…"
                    : "No sandbox progress or receipt events were recorded for this attempt."}
                </p>
                {stageActive && <RunningBar active accent="sky" />}
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}

function OpenResults({
  model,
  live,
  onInspectEvidence,
}: {
  model: ExecutionModel;
  live: boolean;
  onInspectEvidence(): void;
}) {
  const event = model.releaseEvent;
  const payload = event?.payload ?? {};
  const releaseGate = model.openGate && executionGateView(model.openGate.action) === "release" ? model.openGate : null;
  const hasReceipts = model.receipts.length > 0 || model.progressEvents.length > 0;

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <FlowStepper
        accent="sky"
        title="Release pipeline"
        steps={[
          {
            key: "sealed",
            label: "Executed under seal",
            sub: hasReceipts ? "Receipts held by Platform" : "Programs run without peeking",
            state: event || hasReceipts ? "done" : live ? "active" : "pending",
          },
          {
            key: "gate",
            label: "Researcher authorization",
            sub: event
              ? "Authorization recorded"
              : releaseGate
                ? "Waiting for your decision"
                : "Opens once receipts land",
            state: event ? "done" : releaseGate ? "waiting" : "pending",
          },
          {
            key: "open",
            label: "Confirmatory release",
            sub: event ? formatTimestamp(event.ts) : "Unlocks evidence & reports",
            state: event ? "done" : "pending",
          },
        ]}
      />

      {event ? (
        <FlatSection
          title="Platform release recorded"
          subtitle="Confirmatory entries were returned to the engine after release authorization."
          aside={
            <>
              <SealStamp label="Released" tone="ok" live={live} />
              <Button type="button" variant="outline" size="xs" onClick={onInspectEvidence}>
                Inspect evidence
                <ArrowRight aria-hidden />
              </Button>
            </>
          }
        >
          <KeyValueList
            rows={[
              { label: "Released at", value: formatTimestamp(event.ts) },
              { label: "Lock ID", value: valueText(payload.lock_id), mono: true },
              { label: "Confirmatory entries", value: valueText(payload.sealed_results), mono: true },
              { label: "All released entries", value: valueText(payload.posted_results), mono: true },
            ]}
          />
        </FlatSection>
      ) : releaseGate ? (
        <section className="rounded-xl bg-amber-500/10 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Flag className="size-4 text-amber-700 dark:text-amber-300" aria-hidden />
              <h3 className="font-semibold text-sm">{releaseGate.header ?? "Open confirmatory results"}</h3>
            </div>
            <SoftPill tone="warn">Waiting for you</SoftPill>
          </div>
          {releaseGate.prompt && (
            <p className="mt-2 whitespace-pre-wrap text-muted-foreground text-sm leading-relaxed">
              <TypeText text={releaseGate.prompt} live speed={130} />
            </p>
          )}
          <p className="mt-3 text-muted-foreground text-xs">
            Respond using the Run Studio decision sheet at the bottom of the workspace to release results.
          </p>
        </section>
      ) : live ? (
        <PendingStream label="Analyses are running under seal; release checkpoint will open once receipts are ready…" />
      ) : (
        <Placeholder icon={<LockKeyhole className="size-4" />}>
          No Platform release event is recorded for this attempt. Confirmatory estimates remain sealed.
        </Placeholder>
      )}

      <p className="rounded-lg bg-muted/40 px-4 py-3 text-muted-foreground text-xs leading-relaxed">
        <b className="font-medium text-foreground">Why results stay sealed: </b>
        Before release, this checkpoint exposes only lock metadata, program progress, and posted receipts. No estimates
        or raw confirmatory outputs are previewed ahead of authorization.
      </p>
    </div>
  );
}

/** Popper-style animated SVG interval plot (draws CI line via pathLength & springs estimate dot). */
function AnimatedIntervalPlot({ record, live }: { record: ExecutionRecord; live: boolean }) {
  const reducedMotion = useReducedMotion();
  if (
    !finite(record.estimate) ||
    !finite(record.low) ||
    !finite(record.high) ||
    record.low > record.high ||
    record.estimate < record.low ||
    record.estimate > record.high
  ) {
    return null;
  }
  const min = Math.min(record.low, 0);
  const max = Math.max(record.high, 0);
  const pad = (max - min || 1) * 0.1;
  const lo = min - pad;
  const hi = max + pad;
  const x = (value: number) => 8 + ((value - lo) / (hi - lo)) * 224;
  const verdictLower = record.verdict.toLowerCase();
  const stroke =
    verdictLower.includes("support") && !verdictLower.includes("not")
      ? "stroke-emerald-600 dark:stroke-emerald-400"
      : verdictLower.includes("not") || verdictLower.includes("falsif")
        ? "stroke-rose-600 dark:stroke-rose-400"
        : "stroke-sky-600 dark:stroke-sky-400";
  const fill =
    verdictLower.includes("support") && !verdictLower.includes("not")
      ? "fill-emerald-600 dark:fill-emerald-400"
      : verdictLower.includes("not") || verdictLower.includes("falsif")
        ? "fill-rose-600 dark:fill-rose-400"
        : "fill-sky-600 dark:fill-sky-400";

  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
      <svg
        viewBox="0 0 240 34"
        className="h-[34px] w-[220px] shrink-0 sm:w-[240px]"
        role="img"
        aria-label={`${record.metric ?? "Estimate"} ${displayNumber(record.estimate)}, interval ${displayNumber(record.low)} to ${displayNumber(record.high)}`}
      >
        <line x1={8} x2={232} y1={26} y2={26} className="stroke-border" />
        <line x1={x(0)} x2={x(0)} y1={4} y2={30} className="stroke-muted-foreground/60" strokeDasharray="2 2" />
        <text x={x(0)} y={33} textAnchor="middle" className="fill-muted-foreground font-mono text-[7px]">
          0
        </text>
        <motion.line
          x1={x(record.low)}
          x2={x(record.high)}
          y1={15}
          y2={15}
          className={stroke}
          strokeWidth={3}
          strokeLinecap="round"
          initial={live && !reducedMotion ? { pathLength: 0 } : false}
          animate={{ pathLength: 1 }}
          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
        />
        <motion.circle
          cx={x(record.estimate)}
          cy={15}
          r={4.8}
          className={cn("stroke-background", fill)}
          strokeWidth={1.5}
          initial={live && !reducedMotion ? { scale: 0 } : false}
          animate={{ scale: 1 }}
          transition={{ delay: live ? 0.25 : 0, type: "spring", stiffness: 500, damping: 20 }}
          style={{ transformOrigin: `${x(record.estimate)}px 15px` }}
        />
      </svg>
      <div className="min-w-0">
        <p className="whitespace-nowrap font-mono text-xs tabular-nums">
          <b className="font-semibold">{displayNumber(record.estimate)}</b>{" "}
          <span className="text-muted-foreground">
            [{displayNumber(record.low)}, {displayNumber(record.high)}]
          </span>
        </p>
        <p className="text-[11px] text-muted-foreground">
          {record.metric ? human(record.metric) : "Recorded estimate"}
        </p>
      </div>
    </div>
  );
}

function RecordRow({ record, active, live }: { record: ExecutionRecord; active: boolean; live: boolean }) {
  const labels: Record<string, string> = {
    computed: "Computed",
    not_computed: "Not computed",
    blind_end: "Stopped before release",
    deviated: "Recorded deviation",
    control_failed: "Integrity check failed",
  };
  const stateTone: SoftTone =
    record.state === "computed"
      ? "ok"
      : record.state === "control_failed"
        ? "bad"
        : record.state === "deviated"
          ? "warn"
          : "neutral";

  return (
    <article
      data-cursor={`rec:${record.analysisId}`}
      className={cn(
        "py-3.5 transition-colors first:pt-1 last:pb-0",
        active && "rounded-lg bg-sky-500/[0.06] px-3 -mx-3",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-mono font-semibold text-xs">{record.analysisId}</h4>
        {record.role && <span className="text-muted-foreground text-xs">· {human(record.role)}</span>}
        {record.verdict && (
          <SoftPill
            tone={
              record.verdict.toLowerCase().includes("support") && !record.verdict.toLowerCase().includes("not")
                ? "ok"
                : record.verdict.toLowerCase().includes("not")
                  ? "bad"
                  : "warn"
            }
          >
            {human(record.verdict)}
          </SoftPill>
        )}
        {record.grade && <span className="font-mono text-muted-foreground text-xs">Grade {record.grade}</span>}
        <div className="ml-auto">
          <SoftPill tone={stateTone}>{labels[record.state ?? ""] ?? human(record.state ?? "Recorded")}</SoftPill>
        </div>
      </div>

      {record.reason && <p className="mt-2 max-w-[78ch] text-sm leading-relaxed">{record.reason}</p>}
      <AnimatedIntervalPlot record={record} live={live} />

      {(record.diagnosticChecks.length > 0 || record.secondPath) && (
        <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground text-xs">
          {record.diagnosticChecks.length > 0 && <span>Checks: {record.diagnosticChecks.map(human).join(", ")}</span>}
          {record.secondPath && (
            <span>
              Second computation: {human(record.secondPath)}
              {record.secondPathReason ? ` · ${record.secondPathReason}` : ""}
            </span>
          )}
        </div>
      )}

      {(record.flags.length > 0 ||
        record.gradeReasons.length > 0 ||
        record.deviations.length > 0 ||
        record.stateReason) && (
        <div className="mt-2.5 border-amber-500/60 border-l-2 pl-3">
          <p className="font-medium text-amber-800 text-xs dark:text-amber-300">Limitations & flags</p>
          <ul className="mt-0.5 flex flex-col gap-0.5 text-muted-foreground text-xs leading-relaxed">
            {record.stateReason && <li>{record.stateReason}</li>}
            {record.flags.map((flag) => (
              <li key={flag}>{human(flag)}</li>
            ))}
            {record.gradeReasons.map((reason, index) => (
              <li key={`grade-${index}`}>{reason}</li>
            ))}
            {record.deviations.map((deviation, index) => (
              <li key={`deviation-${index}`}>{deviation}</li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

function CheckEvidence({
  model,
  live,
  onOpenRelease,
}: {
  model: ExecutionModel;
  live: boolean;
  onOpenRelease(): void;
}) {
  const progress = model.progress;
  const rerunSpotlight = Boolean(progress?.phase === "rerun" && live && !model.openGate);
  const report = asRecord(model.bundle?.replicator_report);
  const reruns = rows(report?.entries);
  const reproduction = asRecord(model.bundle?.replication_package);
  const programs = rows(reproduction?.programs);

  if (!model.releasedAt) {
    return (
      <SealedFlowBanner
        model={model}
        live={live}
        title="Confirmatory evidence is sealed"
        detail="Estimates, confidence intervals, verdicts, and diagnostic checks remain hidden until a matching Platform release event is recorded."
        onOpenRelease={onOpenRelease}
      />
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      {model.records.length || rerunSpotlight || model.attempts.length ? (
        <div className="relative flex flex-col gap-6">
          <ScanSweep active={rerunSpotlight} accent="sky" />
          {model.hypotheses.map((hypothesis) => {
            const records = model.records.filter((record) => record.hypothesisIds.includes(hypothesis.id));
            const recordIds = new Set(records.map((record) => record.recordId));
            const attempts = model.attempts.filter(
              (attempt) => attempt.afterSeeingResults && attempt.recordIds.some((id) => recordIds.has(id)),
            );
            const affected = rerunSpotlight && progress?.hypothesisId === hypothesis.id;
            return (
              <FlatSection
                key={hypothesis.id}
                title={
                  <span id={`evidence-${hypothesis.id}`} className="inline-flex flex-wrap items-baseline gap-2">
                    <span className="inline-flex h-5 items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
                      {hypothesis.id}
                    </span>
                    <span className="font-normal font-serif text-base">
                      <TypeText text={hypothesis.statement || "Evidence"} live speed={130} />
                    </span>
                  </span>
                }
                aside={`${records.length} ${records.length === 1 ? "record" : "records"}`}
              >
                {affected && progress && (
                  <div
                    className="mb-3 rounded-lg bg-sky-500/10 px-3 py-2 text-sky-800 text-xs dark:text-sky-300"
                    role="status"
                  >
                    Post-release rerun running for {hypothesis.id} · program {progress.place} of {progress.total}
                    <RunningBar active accent="sky" className="mt-1.5" />
                  </div>
                )}
                {records.length ? (
                  <div className="divide-y divide-border/60">
                    {records.map((record) => (
                      <RecordRow
                        key={record.analysisId}
                        record={record}
                        active={affected && record.analysisId === progress?.entryId}
                        live={live}
                      />
                    ))}
                  </div>
                ) : live ? (
                  <div className="flex flex-col gap-2 py-1" data-cursor={`hyp:${hypothesis.id}`}>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-muted-foreground">Computing estimate, interval, and integrity checks…</span>
                      <SoftPill tone="live" pulse>
                        Computing
                      </SoftPill>
                    </div>
                    <RunningBar active accent="sky" className="max-w-sm" />
                  </div>
                ) : (
                  <p className="text-muted-foreground text-sm">
                    No released evidence record is available for this hypothesis yet.
                  </p>
                )}
                {attempts.length > 0 && (
                  <div className="mt-3 border-border/60 border-t pt-2.5 text-muted-foreground text-xs">
                    <span className="font-medium text-foreground">Post-result reruns: </span>
                    {attempts
                      .map((attempt) =>
                        [attempt.number ? `Attempt ${attempt.number}` : null, human(attempt.status), attempt.reason]
                          .filter(Boolean)
                          .join(" · "),
                      )
                      .join(" / ")}
                  </div>
                )}
              </FlatSection>
            );
          })}

          {model.records.some(
            (record) => !record.hypothesisIds.some((id) => model.hypotheses.some((hypothesis) => hypothesis.id === id)),
          ) && (
            <FlatSection title="Supporting checks">
              <div className="divide-y divide-border/60">
                {model.records
                  .filter(
                    (record) =>
                      !record.hypothesisIds.some((id) => model.hypotheses.some((hypothesis) => hypothesis.id === id)),
                  )
                  .map((record) => (
                    <RecordRow key={record.analysisId} record={record} active={false} live={live} />
                  ))}
              </div>
            </FlatSection>
          )}
        </div>
      ) : model.loading || live ? (
        model.hypotheses.length > 0 ? (
          <FlatSection
            title="Inspecting released evidence"
            subtitle="Computing estimates, confidence intervals, and rerun checks for each unlocked hypothesis."
            aside={
              <SoftPill tone="live" pulse>
                Computing
              </SoftPill>
            }
          >
            <ol className="relative divide-y divide-border/60">
              <ScanSweep active accent="sky" />
              {model.hypotheses.map((hypothesis) => (
                <li key={hypothesis.id} data-cursor={`hyp:${hypothesis.id}`} className="py-3 first:pt-1 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="inline-flex h-5 shrink-0 items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
                        {hypothesis.id}
                      </span>
                      <span className="truncate font-serif text-sm">{hypothesis.statement || "Hypothesis"}</span>
                    </div>
                    <SoftPill tone="live" pulse>
                      Evaluating
                    </SoftPill>
                  </div>
                  <RunningBar active accent="sky" className="mt-2 max-w-sm" />
                </li>
              ))}
            </ol>
          </FlatSection>
        ) : (
          <PendingStream label="Loading released evidence records…" />
        )
      ) : (
        <Placeholder icon={<ShieldCheck className="size-4" />}>
          The Platform release is recorded, though no evidence-record artifact is available yet.
        </Placeholder>
      )}

      {(reruns.length > 0 || programs.length > 0) && (
        <div className="grid gap-6 xl:grid-cols-2">
          {reruns.length > 0 && (
            <FlatSection
              title="Post-release rerun integrity"
              subtitle="Engine reruns compared against held receipt hashes — not a replication on new data."
              aside={`${reruns.length}`}
            >
              <ul className="divide-y divide-border/60">
                {reruns.map((entry, index) => (
                  <li
                    key={String(entry.entry_id ?? index)}
                    className="flex items-center justify-between gap-3 py-2 text-xs first:pt-0 last:pb-0"
                  >
                    <span className="break-all font-mono">{valueText(entry.entry_id)}</span>
                    <SoftPill tone={entry.equal === true ? "ok" : entry.equal === false ? "bad" : "neutral"}>
                      {entry.equal === true ? "Matches receipt" : entry.equal === false ? "Differs" : "Unproven"}
                    </SoftPill>
                  </li>
                ))}
              </ul>
            </FlatSection>
          )}
          {programs.length > 0 && (
            <FlatSection
              title="Reproduction package"
              subtitle="Bundled specifications for future reproduction; presence does not mean an external replication ran."
            >
              <p className="font-medium text-sm">{programs.length} program specifications recorded.</p>
            </FlatSection>
          )}
        </div>
      )}

      {model.attempts.some(
        (attempt) =>
          attempt.afterSeeingResults && !model.records.some((record) => attempt.recordIds.includes(record.recordId)),
      ) && (
        <FlatSection title="Unlinked post-result rerun attempts">
          <ul className="flex flex-col gap-1.5 text-muted-foreground text-xs">
            {model.attempts
              .filter(
                (attempt) =>
                  attempt.afterSeeingResults &&
                  !model.records.some((record) => attempt.recordIds.includes(record.recordId)),
              )
              .map((attempt) => (
                <li key={attempt.id}>
                  {attempt.number ? `Attempt ${attempt.number} · ` : ""}
                  {human(attempt.status)}
                  {attempt.reason ? ` · ${attempt.reason}` : ""}
                </li>
              ))}
          </ul>
        </FlatSection>
      )}
    </div>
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

function InterpretAndDecide({
  model,
  live,
  onOpenRelease,
}: {
  model: ExecutionModel;
  live: boolean;
  onOpenRelease(): void;
}) {
  const reducedMotion = useReducedMotion();
  if (!model.explore && !model.releasedAt) {
    return (
      <SealedFlowBanner
        model={model}
        live={live}
        title="Confirmatory outcomes are sealed"
        detail="Interpretations and claim decisions stay hidden until a matching Platform release event is recorded in Open results."
        onOpenRelease={onOpenRelease}
      />
    );
  }

  const acceptances = rows(model.bundle?.claim_acceptances);
  const interpretation = asRecord(model.bundle?.interpretation);
  const decisions = rows(model.bundle?.decisions);
  const gaps = rows(model.plan?.open_gaps);
  const deviations = rows(model.bundle?.deviation_log);

  if (model.explore) {
    return (
      <div className="flex min-w-0 flex-col gap-5">
        {model.chosenFindings.length ? (
          <FlatSection title="Selected exploratory findings" aside={`${model.chosenFindings.length}`}>
            <ol className="divide-y divide-border/60">
              {model.chosenFindings.map((finding) => (
                <li key={finding.nodeId} className="py-3.5 first:pt-1 last:pb-0">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-5 items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
                      {finding.hypothesisId}
                    </span>
                    <SoftPill tone="ok">Selected</SoftPill>
                  </div>
                  <p className="mt-2 font-serif text-base leading-relaxed">{finding.line}</p>
                </li>
              ))}
            </ol>
          </FlatSection>
        ) : model.openGate ? (
          <section className="rounded-xl bg-amber-500/10 p-4 text-sm">
            <p className="font-semibold text-amber-900 dark:text-amber-200">Waiting for your findings selection</p>
            <p className="mt-1 text-muted-foreground text-xs leading-relaxed">
              Use the Run Studio decision sheet to choose which exploratory findings to carry forward.
            </p>
          </section>
        ) : (
          <Placeholder>No findings choice or open gate is recorded for this attempt.</Placeholder>
        )}
      </div>
    );
  }

  return (
    <div className={wideColumns}>
      <FlatSection
        title="Interpretations and claim decisions"
        subtitle="Each hypothesis linked to its recorded reading, verdict, and researcher acceptance."
      >
        <div className="relative divide-y divide-border/60">
          <ScanSweep
            active={live && model.hypotheses.some((h) => !interpretationText(interpretation?.[h.id]))}
            accent="sky"
          />
          {model.hypotheses.map((hypothesis) => {
            const statement = interpretationText(interpretation?.[hypothesis.id]);
            const record = model.records.find((entry) => entry.hypothesisIds.includes(hypothesis.id));
            const acceptance = acceptances.find((entry) => entry.hypothesis_id === hypothesis.id);
            const drafting = live && !statement;
            return (
              <article key={hypothesis.id} data-cursor={`hyp:${hypothesis.id}`} className="py-4 first:pt-1 last:pb-0">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                    <span className="mt-0.5 inline-flex h-5 shrink-0 items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
                      {hypothesis.id}
                    </span>
                    <h4 className="text-pretty font-serif text-base leading-relaxed">
                      <TypeText text={hypothesis.statement || "Hypothesis"} live={!reducedMotion} speed={130} />
                    </h4>
                  </div>
                  {acceptance ? (
                    <SoftPill tone={acceptance.accepted === true ? "ok" : "neutral"}>
                      {acceptance.accepted === true ? "Claim accepted" : "Not accepted"}
                    </SoftPill>
                  ) : drafting ? (
                    <SoftPill tone="live" pulse>
                      Drafting reading
                    </SoftPill>
                  ) : null}
                </div>

                <div className="mt-2.5 sm:pl-8">
                  {statement ? (
                    <p className="max-w-[74ch] text-sm leading-relaxed">
                      <TypeText text={statement} live={!reducedMotion} speed={115} />
                    </p>
                  ) : drafting ? (
                    <div className="flex flex-col gap-2 py-1">
                      <div className="flex items-center gap-2 text-muted-foreground text-xs">
                        <AgentAvatar agent="interpreter" size="sm" />
                        <span>Interpreter is drafting the plain-language reading from released evidence…</span>
                      </div>
                      <RunningBar active accent="sky" className="max-w-sm" />
                      <PendingLines lines={2} />
                    </div>
                  ) : (
                    <p className="text-muted-foreground text-xs">No interpretation is recorded for this hypothesis.</p>
                  )}

                  {record && (
                    <p className="mt-2 text-muted-foreground text-xs">
                      Verdict · <b className="font-medium text-foreground">{human(record.verdict)}</b>
                      {record.grade && (
                        <>
                          {" · "}Evidence grade <b className="font-medium text-foreground">{record.grade}</b>
                        </>
                      )}
                    </p>
                  )}

                  {acceptance ? (
                    <div className="mt-2.5 border-emerald-500/50 border-l-2 pl-3">
                      {typeof acceptance.teach_back === "string" && (
                        <p className="text-sm leading-relaxed">
                          <TypeText text={acceptance.teach_back} live={!reducedMotion} speed={120} />
                        </p>
                      )}
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Recorded by {valueText(acceptance.by) || "researcher"}
                        {valueText(acceptance.at) ? ` · ${formatTimestamp(valueText(acceptance.at))}` : ""}
                      </p>
                    </div>
                  ) : (
                    <p className="mt-2 text-muted-foreground text-xs">
                      No claim acceptance is recorded for this hypothesis yet.
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </FlatSection>

      <aside className="flex min-w-0 flex-col gap-6 xl:sticky xl:top-4">
        <FlatSection title="Limitations and departures">
          <ul className="flex flex-col gap-2 text-xs leading-relaxed">
            {gaps.map((gap, index) => (
              <li key={`gap-${index}`} className="border-amber-500/60 border-l-2 pl-3">
                {valueText(gap.text) || valueText(gap.field) || "A limitation was recorded in the locked plan."}
              </li>
            ))}
            {model.records
              .flatMap((record) => [...record.gradeReasons, ...record.flags.map(human)])
              .map((text, index) => (
                <li key={`record-limit-${index}`} className="border-amber-500/60 border-l-2 pl-3">
                  {text}
                </li>
              ))}
            {deviations.map((deviation, index) => (
              <li key={`deviation-${index}`} className="border-amber-500/60 border-l-2 pl-3">
                {[valueText(deviation.what), valueText(deviation.why)].filter(Boolean).join(" · ") ||
                  "A departure was recorded."}
              </li>
            ))}
            {!gaps.length &&
              !deviations.length &&
              !model.records.some((record) => record.flags.length || record.gradeReasons.length) && (
                <li className="text-muted-foreground">
                  No limitation or departure is recorded in the available plan and evidence artifacts.
                </li>
              )}
          </ul>
        </FlatSection>

        {decisions.length > 0 && (
          <FlatSection title="Recorded decisions" aside={`${decisions.length}`}>
            <ul className="divide-y divide-border/60">
              {decisions.map((decision, index) => (
                <li key={String(decision.id ?? index)} className="py-2 text-xs leading-relaxed first:pt-0 last:pb-0">
                  <span className="font-medium">{human(valueText(decision.kind) || "Decision")}</span>
                  {valueText(decision.subject) && ` · ${valueText(decision.subject)}`}
                  {valueText(decision.reason) && (
                    <p className="mt-0.5 text-muted-foreground">{valueText(decision.reason)}</p>
                  )}
                </li>
              ))}
            </ul>
          </FlatSection>
        )}
      </aside>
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
    if (!pinned) setSelectedId(treeNodes.at(-1)?.id ?? null);
  }, [pinned, treeNodes]);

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
  const selected = treeNodes.find((node) => node.id === selectedId) ?? treeNodes.at(-1) ?? null;
  const positions = useMemo(() => new Map(treeNodes.map((node, index) => [node.id, index + 1])), [treeNodes]);
  useReveal(newestRef, treeNodes.at(-1)?.seq, live && !pinned);

  useEffect(() => {
    if (!pinned && live && treeScrollRef.current) {
      treeScrollRef.current.scrollTo({ left: width, behavior: reducedMotion ? "auto" : "smooth" });
    }
  }, [live, pinned, reducedMotion, width]);

  if (!treeNodes.length) {
    return model.loading || live ? (
      <PendingStream label="Exploring analysis branches…" />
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
                  <p className="line-clamp-1 text-foreground text-xs">{node.line}</p>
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
            <p className="mt-3 font-serif text-base leading-relaxed">
              <TypeText key={selected.id} text={selected.line} live={!reducedMotion} speed={120} />
            </p>
            {selected.parentId && (
              <p className="mt-1.5 text-muted-foreground text-xs">
                Parent · Try {positions.get(selected.parentId) ?? "earlier node"}
              </p>
            )}
            <div className="mt-4">
              <p className="mb-1 font-medium text-muted-foreground text-xs">Recorded exploratory evidence</p>
              {selected.estimate ? (
                <KeyValueList
                  rows={[
                    { label: "Estimate", value: valueText(selected.estimate.value), mono: true },
                    { label: "Interval low", value: valueText(selected.estimate.ci_low), mono: true },
                    { label: "Interval high", value: valueText(selected.estimate.ci_high), mono: true },
                    { label: "Rows used", value: valueText(selected.estimate.n_used), mono: true },
                    { label: "Measure", value: valueText(selected.estimate.metric) },
                    ...(finite(selected.pAdjusted)
                      ? [{ label: "Adjusted p", value: displayNumber(selected.pAdjusted), mono: true }]
                      : []),
                  ]}
                />
              ) : (
                <p className="mt-1 text-muted-foreground text-xs">This recorded node has no released estimate.</p>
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

function ReadReports({
  model,
  live,
  onEvidence,
  onOpenRelease,
}: {
  model: ExecutionModel;
  live: boolean;
  onEvidence(hypothesisId: string): void;
  onOpenRelease(): void;
}) {
  const [activeDoc, setActiveDoc] = useState<"results" | "findings">(() =>
    model.resultsMarkdown || !model.findingMarkdown ? "results" : "findings",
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
    activeDoc === "results" && !model.resultsMarkdown && model.findingMarkdown
      ? "findings"
      : activeDoc === "findings" && !model.findingMarkdown && model.resultsMarkdown
        ? "results"
        : activeDoc;
  const content = shownDoc === "results" ? model.resultsMarkdown : model.findingMarkdown;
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
        title="Confirmatory report is sealed until release"
        detail="Published Results and Findings documents unlock automatically once a matching Platform release event is recorded in Open results."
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
            { key: "results", label: "Results", ready: Boolean(model.resultsMarkdown) },
            { key: "findings", label: "Findings", ready: Boolean(model.findingMarkdown) },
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
      {content ? (
        <div className="mx-auto w-full max-w-3xl">
          <article className="py-2 font-serif text-[15.5px] leading-[1.75] text-foreground [&_blockquote]:border-foreground/50 [&_blockquote]:border-l-2 [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground [&_h1]:font-serif [&_h1]:font-semibold [&_h1]:text-2xl [&_h1]:leading-tight [&_h2]:mt-7 [&_h2]:font-sans [&_h2]:font-semibold [&_h2]:text-muted-foreground [&_h2]:text-xs [&_h2]:uppercase [&_h2]:tracking-wider [&_h3]:mt-5 [&_h3]:font-serif [&_h3]:font-semibold [&_h3]:text-lg [&_li]:ml-5 [&_li]:list-disc [&_ol>li]:list-decimal [&_p]:mb-3 [&_p]:whitespace-pre-wrap [&_table]:my-4 [&_table]:w-full [&_table]:border-collapse [&_table]:font-sans [&_table]:text-xs [&_td]:border-border/60 [&_td]:border-b [&_td]:py-2 [&_td]:pr-3 [&_th]:border-border [&_th]:border-b [&_th]:py-2 [&_th]:pr-3 [&_th]:text-left [&_th]:font-medium [&_th]:text-muted-foreground">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                a: ({ href, children, ...props }) => (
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
                ),
              }}
            >
              {visibleMarkdown}
            </ReactMarkdown>
          </article>

          <Dialog open={expandedDoc} onOpenChange={setExpandedDoc}>
            <DialogContent className="flex max-h-[88vh] w-[min(94vw,68rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
              <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12 sm:px-6">
                <DialogTitle>{shownDoc === "results" ? "Results report" : "Findings report"}</DialogTitle>
                <DialogDescription className="sr-only">
                  Full view of the published {shownDoc === "results" ? "Results" : "Findings"} report.
                </DialogDescription>
              </DialogHeader>
              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-8 sm:py-6">
                <article className="mx-auto max-w-4xl font-serif text-[16px] leading-[1.8] text-foreground [&_blockquote]:border-foreground/50 [&_blockquote]:border-l-2 [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground [&_h1]:font-serif [&_h1]:font-semibold [&_h1]:text-2xl [&_h1]:leading-tight [&_h2]:mt-7 [&_h2]:font-sans [&_h2]:font-semibold [&_h2]:text-muted-foreground [&_h2]:text-xs [&_h2]:uppercase [&_h2]:tracking-wider [&_h3]:mt-5 [&_h3]:font-serif [&_h3]:font-semibold [&_h3]:text-lg [&_li]:ml-5 [&_li]:list-disc [&_ol>li]:list-decimal [&_p]:mb-3 [&_p]:whitespace-pre-wrap [&_table]:my-4 [&_table]:w-full [&_table]:border-collapse [&_table]:font-sans [&_table]:text-xs [&_td]:border-border/60 [&_td]:border-b [&_td]:py-2 [&_td]:pr-3 [&_th]:border-border [&_th]:border-b [&_th]:py-2 [&_th]:pr-3 [&_th]:text-left [&_th]:font-medium [&_th]:text-muted-foreground">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    components={{
                      a: ({ href, children, ...props }) => (
                        <a
                          {...props}
                          href={href}
                          className="rounded bg-sky-500/10 px-1 py-0.5 font-sans font-medium text-sky-700 text-xs no-underline hover:bg-sky-500/20 dark:text-sky-300"
                          onClick={(event) => {
                            const match = /^#evidence-([A-Za-z]\d+)$/.exec(href ?? "");
                            if (!match) return;
                            event.preventDefault();
                            setExpandedDoc(false);
                            onEvidence(match[1]);
                          }}
                        >
                          {children}
                        </a>
                      ),
                    }}
                  >
                    {markdown}
                  </ReactMarkdown>
                </article>
              </div>
              <DialogFooter className="mx-0 mb-0 shrink-0 border-t bg-muted/40 px-5 py-3 sm:px-6">
                <Button type="button" variant="outline" size="sm" onClick={() => setExpandedDoc(false)}>
                  Close
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      ) : live ? (
        <FlatSection
          title={`Assembling ${shownDoc === "results" ? "Results" : "Findings"} document`}
          subtitle="Reporter is compiling published prose with direct reference links back to each hypothesis’s evidence."
          aside={
            <SoftPill tone="live" pulse>
              Writing
            </SoftPill>
          }
        >
          <div data-cursor={`doc:${shownDoc}`} className="relative flex flex-col gap-3.5">
            <ScanSweep active accent="sky" />
            <div className="flex items-center gap-2 text-muted-foreground text-xs">
              <AgentAvatar agent="reporter" size="sm" />
              <span>
                Drafting{" "}
                {shownDoc === "results"
                  ? "statistical results tables and estimates"
                  : "plain-language findings and limitations"}
                …
              </span>
            </div>
            {model.hypotheses.length > 0 && (
              <ol className="divide-y divide-border/60">
                {model.hypotheses.map((hypothesis) => (
                  <li key={hypothesis.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                    <span className="inline-flex items-center gap-2">
                      <span className="inline-flex h-5 items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
                        {hypothesis.id}
                      </span>
                      <span className="text-muted-foreground">Linking evidence & narrative</span>
                    </span>
                    <span className="font-mono text-muted-foreground">In progress…</span>
                  </li>
                ))}
              </ol>
            )}
            <RunningBar active accent="sky" />
            <PendingLines lines={3} />
          </div>
        </FlatSection>
      ) : (
        <Placeholder icon={<FileText className="size-4" />}>
          Published {shownDoc === "results" ? "Results" : "Findings"} content is not available for this attempt yet.
        </Placeholder>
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
  const summaryLine = stepSummaryLine(model, view);
  const openRelease = () => onViewChange("release");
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
              {stepStatus.ready && summaryLine && (
                <motion.p
                  initial={live && !reducedMotion ? { opacity: 0, y: 4 } : false}
                  animate={{ opacity: 1, y: 0 }}
                  className="mt-2 flex items-center gap-2 font-medium text-sm"
                >
                  <CircleCheck className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                  {summaryLine}
                </motion.p>
              )}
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
            {view === "release" && (
              <OpenResults model={model} live={live} onInspectEvidence={() => onViewChange("evidence")} />
            )}
            {view === "evidence" && <CheckEvidence model={model} live={live} onOpenRelease={openRelease} />}
            {view === "interpret" && <InterpretAndDecide model={model} live={live} onOpenRelease={openRelease} />}
            {view === "explore" && <ExploreTree model={model} live={live} linkedNodeId={linkedTreeNodeId} />}
            {view === "report" && (
              <ReadReports model={model} live={live} onEvidence={onMarkdownEvidence} onOpenRelease={openRelease} />
            )}
          </motion.div>
          {viewActivities.length > 0 && (
            <HarnessActivityFeed activities={viewActivities} live={stepStatus.working} title="Agent work" />
          )}
        </div>
      </div>
    </div>
  );
}
