"use client";

import { useMemo, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { Check, ChevronRight, Lock, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { invalidateHswWorkspace, useHswMutationScope } from "@/hooks/use-hsw-workflow";
import {
  type HswStudioHypothesis,
  type HswStudioQuestion,
  type HswStudioSummary,
  hswApi,
} from "@/lib/api/services/hsw";

import type { LiveAgentChoreography } from "../../data-studio/sheet/live-agent-choreography";
import { stripInternalIdsFromCopy } from "../../data-studio/timeline-reducer";
import { IntakeDialog, ProposeQuestionDialog } from "../hsw-dialogs";
import {
  ConfirmedDecisionsStrip,
  type HswLiveFeedData,
  LiveResultTicker,
  LiveScanBeam,
  LiveWorkingCanvas,
} from "../hsw-live-effects";
import { PinDataCardDialog } from "../pin-data-card-dialog";
import {
  capitalizeSentence,
  extractRecordText,
  formatClaimCeiling,
  formatDomainLabel,
  formatMaybeInt,
  formatVariableRoleLabel,
  HswDetailDialog,
  HswSection,
  humanizeHswKey,
} from "./scene-shared";

function extractColumnRoles(roles: Record<string, unknown> | undefined) {
  const entries = Object.entries(roles ?? {});
  let outcomeCol: string | null = null;
  let timeCol: string | null = null;
  let groupCol: string | null = null;
  const fields: Array<{ name: string; role: string }> = [];

  for (const [col, rawRole] of entries) {
    const role = typeof rawRole === "string" ? rawRole : "";
    const lower = role.toLowerCase();
    if (lower === "outcome" && !outcomeCol) outcomeCol = col;
    if (lower === "time" && !timeCol) timeCol = col;
    if ((lower === "unit" || lower === "group" || lower === "cluster") && !groupCol) groupCol = col;
    fields.push({ name: col, role });
  }
  return { outcomeCol, timeCol, groupCol, fields };
}

function FlowWires({ count, direction }: { count: number; direction: "in" | "out" }) {
  const safeCount = Math.max(1, Math.min(count, 7));
  const step = safeCount === 1 ? 0 : 140 / (safeCount - 1);
  return (
    <svg viewBox="0 0 48 180" preserveAspectRatio="none" aria-hidden="true" className="hidden h-44 w-full @2xl:block">
      {Array.from({ length: safeCount }, (_, i) => {
        const y = safeCount === 1 ? 90 : 20 + i * step;
        const d = direction === "in" ? `M0 ${y} C22 ${y} 26 90 48 90` : `M0 90 C22 90 26 ${y} 48 ${y}`;
        return (
          <path
            key={i}
            d={d}
            fill="none"
            strokeWidth="1.25"
            className={direction === "out" && i === 0 ? "stroke-teal-600/60 dark:stroke-teal-400/60" : "stroke-border"}
          />
        );
      })}
    </svg>
  );
}

/* ============================================================================
 * STEP 01 · CONTEXT V2 SCENE
 * ========================================================================== */
export function ContextScene({
  projectId,
  workspaceId,
  canWrite,
  summary,
  liveAgent,
  liveFeed = null,
  reducedMotion = false,
  onInspectDataCard,
  onPinnedDataCard,
}: {
  projectId: string;
  workspaceId: string;
  canWrite: boolean;
  summary: HswStudioSummary | null | undefined;
  liveAgent?: LiveAgentChoreography | null;
  liveFeed?: HswLiveFeedData | null;
  reducedMotion?: boolean;
  onInspectDataCard: () => void;
  onPinnedDataCard?: (sourceName: string) => void;
}) {
  const [contextDetailOpen, setContextDetailOpen] = useState(false);
  const [intakeDialogOpen, setIntakeDialogOpen] = useState(false);
  const [pinDialogOpen, setPinDialogOpen] = useState(false);

  const ctx = summary?.context;
  const review = summary?.review;
  const data = ctx?.data;
  const objective = stripInternalIdsFromCopy(ctx?.objective ?? ctx?.objective_display ?? "");
  const scope = stripInternalIdsFromCopy(ctx?.scope ?? "");
  const purpose = ctx?.purpose && {
    use: stripInternalIdsFromCopy(ctx.purpose.use ?? ""),
    users: stripInternalIdsFromCopy(ctx.purpose.users ?? ""),
    if_a: stripInternalIdsFromCopy(ctx.purpose.if_a ?? ""),
    if_b: stripInternalIdsFromCopy(ctx.purpose.if_b ?? ""),
  };

  const { outcomeCol, timeCol, groupCol, fields } = useMemo(() => extractColumnRoles(data?.roles), [data?.roles]);

  const totalRows = typeof data?.rows === "number" && Number.isFinite(data.rows) ? data.rows : null;
  const sealedRows =
    typeof data?.holdout?.rows === "number" && Number.isFinite(data.holdout.rows) ? data.holdout.rows : null;
  const explorationRows =
    totalRows !== null && sealedRows !== null && sealedRows >= 0 && sealedRows <= totalRows
      ? totalRows - sealedRows
      : null;
  const sealedPct =
    totalRows && sealedRows && explorationRows !== null ? Math.round((sealedRows / totalRows) * 100) : null;

  const ethicsItems = review?.ethics?.items ?? [];
  const ethicsReviewed = ethicsItems.filter((item) => item.answered || item.known).length;
  const ethicsWarnings = review?.ethics?.warnings ?? [];
  const domainLabel = formatDomainLabel(ctx?.domain);
  const constraints = data?.constraints ?? [];
  const isPinned = (data?.pin_status ?? "").toLowerCase() === "pinned" || Boolean(data?.version);
  const showContextBlueprint = Boolean(liveAgent?.working && !objective && !purpose?.if_a && !purpose?.if_b);

  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      {showContextBlueprint && liveAgent && (
        <LiveWorkingCanvas
          title="Framing study context & governance"
          scene="auto"
          choreography={liveAgent}
          liveFeed={liveFeed}
          reducedMotion={reducedMotion}
          slots={[
            {
              id: "objective",
              label: "Study objective",
              hint: "Clarifying research focus and decision context",
              stages: ["intake", "context", "objective"],
              value: objective || null,
            },
            {
              id: "data_card",
              label: "Pinned Data Card",
              hint: "Inheriting holdout seal, column roles & constraints",
              stages: ["data", "pin", "read_input"],
              value: isPinned ? (data?.version ?? "Pinned") : null,
            },
            {
              id: "decision",
              label: "Decision criteria (A / B)",
              hint: "Mapping how findings inform action vs. uncertainty",
              stages: ["purpose", "decision"],
              value: purpose?.if_a ? "Recorded" : null,
            },
            {
              id: "ethics",
              label: "Governance & ethics",
              hint: "Reviewing ethical safeguards and claim ceiling",
              stages: ["ethics", "governance"],
              value: ethicsItems.length > 0 ? `${ethicsReviewed}/${ethicsItems.length} checked` : null,
            },
          ]}
        />
      )}

      {!showContextBlueprint && liveAgent?.working && (
        <LiveResultTicker choreography={liveAgent} liveFeed={liveFeed} reducedMotion={reducedMotion} />
      )}

      {/* 1. Study Objective Quote Block */}
      <div
        className={cn(
          "flex flex-wrap items-start justify-between gap-4 border-teal-600/75 border-l-2 pl-4 dark:border-teal-400/75",
          liveAgent?.working && "border-sky-500",
        )}
      >
        <div className="min-w-0 flex-1 basis-72 [overflow-wrap:anywhere]">
          <div className="font-mono text-[10.5px] text-muted-foreground uppercase tracking-wider">Study objective</div>
          <p className="mt-1 font-heading font-semibold text-base text-foreground leading-snug">
            {objective || "No study objective recorded yet."}
          </p>
          {scope && <p className="mt-1 text-muted-foreground text-xs leading-relaxed">{scope}</p>}
          {liveAgent?.working && liveFeed && (
            <ConfirmedDecisionsStrip facts={liveFeed.confirmedFacts} reducedMotion={reducedMotion} />
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {canWrite && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-7 gap-1"
              onClick={() => setIntakeDialogOpen(true)}
            >
              <Pencil data-icon="inline-start" className="size-3" />
              {ctx?.objective ? "Edit problem" : "Define problem"}
            </Button>
          )}
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="h-7 gap-1 text-muted-foreground hover:text-foreground"
            onClick={() => setContextDetailOpen(true)}
          >
            Detail
            <ChevronRight data-icon="inline-end" className="size-3" />
          </Button>
        </div>
      </div>

      {/* 2. 3-column Facts Band (honest counts only, never inventing 80/20) */}
      <div className="grid grid-cols-1 gap-3 @xl:grid-cols-3">
        {/* Data card fact */}
        <div className="flex flex-col gap-1 rounded-xl border border-border/80 bg-card p-4">
          <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">
            {isPinned ? "Pinned dataset" : "Dataset source"}
          </span>
          <span className="font-heading font-semibold text-base text-foreground tabular-nums">
            {totalRows !== null ? `${formatMaybeInt(totalRows)} rows` : isPinned ? "Pinned" : "Not pinned"}
          </span>
          <span className="font-mono text-[11px] text-muted-foreground [overflow-wrap:anywhere]">
            {[
              fields.length > 0 ? `${fields.length} columns` : null,
              outcomeCol ? `Target: ${outcomeCol}` : null,
              data?.readiness ? formatClaimCeiling(null, data.readiness) : null,
            ]
              .filter(Boolean)
              .join(" · ") || "Link a Data Card to inherit schema & safeguards"}
          </span>
        </div>

        {/* Holdout protection fact */}
        <div className="flex flex-col gap-1.5 rounded-xl border border-border/80 bg-card p-4">
          <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">
            Holdout protection
          </span>
          <span className="font-heading font-semibold text-base text-foreground tabular-nums">
            {sealedRows !== null && sealedRows > 0
              ? `${formatMaybeInt(sealedRows)} sealed${sealedPct !== null ? ` · ${sealedPct}%` : ""}`
              : data?.readiness?.toLowerCase().includes("explor")
                ? "Exploration only"
                : "Not recorded"}
          </span>
          {sealedPct !== null && (
            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
              <div className="h-full bg-teal-600/80 dark:bg-teal-400/80" style={{ width: `${100 - sealedPct}%` }} />
              <div className="h-full bg-amber-500/80 dark:bg-amber-400/80" style={{ width: `${sealedPct}%` }} />
            </div>
          )}
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {explorationRows !== null
              ? `${formatMaybeInt(explorationRows)} available for exploration`
              : data?.holdout?.late_seal
                ? "Sealed after initial looks"
                : "Holdout counts come from pinned Data Card"}
          </span>
        </div>

        {/* Governance & Domain fact */}
        <div className="flex flex-col gap-1 rounded-xl border border-border/80 bg-card p-4">
          <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">Governance</span>
          <span className="font-heading font-semibold text-base text-foreground tabular-nums">
            {ethicsItems.length > 0 ? `${ethicsReviewed}/${ethicsItems.length} ethics checks` : domainLabel}
          </span>
          <span className="text-[11px] text-muted-foreground [overflow-wrap:anywhere]">
            {[
              ethicsWarnings.length > 0
                ? `${ethicsWarnings.length} ${ethicsWarnings.length === 1 ? "flag" : "flags"}`
                : null,
              domainLabel,
              ctx?.domain && !ctx.domain_known ? "inferred" : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
      </div>

      {/* 3. How the findings will be used (Decision criteria A / B) */}
      {(Boolean(purpose?.if_a) || Boolean(purpose?.if_b) || Boolean(purpose?.use)) && (
        <section aria-label="Decision criteria" className="flex flex-col gap-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="font-heading font-semibold text-foreground text-sm">How the findings will be used</h3>
            {purpose?.users && <span className="text-[11px] text-muted-foreground">Audience: {purpose.users}</span>}
          </div>
          <div className="grid grid-cols-1 gap-3 @xl:grid-cols-2">
            <div className="rounded-xl border border-teal-600/25 bg-teal-500/[0.04] p-4 dark:border-teal-400/25 dark:bg-teal-400/[0.05]">
              <div className="font-semibold text-teal-800 text-xs dark:text-teal-300">
                If the association is supported
              </div>
              <p className="mt-1.5 text-foreground/90 text-xs leading-relaxed">
                {purpose?.if_a ?? purpose?.use ?? "Not specified yet."}
              </p>
            </div>
            <div className="rounded-xl border border-border/80 bg-card p-4">
              <div className="font-semibold text-amber-800 text-xs dark:text-amber-300">
                If the result is inconclusive or reversed
              </div>
              <p className="mt-1.5 text-foreground/90 text-xs leading-relaxed">
                {purpose?.if_b ?? "Report uncertainty and limitations before acting."}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* 4. Inherited Data Contract */}
      <HswSection
        ariaLabel="Inherited data contract"
        title="Inherited data contract"
        action={
          <>
            {canWrite && !isPinned && (
              <Button type="button" size="xs" className="h-7 gap-1" onClick={() => setPinDialogOpen(true)}>
                <Lock data-icon="inline-start" className="size-3" />
                Pin Data Card
              </Button>
            )}
            <Button type="button" size="xs" variant="outline" className="h-7 gap-1" onClick={onInspectDataCard}>
              Detail
              <ChevronRight data-icon="inline-end" className="size-3" />
            </Button>
          </>
        }
        footer={
          <p className="text-muted-foreground text-xs leading-relaxed">
            {constraints.length > 0
              ? `${constraints.length} inherited ${constraints.length === 1 ? "safeguard" : "safeguards"} active · Claim ceiling: ${formatClaimCeiling(ctx?.claim_ceiling, data?.readiness)}.`
              : `Claim ceiling: ${formatClaimCeiling(ctx?.claim_ceiling, data?.readiness)}.`}
          </p>
        }
      >
        {fields.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {fields.map((f) => (
              <Badge
                key={f.name}
                variant="outline"
                className={cn(
                  "h-auto min-h-6 max-w-full whitespace-normal px-2 font-mono text-[11px] font-normal [overflow-wrap:anywhere]",
                  f.name === outcomeCol
                    ? "border-teal-600/35 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                    : f.name === groupCol || f.name === timeCol
                      ? "border-sky-500/30 bg-sky-500/[0.07] text-sky-800 dark:border-sky-400/35 dark:text-sky-300"
                      : "border-border/80 bg-muted/35 text-foreground/85",
                )}
              >
                {f.name}
                {f.name === groupCol
                  ? " · Group"
                  : f.name === timeCol
                    ? " · Time"
                    : f.name === outcomeCol
                      ? " · Target"
                      : ""}
              </Badge>
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground text-xs">
            No pinned column roles yet. Pin a published Data Card or continue in literature-only mode.
          </p>
        )}
      </HswSection>

      {/* Context Detail Modal */}
      <HswDetailDialog
        open={contextDetailOpen}
        onOpenChange={setContextDetailOpen}
        title="Study context & decision criteria"
        description={`${domainLabel} · ${formatClaimCeiling(ctx?.claim_ceiling, data?.readiness)}`}
        footer={
          <Button type="button" size="sm" variant="outline" onClick={() => setContextDetailOpen(false)}>
            Close
          </Button>
        }
      >
        <div className="flex flex-col gap-4 text-xs">
          <div>
            <div className="font-medium text-foreground">Full objective</div>
            <p className="mt-1 text-muted-foreground leading-relaxed">{objective || "No objective recorded yet."}</p>
          </div>
          {scope && (
            <div>
              <div className="font-medium text-foreground">Scope</div>
              <p className="mt-1 text-muted-foreground leading-relaxed">{scope}</p>
            </div>
          )}
          {purpose && (
            <div className="rounded-lg border bg-muted/20 p-3">
              <div className="font-medium text-foreground">Decision criteria</div>
              {purpose.use && <p className="mt-1 text-muted-foreground">Use: {purpose.use}</p>}
              {purpose.if_a && <p className="mt-1 text-foreground/90">Supported: {purpose.if_a}</p>}
              {purpose.if_b && <p className="mt-1 text-foreground/90">Inconclusive / reversed: {purpose.if_b}</p>}
            </div>
          )}
          {ctx?.claim_ceiling_reasons && ctx.claim_ceiling_reasons.length > 0 && (
            <div>
              <div className="font-medium text-foreground">Claim ceiling reasons</div>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-muted-foreground">
                {ctx.claim_ceiling_reasons.map((r, i) => (
                  <li key={i}>{stripInternalIdsFromCopy(r)}</li>
                ))}
              </ul>
            </div>
          )}
          {constraints.length > 0 && (
            <div>
              <div className="font-medium text-foreground">Inherited constraints ({constraints.length})</div>
              <ul className="mt-1.5 divide-y rounded-lg border">
                {constraints.map((c, idx) => (
                  <li key={idx} className="px-3 py-2 text-muted-foreground">
                    <strong className="font-medium text-foreground">
                      {typeof c.kind === "string" ? humanizeHswKey(c.kind) : "Constraint"}:
                    </strong>{" "}
                    {stripInternalIdsFromCopy(extractRecordText(c)) || "Enforced downstream"}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </HswDetailDialog>

      {/* Preserved Write Dialogs */}
      {canWrite && (
        <>
          <IntakeDialog
            open={intakeDialogOpen}
            onOpenChange={setIntakeDialogOpen}
            projectId={projectId}
            workspaceId={workspaceId}
            initialProblem={ctx?.objective ?? ""}
            initialScope={ctx?.scope ?? ""}
          />
          <PinDataCardDialog
            open={pinDialogOpen}
            onOpenChange={setPinDialogOpen}
            projectId={projectId}
            workspaceId={workspaceId}
            objective={ctx?.objective}
            onPinned={onPinnedDataCard}
          />
        </>
      )}
    </div>
  );
}

/* ============================================================================
 * STEP 02 · QUESTION V2 SCENE
 * ========================================================================== */
export function QuestionScene({
  projectId,
  workspaceId,
  canWrite,
  summary,
  liveAgent,
  liveFeed = null,
  reducedMotion = false,
  onOpenHypotheses,
}: {
  projectId: string;
  workspaceId: string;
  canWrite: boolean;
  summary: HswStudioSummary | null | undefined;
  liveAgent?: LiveAgentChoreography | null;
  liveFeed?: HswLiveFeedData | null;
  reducedMotion?: boolean;
  onOpenHypotheses: () => void;
}) {
  const queryClient = useQueryClient();
  const { runId, reportError } = useHswMutationScope(projectId, workspaceId);
  const [selectedQuestion, setSelectedQuestion] = useState<HswStudioQuestion | null>(null);
  const [proposeOpen, setProposeOpen] = useState(false);
  const [choosingId, setChoosingId] = useState<string | null>(null);

  const questions = summary?.questions ?? [];
  const hypotheses = summary?.hypotheses ?? [];
  const dataRoles = summary?.context.data.roles;

  // Never rely on array position to pick the primary question: match explicit `role === "primary"`.
  const primaryQuestion = useMemo(() => questions.find((q) => q.role === "primary") ?? null, [questions]);
  const focusQuestion = primaryQuestion ?? questions[0] ?? null;

  const linkedHypotheses = useMemo<HswStudioHypothesis[]>(() => {
    if (!focusQuestion) return hypotheses;
    const idSet = new Set(focusQuestion.hypothesis_ids ?? []);
    const matched = hypotheses.filter((h) => idSet.has(h.detail.id) || h.question_id === focusQuestion.detail.id);
    return matched.length > 0 ? matched : hypotheses;
  }, [focusQuestion, hypotheses]);

  const flowSignals = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    const add = (val: string) => {
      const cleaned = val.trim();
      if (!cleaned || seen.has(cleaned)) return;
      seen.add(cleaned);
      out.push(cleaned);
    };
    if (focusQuestion) {
      for (const cols of Object.values(focusQuestion.targets ?? {})) {
        for (const col of cols) add(col);
      }
      for (const sig of focusQuestion.signals ?? []) {
        if (!/^[a-z0-9_-]+:[a-f0-9-]{8,}$/i.test(sig) && !/^[a-f0-9-]{16,}$/i.test(sig)) {
          add(sig);
        }
      }
    }
    if (out.length === 0 && dataRoles) {
      for (const col of Object.keys(dataRoles).slice(0, 6)) add(col);
    }
    return out.slice(0, 6);
  }, [focusQuestion, dataRoles]);

  const handleChoosePrimary = async (q: HswStudioQuestion) => {
    if (!canWrite || choosingId) return;
    setChoosingId(q.detail.id);
    try {
      await hswApi.chooseQuestion(
        projectId,
        workspaceId,
        q.detail.id,
        q.rationale?.trim() || "Selected as primary research question from Hypothesis Studio.",
        runId,
      );
      toast.success("Primary research question updated.");
      await invalidateHswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      reportError(err, "Could not select this research question.");
    } finally {
      setChoosingId(null);
    }
  };

  const showQuestionBlueprint = Boolean(liveAgent?.working && questions.length === 0);

  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      {showQuestionBlueprint && liveAgent && (
        <LiveWorkingCanvas
          title="Drafting candidate research questions"
          scene="question_forge"
          choreography={liveAgent}
          liveFeed={liveFeed}
          reducedMotion={reducedMotion}
          slots={[
            {
              id: "signals",
              label: "Data signals & roles",
              hint: "Extracting candidate predictors, outcome & adjustments",
              stages: ["signals", "variables"],
              value: flowSignals.length > 0 ? `${flowSignals.length} signals` : null,
            },
            {
              id: "candidates",
              label: "Candidate questions",
              hint: "Proposing distinct research directions aligned to claim ceiling",
              stages: ["propose", "question", "directions"],
            },
            {
              id: "scope",
              label: "Population & completion criteria",
              hint: "Binding observation unit, eligibility & threats to validity",
              stages: ["scope", "criteria"],
            },
            {
              id: "primary",
              label: "Primary selection",
              hint: "Ranking candidates for researcher approval",
              stages: ["choose", "select"],
            },
          ]}
        />
      )}

      {!showQuestionBlueprint && liveAgent?.working && (
        <LiveResultTicker choreography={liveAgent} liveFeed={liveFeed} reducedMotion={reducedMotion} />
      )}

      {/* 1. Visual Research Flow: Signals -> Primary Question -> Linked Hypotheses */}
      <HswSection
        ariaLabel="Research flow"
        title="Research flow"
        subtitle={`${flowSignals.length} signals · ${questions.length} ${questions.length === 1 ? "question" : "questions"} · ${hypotheses.length} ${hypotheses.length === 1 ? "hypothesis" : "hypotheses"}`}
        className={cn(liveAgent?.working && "border-sky-500/40 ring-1 ring-sky-500/15")}
        action={
          canWrite ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-7 gap-1"
              onClick={() => setProposeOpen(true)}
            >
              <Plus data-icon="inline-start" className="size-3.5" />
              Propose question
            </Button>
          ) : undefined
        }
      >
        {liveAgent?.working && <LiveScanBeam actor={liveAgent.actor} reducedMotion={reducedMotion} />}
        {focusQuestion ? (
          <div className="grid grid-cols-1 items-center gap-3 rounded-xl bg-muted/25 p-3.5 @2xl:grid-cols-[minmax(0,1fr)_2.5rem_minmax(0,1.9fr)_2.5rem_minmax(0,1.4fr)] @2xl:gap-0">
            {/* Left: Signal / variable nodes */}
            <div className="flex flex-wrap gap-1.5 @2xl:flex-col">
              {flowSignals.length > 0 ? (
                flowSignals.map((sig) => (
                  <div
                    key={sig}
                    className="truncate rounded-lg border border-border/80 bg-background px-2.5 py-1.5 font-mono text-[11px] text-foreground/90"
                    title={sig}
                  >
                    {sig}
                  </div>
                ))
              ) : (
                <div className="rounded-lg border border-dashed border-border/80 bg-background/60 px-2.5 py-2 text-[11px] text-muted-foreground">
                  Literature / domain framing
                </div>
              )}
            </div>

            <FlowWires count={Math.max(1, flowSignals.length)} direction="in" />

            {/* Center: Primary / Focus Question node */}
            <button
              type="button"
              onClick={() => setSelectedQuestion(focusQuestion)}
              className={cn(
                "flex min-w-0 cursor-pointer flex-col gap-2 rounded-xl border p-4 text-left transition-colors",
                focusQuestion.role === "primary"
                  ? "border-teal-600/35 bg-teal-500/[0.06] hover:bg-teal-500/[0.1] dark:border-teal-400/35"
                  : "border-border bg-background hover:bg-muted/40",
              )}
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge
                  variant="outline"
                  className={cn(
                    "h-5 px-2 text-[10.5px]",
                    focusQuestion.role === "primary"
                      ? "border-teal-600/35 bg-teal-500/12 text-teal-800 dark:border-teal-400/40 dark:text-teal-300"
                      : "border-border bg-muted/50 text-muted-foreground",
                  )}
                >
                  {focusQuestion.role === "primary" ? "Primary question" : "Candidate question"}
                </Badge>
                <span className="font-mono text-[10.5px] text-muted-foreground capitalize">
                  {humanizeHswKey(focusQuestion.family)}
                </span>
              </div>
              <p className="font-heading font-semibold text-foreground text-sm leading-snug [overflow-wrap:anywhere]">
                {focusQuestion.question || focusQuestion.title}
              </p>
              {(focusQuestion.population || focusQuestion.unit) && (
                <p className="text-[11px] text-muted-foreground [overflow-wrap:anywhere]">
                  {[focusQuestion.population, focusQuestion.unit ? `Unit: ${focusQuestion.unit}` : null]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
            </button>

            <FlowWires count={Math.max(1, linkedHypotheses.length)} direction="out" />

            {/* Right: Linked Hypothesis nodes */}
            <div className="flex flex-col gap-1.5">
              {linkedHypotheses.length > 0 ? (
                linkedHypotheses.slice(0, 5).map((h) => {
                  const isRival = h.role === "rival";
                  return (
                    <button
                      key={`${h.detail.id}-v${h.detail.version}`}
                      type="button"
                      onClick={onOpenHypotheses}
                      className="flex min-w-0 cursor-pointer flex-col gap-0.5 rounded-lg border border-border/80 bg-background px-3 py-2 text-left transition-colors hover:border-teal-600/45 hover:bg-muted/30"
                    >
                      <span
                        className={cn(
                          "mb-1 flex items-center gap-2 font-mono text-[10px]",
                          isRival ? "text-amber-700 dark:text-amber-300" : "text-teal-700 dark:text-teal-300",
                        )}
                      >
                        <span className="shrink-0 rounded-md bg-foreground px-1.5 py-0.5 font-mono text-[11px] font-semibold text-background">
                          H{hypotheses.indexOf(h) + 1}
                        </span>
                        {isRival ? "Rival explanation" : "Hypothesis"}
                      </span>
                      <span className="font-medium text-foreground text-xs leading-snug [overflow-wrap:anywhere]">
                        {h.claim || h.title}
                      </span>
                    </button>
                  );
                })
              ) : (
                <div className="rounded-lg border border-dashed border-border/80 bg-background/60 px-3 py-3 text-[11px] text-muted-foreground">
                  No hypotheses linked yet
                </div>
              )}
            </div>
          </div>
        ) : (
          <p className="rounded-lg border border-dashed border-border/80 bg-muted/20 px-4 py-6 text-center text-muted-foreground text-xs">
            No candidate research questions recorded yet.
          </p>
        )}
      </HswSection>

      {/* 2. Candidate Questions Table */}
      <HswSection
        ariaLabel="Candidate questions"
        title="Candidate questions"
        subtitle="Select a question to inspect its population, adjustment variables, threats, and completion criteria."
        bodyClassName="p-0"
      >
        {questions.length === 0 ? (
          <div className="px-4 py-8 text-center text-muted-foreground text-xs">No questions proposed yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <Table className="text-xs @max-3xl:block">
              <TableHeader className="@max-3xl:sr-only">
                <TableRow className="border-border/70 bg-muted/25 hover:bg-muted/25">
                  <TableHead className="h-9 pl-4 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Question
                  </TableHead>
                  <TableHead className="h-9 w-32 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Family
                  </TableHead>
                  <TableHead className="h-9 w-28 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Selection
                  </TableHead>
                  <TableHead className="h-9 w-36 pr-4 text-right font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Actions
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="@max-3xl:block">
                {questions.map((q) => {
                  const isPrimary = q.role === "primary";
                  const rationale = q.rationale || q.rationale_display;
                  return (
                    <TableRow
                      key={`${q.detail.id}-v${q.detail.version}`}
                      onClick={() => setSelectedQuestion(q)}
                      className="cursor-pointer border-border/60 transition-colors hover:bg-muted/25 @max-3xl:flex @max-3xl:flex-wrap @max-3xl:items-center @max-3xl:gap-2 @max-3xl:px-4 @max-3xl:py-3 @max-3xl:[&>td]:p-0"
                    >
                      <TableCell className="whitespace-normal py-3 pl-4 leading-relaxed [overflow-wrap:anywhere] @max-3xl:basis-full">
                        <div className="font-medium text-foreground">{q.question || q.title}</div>
                        {rationale && <p className="mt-1 text-muted-foreground">{rationale}</p>}
                      </TableCell>
                      <TableCell className="py-3 font-mono text-[11px] text-muted-foreground capitalize">
                        {humanizeHswKey(q.family)}
                      </TableCell>
                      <TableCell className="py-3">
                        <Badge
                          variant="outline"
                          className={cn(
                            "h-5 px-2 text-[10.5px]",
                            isPrimary
                              ? "border-teal-600/35 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                              : "border-border bg-muted/40 text-muted-foreground",
                          )}
                        >
                          {isPrimary ? "Primary" : "Alternative"}
                        </Badge>
                      </TableCell>
                      <TableCell className="py-3 pr-4 text-right @max-3xl:ml-auto">
                        <div className="flex items-center justify-end gap-1.5">
                          {canWrite && !isPrimary && (
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              disabled={choosingId === q.detail.id}
                              className="h-7 px-2 text-[11px]"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleChoosePrimary(q);
                              }}
                            >
                              {choosingId === q.detail.id ? "Saving…" : "Choose"}
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            className="h-7 gap-1 text-foreground"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedQuestion(q);
                            }}
                          >
                            Detail
                            <ChevronRight data-icon="inline-end" className="size-3" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </HswSection>

      {/* Question Full Detail Dialog */}
      <HswDetailDialog
        open={selectedQuestion !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedQuestion(null);
        }}
        title={
          selectedQuestion ? (
            <span className="flex flex-wrap items-center gap-2">
              <span>{selectedQuestion.role === "primary" ? "Primary research question" : "Candidate question"}</span>
              <Badge
                variant="outline"
                className={cn(
                  "h-5 px-2 text-[10.5px]",
                  selectedQuestion.role === "primary"
                    ? "border-teal-600/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                    : "border-border bg-muted/50 text-muted-foreground",
                )}
              >
                {selectedQuestion.role === "primary" ? "Selected" : "Candidate"}
              </Badge>
            </span>
          ) : (
            "Question detail"
          )
        }
        description={
          selectedQuestion
            ? (() => {
                const fam = humanizeHswKey(selectedQuestion.family);
                const kind = humanizeHswKey(selectedQuestion.kind);
                const parts = [
                  kind.toLowerCase().includes(fam.toLowerCase().slice(0, 6)) ? kind : `${fam} · ${kind}`,
                  `v${selectedQuestion.detail.version}`,
                ];
                return parts.join(" · ");
              })()
            : undefined
        }
        footer={
          selectedQuestion && (
            <>
              <Button type="button" size="sm" variant="outline" onClick={() => setSelectedQuestion(null)}>
                Close
              </Button>
              {canWrite && selectedQuestion.role !== "primary" && (
                <Button
                  type="button"
                  size="sm"
                  disabled={choosingId === selectedQuestion.detail.id}
                  onClick={() => {
                    void handleChoosePrimary(selectedQuestion);
                    setSelectedQuestion(null);
                  }}
                >
                  <Check data-icon="inline-start" className="size-3.5" />
                  Select as primary
                </Button>
              )}
            </>
          )
        }
      >
        {selectedQuestion && (
          <div className="flex flex-col gap-3.5 text-xs">
            {/* Hero question + rationale */}
            <div className="rounded-r-lg border-foreground/70 border-l-2 bg-muted/25 px-3.5 py-3">
              <p className="font-medium text-foreground text-sm leading-relaxed">{selectedQuestion.question}</p>
              {selectedQuestion.rationale && (
                <p className="mt-2 border-border/60 border-t pt-2 text-muted-foreground leading-relaxed">
                  <strong className="font-medium text-foreground/85">Why it matters:</strong>{" "}
                  {selectedQuestion.rationale}
                </p>
              )}
            </div>

            {/* Human-labeled Variables mapping */}
            {selectedQuestion.targets && Object.keys(selectedQuestion.targets).length > 0 && (
              <dl className="divide-y divide-border/60 rounded-lg border border-border/75 bg-card">
                {Object.entries(selectedQuestion.targets).map(([role, cols]) => (
                  <div key={role} className="grid grid-cols-[6.5rem_1fr] items-center gap-2 px-3 py-2">
                    <dt className="text-muted-foreground">{formatVariableRoleLabel(role)}</dt>
                    <dd className="flex flex-wrap gap-1">
                      {cols.map((col) => (
                        <code
                          key={`${role}-${col}`}
                          className="rounded border border-border/70 bg-muted/40 px-1.5 py-0.5 font-mono text-[11px] text-foreground"
                        >
                          {col}
                        </code>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            )}

            {/* Study scope */}
            {(Boolean(selectedQuestion.population) || Boolean(selectedQuestion.unit)) && (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {selectedQuestion.population && (
                  <div className="rounded-lg border border-border/75 bg-muted/20 p-3">
                    <div className="font-mono font-semibold text-[10px] text-muted-foreground uppercase tracking-wider">
                      Population
                    </div>
                    <p className="mt-1 text-foreground/90 leading-relaxed">{selectedQuestion.population}</p>
                  </div>
                )}
                {selectedQuestion.unit && (
                  <div className="rounded-lg border border-border/75 bg-muted/20 p-3">
                    <div className="font-mono font-semibold text-[10px] text-muted-foreground uppercase tracking-wider">
                      Unit of analysis
                    </div>
                    <p className="mt-1 text-foreground/90 leading-relaxed">{selectedQuestion.unit}</p>
                  </div>
                )}
              </div>
            )}

            {selectedQuestion.done_when && (
              <div className="rounded-lg border border-border/75 bg-muted/20 px-3 py-2.5">
                <div className="font-mono font-semibold text-[10px] text-muted-foreground uppercase tracking-wider">
                  Completion criteria
                </div>
                <p className="mt-1 text-foreground/90 leading-relaxed">{selectedQuestion.done_when}</p>
              </div>
            )}

            {(selectedQuestion.threats.length > 0 || selectedQuestion.rivals.length > 0) && (
              <div
                className={cn(
                  "grid grid-cols-1 gap-3",
                  selectedQuestion.threats.length > 0 && selectedQuestion.rivals.length > 0 && "sm:grid-cols-2",
                )}
              >
                {selectedQuestion.threats.length > 0 && (
                  <div>
                    <div className="font-medium text-foreground">Threats to validity</div>
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-muted-foreground leading-relaxed">
                      {selectedQuestion.threats.map((t, i) => (
                        <li key={i}>{t}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {selectedQuestion.rivals.length > 0 && (
                  <div>
                    <div className="font-medium text-foreground">Rival explanations</div>
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-muted-foreground leading-relaxed">
                      {selectedQuestion.rivals.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {selectedQuestion.claim_ceiling && (
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 rounded-lg border border-border/75 bg-muted/25 px-3 py-2">
                <span className="font-medium text-foreground">
                  Claim scope: {formatClaimCeiling(selectedQuestion.claim_ceiling)}
                </span>
                {selectedQuestion.claim_ceiling_reasons.length > 0 && (
                  <span className="text-muted-foreground">
                    · {selectedQuestion.claim_ceiling_reasons.map((r) => capitalizeSentence(r)).join("; ")}
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </HswDetailDialog>

      {canWrite && (
        <ProposeQuestionDialog
          open={proposeOpen}
          onOpenChange={setProposeOpen}
          projectId={projectId}
          workspaceId={workspaceId}
        />
      )}
    </div>
  );
}
