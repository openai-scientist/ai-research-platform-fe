"use client";

import { type ReactNode, useMemo, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowRight, Check, ChevronDown, Circle, Lock, ShieldCheck } from "lucide-react";
import { motion } from "motion/react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { invalidateHswWorkspace } from "@/hooks/use-hsw-workflow";
import {
  hswApi,
  type QuestionEvidenceResponse,
  type QuestionHandoffResponse,
  type QuestionPhaseKey,
  type QuestionPhasesResponse,
  type QuestionProgressResponse,
} from "@/lib/api/services/hsw";

import { ReadinessRingSvg } from "./hsw-visuals";

const CRITIQUE_GATE_COPY: Record<string, { title: string; detail: string }> = {
  critique: {
    title: "Independent critique run",
    detail: "An independent review has evaluated the question and hypotheses.",
  },
  resolved: {
    title: "All objections answered",
    detail: "Every blocking and advisory objection is fixed or logged as a limitation.",
  },
  feasible: {
    title: "Test plan feasibility",
    detail: "Hypotheses can be tested within available columns and sample budget.",
  },
  chosen: {
    title: "Primary question & set locked",
    detail: "A primary research question and active hypothesis set are selected.",
  },
  package: {
    title: "Handoff brief assembled",
    detail: "Question, hypotheses, constraints, and ethics sign-off are packaged.",
  },
  ready: {
    title: "Ready for Experiment Design",
    detail: "Pinned Data Card and downstream prerequisites satisfy Experiment Design.",
  },
};

function renderColumnHighlights(text: string): ReactNode {
  const parts = text.split(/(\b[a-z]+_[a-z0-9_]+\b)/gi);
  if (parts.length <= 1) return text;
  return parts.map((part, idx) =>
    /^[a-z]+_[a-z0-9_]+$/i.test(part) ? (
      <code
        key={`${idx}-${part}`}
        className="rounded bg-muted px-1 py-px font-mono text-[0.88em] font-medium text-foreground/90"
      >
        {part}
      </code>
    ) : (
      <span key={`${idx}-${part}`}>{part}</span>
    ),
  );
}

function formatGateInfo(key: string, description?: string | null): { title: string; detail: string } {
  const preset = CRITIQUE_GATE_COPY[key.toLowerCase()];
  if (preset) {
    const customDesc =
      description && description.trim().toLowerCase() !== key.trim().toLowerCase() ? description.trim() : null;
    return {
      title: preset.title,
      detail: customDesc ?? preset.detail,
    };
  }
  const readableTitle =
    description && description.trim().toLowerCase() !== key.trim().toLowerCase()
      ? description.trim()
      : key.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());
  return { title: readableTitle, detail: "Required before handing off to Experiment Design." };
}

