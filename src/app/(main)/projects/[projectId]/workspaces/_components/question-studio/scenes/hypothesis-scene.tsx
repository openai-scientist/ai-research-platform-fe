"use client";

import { useState } from "react";

import { cn } from "cn";
import { BookOpen, CheckCircle2, ChevronRight, XCircle } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type {
  HswStudioHypothesis,
  HswStudioQuestion,
  HswStudioSummary,
  QuestionProgressResponse,
} from "@/lib/api/services/hsw";

import type { LiveAgentChoreography } from "../../data-studio/sheet/live-agent-choreography";
import { stripInternalIdsFromCopy } from "../../data-studio/timeline-reducer";
import { HswHypothesesTab } from "../hsw-hypotheses-tab";
import type { HswLiveFeedData } from "../hsw-live-effects";
import { formatVariableRoleLabel, HswDetailDialog, humanizeHswKey, shortSourceCite } from "./scene-shared";

type DetailTab = "overview" | "test";

function formatSesoiSummary(sesoi: HswStudioHypothesis["sesoi"]): string | null {
  if (!sesoi) return null;
  const val = sesoi.value !== null && sesoi.value !== undefined ? String(sesoi.value) : null;
  const metric = sesoi.metric?.trim() || null;
  if (!val && !metric) return null;
  return [val, metric].filter(Boolean).join(" ");
}

function formatLookedLabel(looked: HswStudioHypothesis["looked"], look: string | null): string | null {
  if (typeof looked === "string" && looked.trim()) return looked.trim();
  if (typeof looked === "number" && Number.isFinite(looked)) return `${looked} looks recorded`;
  if (looked === true) return look?.trim() ? `Looked (${look.trim()})` : "Exploratory look recorded";
  if (look?.trim()) return look.trim();
  return null;
}

const directions: Record<string, string> = {
  "< 0": "Negative (< 0)",
  "> 0": "Positive (> 0)",
  "!= 0": "Either direction (!= 0)",
  "≈ 0": "Near zero (≈ 0)",
};

