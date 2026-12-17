"use client";

import { useState } from "react";

import { BookOpen, ChevronRight } from "lucide-react";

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
import { HswDetailDialog, shortSourceCite } from "./scene-shared";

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
  "< 0": "Negative association expected",
  "> 0": "Positive association expected",
  "!= 0": "Either direction",
  "≈ 0": "Near zero",
};

export function HypothesisScene({
  projectId,
  workspaceId,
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
  const byId = new Map(summary?.hypotheses.map((h) => [h.detail.id, h]));
  const selected = detailId ? byId.get(detailId) : null;
  const index = progress?.hypotheses.findIndex((h) => h.id === detailId) ?? -1;
  const question = summary?.questions.find((q) => q.detail.id === selected?.question_id);
  const evidence = summary?.evidence;
  const link = evidence?.hypothesis_links.find((item) => item.hypothesis_id === detailId);
  const cards = evidence?.verified_literature.filter((card) => link?.verified_source_ids.includes(card.id)) ?? [];

  return (
    <>
      <HswHypothesesTab
        projectId={projectId}
        workspaceId={workspaceId}
        canWrite={canWrite}
        progress={progress}
        choreography={liveAgent}
        liveFeed={liveFeed}
        reducedMotion={reducedMotion}
        detailFor={(id) => (byId.has(id) ? () => setDetailId(id) : undefined)}
      />
      {selected && index >= 0 && (
        <HswDetailDialog
          open
          onOpenChange={(open) => {
            if (!open) setDetailId(null);
          }}
          title={`H${index + 1} · Detail`}
          footer={
            question && (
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
            )
          }
        >
          <p className="font-medium text-sm leading-relaxed [overflow-wrap:anywhere]">{selected.claim}</p>
          {cards.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {cards.map((card) => {
                const source = evidence?.sources.find((s) => s.card?.id === card.id || s.id === card.paper_id);
                return (
                  <Button
                    key={card.id}
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      setDetailId(null);
                      onOpenSynthesis();
                    }}
                  >
                    <BookOpen data-icon="inline-start" />
                    {shortSourceCite(source?.authors, source?.year, card.title)}
                  </Button>
                );
              })}
            </div>
          )}
          <HypothesisDetailBody hyp={selected} anchoredQuestion={question ?? null} />
        </HswDetailDialog>
      )}
    </>
  );
}

