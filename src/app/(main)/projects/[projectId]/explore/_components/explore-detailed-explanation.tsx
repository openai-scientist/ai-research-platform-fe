"use client";

import { useMemo, useState } from "react";

import { cn } from "cn";
import { BookOpen, ChevronRight, Code2, Info, RefreshCw, RotateCcw } from "lucide-react";
import Markdown, { type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkMath from "remark-math";

import "katex/dist/katex.min.css";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { ExploreExplanationMethodStep, ExploreStep } from "@/lib/api/services/fetch-explore";

import {
  countCodeLines,
  createInitialExplanationOpenState,
  DEFAULT_EXPLANATION_LOCALE,
  type ExplanationLocale,
  type ExplanationSectionKey,
  formatCodeLinesLabel,
  getExplanationCopy,
  normalizeCodeLineRange,
  normalizeMethodSteps,
  parseFormulaDisplay,
  resolveDetailedExplanationState,
} from "./explore-explanation";
import { explanationDraftMarkdown, useExplanationDraft } from "./explore-explanation-stream";
import { DraftAnswerText } from "./explore-live-activity";
import { ExploreInlineMarkdown, ExploreMarkdown } from "./explore-rich-text";
import { WorkingNode } from "./working-node";

import "../../workspaces/_components/data-studio/rail.css";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

const FORMULA_MD_COMPONENTS: Components = {
  p: ({ children }) => <span className="block">{children}</span>,
};

const FORMULA_REHYPE_PLUGINS: [typeof rehypeKatex, Record<string, unknown>][] = [
  [rehypeKatex, { trust: false, strict: "ignore", throwOnError: false, maxExpand: 1000 }],
];

function FormulaDisplay({ formula }: { readonly formula: string }) {
  const parsed = useMemo(() => parseFormulaDisplay(formula), [formula]);
  if (!parsed) return null;

  return (
    <span className="block max-w-full overflow-x-auto rounded-md bg-muted/55 px-2.5 py-1.5 text-foreground/95 ring-1 ring-border/70">
      {parsed.mode === "katex" ? (
        <span className="inline-block max-w-full text-[13px] leading-snug">
          <Markdown
            skipHtml
            remarkPlugins={[remarkMath]}
            rehypePlugins={FORMULA_REHYPE_PLUGINS}
            components={FORMULA_MD_COMPONENTS}
          >
            {`$${parsed.source.replace(/\r?\n/g, " ")}$`}
          </Markdown>
        </span>
      ) : (
        <code className="wrap-break-word block whitespace-pre-wrap font-mono text-[12px] leading-relaxed">
          {parsed.source}
        </code>
      )}
    </span>
  );
}

function MethodStepItem({
  index,
  stepItem,
  maxCodeLine,
  hasCode,
  locale,
  onOpenCodeLines,
}: {
  index: number;
  stepItem: ExploreExplanationMethodStep;
  maxCodeLine: number;
  hasCode: boolean;
  locale: ExplanationLocale;
  onOpenCodeLines?: (range: [number, number]) => void;
}) {
  const copy = getExplanationCopy(locale);
  const codeRange = useMemo(
    () => (hasCode ? normalizeCodeLineRange(stepItem.code_lines, maxCodeLine) : null),
    [hasCode, maxCodeLine, stepItem.code_lines],
  );
  const clickable = Boolean(codeRange && onOpenCodeLines);
  const rangeLabel = codeRange ? formatCodeLinesLabel(codeRange, locale) : null;
  const detailText = stepItem.detail.trim();
  const titleText = stepItem.title.trim();

  if (clickable && codeRange && onOpenCodeLines) {
    return (
      <li className="min-w-0">
        <button
          type="button"
          onClick={() => onOpenCodeLines(codeRange)}
          aria-label={`${titleText || `Step ${index + 1}`} — ${copy.openCodeAriaPrefix} ${rangeLabel}`}
          className={cn(
            "group/step flex w-full min-w-0 cursor-pointer items-start gap-2.5 rounded-lg p-2 text-left ring-1 ring-transparent transition-colors hover:bg-muted/55 hover:ring-border",
            FOCUS,
          )}
        >
          <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-muted font-medium font-mono text-[11px] text-muted-foreground tabular-nums group-hover/step:bg-primary/15 group-hover/step:text-foreground">
            {index + 1}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
              {titleText && (
                <span className="wrap-break-word min-w-0 font-medium text-foreground text-xs leading-snug">
                  <ExploreInlineMarkdown text={titleText} />
                </span>
              )}
              {rangeLabel && (
                <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-muted px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground tabular-nums ring-1 ring-border/70 transition-colors group-hover/step:bg-background group-hover/step:text-foreground">
                  <Code2 className="size-3 shrink-0" aria-hidden="true" />
                  <span>{rangeLabel}</span>
                </span>
              )}
            </span>
            {detailText && (
              <span className="wrap-break-word block min-w-0 text-muted-foreground text-xs leading-relaxed">
                <ExploreInlineMarkdown text={detailText} />
              </span>
            )}
            {stepItem.formula && <FormulaDisplay formula={stepItem.formula} />}
          </span>
        </button>
      </li>
    );
  }

  return (
    <li className="flex min-w-0 items-start gap-2.5 rounded-lg p-2">
      <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-muted font-medium font-mono text-[11px] text-muted-foreground tabular-nums">
        {index + 1}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {titleText && (
          <div className="wrap-break-word min-w-0 font-medium text-foreground text-xs leading-snug">
            <ExploreInlineMarkdown text={titleText} />
          </div>
        )}
        {detailText && <ExploreMarkdown text={detailText} className="text-muted-foreground text-xs" />}
        {stepItem.formula && <FormulaDisplay formula={stepItem.formula} />}
      </div>
    </li>
  );
}

/**
 * Collapsible `"Detailed explanation"` block rendered below an answer's short explanation lead:
 * - Absent fields -> renders nothing (defensive until backend lands)
 * - `pending` -> `"Writing detailed explanation…"` with the existing `WorkingNode` loader
 * - `failed` -> quiet muted note + `"Retry"` action (hidden on 404 or read-only)
 * - `ready` -> five titled collapsible sections (`Result` and `What it means` open by default) +
 *   small `"Rewrite explanation"` action
 * - Defaults to `variant="flat"` (hairline section dividers, no outer card box) to avoid nested card clutter.
 */
export function DetailedExplanationBlock({
  step,
  canExplain = false,
  explainAvailable = true,
  forcePending = false,
  requesting = false,
  locale = DEFAULT_EXPLANATION_LOCALE,
  variant = "flat",
  initialOpenSections,
  projectId,
  onExplain,
  onOpenCodeLines,
}: {
  step: Pick<ExploreStep, "id" | "kind" | "status" | "code" | "explanation_status" | "explanation_detail"> & {
    session_id?: string;
  };
  /** Follow the explanation as the model writes it while it is pending. */
  projectId?: string;
  canExplain?: boolean;
  explainAvailable?: boolean;
  forcePending?: boolean;
  requesting?: boolean;
  locale?: ExplanationLocale;
  variant?: "flat" | "card";
  initialOpenSections?: Partial<Record<ExplanationSectionKey, boolean>>;
  onExplain?: () => void;
  onOpenCodeLines?: (range: [number, number]) => void;
}) {
  const [openSections, setOpenSections] = useState<Record<ExplanationSectionKey, boolean>>(() => ({
    ...createInitialExplanationOpenState(),
    ...initialOpenSections,
  }));

  const viewState = useMemo(() => resolveDetailedExplanationState(step, { forcePending }), [forcePending, step]);
  const copy = getExplanationCopy(locale);
  const maxCodeLine = useMemo(() => countCodeLines(step.code), [step.code]);
  const hasCode = maxCodeLine > 0;
  const draftJson = useExplanationDraft(projectId, step.session_id, step.id, viewState.kind === "pending");
  const draft = useMemo(() => explanationDraftMarkdown(draftJson, copy.sections), [draftJson, copy.sections]);

  if (viewState.kind === "hidden") {
    return null;
  }

  const showExplainAction = Boolean(canExplain && explainAvailable && onExplain);
  const isCard = variant === "card";

  return (
    <section
      aria-label={copy.blockTitle}
      data-explanation-variant={variant}
      className={cn(
        "flex min-w-0 flex-col",
        isCard ? "overflow-hidden rounded-xl bg-muted/20 ring-1 ring-border/75" : "border-border/75 border-t pt-3.5",
      )}
    >
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-x-2 gap-y-1",
          isCard ? "border-border/60 border-b bg-muted/30 px-3 py-2" : "pb-2",
        )}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <BookOpen className="size-3.5 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          <h4 className="truncate font-semibold text-foreground text-xs tracking-tight">{copy.blockTitle}</h4>
        </div>

        {viewState.kind === "ready" && showExplainAction && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={requesting}
            onClick={onExplain}
            className="h-6 gap-1 whitespace-nowrap px-2 text-[11px] text-muted-foreground hover:text-foreground"
          >
            <RefreshCw
              data-icon="inline-start"
              className={cn("size-3", requesting && "animate-spin motion-reduce:animate-none")}
            />
            <span>{requesting ? copy.rewritingAction : copy.rewriteAction}</span>
          </Button>
        )}
      </div>

      {viewState.kind === "pending" && (
        <div className={cn("text-[13px]", isCard ? "p-3" : "py-2")} aria-live="polite">
          {draft ? <DraftAnswerText text={draft} writing /> : <WorkingNode statusLabel={copy.pendingLabel} />}
        </div>
      )}

      {viewState.kind === "failed" && (
        <div className={cn("flex flex-wrap items-center justify-between gap-2", isCard ? "px-3 py-2.5" : "py-2")}>
          <p className="min-w-0 flex-1 text-muted-foreground text-xs leading-relaxed">{copy.failedNote}</p>
          {showExplainAction && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={requesting}
              onClick={onExplain}
              className="h-7 shrink-0 gap-1 whitespace-nowrap px-2.5 text-xs"
            >
              <RotateCcw
                data-icon="inline-start"
                className={cn("size-3", requesting && "animate-spin motion-reduce:animate-none")}
              />
              <span>{copy.retryAction}</span>
            </Button>
          )}
        </div>
      )}

      {viewState.kind === "ready" && (
        <div className="divide-y divide-border/60">
          {viewState.sections.map((sectionKey) => {
            const isOpen = openSections[sectionKey];
            const sectionTitle = copy.sections[sectionKey];
            const methodSteps = sectionKey === "method" ? normalizeMethodSteps(viewState.detail.method) : [];
            const caveats =
              sectionKey === "caveats" ? viewState.detail.caveats.map((item) => item.trim()).filter(Boolean) : [];
            let countBadge: number | null = null;
            if (sectionKey === "method") {
              countBadge = methodSteps.length;
            } else if (sectionKey === "caveats") {
              countBadge = caveats.length;
            }

            return (
              <Collapsible
                key={sectionKey}
                open={isOpen}
                onOpenChange={(nextOpen) =>
                  setOpenSections((prev) => ({
                    ...prev,
                    [sectionKey]: nextOpen,
                  }))
                }
              >
                <CollapsibleTrigger asChild>
                  <button
                    type="button"
                    data-explanation-section={sectionKey}
                    className={cn(
                      "flex w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-md py-2 text-left transition-colors hover:bg-muted/40",
                      isCard ? "px-3" : "px-1.5",
                      FOCUS,
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <ChevronRight
                        className={cn(
                          "size-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
                          isOpen && "rotate-90 text-foreground",
                        )}
                        aria-hidden="true"
                      />
                      <span className="truncate font-medium text-foreground text-xs">{sectionTitle}</span>
                    </span>
                    {countBadge !== null && countBadge > 0 && (
                      <span className="shrink-0 rounded-full bg-muted px-1.5 py-px font-mono text-[10.5px] text-muted-foreground tabular-nums">
                        {countBadge}
                      </span>
                    )}
                  </button>
                </CollapsibleTrigger>

                <CollapsibleContent className={cn("pt-0.5 pb-3", isCard ? "px-3" : "px-1.5")}>
                  {sectionKey === "result" && (
                    <div className="pl-5">
                      <ExploreMarkdown text={viewState.detail.result} className="text-[13px] text-foreground/95" />
                    </div>
                  )}

                  {sectionKey === "method" && (
                    <ol className="flex flex-col gap-1 pl-2.5">
                      {methodSteps.map((methodStep, index) => (
                        <MethodStepItem
                          // biome-ignore lint/suspicious/noArrayIndexKey: ordered method steps from explanation_detail
                          key={`${methodStep.title}-${index}`}
                          index={index}
                          stepItem={methodStep}
                          maxCodeLine={maxCodeLine}
                          hasCode={hasCode}
                          locale={locale}
                          onOpenCodeLines={onOpenCodeLines}
                        />
                      ))}
                    </ol>
                  )}

                  {sectionKey === "why" && (
                    <div className="pl-5">
                      <ExploreMarkdown text={viewState.detail.why} className="text-[13px] text-foreground/95" />
                    </div>
                  )}

                  {sectionKey === "meaning" && (
                    <div className="pl-5">
                      <ExploreMarkdown text={viewState.detail.meaning} className="text-[13px] text-foreground/95" />
                    </div>
                  )}

                  {sectionKey === "caveats" && (
                    <ul className="flex flex-col gap-2 pl-5">
                      {caveats.map((caveat, index) => (
                        <li
                          // biome-ignore lint/suspicious/noArrayIndexKey: ordered caveats from explanation_detail
                          key={index}
                          className="flex min-w-0 items-start gap-2 border-amber-500/40 border-l-2 pl-2.5 text-foreground/85 text-xs leading-relaxed"
                        >
                          <Info
                            className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400"
                            aria-hidden="true"
                          />
                          <ExploreInlineMarkdown text={caveat} className="wrap-break-word min-w-0 flex-1" />
                        </li>
                      ))}
                    </ul>
                  )}
                </CollapsibleContent>
              </Collapsible>
            );
          })}
        </div>
      )}
    </section>
  );
}