export function HypothesisScene({
  projectId,
  workspaceId,
  storyScope,
  canWrite,
  summary,
  progress,
  liveAgent,
  liveFeed,
  reducedMotion,
  onOpenQuestion,
  onOpenSynthesis,
}: {
  projectId: string;
  workspaceId: string;
  storyScope?: string;
  canWrite: boolean;
  summary: HswStudioSummary | null | undefined;
  progress: QuestionProgressResponse | undefined;
  liveAgent: LiveAgentChoreography | null;
  liveFeed: HswLiveFeedData;
  reducedMotion: boolean;
  onOpenQuestion: () => void;
  onOpenSynthesis: () => void;
}) {
  const [detailId, setDetailId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DetailTab>("overview");
  const byId = new Map(summary?.hypotheses.map((h) => [h.detail.id, h]));
  const selected = detailId ? byId.get(detailId) : null;
  const index = progress?.hypotheses.findIndex((h) => h.id === detailId) ?? -1;
  const question = summary?.questions.find((q) => q.detail.id === selected?.question_id);
  const evidence = summary?.evidence;
  const link = evidence?.hypothesis_links.find((item) => item.hypothesis_id === detailId);
  const cards = evidence?.verified_literature.filter((card) => link?.verified_source_ids.includes(card.id)) ?? [];

  const openDetail = (id: string) => {
    setActiveTab("overview");
    setDetailId(id);
  };

  return (
    <>
      <HswHypothesesTab
        projectId={projectId}
        workspaceId={workspaceId}
        storyScope={storyScope}
        canWrite={canWrite}
        progress={progress}
        choreography={liveAgent}
        liveFeed={liveFeed}
        reducedMotion={reducedMotion}
        detailFor={(id) => (byId.has(id) ? () => openDetail(id) : undefined)}
      />
      {selected && index >= 0 && (
        <HswDetailDialog
          open
          onOpenChange={(open) => {
            if (!open) setDetailId(null);
          }}
          title={
            <span className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-foreground px-1.5 py-0.5 font-mono font-semibold text-background text-xs">
                H{index + 1}
              </span>
              <Badge
                variant="outline"
                className={cn(
                  "h-5 px-2 text-[10.5px]",
                  selected.rival
                    ? "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300"
                    : "border-teal-600/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300",
                )}
              >
                {selected.rival ? "Rival explanation" : "Primary hypothesis"}
              </Badge>
              {selected.prediction && (
                <Badge variant="outline" className="h-5 px-2 font-mono text-[10.5px] text-muted-foreground">
                  {directions[selected.prediction] ?? selected.prediction}
                </Badge>
              )}
            </span>
          }
          description={
            [
              selected.form ? `${humanizeHswKey(selected.form)} form` : null,
              selected.detail.version ? `v${selected.detail.version}` : null,
              selected.test?.needs_new_data ? "Requires new data for confirmation" : null,
            ]
              .filter(Boolean)
              .join(" · ") || undefined
          }
          footer={
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div>
                {question && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setDetailId(null);
                      onOpenQuestion();
                    }}
                  >
                    Linked question <ChevronRight data-icon="inline-end" />
                  </Button>
                )}
              </div>
              <Button type="button" size="sm" variant="outline" onClick={() => setDetailId(null)}>
                Close
              </Button>
            </div>
          }
        >
          {/* Compact Claim + Sources + Variables Header */}
          <div className="flex flex-col gap-3">
            <p className="font-(family-name:--font-lora) font-normal text-[17px] text-foreground leading-snug [overflow-wrap:anywhere]">
              {selected.claim}
            </p>

            {cards.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-0.5 text-[11px] text-muted-foreground">Sources:</span>
                {cards.map((card) => {
                  const source = evidence?.sources.find((s) => s.card?.id === card.id || s.id === card.paper_id);
                  return (
                    <Button
                      key={card.id}
                      type="button"
                      size="xs"
                      variant="outline"
                      className="h-6 px-2 text-[11px]"
                      onClick={() => {
                        setDetailId(null);
                        onOpenSynthesis();
                      }}
                    >
                      <BookOpen data-icon="inline-start" className="size-3" />
                      {shortSourceCite(source?.authors, source?.year, card.title)}
                    </Button>
                  );
                })}
              </div>
            )}

            {/* Variable role chips */}
            {Object.values(selected.columns).some((fields) => fields.length > 0) && (
              <div className="flex flex-wrap gap-1.5 rounded-lg border border-border/75 bg-muted/25 px-3 py-2 text-xs">
                {Object.entries(selected.columns).map(([key, fields]) =>
                  fields.length > 0 ? (
                    <div key={key} className="inline-flex flex-wrap items-center gap-1 pr-2">
                      <span className="text-[11px] text-muted-foreground">{formatVariableRoleLabel(key)}:</span>
                      {fields.map((col) => (
                        <code
                          key={`${key}-${col}`}
                          className="rounded border border-border/70 bg-background px-1.5 py-px font-mono text-[11px] text-foreground"
                        >
                          {col}
                        </code>
                      ))}
                    </div>
                  ) : null,
                )}
              </div>
            )}
          </div>

          {/* 2-Tab Segmented Switcher */}
          <div className="flex items-center gap-1 border-b pb-2" role="tablist" aria-label="Hypothesis detail sections">
            {(
              [
                { id: "overview" as const, label: "Overview & Rationale" },
                { id: "test" as const, label: "Test Plan & Thresholds" },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "cursor-pointer whitespace-nowrap rounded-md px-3 py-1.5 font-medium text-xs transition-colors",
                    active
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <HypothesisDetailBody hyp={selected} anchoredQuestion={question ?? null} tab={activeTab} />
        </HswDetailDialog>
      )}
    </>
  );
}

