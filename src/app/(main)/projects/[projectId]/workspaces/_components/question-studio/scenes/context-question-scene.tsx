"use client";

import { useMemo, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { Check, ChevronRight, Lock } from "lucide-react";
import { toast } from "sonner";

import { GlossaryTerm } from "@/components/glossary-term";
import { RunAnswerNotice, useRunAnswerGate } from "@/components/run-answer-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { invalidateHswWorkspace, useHswMutationScope } from "@/hooks/use-hsw-workflow";
import {
  type HswStudioHypothesis,
  type HswStudioQuestion,
  type HswStudioSummary,
  hswApi,
} from "@/lib/api/services/hsw";

import type { LiveAgentChoreography } from "../../data-studio/sheet/live-agent-choreography";
import { StoryNarratorBar, StoryReplayButton, useGuidedStory } from "../../data-studio/sheet/result-story";
import { stripInternalIdsFromCopy, summarizeQuestionRefs } from "../../data-studio/timeline-reducer";
import { WorkspaceAskButton } from "../../workspace-ask";
import { ConfirmedDecisionsStrip, type HswLiveFeedData, LiveResultTicker, LiveScanBeam } from "../hsw-live-effects";
import { PinDataCardDialog } from "../pin-data-card-dialog";
import { ethicsStatus } from "../plain-copy";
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
  storyScope,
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
  storyScope?: string;
  canWrite: boolean;
  summary: HswStudioSummary | null | undefined;
  liveAgent?: LiveAgentChoreography | null;
  liveFeed?: HswLiveFeedData | null;
  reducedMotion?: boolean;
  onInspectDataCard: () => void;
  onPinnedDataCard?: (sourceName: string) => void;
}) {
  const [contextDetailOpen, setContextDetailOpen] = useState(false);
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
  const ethics = ethicsStatus(review);
  const ethicsText = !ethics
    ? null
    : ethics.needed
      ? `${ethicsReviewed}/${ethicsItems.length} ethics questions`
      : "No ethics review needed";
  const ethicsWarnings = review?.ethics?.warnings ?? [];
  const domainLabel = formatDomainLabel(ctx?.domain);
  const constraints = data?.constraints ?? [];
  const isPinned = (data?.pin_status ?? "").toLowerCase() === "pinned" || Boolean(data?.version);

  const hasContextData = Boolean(objective || isPinned || fields.length > 0 || ethicsItems.length > 0);
  const contextStory = useGuidedStory({
    scopeKey: `${storyScope ?? workspaceId}:context`,
    total: hasContextData ? 4 : 0,
    beatsPerItem: 2,
    beatMs: 520,
    isLive: Boolean(liveAgent?.working) && hasContextData,
    reducedMotion,
    signature: `ctx:${Boolean(objective)}:${totalRows ?? 0}:${sealedRows ?? 0}:${fields.length}:${ethicsReviewed}`,
    scrollBlock: "nearest",
  });

  const blockState = (idx: number) => {
    const st = contextStory.itemState(idx);
    const waiting = contextStory.playing && st === "waiting";
    const reading = contextStory.playing && st === "active" && contextStory.beat === 0;
    const settled = !contextStory.playing || st === "done" || (st === "active" && contextStory.beat >= 1);
    return { st, waiting, reading, settled };
  };

  const b0 = blockState(0);
  const b1 = blockState(1);
  const b2 = blockState(2);
  const b3 = blockState(3);

  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      {liveAgent?.working && (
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
          {!objective && liveAgent?.working ? (
            <div className="mt-1.5 flex flex-col gap-1.5">
              <Skeleton className="h-5 w-3/4 rounded" />
              <Skeleton className="h-3.5 w-1/2 rounded" />
            </div>
          ) : (
            <p
              className={cn(
                "mt-1 font-(family-name:--font-lora) font-normal text-foreground leading-snug",
                objective.length > 160 ? "text-base" : "text-[19px]",
              )}
            >
              {objective || "No study objective recorded yet."}
            </p>
          )}
          {scope && <p className="mt-1 text-muted-foreground text-xs leading-relaxed">{scope}</p>}
          {liveAgent?.working && liveFeed && (
            <ConfirmedDecisionsStrip facts={liveFeed.confirmedFacts} reducedMotion={reducedMotion} />
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <StoryReplayButton story={contextStory} label="Replay framing" />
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

      {contextStory.playing && (
        <StoryNarratorBar story={contextStory} className="rounded-xl border border-sky-500/25">
          {contextStory.activeIndex === 0 &&
            (contextStory.beat === 0 ? (
              <>Reading pinned dataset schema &amp; row counts…</>
            ) : (
              <>
                <strong>{isPinned ? "Pinned dataset" : "Dataset source"}</strong>:{" "}
                {totalRows !== null ? `${formatMaybeInt(totalRows)} rows` : isPinned ? "Pinned" : "Not pinned"}
                {fields.length > 0 ? ` · ${fields.length} columns` : ""}
              </>
            ))}
          {contextStory.activeIndex === 1 &&
            (contextStory.beat === 0 ? (
              <>Verifying holdout protection &amp; exploration split…</>
            ) : (
              <>
                <strong>
                  <GlossaryTerm term="holdout">Holdout protection</GlossaryTerm>
                </strong>
                :{" "}
                {sealedRows !== null && sealedRows > 0 ? (
                  `${formatMaybeInt(sealedRows)} kept aside${sealedPct !== null ? ` (${sealedPct}%)` : ""}${data?.holdout.opened ? ", already read by a test" : ""}`
                ) : (
                  <GlossaryTerm term="explorationOnly">Exploration only</GlossaryTerm>
                )}
              </>
            ))}
          {contextStory.activeIndex === 2 &&
            (contextStory.beat === 0 ? (
              <>Checking ethics safeguards &amp; study domain…</>
            ) : (
              <>
                <strong>Governance</strong>: {ethicsText ?? domainLabel}
              </>
            ))}
          {contextStory.activeIndex === 3 &&
            (contextStory.beat === 0 ? (
              <>Binding inherited column roles &amp; safeguards…</>
            ) : (
              <>
                <strong>Inherited data contract</strong>: {fields.length} column roles ·{" "}
                {formatClaimCeiling(ctx?.claim_ceiling, data?.readiness)}
              </>
            ))}
        </StoryNarratorBar>
      )}

      {/* 2. 3-column Facts Band (honest counts only, never inventing 80/20) */}
      <div className="grid grid-cols-1 gap-3 @xl:grid-cols-3">
        {/* Data card fact */}
        <div
          ref={contextStory.bindItem(0)}
          className={cn(
            "flex flex-col gap-1 rounded-xl border border-border/80 bg-card p-4 transition-all duration-300",
            b0.waiting && "opacity-35",
            b0.reading && "border-sky-500/45 bg-sky-500/[0.045] ring-1 ring-sky-500/25",
          )}
        >
          <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">
            {isPinned ? "Pinned dataset" : "Dataset source"}
          </span>
          <span className="font-heading font-semibold text-base text-foreground tabular-nums">
            {b0.settled
              ? totalRows !== null
                ? `${formatMaybeInt(totalRows)} rows`
                : isPinned
                  ? "Pinned"
                  : "Not pinned"
              : "Reading…"}
          </span>
          <span
            className={cn(
              "font-mono text-[11px] text-muted-foreground transition-opacity duration-300 [overflow-wrap:anywhere]",
              !b0.settled && "opacity-40",
            )}
          >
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
        <div
          ref={contextStory.bindItem(1)}
          className={cn(
            "flex flex-col gap-1.5 rounded-xl border border-border/80 bg-card p-4 transition-all duration-300",
            b1.waiting && "opacity-35",
            b1.reading && "border-sky-500/45 bg-sky-500/[0.045] ring-1 ring-sky-500/25",
          )}
        >
          <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">
            Holdout protection
          </span>
          <span className="font-heading font-semibold text-base text-foreground tabular-nums">
            {b1.settled ? (
              sealedRows !== null && sealedRows > 0 ? (
                `${formatMaybeInt(sealedRows)} kept aside${sealedPct !== null ? ` · ${sealedPct}%` : ""}${data?.holdout.opened ? " · already read" : ""}`
              ) : data?.readiness?.toLowerCase().includes("explor") ? (
                <GlossaryTerm term="explorationOnly">Exploration only</GlossaryTerm>
              ) : (
                "Not recorded"
              )
            ) : (
              "Checking seal…"
            )}
          </span>
          {sealedPct !== null && (
            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
              <div
                className="h-full bg-teal-600/80 transition-[width] duration-500 dark:bg-teal-400/80"
                style={{ width: b1.settled ? `${100 - sealedPct}%` : "0%" }}
              />
              <div
                className="h-full bg-amber-500/80 transition-[width] duration-500 dark:bg-amber-400/80"
                style={{ width: b1.settled ? `${sealedPct}%` : "0%" }}
              />
            </div>
          )}
          <span
            className={cn(
              "font-mono text-[11px] text-muted-foreground tabular-nums transition-opacity duration-300",
              !b1.settled && "opacity-40",
            )}
          >
            {explorationRows !== null
              ? `${formatMaybeInt(explorationRows)} available for exploration`
              : data?.holdout?.late_seal
                ? "Sealed after initial looks"
                : "Holdout counts come from pinned Data Card"}
          </span>
        </div>

        {/* Governance & Domain fact */}
        <div
          ref={contextStory.bindItem(2)}
          className={cn(
            "flex flex-col gap-1 rounded-xl border border-border/80 bg-card p-4 transition-all duration-300",
            b2.waiting && "opacity-35",
            b2.reading && "border-sky-500/45 bg-sky-500/[0.045] ring-1 ring-sky-500/25",
          )}
        >
          <span className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">Governance</span>
          <span className="font-heading font-semibold text-base text-foreground tabular-nums">
            {b2.settled ? (ethicsText ?? domainLabel) : "Reviewing…"}
          </span>
          <span
            className={cn(
              "text-[11px] text-muted-foreground transition-opacity duration-300 [overflow-wrap:anywhere]",
              !b2.settled && "opacity-40",
            )}
          >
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
      <div ref={contextStory.bindItem(3)} className={cn("transition-opacity duration-300", b3.waiting && "opacity-35")}>
        <HswSection
          ariaLabel="Inherited data contract"
          title="Inherited data contract"
          className={cn(b3.reading && "border-sky-500/45 ring-1 ring-sky-500/25")}
          action={
            <>
              {canWrite && !isPinned && (
                <Button type="button" size="xs" className="h-7 gap-1" onClick={() => setPinDialogOpen(true)}>
                  <Lock data-icon="inline-start" className="size-3" />
                  Pin Data Card
                </Button>
              )}
              <WorkspaceAskButton
                focus={{
                  kind: "limitation",
                  label: "Inherited data contract",
                  detail: `Claim ceiling: ${formatClaimCeiling(ctx?.claim_ceiling, data?.readiness)}`,
                }}
              />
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
            <div className={cn("flex flex-wrap gap-1.5 transition-opacity duration-300", !b3.settled && "opacity-45")}>
              {fields.map((f) => (
                <Badge
                  key={f.name}
                  variant="outline"
                  title={
                    f.name === groupCol
                      ? "Rows with the same value stay on one side of every split. It is not the group the question compares."
                      : undefined
                  }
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
                    ? " · Split key"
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
      </div>

      {/* Context Detail Modal */}
      <HswDetailDialog
        open={contextDetailOpen}
        onOpenChange={setContextDetailOpen}
        title="Study context & decision criteria"
        description={`${domainLabel} · ${formatClaimCeiling(ctx?.claim_ceiling, data?.readiness)}`}
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            <WorkspaceAskButton
              focus={{ kind: "phase", label: "Study context & decision criteria", detail: domainLabel }}
              onAsked={() => setContextDetailOpen(false)}
            />
            <Button type="button" size="sm" variant="outline" onClick={() => setContextDetailOpen(false)}>
              Close
            </Button>
          </div>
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
              <div className="font-medium text-foreground">
                <GlossaryTerm term="ceiling">Claim ceiling</GlossaryTerm> reasons
              </div>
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

      {canWrite && (
        <PinDataCardDialog
          open={pinDialogOpen}
          onOpenChange={setPinDialogOpen}
          projectId={projectId}
          workspaceId={workspaceId}
          objective={ctx?.objective}
          onPinned={onPinnedDataCard}
        />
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
  storyScope,
  canWrite,
  summary,
  liveAgent,
  liveFeed = null,
  reducedMotion = false,
  onOpenHypotheses,
}: {
  projectId: string;
  workspaceId: string;
  storyScope?: string;
  canWrite: boolean;
  summary: HswStudioSummary | null | undefined;
  liveAgent?: LiveAgentChoreography | null;
  liveFeed?: HswLiveFeedData | null;
  reducedMotion?: boolean;
  onOpenHypotheses: () => void;
}) {
  const queryClient = useQueryClient();
  const gate = useRunAnswerGate();
  const { runId, reportError } = useHswMutationScope(projectId, workspaceId);
  const [selectedQuestion, setSelectedQuestion] = useState<HswStudioQuestion | null>(null);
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
      // A record behind the question is counted by its kind: its id says nothing to a reader.
      for (const label of summarizeQuestionRefs(focusQuestion.signals)) add(label.replace(/^(?:column|doc): /, ""));
    }
    if (out.length === 0 && dataRoles) {
      for (const col of Object.keys(dataRoles).slice(0, 6)) add(col);
    }
    return out.slice(0, 6);
  }, [focusQuestion, dataRoles]);

  const handleChoosePrimary = async (q: HswStudioQuestion) => {
    if (!canWrite || choosingId) return;
    if (!(await gate.confirm("the primary research question"))) return;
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

  const guided = useGuidedStory({
    scopeKey: `${storyScope ?? workspaceId}:question`,
    total: questions.length,
    beatsPerItem: 2,
    beatMs: 620,
    isLive: Boolean(liveAgent?.working) && questions.length > 0,
    reducedMotion,
    signature: `q:${questions.map((q) => `${q.detail.id}:${q.role}`).join("|")}`,
    scrollBlock: "center",
  });
  const activeQuestion = guided.playing ? (questions[guided.activeIndex] ?? null) : null;
  const focusIsActive = Boolean(
    activeQuestion && focusQuestion && activeQuestion.detail.id === focusQuestion.detail.id,
  );

  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      {liveAgent?.working && (
        <LiveResultTicker choreography={liveAgent} liveFeed={liveFeed} reducedMotion={reducedMotion} />
      )}

      {/* 1. Visual Research Flow: Signals -> Primary Question -> Linked Hypotheses */}
      <HswSection
        ariaLabel="From signals to hypotheses"
        title="From signals to hypotheses"
        subtitle={`${flowSignals.length} signals · ${questions.length} ${questions.length === 1 ? "question" : "questions"} · ${hypotheses.length} ${hypotheses.length === 1 ? "hypothesis" : "hypotheses"}`}
        className={cn(liveAgent?.working && "border-sky-500/40 ring-1 ring-sky-500/15")}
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
                "flex min-w-0 cursor-pointer flex-col gap-2 rounded-xl border p-4 text-left transition-all duration-300",
                focusIsActive
                  ? "border-sky-500/55 bg-sky-500/[0.06] ring-1 ring-sky-500/30"
                  : focusQuestion.role === "primary"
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
              <p className="font-(family-name:--font-lora) font-normal text-[17px] text-foreground leading-snug [overflow-wrap:anywhere]">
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
        ) : liveAgent?.working ? (
          <div className="grid grid-cols-1 items-center gap-3 rounded-xl bg-muted/25 p-3.5 @2xl:grid-cols-[minmax(0,1fr)_2.5rem_minmax(0,1.9fr)_2.5rem_minmax(0,1.4fr)] @2xl:gap-0">
            <div className="flex flex-wrap gap-1.5 @2xl:flex-col">
              {flowSignals.length > 0
                ? flowSignals.map((sig) => (
                    <div
                      key={sig}
                      className="truncate rounded-lg border border-border/80 bg-background px-2.5 py-1.5 font-mono text-[11px] text-foreground/90"
                    >
                      {sig}
                    </div>
                  ))
                : ["s1", "s2", "s3"].map((k) => <Skeleton key={k} className="h-7 w-full rounded-lg" />)}
            </div>
            <FlowWires count={Math.max(1, flowSignals.length || 3)} direction="in" />
            <div className="flex flex-col gap-2 rounded-xl border border-sky-500/35 bg-background p-4">
              <div className="flex items-center gap-2">
                <Skeleton className="h-5 w-16 rounded-full" />
                <Skeleton className="h-4 w-20 rounded" />
              </div>
              <Skeleton className="h-4 w-11/12 rounded" />
              <Skeleton className="h-4 w-3/4 rounded" />
            </div>
            <FlowWires count={2} direction="out" />
            <div className="flex flex-col gap-2">
              <Skeleton className="h-12 w-full rounded-lg" />
              <Skeleton className="h-12 w-full rounded-lg" />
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
        action={<StoryReplayButton story={guided} label="Replay" />}
      >
        <StoryNarratorBar story={guided}>
          {activeQuestion &&
            (guided.beat === 0 ? (
              <>
                Evaluating candidate{" "}
                <strong>
                  Q{guided.activeIndex + 1} · {humanizeHswKey(activeQuestion.family)}
                </strong>
                …
              </>
            ) : (
              <>
                <strong>Q{guided.activeIndex + 1}</strong> →{" "}
                {activeQuestion.role === "primary" ? "Selected as primary question" : "Kept as alternative direction"}
              </>
            ))}
        </StoryNarratorBar>
        {canWrite && questions.length > 0 && <RunAnswerNotice className="border-border/70 border-b px-4 py-2" />}
        {questions.length === 0 && !liveAgent?.working ? (
          <div className="px-4 py-8 text-center text-muted-foreground text-xs">
            The agent will propose questions using your study brief.
          </div>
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
                {questions.map((q, idx) => {
                  const isPrimary = q.role === "primary";
                  const rationale = q.rationale || q.rationale_display;
                  const gState = guided.itemState(idx);
                  const isWaiting = guided.playing && gState === "waiting";
                  const isActive = guided.playing && gState === "active";
                  const showVerdict = !guided.playing || gState === "done" || (isActive && guided.beat >= 1);
                  return (
                    <TableRow
                      key={`${q.detail.id}-v${q.detail.version}`}
                      ref={guided.bindItem(idx)}
                      onClick={() => setSelectedQuestion(q)}
                      className={cn(
                        "cursor-pointer border-border/60 transition-all duration-300 hover:bg-muted/25 @max-3xl:flex @max-3xl:flex-wrap @max-3xl:items-center @max-3xl:gap-2 @max-3xl:px-4 @max-3xl:py-3 @max-3xl:[&>td]:p-0",
                        isWaiting && "opacity-35",
                        isActive && "bg-sky-500/[0.06] ring-1 ring-inset ring-sky-500/35",
                      )}
                    >
                      <TableCell className="whitespace-normal py-3 pl-4 leading-relaxed [overflow-wrap:anywhere] @max-3xl:basis-full">
                        <div className="font-medium text-foreground">{q.question || q.title}</div>
                        {rationale && (
                          <p
                            className={cn(
                              "mt-1 text-muted-foreground transition-opacity duration-300",
                              !showVerdict && "opacity-45",
                            )}
                          >
                            {rationale}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="py-3 font-mono text-[11px] text-muted-foreground capitalize">
                        {humanizeHswKey(q.family)}
                      </TableCell>
                      <TableCell className="py-3">
                        {showVerdict ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant="outline"
                              className={cn(
                                "h-5 px-2 text-[10.5px] transition-transform duration-200",
                                isActive && guided.beat === 1 && "scale-105",
                                isPrimary
                                  ? "border-teal-600/35 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                                  : "border-border bg-muted/40 text-muted-foreground",
                              )}
                            >
                              {isPrimary ? "Primary" : "Alternative"}
                            </Badge>
                            <WorkspaceAskButton
                              focus={{
                                kind: "question",
                                label: q.question || q.title,
                                detail: humanizeHswKey(q.family),
                              }}
                            />
                          </div>
                        ) : (
                          <span className="inline-flex h-5 items-center rounded-full border border-sky-500/35 bg-sky-500/10 px-2 font-mono text-[10px] text-sky-800 dark:text-sky-200">
                            {isActive ? "Evaluating…" : "Pending"}
                          </span>
                        )}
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
                {liveAgent?.working && questions.length < 4 && (
                  <TableRow
                    key={`ghost-q-${questions.length}`}
                    className="border-sky-500/20 bg-sky-500/[0.03] hover:bg-sky-500/[0.03]"
                  >
                    <TableCell className="py-3 pl-4">
                      <div className="flex flex-col gap-1.5">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-foreground/90 px-1.5 py-px font-mono font-semibold text-[10px] text-background">
                            Q{questions.length + 1}
                          </span>
                          <Skeleton className="h-3.5 w-3/4 rounded" />
                        </div>
                        <Skeleton className="h-3 w-1/2 rounded opacity-70" />
                      </div>
                    </TableCell>
                    <TableCell className="py-3">
                      <Skeleton className="h-4 w-16 rounded" />
                    </TableCell>
                    <TableCell className="py-3">
                      <span className="inline-flex h-5 items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/10 px-2 font-medium text-[10.5px] text-sky-800 dark:text-sky-300">
                        <span
                          className={cn("size-1.5 rounded-full bg-sky-500", !reducedMotion && "animate-pulse")}
                          aria-hidden
                        />
                        Drafting…
                      </span>
                    </TableCell>
                    <TableCell className="py-3 pr-4 text-right">
                      <Skeleton className="ml-auto h-6 w-14 rounded-md" />
                    </TableCell>
                  </TableRow>
                )}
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
                  onClick={async () => {
                    // cancelled: the question stays open
                    if (!(await gate.confirm("the primary research question"))) return;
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
              <p className="font-(family-name:--font-lora) font-normal text-[17px] text-foreground leading-snug">
                {selectedQuestion.question}
              </p>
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
    </div>
  );
}
