"use client";

import { RefreshCw, RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { ExploreStep } from "@/lib/api/services/fetch-explore";

import { resolveDetailedExplanationState } from "./explore-explanation";
import { explanationDraftMarkdown, explanationMarkdown, useExplanationDraft } from "./explore-explanation-stream";
import { DraftAnswerText } from "./explore-live-activity";

/** The answer's text and, after it, its detailed explanation, as one text. */
export function dataAnswerMarkdown(takeaway: string | null, explanation: string): string {
  return [takeaway?.trim(), explanation].filter(Boolean).join("\n\n");
}

/**
 * A data answer as one text: its short explanation, then its detailed explanation (result, how it
 * was calculated, why, what it means, caveats), which streams in after it while it is written.
 */
export function DataAnswerText({
  step,
  takeaway,
  fresh = false,
  projectId,
  forcePending = false,
  canExplain = false,
  requesting = false,
  onExplain,
}: {
  step: ExploreStep;
  takeaway: string | null;
  /** Just answered in this tab: the whole text fades in. */
  fresh?: boolean;
  projectId?: string;
  forcePending?: boolean;
  canExplain?: boolean;
  requesting?: boolean;
  onExplain?: () => void;
}) {
  const state = resolveDetailedExplanationState(step, { forcePending });
  const writing = state.kind === "pending";
  const draftJson = useExplanationDraft(projectId, step.session_id, step.id, writing);
  let explanation = "";
  if (state.kind === "ready") explanation = explanationMarkdown(state.detail);
  else if (writing) explanation = explanationDraftMarkdown(draftJson);
  const text = dataAnswerMarkdown(takeaway, explanation);

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {text && <DraftAnswerText text={text} writing={writing} animate={fresh} />}
      {writing && !explanation && (
        <span className="explore-title-shimmer w-fit text-muted-foreground text-xs" aria-live="polite">
          Writing the explanation…
        </span>
      )}
      {state.kind === "failed" && (
        <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
          <span>The detailed explanation could not be written.</span>
          {canExplain && onExplain && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={requesting}
              onClick={onExplain}
              className="h-6 gap-1 px-2"
            >
              <RotateCcw data-icon="inline-start" className="size-3" />
              <span>Retry</span>
            </Button>
          )}
        </div>
      )}
      {state.kind === "ready" && canExplain && onExplain && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={requesting}
          onClick={onExplain}
          className="h-6 w-fit gap-1 px-2 text-[11px] text-muted-foreground hover:text-foreground"
        >
          <RefreshCw data-icon="inline-start" className="size-3" />
          <span>{requesting ? "Rewriting…" : "Rewrite explanation"}</span>
        </Button>
      )}
    </div>
  );
}
