"use client";

import {
  Children,
  cloneElement,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  fromThreadMessageLike,
  MessagePrimitive,
  MessageProvider,
  type SourceMessagePartComponent,
  type TextMessagePartComponent,
  type ThreadAssistantMessagePart,
  ThreadPrimitive,
} from "@assistant-ui/react";
import { cn } from "cn";
import {
  AlertTriangle,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  ChevronRight,
  Clock,
  Copy,
  CornerDownRight,
  FileSearch,
  FileText,
  FolderOpen,
  RotateCw,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleTrigger } from "@/components/ui/collapsible";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Spinner } from "@/components/ui/spinner";
import type { ExploreStep } from "@/lib/api/services/fetch-explore";
import type { PaperCitation, PaperIndexItem } from "@/lib/api/services/fetch-papers";

import { normalizeCollapsedGfmTables } from "./explore-markdown-tables";
import {
  buildCitationMap,
  getCitationDisplayTitle,
  getPaperAnswerPayload,
  hasStepSourcesChanged,
  parseCitationTokens,
} from "./explore-papers";
import { ExploreProgressTimeline } from "./explore-progress-timeline";
import { formatStepTime, formatWorkedLabel } from "./explore-timer";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";
const MAX_INITIAL_VISIBLE_CITATIONS = 4;

function formatCitationAuthors(authors: readonly string[] | undefined): string | null {
  if (!authors || authors.length === 0) return null;
  if (authors.length <= 3) return authors.join(", ");
  return `${authors.slice(0, 3).join(", ")} et al.`;
}

/** Inline `[n]` citation chip with hover/focus preview (filename, page, quote), linked source highlight, and click-to-open PDF. */
function CitationChip({
  citation,
  paperTitle,
  active,
  highlighted,
  onHoverChange,
  onClick,
}: {
  citation: PaperCitation;
  paperTitle: string;
  active: boolean;
  highlighted: boolean;
  onHoverChange?: (n: number | null) => void;
  onClick: () => void;
}) {
  const pageLabel = citation.page ? `p. ${citation.page}` : null;
  const sectionLabel = citation.section_heading?.trim() || null;
  const authorsLabel = formatCitationAuthors(citation.authors);
  const ariaLabel = `Citation ${citation.n}: ${paperTitle}${pageLabel ? `, ${pageLabel}` : ""}`;

  let chipTone =
    "bg-violet-500/12 text-violet-800 hover:bg-violet-500/20 dark:bg-violet-500/18 dark:text-violet-200 dark:hover:bg-violet-500/28";
  if (active) {
    chipTone = "bg-violet-600 text-white shadow-2xs dark:bg-violet-500 dark:text-white";
  } else if (highlighted) {
    chipTone =
      "bg-violet-500/22 text-violet-900 ring-1 ring-violet-500/40 dark:bg-violet-500/28 dark:text-violet-100 dark:ring-violet-400/45";
  }

  return (
    <HoverCard openDelay={150} closeDelay={100}>
      <HoverCardTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          onMouseEnter={() => onHoverChange?.(citation.n)}
          onMouseLeave={() => onHoverChange?.(null)}
          onFocus={() => onHoverChange?.(citation.n)}
          onBlur={() => onHoverChange?.(null)}
          aria-label={ariaLabel}
          className={cn(
            "mx-0.5 inline-flex h-4.5 min-w-5 cursor-pointer items-center justify-center rounded-md px-1 align-baseline font-medium font-mono text-[11px] leading-none transition-colors",
            FOCUS,
            chipTone,
          )}
        >
          [{citation.n}]
        </button>
      </HoverCardTrigger>
      <HoverCardContent side="top" align="start" className="w-72 max-w-[calc(100vw-2rem)] p-3">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-start justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground text-xs">
              <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="truncate" title={paperTitle}>
                {paperTitle}
              </span>
            </span>
            <div className="flex shrink-0 items-center gap-1">
              {citation.support === "weak" && (
                <Badge
                  variant="outline"
                  className="h-4.5 shrink-0 border-amber-500/40 px-1.5 font-normal text-[10px] text-amber-700 dark:text-amber-400"
                >
                  weak support
                </Badge>
              )}
              {pageLabel && (
                <Badge variant="secondary" className="h-4.5 shrink-0 px-1.5 font-mono text-[10px] tabular-nums">
                  {pageLabel}
                </Badge>
              )}
            </div>
          </div>

          {(sectionLabel || authorsLabel) && (
            <div className="flex flex-col gap-0.5 text-[11px] text-muted-foreground">
              {sectionLabel && (
                <span className="truncate font-medium text-foreground/80" title={sectionLabel}>
                  {sectionLabel}
                </span>
              )}
              {authorsLabel && (
                <span className="truncate" title={authorsLabel}>
                  {authorsLabel}
                </span>
              )}
            </div>
          )}

          {citation.quote.trim() && (
            <blockquote className="line-clamp-4 border-primary/40 border-l-2 pl-2 text-muted-foreground text-xs italic leading-relaxed">
              &ldquo;{citation.quote.trim()}&rdquo;
            </blockquote>
          )}

          <span className="text-[11px] text-muted-foreground">Click to open in PDF viewer</span>
        </div>
      </HoverCardContent>
    </HoverCard>
  );
}

