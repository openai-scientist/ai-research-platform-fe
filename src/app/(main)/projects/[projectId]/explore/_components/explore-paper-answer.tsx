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
  type TextMessagePartComponent,
  type ThreadAssistantMessagePart,
  ThreadPrimitive,
} from "@assistant-ui/react";
import { cn } from "cn";
import {
  AlertTriangle,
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
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import type { PluggableList } from "unified";

import "katex/dist/katex.min.css";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleTrigger } from "@/components/ui/collapsible";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import type { ExploreStep } from "@/lib/api/services/fetch-explore";
import type { PaperCitation, PaperIndexItem } from "@/lib/api/services/fetch-papers";

import { normalizeCollapsedGfmTables } from "./explore-markdown-tables";
import { latexDelimitersToMath } from "./explore-math";
import {
  buildCitationMap,
  getCitationDisplayTitle,
  getPaperAnswerPayload,
  hasStepSourcesChanged,
  parseCitationTokens,
  readableQuote,
} from "./explore-papers";
import { ExploreProgressTimeline } from "./explore-progress-timeline";
import { useRevealedText } from "./explore-reveal";
import { formatStepTime, formatWorkedLabel } from "./explore-timer";

const ANSWER_REMARK_PLUGINS = [remarkGfm, [remarkMath, { singleDollarTextMath: false }]] satisfies PluggableList;
const ANSWER_REHYPE_PLUGINS = [
  [rehypeKatex, { trust: false, strict: "ignore", throwOnError: false, maxExpand: 1000 }],
] satisfies PluggableList;

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

function ComparisonTableBody({ children }: { children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const rows = Children.toArray(children).filter(isValidElement);
  const remaining = rows.length - 4;

  return (
    <tbody>
      {expanded ? rows : rows.slice(0, 4)}
      {remaining > 0 && (
        <tr>
          <td colSpan={100} className="px-2 py-2">
            <Button
              type="button"
              variant="link"
              size="xs"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? "Show fewer rows" : `Show ${remaining} more ${remaining === 1 ? "row" : "rows"}`}
            </Button>
          </td>
        </tr>
      )}
    </tbody>
  );
}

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
  onClick,
}: {
  citation: PaperCitation;
  paperTitle: string;
  active: boolean;
  onClick: () => void;
}) {
  const locator = citation.locator;
  const pageLabel =
    locator?.type === "row"
      ? `${locator.sheet ? `${locator.sheet}, ` : ""}row ${locator.row}`
      : locator?.type === "page"
        ? `p. ${locator.page}`
        : citation.page
          ? `p. ${citation.page}`
          : null;
  const sectionLabel =
    locator?.type === "section"
      ? locator.headings.join(" / ") || `Section ${locator.chunk_index}`
      : citation.section_heading?.trim() || null;
  const authorsLabel = formatCitationAuthors(citation.authors);
  const ariaLabel = `Citation ${citation.n}: ${paperTitle}${pageLabel ? `, ${pageLabel}` : ""}${citation.support === "weak" ? ", weak support" : ""}`;

  let chipTone =
    "bg-blue-500/12 text-blue-800 hover:bg-blue-500/20 dark:bg-blue-500/18 dark:text-blue-200 dark:hover:bg-blue-500/28";
  if (active) {
    chipTone = "bg-blue-600 text-white shadow-2xs dark:bg-blue-500 dark:text-white";
  }

  return (
    <HoverCard openDelay={150} closeDelay={100}>
      <HoverCardTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          aria-label={ariaLabel}
          className={cn(
            "mx-0.5 inline-flex h-4.5 min-w-5 cursor-pointer items-center justify-center rounded-md px-1 align-super font-medium text-[10px] leading-none transition-colors",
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
              &ldquo;{readableQuote(citation.quote)}&rdquo;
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
  stepId: string,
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
          stepId,
          onOpenCitation,
        ),
      });
    }

    return child;
  });
}