function HypothesisDetailBody({
  hyp,
  anchoredQuestion,
  tab,
}: {
  hyp: HswStudioHypothesis;
  anchoredQuestion: HswStudioQuestion | null;
  tab: DetailTab;
}) {
  const sesoiText = formatSesoiSummary(hyp.sesoi);
  const lookedLabel = formatLookedLabel(hyp.looked, hyp.look);
  const zone = Array.isArray(hyp.zone)
    ? hyp.zone.map((bound) => bound ?? "Unbounded").join(" to ")
    : typeof hyp.zone === "string"
      ? hyp.zone
      : null;

  const hasTheory = typeof hyp.chain?.theory === "string" && Boolean(hyp.chain.theory.trim());
  const hasMechanism = typeof hyp.chain?.mechanism === "string" && Boolean(hyp.chain.mechanism.trim());

  if (tab === "overview") {
    return (
      <div className="flex flex-col gap-3.5 text-xs leading-relaxed [overflow-wrap:anywhere]">
        {anchoredQuestion && (
          <div className="rounded-r-lg border-amber-500/70 border-l-2 bg-amber-500/[0.05] px-3.5 py-2.5 dark:border-amber-400/70">
            <div className="font-mono font-semibold text-[10px] text-amber-800 uppercase tracking-wider dark:text-amber-300">
              Anchored question
            </div>
            <p className="mt-1 font-medium text-foreground/95 leading-relaxed">{anchoredQuestion.question}</p>
          </div>
        )}

        {(hasTheory || hasMechanism) && (
          <div className={cn("grid grid-cols-1 gap-3", hasTheory && hasMechanism && "sm:grid-cols-2")}>
            {hasTheory && (
              <div className="rounded-lg border border-border/75 bg-muted/20 p-3">
                <h4 className="font-mono font-semibold text-[10px] text-muted-foreground uppercase tracking-wider">
                  Background
                </h4>
                <p className="mt-1.5 text-foreground/90 leading-relaxed">{String(hyp.chain?.theory)}</p>
              </div>
            )}
            {hasMechanism && (
              <div className="rounded-lg border border-border/75 bg-muted/20 p-3">
                <h4 className="font-mono font-semibold text-[10px] text-muted-foreground uppercase tracking-wider">
                  How it might work
                </h4>
                <p className="mt-1.5 text-foreground/90 leading-relaxed">{String(hyp.chain?.mechanism)}</p>
              </div>
            )}
          </div>
        )}

        {hyp.rationale.length > 0 && (
          <div>
            <h4 className="font-medium text-foreground">Reasoning</h4>
            <ul className="mt-1.5 list-disc space-y-1.5 pl-4 text-muted-foreground leading-relaxed">
              {hyp.rationale.map((line, i) => (
                <li key={i}>{stripInternalIdsFromCopy(line)}</li>
              ))}
            </ul>
          </div>
        )}

        {hyp.limits.length > 0 && (
          <div className="border-t pt-3">
            <h4 className="font-medium text-foreground">Recorded limits</h4>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-muted-foreground">
              {hyp.limits.map((lim, i) => (
                <li key={i}>{lim}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3.5 text-xs leading-relaxed [overflow-wrap:anywhere]">
      {/* Thresholds & Scope tiles */}
      <div className={cn("grid grid-cols-1 gap-2.5", (zone || lookedLabel) && "sm:grid-cols-2")}>
        <div className="rounded-lg border border-border/75 bg-muted/20 p-3">
          <div className="font-mono font-semibold text-[10px] text-muted-foreground uppercase tracking-wider">
            Smallest effect that matters
          </div>
          <p className="mt-1 font-mono font-medium text-foreground">{sesoiText ?? "Threshold pending design"}</p>
          {hyp.sesoi?.source && (
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Source: {stripInternalIdsFromCopy(hyp.sesoi.source)}
            </p>
          )}
        </div>
        {(zone || lookedLabel) && (
          <div className="rounded-lg border border-border/75 bg-muted/20 p-3">
            <div className="font-mono font-semibold text-[10px] text-muted-foreground uppercase tracking-wider">
              {zone ? "Zone" : "Looked scope"}
            </div>
            <p className="mt-1 font-mono text-foreground/90">{zone ?? lookedLabel}</p>
            {zone && lookedLabel && <p className="mt-0.5 text-[11px] text-muted-foreground">{lookedLabel}</p>}
          </div>
        )}
      </div>

      {/* Test specification */}
      {hyp.test ? (
        <div className="flex flex-col gap-3">
          {(Boolean(hyp.test.quantity) ||
            Boolean(hyp.test.rows) ||
            Boolean(hyp.test.unit) ||
            Boolean(hyp.test.direction) ||
            Boolean(hyp.test.decision)) && (
            <dl className="divide-y divide-border/60 rounded-lg border border-border/75 bg-card">
              {hyp.test.quantity && (
                <div className="grid grid-cols-[5.5rem_1fr] gap-2 px-3 py-2">
                  <dt className="text-muted-foreground">Quantity</dt>
                  <dd className="text-foreground/95">{hyp.test.quantity}</dd>
                </div>
              )}
              {hyp.test.rows && (
                <div className="grid grid-cols-[5.5rem_1fr] gap-2 px-3 py-2">
                  <dt className="text-muted-foreground">Rows</dt>
                  <dd className="text-foreground/95">{hyp.test.rows}</dd>
                </div>
              )}
              {hyp.test.unit && (
                <div className="grid grid-cols-[5.5rem_1fr] gap-2 px-3 py-2">
                  <dt className="text-muted-foreground">Unit</dt>
                  <dd className="text-foreground/95">{hyp.test.unit}</dd>
                </div>
              )}
              {hyp.test.direction && (
                <div className="grid grid-cols-[5.5rem_1fr] gap-2 px-3 py-2">
                  <dt className="text-muted-foreground">Direction</dt>
                  <dd className="text-foreground/95">{hyp.test.direction}</dd>
                </div>
              )}
              {hyp.test.decision && (
                <div className="grid grid-cols-[5.5rem_1fr] gap-2 px-3 py-2">
                  <dt className="text-muted-foreground">Decision</dt>
                  <dd className="text-foreground/95">{hyp.test.decision}</dd>
                </div>
              )}
            </dl>
          )}

          {(Boolean(hyp.test.supports) || Boolean(hyp.test.refutes)) && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {hyp.test.supports && (
                <div className="rounded-lg border border-teal-600/25 bg-teal-500/[0.05] p-3 dark:border-teal-400/25">
                  <div className="inline-flex items-center gap-1 font-mono font-semibold text-[10px] text-teal-800 uppercase tracking-wider dark:text-teal-300">
                    <CheckCircle2 className="size-3" aria-hidden />
                    Supports
                  </div>
                  <p className="mt-1 text-foreground/90 leading-relaxed">{hyp.test.supports}</p>
                </div>
              )}
              {hyp.test.refutes && (
                <div className="rounded-lg border border-rose-600/25 bg-rose-500/[0.045] p-3 dark:border-rose-400/25">
                  <div className="inline-flex items-center gap-1 font-mono font-semibold text-[10px] text-rose-800 uppercase tracking-wider dark:text-rose-300">
                    <XCircle className="size-3" aria-hidden />
                    Challenges
                  </div>
                  <p className="mt-1 text-foreground/90 leading-relaxed">{hyp.test.refutes}</p>
                </div>
              )}
            </div>
          )}

          {hyp.test.undecided && (
            <div className="rounded-lg border border-border/75 bg-muted/20 px-3 py-2 text-muted-foreground">
              <strong className="font-medium text-foreground">Undecided:</strong> {hyp.test.undecided}
            </div>
          )}

          {hyp.test.needs_new_data && (
            <p className="font-medium text-amber-800 dark:text-amber-300">
              Requires independent new data beyond the current dataset for confirmation.
            </p>
          )}
        </div>
      ) : (
        <div className="rounded-lg border border-dashed bg-muted/20 p-3 text-muted-foreground">Test plan pending.</div>
      )}

      {hyp.refuted_if && (
        <div className="rounded-r-lg border-rose-500/60 border-l-2 bg-rose-500/[0.04] px-3 py-2 dark:border-rose-400/60">
          <div className="font-mono font-semibold text-[10px] text-rose-800 uppercase tracking-wider dark:text-rose-300">
            Refuted if
          </div>
          <p className="mt-1 text-foreground/90 leading-relaxed">{hyp.refuted_if}</p>
        </div>
      )}
    </div>
  );
}