/** Recursively replaces `[n]` markers in React text children with interactive `CitationChip` buttons. */
function injectCitationChips(
  children: ReactNode,
  citationMap: ReadonlyMap<number, PaperCitation>,
  papersByFileId: ReadonlyMap<string, PaperIndexItem> | undefined,
  activeCitationKey: string | null,
  hoveredCitationN: number | null,
  stepId: string,
  onHoverCitation: (n: number | null) => void,
  onOpenCitation: (citation: PaperCitation) => void,
): ReactNode {
  return Children.map(children, (child, childIdx) => {
    if (typeof child === "string") {
      const segments = parseCitationTokens(child, citationMap);
      if (segments.length === 1 && segments[0].kind === "text") {
        return child;
      }
      let cursor = 0;
      return (
        // biome-ignore lint/suspicious/noArrayIndexKey: static parsed citation segments
        <Fragment key={childIdx}>
          {segments.map((segment) => {
            const offset = cursor;
            cursor += segment.kind === "text" ? segment.text.length : `[${segment.n}]`.length;
            if (segment.kind === "text") {
              return <Fragment key={`t-${offset}`}>{segment.text}</Fragment>;
            }
            return (
              <CitationChip
                key={`c-${segment.n}-${offset}`}
                citation={segment.citation}
                paperTitle={getCitationDisplayTitle(segment.citation, papersByFileId)}
                active={activeCitationKey === `${stepId}:${segment.n}`}
                highlighted={hoveredCitationN === segment.n}
                onHoverChange={onHoverCitation}
                onClick={() => onOpenCitation(segment.citation)}
              />
            );
          })}
        </Fragment>
      );
    }

    if (isValidElement<{ children?: ReactNode }>(child) && child.props.children !== undefined) {
      // Do not rewrite inline code or preformatted code blocks.
      if (child.type === "code" || child.type === "pre") {
        return child;
      }
      return cloneElement(child as ReactElement<{ children?: ReactNode }>, {
        children: injectCitationChips(
          child.props.children,
          citationMap,
          papersByFileId,
          activeCitationKey,
          hoveredCitationN,
          stepId,
          onHoverCitation,
          onOpenCitation,
        ),
      });
    }

    return child;
  });
}