/** Distinct empty/not-found presentation when the selected documents do not answer the question. */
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
          <h3 className="font-semibold text-foreground text-sm">Not found in the selected documents</h3>
          <p className="text-muted-foreground text-xs leading-relaxed">
            {note || "The selected documents do not contain enough grounded information to answer this question."}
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
  reveal = false,
  papersByFileId,
  papersLoaded = false,
  activeCitationKey = null,
  canAsk,
  askDisabled,
  canReaskWithData = false,
  onOpenCitation,
  onAskAbout,
  onOpenSources,
  onReaskWithData,
}: {
  step: ExploreStep;
  /** Type the answer out: it was just answered in this tab. */
  reveal?: boolean;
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
  const { text: shownAnswer } = useRevealedText(payload.answer, reveal ? step.id : null);
  const sourcesChanged = useMemo(
    () => hasStepSourcesChanged(step, papersByFileId, papersLoaded),
    [papersByFileId, papersLoaded, step],
  );
  const workedLabel = formatWorkedLabel(step.duration_ms);
  const stepTimeLabel = formatStepTime(step.created_at);
  const progressItems = step.progress ?? [];
  const [copied, setCopied] = useState(false);
  const [progressOpen, setProgressOpen] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const threadMessage = useMemo(() => {
    const contentParts: ThreadAssistantMessagePart[] = [];
    if (shownAnswer.trim()) {
      contentParts.push({
        type: "text",
        text: shownAnswer,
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
  }, [papersByFileId, shownAnswer, payload.citations, step.created_at, step.id]);

  const TextPart: TextMessagePartComponent = useMemo(
    () =>
      function PaperAnswerMarkdown({ text }) {
        const withChips = (children: ReactNode) =>
          injectCitationChips(children, citationMap, papersByFileId, activeCitationKey, step.id, (citation) =>
            onOpenCitation(step, citation),
          );

        return (
          <div className="flex min-w-0 flex-col gap-3 text-foreground/95 text-sm leading-relaxed sm:text-[15px]">
            <ReactMarkdown
              remarkPlugins={ANSWER_REMARK_PLUGINS}
              rehypePlugins={ANSWER_REHYPE_PLUGINS}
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
                  <h3 className="pt-1 font-semibold text-foreground text-xl tracking-tight">{withChips(children)}</h3>
                ),
                h2: ({ children }) => (
                  <h4 className="pt-1 font-semibold text-foreground text-lg tracking-tight">{withChips(children)}</h4>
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
                  <div className="min-w-0 overflow-x-auto">
                    <table className="w-full min-w-96 border-collapse text-sm">{children}</table>
                  </div>
                ),
                thead: ({ children }) => <thead className="[&:not(:has(th:not(:empty)))]:hidden">{children}</thead>,
                tbody: ({ children }) => <ComparisonTableBody>{children}</ComparisonTableBody>,
                th: ({ children }) => (
                  <th className="bg-muted/50 px-3 py-2.5 text-left font-medium text-foreground">
                    {withChips(children)}
                  </th>
                ),
                td: ({ children }) => (
                  <td className="border-b px-3 py-2.5 align-top text-foreground/90 first:font-medium">
                    {withChips(children)}
                  </td>
                ),
              }}
            >
              {latexDelimitersToMath(normalizeCollapsedGfmTables(text))}
            </ReactMarkdown>
          </div>
        );
      },
    [activeCitationKey, citationMap, onOpenCitation, papersByFileId, step],
  );

  const EmptyPart = useMemo(() => () => null, []);

  const stepsLabel = `${progressItems.length} ${progressItems.length === 1 ? "step" : "steps"}`;

  const headerMeta = (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
        <Badge
          variant="secondary"
          data-answered-from="papers"
          className="h-5 gap-1 border border-blue-500/25 bg-blue-500/10 px-1.5 font-medium text-[10.5px] text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-200"
        >
          <FileText className="size-3 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          Documents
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
    <div
      className="flex min-w-0 flex-col gap-3"
      data-paper-answer-state={payload.clarification ? "clarification" : "answered"}
    >
      {headerMeta}

      <ThreadPrimitive.ViewportProvider>
        <MessageProvider message={threadMessage} index={0} isLast={false}>
          <MessagePrimitive.Root className="flex min-w-0 flex-col gap-3">
            {/* Answer markdown with inline [n] citation chips */}
            <MessagePrimitive.Parts components={{ Text: TextPart, Source: EmptyPart, Empty: EmptyPart }} />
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