export function HswHandoffTab({
  phase,
  evidence,
  onNavigate,
  projectId,
  workspaceId,
  canWrite,
  phases,
  progress,
  handoff,
}: {
  phase: "critique" | "handoff";
  evidence: QuestionEvidenceResponse | undefined;
  onNavigate: (phase: QuestionPhaseKey) => void;
  projectId: string;
  workspaceId: string;
  canWrite: boolean;
  phases: QuestionPhasesResponse | undefined;
  progress: QuestionProgressResponse | undefined;
  handoff: QuestionHandoffResponse | undefined;
}) {
  const queryClient = useQueryClient();

  const phaseList = phases?.phases ?? [];
  const [selectedPhase, setSelectedPhase] = useState<string | null>(phaseList[0]?.key ?? "context");
  const [expanded, setExpanded] = useState(false);
  const [runningCritique, setRunningCritique] = useState(false);

  const questions = progress?.questions ?? [];
  const primaryQuestion = questions.find((q) => Boolean(q.chosen || q.chosen_by));
  const hypotheses = progress?.hypotheses ?? [];
  const entries = evidence?.entries ?? [];

  const allExits = useMemo(
    () =>
      phaseList.flatMap((p) =>
        (p.exit ?? []).map((e) => ({
          phaseKey: p.key,
          phase: p.name.split(":")[0] ?? p.key,
          key: e.key,
          description: e.description,
          met: e.met,
          guidance: e.guidance,
          why: e.why,
        })),
      ),
    [phaseList],
  );
  const metExits = allExits.filter((e) => e.met).length;

  const activePhaseKey = selectedPhase ?? phaseList[0]?.key ?? null;
  const filteredExits = useMemo(
    () => (activePhaseKey ? allExits.filter((e) => e.phaseKey === activePhaseKey) : allExits),
    [allExits, activePhaseKey],
  );

  const limitations = phases?.limitations ?? handoff?.limitations ?? [];
  const blockers = progress?.open_blockers ?? progress?.blockers;
  const handed = Boolean(handoff?.handed);
  const unseenRows = progress?.data?.held_out?.rows ?? null;

  // Collect carried limitations cleanly: explicit limitations + critique objections resolved as "limitation"
  const carriedLimits = useMemo(() => {
    const out: Array<{ text: string; detail?: string; source: string }> = [];
    const seen = new Set<string>();
    for (const raw of limitations) {
      const isStr = typeof raw === "string";
      const rec = isStr ? null : (raw as Record<string, unknown>);
      const text = isStr ? raw.trim() : String(rec?.text ?? rec?.reason ?? rec?.summary ?? rec?.message ?? "").trim();
      if (!text || seen.has(text.toLowerCase())) continue;
      seen.add(text.toLowerCase());
      const source = isStr ? "study" : String(rec?.from ?? rec?.phase ?? rec?.kind ?? "study");
      out.push({ text, source });
    }
    for (const obj of handoff?.critique?.objections ?? []) {
      if (obj.answer?.outcome?.toLowerCase() !== "limitation") continue;
      const text = (obj.text ?? "").trim();
      if (!text || seen.has(text.toLowerCase())) continue;
      seen.add(text.toLowerCase());
      out.push({
        text,
        detail: obj.answer?.why?.trim() || undefined,
        source: obj.check ? `critique · ${obj.check}` : "critique",
      });
    }
    return out;
  }, [limitations, handoff?.critique?.objections]);

  const handleRunCritique = async () => {
    if (!canWrite || runningCritique) return;
    setRunningCritique(true);
    try {
      await hswApi.runCritique(projectId, workspaceId);
      toast.success("Independent critique completed.");
      await invalidateHswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Could not run independent critique.");
    } finally {
      setRunningCritique(false);
    }
  };

  if (phase === "critique") {
    const checks = allExits.filter((e) => e.phaseKey === "critique");
    const critiqueObj = handoff?.critique;
    const objections = critiqueObj?.objections ?? [];
    const resolvedCount = objections.filter((o) => Boolean(o.answer?.outcome)).length;
    const fixedCount = objections.filter((o) => o.answer?.outcome?.toLowerCase() === "fixed").length;
    const limitationCount = objections.filter((o) => o.answer?.outcome?.toLowerCase() === "limitation").length;
    const metChecks = checks.filter((c) => c.met);
    const pendingChecks = checks.filter((c) => !c.met);
    const orderedChecks = [...pendingChecks, ...metChecks];

    const critiqueStateRaw = (critiqueObj?.state ?? "").toLowerCase();
    const isStale = critiqueStateRaw.includes("stale") || critiqueStateRaw.includes("outdated");
    const ringCircumference = 2 * Math.PI * 16;
    const ringRatio = checks.length > 0 ? metChecks.length / checks.length : 0;
    const ringDash = Math.round(ringCircumference * ringRatio);

    const summaryBreakdown = [
      fixedCount > 0 ? `${fixedCount} fixed` : null,
      limitationCount > 0 ? `${limitationCount} limitation` : null,
    ]
      .filter(Boolean)
      .join(", ");

    return (
      <article className="@container flex w-full min-w-0 flex-col gap-6">
        {/* 1. Compact Verdict Strip (Ring + 1-line status + Action) */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border/70 pb-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <svg viewBox="0 0 40 40" className="size-10 shrink-0" aria-hidden>
              <circle cx="20" cy="20" r="16" fill="none" strokeWidth="3.5" className="stroke-muted" />
              <circle
                cx="20"
                cy="20"
                r="16"
                fill="none"
                strokeWidth="3.5"
                strokeDasharray={`${ringDash} ${Math.ceil(ringCircumference)}`}
                strokeLinecap="round"
                transform="rotate(-90 20 20)"
                className={
                  pendingChecks.length === 0
                    ? "stroke-teal-600 dark:stroke-teal-400"
                    : "stroke-teal-600/85 dark:stroke-teal-400/85"
                }
              />
              <text
                x="20"
                y="23.5"
                textAnchor="middle"
                className="fill-foreground font-mono text-[10.5px] font-bold tabular-nums"
              >
                {metChecks.length}/{checks.length}
              </text>
            </svg>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-heading text-[15px] font-semibold text-foreground leading-snug">
                  {pendingChecks.length === 0
                    ? "Ready for handoff · All checks passed"
                    : `Almost ready for handoff · ${pendingChecks.length} ${pendingChecks.length === 1 ? "check" : "checks"} pending`}
                </h2>
                {isStale && (
                  <span className="rounded-full bg-amber-500/14 px-2 py-0.5 font-mono text-[11px] font-medium text-amber-800 whitespace-nowrap dark:text-amber-300">
                    Critique stale
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {objections.length > 0
                  ? `${resolvedCount}/${objections.length} review objections resolved${summaryBreakdown ? ` (${summaryBreakdown})` : ""}.`
                  : "No objections raised yet."}
                {isStale ? " Workspace changed since last critique." : ""}
              </p>
            </div>
          </div>

          {canWrite && (
            <Button
              type="button"
              size="sm"
              variant={isStale ? "default" : "outline"}
              className="h-8 shrink-0 whitespace-nowrap"
              disabled={runningCritique}
              onClick={() => void handleRunCritique()}
            >
              {runningCritique ? <Spinner data-icon="inline-start" /> : <ShieldCheck data-icon="inline-start" />}
              {runningCritique ? "Running critique…" : isStale ? "Re-run critique" : "Run critique"}
            </Button>
          )}
        </header>

        {/* 2. Clean 2-Column PR Review + Pre-flight Gates */}
        <div className="grid grid-cols-1 items-start gap-6 @2xl:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)]">
          {/* Left: Peer Review Threads */}
          <section aria-label="Review threads" className="flex min-w-0 flex-col gap-3">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-heading text-sm font-semibold text-foreground">Review threads</h3>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {resolvedCount}/{objections.length} resolved
              </span>
            </div>

            {objections.length > 0 ? (
              <div className="flex flex-col gap-3">
                {objections.map((obj, idx) => {
                  const outcome = obj.answer?.outcome?.toLowerCase() ?? "";
                  const resolved = Boolean(outcome);
                  const isHigh = obj.severity === "high" || obj.blocking;
                  const outcomeLabel =
                    outcome === "fixed"
                      ? "Fixed"
                      : outcome === "limitation"
                        ? "Limitation"
                        : resolved
                          ? obj.answer?.outcome
                          : "Open";

                  return (
                    <div
                      key={`${obj.subject ?? "obj"}-${idx}`}
                      className="overflow-hidden rounded-xl border border-border/80 bg-card"
                    >
                      {/* Objection row */}
                      <div className="flex items-start gap-3 px-4 py-3.5">
                        <span
                          aria-hidden
                          className={cn(
                            "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full font-mono text-[11px] font-bold",
                            isHigh
                              ? "bg-rose-500/12 text-rose-700 dark:text-rose-300"
                              : "bg-amber-500/14 text-amber-700 dark:text-amber-300",
                          )}
                        >
                          {isHigh ? "!" : "•"}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                              <span
                                className={cn(
                                  "font-semibold capitalize",
                                  isHigh ? "text-rose-700 dark:text-rose-300" : "text-amber-700 dark:text-amber-300",
                                )}
                              >
                                {obj.severity ?? "Review"}
                                {obj.blocking ? " · Blocking" : ""}
                              </span>
                              {obj.check && (
                                <>
                                  <span aria-hidden>·</span>
                                  <span className="capitalize">{obj.check.replaceAll("_", " ")}</span>
                                </>
                              )}
                            </div>

                            <span
                              className={cn(
                                "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] font-medium whitespace-nowrap",
                                outcome === "fixed"
                                  ? "bg-teal-500/12 text-teal-800 dark:text-teal-300"
                                  : outcome === "limitation"
                                    ? "bg-muted text-muted-foreground"
                                    : resolved
                                      ? "bg-teal-500/12 text-teal-800 dark:text-teal-300"
                                      : "bg-amber-500/14 text-amber-800 dark:text-amber-300",
                              )}
                            >
                              {outcome === "fixed" && <Check className="size-3" aria-hidden />}
                              {outcomeLabel}
                            </span>
                          </div>

                          {obj.text && (
                            <p className="mt-1.5 text-[13.5px] font-medium text-foreground leading-snug">
                              {renderColumnHighlights(obj.text)}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Resolution row */}
                      {obj.answer?.why && (
                        <div className="border-t border-border/60 bg-muted/25 py-3 pr-4 pl-12 text-[13px] text-muted-foreground leading-relaxed">
                          <span className="mr-1 font-medium text-foreground">
                            {outcome === "limitation" ? "Logged:" : "Resolved:"}
                          </span>
                          <span>{renderColumnHighlights(obj.answer.why)}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-border/80 bg-muted/20 px-4 py-6 text-center text-sm text-muted-foreground">
                No objections logged yet. Run an independent critique to audit the hypothesis set.
              </div>
            )}
          </section>

          {/* Right: Flat Pre-flight Gates (Pending first, single clean container) */}
          <section aria-label="Pre-flight gates" className="flex min-w-0 flex-col gap-3">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-heading text-sm font-semibold text-foreground">Pre-flight gates</h3>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {metChecks.length}/{checks.length} passed
              </span>
            </div>

            {orderedChecks.length > 0 ? (
              <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/80 bg-card">
                {orderedChecks.map((check) => {
                  const info = formatGateInfo(check.key, check.description);
                  if (!check.met) {
                    return (
                      <li key={check.key} className="flex items-start gap-2.5 bg-amber-500/[0.06] px-3.5 py-3">
                        <span
                          aria-hidden
                          className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-amber-500/20 font-mono text-[10px] font-bold text-amber-800 dark:text-amber-300"
                        >
                          !
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[13px] font-semibold text-amber-950 dark:text-amber-200">
                              {info.title}
                            </span>
                            <span className="shrink-0 font-mono text-[11px] font-medium text-amber-700 dark:text-amber-300">
                              Pending
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">
                            {check.guidance || check.why || info.detail}
                          </p>
                        </div>
                      </li>
                    );
                  }
                  return (
                    <li key={check.key} className="flex items-center gap-2.5 px-3.5 py-2.5 text-[13px]">
                      <span
                        aria-hidden
                        className="grid size-4 shrink-0 place-items-center rounded-full bg-teal-500/15 text-teal-700 dark:text-teal-300"
                      >
                        <Check className="size-2.5 stroke-[3]" />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-foreground/90" title={info.detail}>
                        {info.title}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-muted-foreground">Met</span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No readiness gates recorded yet.</p>
            )}

            {blockers && blockers.length > 0 && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/[0.05] px-3.5 py-3 text-xs">
                <div className="font-mono text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                  Reported blockers ({blockers.length})
                </div>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-muted-foreground">
                  {blockers.map((item, i) => {
                    const message = [item.message, item.reason, item.summary, item.title].find(
                      (value): value is string => typeof value === "string",
                    );
                    return (
                      <li key={String(item.id ?? message ?? i)}>
                        {message ?? "Review this blocker with the Hypothesis agent."}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </section>
        </div>
      </article>
    );
  }
  const verifiedEntriesCount = entries.filter((e) => e.verification === "verified" && !e.stale).length;
  const ethicsItems = handoff?.ethics?.items ?? [];
  const ethicsReviewedCount = ethicsItems.filter((i) => i.answered || Boolean(i.answer) || Boolean(i.choice)).length;
  const openPhases = phaseList
    .map((p) => ({ phase: p, open: p.exit.filter((e) => !e.met) }))
    .filter((item) => item.open.length > 0);
  const phaseSummaries = phases?.summaries ?? [];

  return (
    <article className="@container flex w-full min-w-0 flex-col gap-6">
      {/* 1. Executive Brief Masthead + Clean Continuous Readiness Ring */}
      <header className="flex flex-col gap-5 rounded-2xl border border-border/80 bg-card p-5 @xl:flex-row @xl:items-center @xl:gap-6">
        <ReadinessRingSvg
          phases={phaseList}
          onSelectPhase={(key) => {
            setSelectedPhase(key);
            setExpanded(true);
            requestAnimationFrame(() => document.getElementById("brief-requirements")?.scrollIntoView());
          }}
          metExits={metExits}
          totalExits={allExits.length}
        />

        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] font-medium text-muted-foreground uppercase tracking-wider">
                Experiment Design Brief
              </span>
              <span
                className={cn(
                  "rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium whitespace-nowrap",
                  handed ? "bg-teal-500/12 text-teal-800 dark:text-teal-300" : "bg-muted text-muted-foreground",
                )}
              >
                {handed ? "Handed to Design" : "Draft package"}
              </span>
            </div>
            <Button variant="outline" size="sm" onClick={() => onNavigate("critique")} className="whitespace-nowrap">
              Open critique
            </Button>
          </div>

          <h2 className="font-heading text-[17px] font-semibold text-foreground leading-snug tracking-tight">
            {primaryQuestion
              ? primaryQuestion.text
              : "Select a primary research question to assemble the Experiment Design handoff brief."}
          </h2>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono text-xs text-muted-foreground tabular-nums">
            <span>
              Package:{" "}
              <strong className="font-medium text-foreground">
                {questions.length}Q · {hypotheses.length}H
              </strong>
            </span>
            <span className="inline-flex items-center gap-1">
              <Lock className="size-3 text-teal-600 dark:text-teal-400" aria-hidden />
              Holdout:{" "}
              <strong className="font-medium text-foreground">
                {unseenRows != null ? `${unseenRows} sealed rows` : "—"}
              </strong>
            </span>
            <span>
              Ceiling:{" "}
              <strong className="font-medium text-foreground capitalize">{progress?.data?.readiness ?? "—"}</strong>
            </span>
          </div>
        </div>
      </header>

      {/* 2. Clean 2-Column Handoff Brief (Left: Package contents | Right: Readiness & Summary) */}
      <div className="grid grid-cols-1 items-start gap-6 @2xl:grid-cols-[minmax(0,1.3fr)_minmax(0,0.85fr)]">
        {/* LEFT COLUMN: Package Contents */}
        <div className="flex min-w-0 flex-col gap-5">
          {/* 2A. Hypotheses included in brief (compact 2-line summary per hypothesis) */}
          <section aria-label="Hypotheses in brief" className="flex flex-col gap-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <h3 className="font-heading text-sm font-semibold text-foreground">Hypotheses in brief</h3>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">{hypotheses.length}</span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate("hypothesis")}
                className="inline-flex cursor-pointer items-center gap-1 font-mono text-xs text-muted-foreground transition-colors hover:text-foreground"
              >
                Edit in Step 5
                <ArrowRight className="size-3" aria-hidden />
              </button>
            </div>

            {hypotheses.length > 0 ? (
              <ol className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/80 bg-card">
                {hypotheses.map((h, idx) => {
                  const cleanStatement = h.rival
                    ? h.statement.replace(/^rival\s+check\s*:\s*/i, "").replace(/^\w/, (c) => c.toUpperCase())
                    : h.statement;
                  return (
                    <li key={h.id} className="flex flex-col gap-1.5 px-4 py-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-foreground px-1.5 py-px font-mono text-[11px] font-semibold text-background">
                            H{idx + 1}
                          </span>
                          <span
                            className={cn(
                              "font-mono text-[11px] font-medium",
                              h.rival ? "text-amber-700 dark:text-amber-300" : "text-teal-700 dark:text-teal-300",
                            )}
                          >
                            {h.rival ? "Rival explanation" : "Primary claim"}
                          </span>
                        </div>
                        {h.sesoi && typeof h.sesoi.value === "number" && (
                          <span className="rounded-full bg-muted px-2 py-px font-mono text-[11px] text-muted-foreground tabular-nums">
                            SESOI {h.sesoi.value}
                            {h.sesoi.metric ? ` · ${h.sesoi.metric.split("(")[0]?.trim()}` : ""}
                          </span>
                        )}
                      </div>
                      <p className="text-[13.5px] font-medium text-foreground leading-snug">
                        {renderColumnHighlights(cleanStatement)}
                      </p>
                      {h.refuted_if && (
                        <p className="text-xs text-muted-foreground leading-relaxed">
                          <span className="font-medium text-foreground/75">Wrong if:</span>{" "}
                          {renderColumnHighlights(h.refuted_if)}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="rounded-xl border border-dashed border-border/80 bg-muted/20 px-4 py-5 text-sm text-muted-foreground">
                No hypotheses recorded yet. Add testable claims in Step 5 before handing off.
              </p>
            )}
          </section>

          {/* 2B. Limitations carried forward (only shown when non-empty to keep brief uncluttered) */}
          {carriedLimits.length > 0 && (
            <section aria-label="Limitations carried to Experiment Design" className="flex flex-col gap-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="font-heading text-sm font-semibold text-foreground">
                  Limitations carried to Experiment Design
                </h3>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">{carriedLimits.length}</span>
              </div>

              <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/80 bg-card">
                {carriedLimits.map((item, idx) => (
                  <li key={`${item.source}-${idx}`} className="flex flex-col gap-1 px-4 py-3 text-[13px]">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-medium text-foreground leading-snug">{item.text}</p>
                      <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground capitalize whitespace-nowrap">
                        {item.source}
                      </span>
                    </div>
                    {item.detail && <p className="text-xs text-muted-foreground leading-relaxed">{item.detail}</p>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* RIGHT COLUMN: Readiness + Unified Provenance Card */}
        <div className="flex min-w-0 flex-col gap-5">
          {/* 2C. Remaining before handoff */}
          {openPhases.length > 0 && (
            <section aria-label="Remaining before handoff" className="flex flex-col gap-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="font-heading text-sm font-semibold text-foreground">Remaining before handoff</h3>
                <span className="font-mono text-xs text-amber-700 tabular-nums dark:text-amber-300">
                  {allExits.length - metExits} open
                </span>
              </div>

              <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-amber-500/35 bg-card dark:border-amber-400/30">
                {openPhases.map(({ phase: p, open }) => {
                  const first = open[0];
                  if (!first) return null;
                  const shortName = p.name.split(":")[0] ?? p.key;
                  const isSelf = p.key === "handoff";
                  return (
                    <li key={p.key} className="flex flex-col gap-1.5 bg-amber-500/[0.045] px-4 py-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold text-foreground">
                          {shortName} · {open.length} open
                        </span>
                        {!isSelf && (
                          <Button
                            size="xs"
                            variant="outline"
                            className="h-6 bg-background text-[11px]"
                            onClick={() => onNavigate(p.key)}
                          >
                            Open {shortName}
                          </Button>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {first.guidance || first.description || first.why}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* 2D. Unified Package Provenance & Audit Trail Card */}
          <section aria-label="Package provenance" className="flex flex-col gap-2.5">
            <h3 className="font-heading text-sm font-semibold text-foreground">Package provenance</h3>
            <div className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/80 bg-card text-[13px]">
              <dl className="divide-y divide-border/60">
                <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <dt className="text-muted-foreground">Verified evidence</dt>
                  <dd className="flex items-center gap-2 font-mono text-xs tabular-nums">
                    <span className="font-medium text-foreground">
                      {verifiedEntriesCount}/{entries.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigate("synthesis")}
                      className="cursor-pointer text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                    >
                      View
                    </button>
                  </dd>
                </div>
                {ethicsItems.length > 0 && (
                  <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <dt className="text-muted-foreground">Ethics sign-off</dt>
                    <dd className="flex items-center gap-2 font-mono text-xs tabular-nums">
                      <span className="font-medium text-teal-700 dark:text-teal-300">
                        {ethicsReviewedCount}/{ethicsItems.length} reviewed
                      </span>
                      <button
                        type="button"
                        onClick={() => onNavigate("context")}
                        className="cursor-pointer text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                      >
                        View
                      </button>
                    </dd>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <dt className="text-muted-foreground">Critique objections</dt>
                  <dd className="flex items-center gap-2 font-mono text-xs tabular-nums">
                    <span className="font-medium text-foreground">
                      {(handoff?.critique?.objections ?? []).filter((o) => Boolean(o.answer?.outcome)).length}/
                      {(handoff?.critique?.objections ?? []).length} resolved
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigate("critique")}
                      className="cursor-pointer text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                    >
                      View
                    </button>
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <dt className="text-muted-foreground">Exit requirements</dt>
                  <dd className="flex items-center gap-2 font-mono text-xs tabular-nums">
                    <span className="font-medium text-foreground">
                      {metExits}/{allExits.length} met
                    </span>
                    {phaseList.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setExpanded(true);
                          requestAnimationFrame(() => document.getElementById("brief-requirements")?.scrollIntoView());
                        }}
                        className="cursor-pointer text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                      >
                        Inspect
                      </button>
                    )}
                  </dd>
                </div>
              </dl>

              {phaseSummaries.length > 0 && (
                <details className="group px-4 py-2.5 text-xs">
                  <summary className="flex cursor-pointer list-none items-center justify-between font-medium text-muted-foreground transition-colors hover:text-foreground [&::-webkit-details-marker]:hidden">
                    <span>Stage audit trail ({phaseSummaries.length})</span>
                    <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden />
                  </summary>
                  <ol className="relative mt-3 ml-2 flex flex-col gap-3 border-l border-border/80 pl-4 pt-0.5">
                    {phaseSummaries.map((s, idx) => {
                      const summaryText = s.summary ?? s.text ?? "";
                      const phaseKey = s.phase as QuestionPhaseKey;
                      const stepNum = String(idx + 1).padStart(2, "0");
                      return (
                        <li key={`sum-${s.phase}-${idx}`} className="relative flex flex-col gap-0.5">
                          <span
                            aria-hidden
                            className="absolute -left-[21px] top-1 grid size-2.5 place-items-center rounded-full bg-teal-600 ring-2 ring-card dark:bg-teal-400"
                          />
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5">
                              <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                                {stepNum}
                              </span>
                              <span className="font-medium text-xs text-foreground capitalize">{s.phase}</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => onNavigate(phaseKey)}
                              className="cursor-pointer font-mono text-[10.5px] text-muted-foreground transition-colors hover:text-foreground"
                            >
                              Open
                            </button>
                          </div>
                          <p className="text-[11.5px] text-muted-foreground leading-relaxed">{summaryText}</p>
                        </li>
                      );
                    })}
                  </ol>
                </details>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* 3. Expandable Full Requirements Inspector (opens on ring / Inspect click) */}
      {phaseList.length > 0 && expanded && (
        <section
          id="brief-requirements"
          aria-label="All exit requirements"
          className="flex flex-col gap-3.5 rounded-xl border border-border/80 bg-card px-4 py-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-2">
              <h3 className="font-heading text-sm font-semibold text-foreground">All requirements</h3>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {metExits}/{allExits.length} met
              </span>
            </div>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="cursor-pointer font-mono text-xs text-muted-foreground hover:text-foreground"
            >
              Hide
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {phaseList.map((p) => {
              const shortName = p.name.split(":")[0] ?? p.key;
              const phaseMet = p.exit.filter((e) => e.met).length;
              const isSelected = activePhaseKey === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setSelectedPhase(p.key)}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs transition-colors",
                    isSelected
                      ? "bg-foreground font-medium text-background"
                      : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <span>
                    0{p.phase + 1} {shortName}
                  </span>
                  <span
                    className={cn("font-mono text-[10.5px] tabular-nums", isSelected ? "opacity-80" : "opacity-70")}
                  >
                    {phaseMet}/{p.exit.length}
                  </span>
                </button>
              );
            })}
          </div>

          <ol className="divide-y divide-border/60 border-t border-border/60">
            {filteredExits.map((c, idx) => {
              const gateInfo = formatGateInfo(c.key, c.description);
              return (
                <motion.li
                  key={`${c.phaseKey}:${c.key}:${idx}`}
                  initial={{ opacity: 0, x: -4 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.18, delay: idx * 0.02, ease: [0.16, 1, 0.3, 1] }}
                  className="flex items-start justify-between gap-4 py-2.5 text-xs"
                >
                  <div className="flex min-w-0 items-start gap-2.5">
                    {c.met ? (
                      <Check className="mt-0.5 size-3.5 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden />
                    ) : (
                      <Circle className="mt-1 size-3 shrink-0 text-amber-500/80" aria-hidden />
                    )}
                    <div className="min-w-0">
                      <span className="font-medium text-foreground">{c.description || gateInfo.title}</span>
                      {!c.met && (c.guidance || c.why) && (
                        <p className="mt-0.5 text-muted-foreground">{c.guidance || c.why}</p>
                      )}
                    </div>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 font-mono text-[11px]",
                      c.met ? "text-teal-700 dark:text-teal-300" : "text-amber-700 dark:text-amber-300",
                    )}
                  >
                    {c.met ? "Met" : "Open"}
                  </span>
                </motion.li>
              );
            })}
          </ol>
        </section>
      )}
    </article>
  );
}