/** Distinct empty/not-found presentation when the selected papers do not answer the question. */
export function PaperNotFoundCard({
  answerText,
  canAsk,
  askDisabled,
  canReaskWithData = false,
  onAskAbout,
  onOpenSources,
  onReaskWithData,
}: {
  answerText?: string | null;
  canAsk: boolean;
  askDisabled: boolean;
  canReaskWithData?: boolean;
  onAskAbout?: () => void;
  onOpenSources?: () => void;
  onReaskWithData?: () => void;
}) {
  const note = answerText?.trim() ?? "";

  return (
    <div
      role="status"
      data-paper-answer-state="not_found"
      className="flex min-w-0 flex-col gap-3 rounded-xl border border-border/75 border-dashed bg-muted/25 px-4 py-3.5"
    >
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-background text-muted-foreground ring-1 ring-border">
          <FileSearch className="size-4" aria-hidden="true" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3 className="font-semibold text-foreground text-sm">Not found in the selected papers</h3>
          <p className="text-muted-foreground text-xs leading-relaxed">
            {note || "The selected papers do not contain enough grounded information to answer this question."}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 pl-9">
        {onOpenSources && (
          <Button type="button" size="xs" variant="outline" onClick={onOpenSources} className="h-7 whitespace-nowrap">
            <FolderOpen data-icon="inline-start" />
            Manage papers
          </Button>
        )}
        {canReaskWithData && onReaskWithData && (
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={askDisabled}
            onClick={onReaskWithData}
            className="h-7 whitespace-nowrap"
          >
            <RotateCw data-icon="inline-start" />
            Ask again with Data
          </Button>
        )}
        {canAsk && onAskAbout && (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={askDisabled}
            onClick={onAskAbout}
            className="h-7 whitespace-nowrap text-muted-foreground hover:text-foreground"
          >
            <CornerDownRight data-icon="inline-start" />
            Ask follow-up
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * Renders a `paper_answer` step inside the existing Explore chat using `@assistant-ui/react`
 * display primitives (`MessageProvider`, `MessagePrimitive.Root`, `MessagePrimitive.Parts`)
 * without replacing Explore's own thread state, follow-ups, or history.
 */
export function ExplorePaperAnswer({
  step,
  papersByFileId,
  papersLoaded = false,
  activeCitationKey = null,
  confirmingCitationKeys,
  canAsk,
  askDisabled,
  canReaskWithData = false,
  onOpenCitation,
  onConfirmCitation,
  onAskAbout,
  onOpenSources,
  onReaskWithData,
}: {
  step: ExploreStep;
  papersByFileId?: ReadonlyMap<string, PaperIndexItem>;
  papersLoaded?: boolean;
  activeCitationKey?: string | null;
  confirmingCitationKeys?: ReadonlySet<string>;
  canAsk: boolean;
  askDisabled: boolean;
  canReaskWithData?: boolean;
  onOpenCitation: (step: ExploreStep, citation: PaperCitation) => void;
  onConfirmCitation?: (step: ExploreStep, citation: PaperCitation) => Promise<void> | void;
  onAskAbout: () => void;
  onOpenSources?: () => void;
  onReaskWithData?: () => void;
}) {
  const payload = useMemo(() => getPaperAnswerPayload(step), [step]);
  const citationMap = useMemo(() => buildCitationMap(payload.citations), [payload.citations]);
  const sourcesChanged = useMemo(
    () => hasStepSourcesChanged(step, papersByFileId, papersLoaded),
    [papersByFileId, papersLoaded, step],
  );
  const workedLabel = formatWorkedLabel(step.duration_ms);
  const stepTimeLabel = formatStepTime(step.created_at);
  const progressItems = step.progress ?? [];
  const [copied, setCopied] = useState(false);
  const [progressOpen, setProgressOpen] = useState(false);
  const [sourcesExpanded, setSourcesExpanded] = useState(false);
  const [hoveredCitationN, setHoveredCitationN] = useState<number | null>(null);

  const hasOverflowCitations = payload.citations.length > MAX_INITIAL_VISIBLE_CITATIONS;
  const hiddenCitationsCount = Math.max(0, payload.citations.length - MAX_INITIAL_VISIBLE_CITATIONS);
  const hiddenCitationNumbers = useMemo(
    () => new Set(payload.citations.slice(MAX_INITIAL_VISIBLE_CITATIONS).map((citation) => citation.n)),
    [payload.citations],
  );
  const activeCitationInOverflow = useMemo(() => {
    if (!hasOverflowCitations) return false;
    if (hoveredCitationN !== null && hiddenCitationNumbers.has(hoveredCitationN)) return true;
    if (!activeCitationKey) return false;
    for (const n of hiddenCitationNumbers) {
      if (activeCitationKey === `${step.id}:${n}`) return true;
    }
    return false;
  }, [activeCitationKey, hasOverflowCitations, hiddenCitationNumbers, hoveredCitationN, step.id]);
  const showAllSources = !hasOverflowCitations || sourcesExpanded || activeCitationInOverflow;
  const visibleSourceIds = useMemo(() => {
    const slice = showAllSources ? payload.citations : payload.citations.slice(0, MAX_INITIAL_VISIBLE_CITATIONS);
    return new Set(slice.map((citation) => `${step.id}-cite-${citation.n}`));
  }, [payload.citations, showAllSources, step.id]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const threadMessage = useMemo(() => {
    const contentParts: ThreadAssistantMessagePart[] = [];
    if (payload.answer.trim()) {
      contentParts.push({
        type: "text",
        text: payload.answer,
      });
    }
    for (const citation of payload.citations) {
      contentParts.push({
        type: "source",
        sourceType: "document",
        id: `${step.id}-cite-${citation.n}`,
        title: getCitationDisplayTitle(citation, papersByFileId),
        mediaType: "application/pdf",
        filename: citation.filename ?? undefined,
      });
    }
    return fromThreadMessageLike(
      {
        id: step.id,
        role: "assistant",
        createdAt: new Date(step.created_at),
        content: contentParts,
        status: { type: "complete", reason: "stop" },
      },
      step.id,
      { type: "complete", reason: "stop" },
    );
  }, [papersByFileId, payload.answer, payload.citations, step.created_at, step.id]);

  const citationBySourceId = useMemo(
    () => new Map(payload.citations.map((citation) => [`${step.id}-cite-${citation.n}`, citation])),
    [payload.citations, step.id],
  );

  const TextPart: TextMessagePartComponent = useMemo(
    () =>
      function PaperAnswerMarkdown({ text }) {
        const withChips = (children: ReactNode) =>
          injectCitationChips(
            children,
            citationMap,
            papersByFileId,
            activeCitationKey,
            hoveredCitationN,
            step.id,
            setHoveredCitationN,
            (citation) => onOpenCitation(step, citation),
          );

        return (
          <div className="flex min-w-0 flex-col gap-2 text-foreground/95 text-sm leading-relaxed">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                p: ({ children }) => <p className="min-w-0 leading-relaxed">{withChips(children)}</p>,
                ul: ({ children }) => (
                  <ul className="flex list-disc flex-col gap-1 pl-5 marker:text-muted-foreground/70">{children}</ul>
                ),
                ol: ({ children }) => (
                  <ol className="flex list-decimal flex-col gap-1 pl-5 marker:text-muted-foreground/70">{children}</ol>
                ),
                li: ({ children }) => <li className="min-w-0">{withChips(children)}</li>,
                blockquote: ({ children }) => (
                  <blockquote className="border-border border-l-2 pl-3 text-muted-foreground italic">
                    {withChips(children)}
                  </blockquote>
                ),
                h1: ({ children }) => (
                  <h3 className="pt-1 font-semibold text-base text-foreground tracking-tight">{withChips(children)}</h3>
                ),
                h2: ({ children }) => (
                  <h4 className="pt-1 font-semibold text-foreground text-sm tracking-tight">{withChips(children)}</h4>
                ),
                h3: ({ children }) => <h5 className="font-medium text-foreground text-sm">{withChips(children)}</h5>,
                code: ({ children, className }) => {
                  const isBlock = Boolean(className);
                  return isBlock ? (
                    <code className="block overflow-x-auto rounded-lg bg-muted/60 p-2.5 font-mono text-xs">
                      {children}
                    </code>
                  ) : (
                    <code className="rounded bg-muted px-1 py-0.5 font-mono text-[12px]">{children}</code>
                  );
                },
                table: ({ children }) => (
                  <div className="overflow-x-auto rounded-lg ring-1 ring-border">
                    <table className="w-full border-collapse text-xs">{children}</table>
                  </div>
                ),
                thead: ({ children }) => <thead className="[&:not(:has(th:not(:empty)))]:hidden">{children}</thead>,
                th: ({ children }) => (
                  <th className="border-b bg-muted/40 px-2.5 py-1.5 text-left font-medium text-foreground">
                    {withChips(children)}
                  </th>
                ),
                td: ({ children }) => (
                  <td className="border-b px-2.5 py-1.5 text-foreground/90">{withChips(children)}</td>
                ),
              }}
            >
              {normalizeCollapsedGfmTables(text)}
            </ReactMarkdown>
          </div>
        );
      },
    [activeCitationKey, citationMap, hoveredCitationN, onOpenCitation, papersByFileId, step],
  );

  const SourcePart: SourceMessagePartComponent = useMemo(
    () =>
      function PaperSourceItem({ id, title }) {
        if (!visibleSourceIds.has(id)) return null;
        const citation = citationBySourceId.get(id);
        if (!citation) return null;

        const key = `${step.id}:${citation.n}`;
        const isActive = activeCitationKey === key;
        const isHighlighted = hoveredCitationN === citation.n;
        const isConfirming = confirmingCitationKeys?.has(key) ?? false;
        const displayTitle = title || getCitationDisplayTitle(citation, papersByFileId);
        const pageLabel = citation.page ? `p. ${citation.page}` : null;
        const sectionLabel = citation.section_heading?.trim() || null;
        const authorsLabel = formatCitationAuthors(citation.authors);

        let cardSurface = "border-border/65 bg-card/90 hover:border-border hover:bg-card";
        if (isActive) {
          cardSurface = "border-primary/55 bg-card shadow-2xs ring-1 ring-primary/25";
        } else if (isHighlighted) {
          cardSurface = "border-primary/40 bg-accent/30 shadow-2xs";
        }

        let badgeTone = "bg-muted text-muted-foreground";
        if (isActive) {
          badgeTone = "bg-primary text-primary-foreground";
        } else if (isHighlighted) {
          badgeTone = "bg-primary/18 text-primary";
        }

        return (
          <div
            className={cn(
              "explore-collapsible-enter flex flex-col justify-between gap-2.5 rounded-xl border px-3 py-2.5 transition-[background-color,border-color,box-shadow,transform] duration-150 ease-out active:scale-[0.995] motion-reduce:transform-none",
              cardSurface,
            )}
          >
            <button
              type="button"
              onClick={() => onOpenCitation(step, citation)}
              onMouseEnter={() => setHoveredCitationN(citation.n)}
              onMouseLeave={() => setHoveredCitationN(null)}
              onFocus={() => setHoveredCitationN(citation.n)}
              onBlur={() => setHoveredCitationN(null)}
              className={cn("flex min-w-0 flex-1 cursor-pointer flex-col gap-1.5 rounded-sm text-left", FOCUS)}
            >
              <span className="flex w-full min-w-0 items-center justify-between gap-2">
                <span className="flex min-w-0 flex-1 items-center gap-1.5">
                  <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 truncate font-medium text-foreground text-xs" title={displayTitle}>
                    {displayTitle}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {pageLabel && (
                    <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                      {pageLabel}
                    </span>
                  )}
                  <span
                    className={cn(
                      "inline-flex h-5 min-w-6 shrink-0 items-center justify-center rounded-md px-1 font-medium font-mono text-[10.5px] transition-colors",
                      badgeTone,
                    )}
                  >
                    [{citation.n}]
                  </span>
                </span>
              </span>

              {citation.support === "weak" && (
                <Badge
                  variant="outline"
                  className="h-4 w-fit shrink-0 border-amber-500/40 px-1.5 font-normal text-[10px] text-amber-700 dark:text-amber-400"
                >
                  weak support
                </Badge>
              )}

              {(sectionLabel || authorsLabel) && (
                <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground">
                  {sectionLabel && (
                    <span className="truncate font-medium text-foreground/75" title={sectionLabel}>
                      {sectionLabel}
                    </span>
                  )}
                  {sectionLabel && authorsLabel && <span aria-hidden="true">·</span>}
                  {authorsLabel && (
                    <span className="truncate" title={authorsLabel}>
                      {authorsLabel}
                    </span>
                  )}
                </span>
              )}

              {citation.quote.trim() && (
                <span className="line-clamp-2 text-muted-foreground text-xs leading-relaxed">
                  &ldquo;{citation.quote.trim()}&rdquo;
                </span>
              )}
            </button>

            {(citation.confirmed || (canAsk && onConfirmCitation)) && (
              <div className="flex shrink-0 items-center justify-end border-border/45 border-t pt-2">
                {citation.confirmed ? (
                  <Badge
                    variant="secondary"
                    className="h-6 gap-1 whitespace-nowrap bg-emerald-500/10 px-2 font-medium text-[11px] text-emerald-700 dark:text-emerald-400"
                  >
                    <BookmarkCheck className="size-3" aria-hidden="true" />
                    In evidence
                  </Badge>
                ) : (
                  canAsk &&
                  onConfirmCitation && (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      disabled={isConfirming}
                      onClick={() => void onConfirmCitation(step, citation)}
                      className="h-6 whitespace-nowrap px-2 text-[11px] text-muted-foreground hover:text-foreground"
                    >
                      {isConfirming ? <Spinner data-icon="inline-start" /> : <BookmarkPlus data-icon="inline-start" />}
                      {isConfirming ? "Adding…" : "Add to evidence"}
                    </Button>
                  )
                )}
              </div>
            )}
          </div>
        );
      },
    [
      activeCitationKey,
      canAsk,
      citationBySourceId,
      confirmingCitationKeys,
      hoveredCitationN,
      onConfirmCitation,
      onOpenCitation,
      papersByFileId,
      step,
      visibleSourceIds,
    ],
  );

  const EmptyPart = useMemo(() => () => null, []);

  const stepsLabel = `${progressItems.length} ${progressItems.length === 1 ? "step" : "steps"}`;

  const headerMeta = (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
        <Badge
          variant="secondary"
          data-answered-from="papers"
          className="h-5 gap-1 border border-violet-500/25 bg-violet-500/10 px-1.5 font-medium text-[10.5px] text-violet-800 dark:border-violet-500/30 dark:bg-violet-500/15 dark:text-violet-200"
        >
          <FileText className="size-3 shrink-0 text-violet-600 dark:text-violet-400" aria-hidden="true" />
          Papers
        </Badge>
        {progressItems.length > 0 ? (
          <Collapsible open={progressOpen} onOpenChange={setProgressOpen}>
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className={cn(
                  "inline-flex w-fit cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-muted-foreground text-xs transition-colors hover:bg-muted/60 hover:text-foreground",
                  FOCUS,
                )}
              >
                <Clock className="size-3 shrink-0" aria-hidden="true" />
                <span className="tabular-nums">{workedLabel ? `${workedLabel} · ${stepsLabel}` : stepsLabel}</span>
                <ChevronRight
                  className={cn("size-3 shrink-0 transition-transform", progressOpen && "rotate-90")}
                  aria-hidden="true"
                />
              </button>
            </CollapsibleTrigger>
          </Collapsible>
        ) : (
          workedLabel && (
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Clock className="size-3 shrink-0" aria-hidden="true" />
              <span>{workedLabel}</span>
            </span>
          )
        )}
        {sourcesChanged && (
          <span
            role="note"
            data-source-changed="true"
            className="inline-flex items-center gap-1 text-[11px] text-amber-700 dark:text-amber-400"
          >
            <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
            <span>Source changed since this answer</span>
          </span>
        )}
        {stepTimeLabel && (
          <time
            dateTime={step.created_at}
            title={step.created_at}
            className="text-[11px] text-muted-foreground/75 tabular-nums"
          >
            {stepTimeLabel}
          </time>
        )}
      </div>

      {progressItems.length > 0 && progressOpen && (
        <div className="explore-collapsible-enter w-full rounded-xl border border-border/65 bg-muted/25 px-3 py-2.5">
          <ExploreProgressTimeline items={progressItems} />
        </div>
      )}
    </div>
  );

  if (payload.not_found) {
    return (
      <div className="flex min-w-0 flex-col gap-2">
        {headerMeta}
        <PaperNotFoundCard
          answerText={payload.answer}
          canAsk={canAsk}
          askDisabled={askDisabled}
          canReaskWithData={canReaskWithData}
          onAskAbout={onAskAbout}
          onOpenSources={onOpenSources}
          onReaskWithData={onReaskWithData}
        />
      </div>
    );
  }

  const handleCopy = () => {
    const text = payload.answer.trim() || step.question;
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).then(() => setCopied(true));
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-3" data-paper-answer-state="answered">
      {headerMeta}

      <ThreadPrimitive.ViewportProvider>
        <MessageProvider message={threadMessage} index={0} isLast={false}>
          <MessagePrimitive.Root className="flex min-w-0 flex-col gap-3">
            {/* Answer markdown with inline [n] citation chips */}
            <MessagePrimitive.Parts components={{ Text: TextPart, Source: EmptyPart, Empty: EmptyPart }} />

            {/* Sources cards rendered from assistant-ui SourceMessagePart primitives */}
            {payload.citations.length > 0 && (
              <section aria-label="Sources" className="flex min-w-0 flex-col gap-2 pt-0.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-medium text-muted-foreground text-xs">
                    <FileText className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="tabular-nums">Sources ({payload.citations.length})</span>
                  </div>
                  {hasOverflowCitations && (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      data-sources-overflow-toggle="true"
                      aria-expanded={showAllSources}
                      onClick={() => setSourcesExpanded((prev) => !prev)}
                      className="h-6 whitespace-nowrap px-2 font-normal text-[11px] text-muted-foreground tabular-nums hover:text-foreground"
                    >
                      {showAllSources ? "Show fewer" : `+${hiddenCitationsCount} more`}
                    </Button>
                  )}
                </div>
                <div className={cn("grid min-w-0 grid-cols-1 gap-2", payload.citations.length > 1 && "sm:grid-cols-2")}>
                  <MessagePrimitive.Parts components={{ Text: EmptyPart, Source: SourcePart, Empty: EmptyPart }} />
                </div>
              </section>
            )}
          </MessagePrimitive.Root>
        </MessageProvider>
      </ThreadPrimitive.ViewportProvider>

      <div className="flex flex-wrap items-center gap-1 pt-0.5">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={handleCopy}
          className="h-7 gap-1 px-2 text-muted-foreground text-xs hover:text-foreground"
        >
          {copied ? (
            <Check data-icon="inline-start" className="text-emerald-600 dark:text-emerald-400" />
          ) : (
            <Copy data-icon="inline-start" />
          )}
          <span>{copied ? "Copied" : "Copy"}</span>
        </Button>

        {canAsk && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={askDisabled}
            onClick={onAskAbout}
            className="h-7 gap-1 px-2 text-muted-foreground text-xs hover:text-foreground"
          >
            <CornerDownRight data-icon="inline-start" />
            <span>Ask about this</span>
          </Button>
        )}

        {canAsk && canReaskWithData && onReaskWithData && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={askDisabled}
            onClick={onReaskWithData}
            className="h-7 gap-1 whitespace-nowrap px-2 text-muted-foreground text-xs hover:text-foreground"
          >
            <RotateCw data-icon="inline-start" />
            <span>Ask again with Data</span>
          </Button>
        )}
      </div>
    </div>
  );
}
