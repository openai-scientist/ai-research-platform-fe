"use client";

import { useState } from "react";

import { ChevronDown, RefreshCw, RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { ExploreStep } from "@/lib/api/services/fetch-explore";

import { resolveDetailedExplanationState } from "./explore-explanation";
import { detailAfter, parsePartialJson, useExplanationDraft } from "./explore-explanation-stream";
import { DraftAnswerText } from "./explore-live-activity";

/** The answer's text and, after it, its detailed explanation, as one text. */
export function dataAnswerMarkdown(takeaway: string | null, explanation: string): string {
  return [takeaway?.trim(), explanation].filter(Boolean).join("\n\n");
}

/**
 * A data answer: its short explanation, then its detailed explanation (how it was calculated, why,
 * what it means, caveats). The details stream in under a new answer and stay open there; an answer
 * read again later starts with the short part, its details one click away.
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
  const [open, setOpen] = useState([fresh, writing].includes(true));
  let explanation = "";
  if (state.kind === "ready") explanation = detailAfter(takeaway, state.detail);
  else if (writing) explanation = detailAfter(takeaway, parsePartialJson(draftJson));
  const foldable = state.kind === "ready" && Boolean(takeaway?.trim()) && Boolean(explanation);
  const shown = open || !foldable;
  const text = dataAnswerMarkdown(takeaway, shown ? explanation : "");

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
      {state.kind === "ready" && (
        <div className="flex flex-wrap items-center gap-1">
          {foldable && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              aria-expanded={open}
              onClick={() => setOpen((current) => !current)}
            >
              {open ? "Hide details" : "Details: how it was calculated, what it means, caveats"}
              <ChevronDown data-icon="inline-end" className={open ? "rotate-180" : undefined} />
            </Button>
          )}
          {shown && canExplain && onExplain && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={requesting}
              onClick={onExplain}
              className="text-muted-foreground hover:text-foreground"
            >
              <RefreshCw data-icon="inline-start" />
              <span>{requesting ? "Rewriting…" : "Rewrite explanation"}</span>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