function HypothesisDetailBody({
  hyp,
  anchoredQuestion,
}: {
  hyp: HswStudioHypothesis;
  anchoredQuestion: HswStudioQuestion | null;
}) {
  const sesoiText = formatSesoiSummary(hyp.sesoi);
  const lookedLabel = formatLookedLabel(hyp.looked, hyp.look);
  const zone = Array.isArray(hyp.zone)
    ? hyp.zone.map((bound) => bound ?? "Unbounded").join(" to ")
    : typeof hyp.zone === "string"
      ? hyp.zone
      : null;

  return (
    <div className="flex flex-col gap-4 text-[13px] leading-relaxed [overflow-wrap:anywhere]">
      {anchoredQuestion && (
        <div className="rounded-lg border bg-muted/20 p-3">
          <div className="font-mono text-[10px] text-muted-foreground uppercase">Anchored question</div>
          <p className="mt-1 font-medium text-foreground leading-relaxed">{anchoredQuestion.question}</p>
        </div>
      )}

      <dl className="flex flex-col gap-2">
        {Object.entries(hyp.columns).map(
          ([key, fields]) =>
            fields.length > 0 && (
              <div key={key} className="grid grid-cols-[6rem_1fr] gap-2">
                <dt className="text-muted-foreground capitalize">
                  {key === "x" ? "Predictors" : key === "y" ? "Outcome" : key.replace(/_/g, " ")}
                </dt>
                <dd>{fields.join(", ")}</dd>
              </div>
            ),
        )}
      </dl>

      {typeof hyp.chain?.theory === "string" && hyp.chain.theory && (
        <div>
          <h4 className="font-medium">Background</h4>
          <p className="mt-1 text-muted-foreground">{hyp.chain.theory}</p>
        </div>
      )}
      {typeof hyp.chain?.mechanism === "string" && hyp.chain.mechanism && (
        <div>
          <h4 className="font-medium">How it might work</h4>
          <p className="mt-1 text-muted-foreground">{hyp.chain.mechanism}</p>
        </div>
      )}
      {hyp.prediction && (
        <p>
          <strong>Prediction:</strong> {directions[hyp.prediction] ?? hyp.prediction}
        </p>
      )}

      {hyp.rationale.length > 0 && (
        <div>
          <div className="font-medium text-foreground">Reasoning</div>
          <ul className="mt-1 list-disc space-y-1 pl-4 text-muted-foreground leading-relaxed">
            {hyp.rationale.map((line, i) => (
              <li key={i}>{stripInternalIdsFromCopy(line)}</li>
            ))}
          </ul>
        </div>
      )}

      {hyp.test ? (
        <div className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-3">
          <div className="font-medium text-foreground">Test plan</div>
          {hyp.test.quantity && (
            <p className="text-muted-foreground">
              <strong className="text-foreground">Quantity:</strong> {hyp.test.quantity}
            </p>
          )}
          {hyp.test.rows && (
            <p className="text-muted-foreground">
              <strong className="text-foreground">Rows:</strong> {hyp.test.rows}
            </p>
          )}
          {hyp.test.unit && (
            <p className="text-muted-foreground">
              <strong className="text-foreground">Unit:</strong> {hyp.test.unit}
            </p>
          )}
          {hyp.test.supports && (
            <p className="text-teal-800 dark:text-teal-300">
              <strong>Supports:</strong> {hyp.test.supports}
            </p>
          )}
          {hyp.test.refutes && (
            <p className="text-rose-800 dark:text-rose-300">
              <strong>Challenges:</strong> {hyp.test.refutes}
            </p>
          )}
          {hyp.test.undecided && (
            <p className="text-muted-foreground">
              <strong className="text-foreground">Undecided:</strong> {hyp.test.undecided}
            </p>
          )}
          {hyp.test.direction && (
            <p>
              <strong>Direction:</strong> {hyp.test.direction}
            </p>
          )}
          {hyp.test.decision && (
            <p>
              <strong>Decision:</strong> {hyp.test.decision}
            </p>
          )}
          {hyp.test.needs_new_data && (
            <p className="font-medium text-amber-800 dark:text-amber-300">
              Requires new data beyond the current dataset.
            </p>
          )}
        </div>
      ) : (
        <div className="rounded-lg border border-dashed bg-muted/20 p-3 text-muted-foreground">Test plan pending.</div>
      )}

      {hyp.refuted_if && (
        <div>
          <div className="font-medium text-foreground">Refuted if</div>
          <p className="mt-1 text-muted-foreground leading-relaxed">{hyp.refuted_if}</p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="rounded-lg border bg-muted/20 p-3">
          <div className="font-mono text-[10px] text-muted-foreground uppercase">Practical threshold (SESOI)</div>
          <p className="mt-1 font-mono text-foreground">{sesoiText ?? "No threshold recorded"}</p>
          {hyp.sesoi?.source && <p className="mt-0.5 text-muted-foreground">Source: {hyp.sesoi.source}</p>}
        </div>
        {zone && (
          <div className="rounded-lg border bg-muted/20 p-3">
            <div className="font-mono text-[10px] text-muted-foreground uppercase">Zone</div>
            <p className="mt-1 font-mono text-foreground/90">{zone}</p>
          </div>
        )}
      </div>

      {lookedLabel && (
        <div className="text-muted-foreground">
          <strong className="text-foreground">Looked scope:</strong> {lookedLabel}
        </div>
      )}

      {hyp.limits.length > 0 && (
        <div>
          <div className="font-medium text-foreground">Recorded limits</div>
          <ul className="mt-1 list-disc space-y-1 pl-4 text-muted-foreground">
            {hyp.limits.map((lim, i) => (
              <li key={i}>{lim}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
