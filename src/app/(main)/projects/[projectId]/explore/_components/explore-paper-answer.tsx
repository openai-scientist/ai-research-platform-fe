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
  BookmarkCheck,
  BookmarkPlus,
  Check,
  Clock,
  Copy,
  CornerDownRight,
  FileSearch,
  FileText,
  FolderOpen,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { Spinner } from "@/components/ui/spinner";
import type { ExploreStep } from "@/lib/api/services/fetch-explore";
import type { PaperCitation, PaperIndexItem } from "@/lib/api/services/fetch-papers";

import {
  buildCitationMap,
  getCitationDisplayTitle,
  getPaperAnswerPayload,
  parseCitationTokens,
} from "./explore-papers";
import { formatWorkedLabel } from "./explore-timer";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

/** Inline `[n]` citation chip with hover/focus preview (filename, page, quote) and click-to-open PDF. */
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
  const pageLabel = citation.page ? `p. ${citation.page}` : null;
  const ariaLabel = `Citation ${citation.n}: ${paperTitle}${pageLabel ? `, ${pageLabel}` : ""}`;

  return (
    <HoverCard openDelay={150} closeDelay={100}>
      <HoverCardTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          aria-label={ariaLabel}
          className={cn(
            "mx-0.5 inline-flex h-4.5 min-w-5 cursor-pointer items-center justify-center rounded px-1 align-baseline font-medium font-mono text-[11px] leading-none transition-colors",
            FOCUS,
            active ? "bg-primary text-primary-foreground shadow-2xs" : "bg-primary/12 text-primary hover:bg-primary/20",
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
            {pageLabel && (
              <Badge variant="secondary" className="h-4.5 shrink-0 px-1.5 font-mono text-[10px] tabular-nums">
                {pageLabel}
              </Badge>
            )}
          </div>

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

/** Distinct empty/not-found presentation when the selected papers do not answer the question. */
export function PaperNotFoundCard({
  answerText,
  canAsk,
  askDisabled,
  onAskAbout,
  onOpenSources,
}: {
  answerText?: string | null;
  canAsk: boolean;
  askDisabled: boolean;
  onAskAbout?: () => void;
  onOpenSources?: () => void;
}) {
  const note = answerText?.trim() ?? "";

  return (
    <div
      role="status"
      data-paper-answer-state="not_found"
      className="flex min-w-0 flex-col gap-3 rounded-xl border border-border border-dashed bg-muted/35 px-4 py-3.5"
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
  activeCitationKey = null,
  confirmingCitationKeys,
  canAsk,
  askDisabled,
  onOpenCitation,
  onConfirmCitation,
  onAskAbout,
  onOpenSources,
}: {
  step: ExploreStep;
  papersByFileId?: ReadonlyMap<string, PaperIndexItem>;
  activeCitationKey?: string | null;
  confirmingCitationKeys?: ReadonlySet<string>;
  canAsk: boolean;
  askDisabled: boolean;
  onOpenCitation: (step: ExploreStep, citation: PaperCitation) => void;
  onConfirmCitation?: (step: ExploreStep, citation: PaperCitation) => Promise<void> | void;
  onAskAbout: () => void;
  onOpenSources?: () => void;
}) {
  const payload = useMemo(() => getPaperAnswerPayload(step), [step]);
  const citationMap = useMemo(() => buildCitationMap(payload.citations), [payload.citations]);
  const workedLabel = formatWorkedLabel(step.duration_ms);
  const [copied, setCopied] = useState(false);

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
          injectCitationChips(children, citationMap, papersByFileId, activeCitationKey, step.id, (citation) =>
            onOpenCitation(step, citation),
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
              {text}
            </ReactMarkdown>
          </div>
        );
      },
    [activeCitationKey, citationMap, onOpenCitation, papersByFileId, step],
  );

  const SourcePart: SourceMessagePartComponent = useMemo(
    () =>
      function PaperSourceItem({ id, title }) {
        const citation = citationBySourceId.get(id);
        if (!citation) return null;

        const key = `${step.id}:${citation.n}`;
        const isActive = activeCitationKey === key;
        const isConfirming = confirmingCitationKeys?.has(key) ?? false;
        const displayTitle = title || getCitationDisplayTitle(citation, papersByFileId);
        const pageLabel = citation.page ? `p. ${citation.page}` : null;

        return (
          <div
            className={cn(
              "flex flex-col gap-2 rounded-lg bg-card px-3 py-2.5 ring-1 transition-colors sm:flex-row sm:items-start sm:justify-between",
              isActive ? "ring-2 ring-primary/65" : "ring-border hover:bg-accent/20",
            )}
          >
            <button
              type="button"
              onClick={() => onOpenCitation(step, citation)}
              className={cn("flex min-w-0 flex-1 cursor-pointer items-start gap-2 rounded-sm text-left", FOCUS)}
            >
              <span
                className={cn(
                  "mt-0.5 inline-flex h-5 min-w-6 shrink-0 items-center justify-center rounded px-1 font-medium font-mono text-[11px]",
                  isActive ? "bg-primary text-primary-foreground" : "bg-primary/12 text-primary",
                )}
              >
                [{citation.n}]
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span className="min-w-0 truncate font-medium text-foreground text-xs" title={displayTitle}>
                    {displayTitle}
                  </span>
                  {pageLabel && (
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                      · {pageLabel}
                    </span>
                  )}
                </span>
                {citation.quote.trim() && (
                  <span className="line-clamp-2 text-muted-foreground text-xs leading-snug">
                    &ldquo;{citation.quote.trim()}&rdquo;
                  </span>
                )}
              </span>
            </button>

            <div className="flex shrink-0 items-center justify-end pl-8 sm:pl-2">
              {citation.confirmed ? (
                <Badge
                  variant="secondary"
                  className="h-7 gap-1 whitespace-nowrap bg-emerald-500/10 px-2 font-medium text-emerald-700 text-xs dark:text-emerald-400"
                >
                  <BookmarkCheck className="size-3.5" aria-hidden="true" />
                  In evidence
                </Badge>
              ) : (
                canAsk &&
                onConfirmCitation && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={isConfirming}
                    onClick={() => void onConfirmCitation(step, citation)}
                    className="h-7 whitespace-nowrap text-xs"
                  >
                    {isConfirming ? <Spinner data-icon="inline-start" /> : <BookmarkPlus data-icon="inline-start" />}
                    {isConfirming ? "Adding…" : "Add to evidence"}
                  </Button>
                )
              )}
            </div>
          </div>
        );
      },
    [
      activeCitationKey,
      canAsk,
      citationBySourceId,
      confirmingCitationKeys,
      onConfirmCitation,
      onOpenCitation,
      papersByFileId,
      step,
    ],
  );

  const EmptyPart = useMemo(() => () => null, []);

  if (payload.not_found) {
    return (
      <div className="flex min-w-0 flex-col gap-2">
        {workedLabel && (
          <div className="inline-flex w-fit items-center gap-1.5 text-muted-foreground text-xs">
            <Clock className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="tabular-nums">{workedLabel} · Papers</span>
          </div>
        )}
        <PaperNotFoundCard
          answerText={payload.answer}
          canAsk={canAsk}
          askDisabled={askDisabled}
          onAskAbout={onAskAbout}
          onOpenSources={onOpenSources}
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
      {workedLabel && (
        <div className="inline-flex w-fit items-center gap-1.5 text-muted-foreground text-xs">
          <Clock className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="tabular-nums">{workedLabel} · Papers</span>
        </div>
      )}

      <ThreadPrimitive.ViewportProvider>
        <MessageProvider message={threadMessage} index={0} isLast={false}>
          <MessagePrimitive.Root className="flex min-w-0 flex-col gap-3">
            {/* Answer markdown with inline [n] citation chips */}
            <MessagePrimitive.Parts components={{ Text: TextPart, Source: EmptyPart, Empty: EmptyPart }} />

            {/* Sources list rendered from assistant-ui SourceMessagePart primitives */}
            {payload.citations.length > 0 && (
              <section aria-label="Sources" className="flex min-w-0 flex-col gap-2 pt-0.5">
                <div className="flex items-center gap-1.5 font-medium text-muted-foreground text-xs">
                  <FileText className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Sources ({payload.citations.length})</span>
                </div>
                <div className="flex min-w-0 flex-col gap-1.5">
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
      </div>
    </div>
  );
}
