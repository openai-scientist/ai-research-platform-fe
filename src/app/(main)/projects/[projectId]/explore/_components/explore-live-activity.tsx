"use client";

import { memo, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { Code2, FileText, Globe, Table2 } from "lucide-react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import type { PluggableList } from "unified";

import { CodeBlock } from "@/components/affectui/code-block";
import type { ExploreProgressSource, ExploreReportProgressItem } from "@/lib/api/services/fetch-explore";

import {
  createDraftStream,
  type DraftStream,
  markdownBlocks,
  useDraftText,
  useSmoothText,
} from "./explore-draft-stream";
import { detailAfter, parsePartialJson } from "./explore-explanation-stream";
import { rehypeFadeWords } from "./explore-fade-words";
import { normalizeCollapsedGfmTables } from "./explore-markdown-tables";
import { latexDelimitersToMath } from "./explore-math";
import { stripProgressLabelMarkdown } from "./explore-progress-timeline";
import { closeOpenMarkdown } from "./explore-reveal";

import "katex/dist/katex.min.css";

const VISIBLE_SOURCES = 4;
const DRAFT_REMARK_PLUGINS = [remarkGfm, [remarkMath, { singleDollarTextMath: false }]] satisfies PluggableList;
const DRAFT_REHYPE_PLUGINS = [
  [rehypeKatex, { trust: false, strict: "ignore", throwOnError: false, maxExpand: 1000 }],
  rehypeFadeWords,
] satisfies PluggableList;
const SETTLED_REHYPE_PLUGINS = [
  [rehypeKatex, { trust: false, strict: "ignore", throwOnError: false, maxExpand: 1000 }],
] satisfies PluggableList;

/**
 * Markdown for an answer still being written: a formula whose closing \) or \] has not arrived
 * yet is held back, then open emphasis is closed, so nothing half-written shows as syntax.
 */
export function draftMarkdown(text: string): string {
  let shown = text;
  for (const [open, close] of [
    ["\\(", "\\)"],
    ["\\[", "\\]"],
  ] as const) {
    const at = shown.lastIndexOf(open);
    if (at !== -1 && shown.indexOf(close, at) === -1) shown = shown.slice(0, at);
  }
  return closeOpenMarkdown(latexDelimitersToMath(normalizeCollapsedGfmTables(shown)));
}

/** Every source the backend reported handing to retrieval or analysis, once each, in order. */
export function activitySources(items: readonly ExploreReportProgressItem[]): ExploreProgressSource[] {
  const seen = new Map<string, ExploreProgressSource>();
  for (const item of items)
    for (const source of item.sources ?? []) {
      const key = `${source.kind}:${source.id || source.label}`;
      if (!seen.has(key)) seen.set(key, source);
    }
  return [...seen.values()];
}

/** Whole seconds since the ask started, as "7s" or "1m 05s". */
export function thinkingElapsed(startedAtMs: number, nowMs: number): string {
  const seconds = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
}

function ThinkingGlyph({ active }: { active: boolean }) {
  return (
    <span aria-hidden="true" className={cn("explore-think-grid", active && "explore-think-grid-active")}>
      {Array.from({ length: 9 }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed 3×3 glyph
        <span key={i} />
      ))}
    </span>
  );
}

function SourceChip({ source }: { source: ExploreProgressSource }) {
  const Icon = source.kind === "paper" ? FileText : Table2;
  return (
    <span
      title={source.label}
      className="inline-flex max-w-60 items-center gap-1.5 rounded-md border border-border/70 bg-muted/50 px-2 py-1 text-foreground/90 text-xs"
    >
      <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="truncate">{source.label}</span>
    </span>
  );
}

/**
 * What the model is doing while an ask runs, as the backend reports it over the ask stream:
 * "Thinking" with the time so far, the sources it searched, then each step, the current one
 * highlighted. Nothing is shown that the backend did not report.
 */
export function ExploreLiveActivity({
  startedAtMs,
  items,
  stopping = false,
  analysisDetail = null,
}: {
  startedAtMs: number;
  items: readonly ExploreReportProgressItem[];
  stopping?: boolean;
  /** Shown inside the analysis step (the code the model is writing for it). */
  analysisDetail?: ReactNode;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);

  const sources = useMemo(() => activitySources(items), [items]);
  const steps = items.filter((item) => item.type !== "route" || items.length === 1);
  const hiddenSources = sources.length - VISIBLE_SOURCES;
  const searchedPapers = sources.some((source) => source.kind === "paper");
  const analysisIndex = steps.findLastIndex((item) => item.type === "synthesize");

  return (
    <div
      className="explore-message-enter flex min-w-0 flex-col gap-3 text-sm"
      aria-live="polite"
      data-live-progress="true"
    >
      <div className="flex items-center gap-2.5">
        <ThinkingGlyph active={!stopping} />
        <span className={cn("font-medium", stopping ? "text-muted-foreground" : "explore-title-shimmer")}>
          {stopping ? "Stopping" : "Thinking"}
        </span>
        <span className="text-muted-foreground tabular-nums">{thinkingElapsed(startedAtMs, nowMs)}</span>
      </div>

      {sources.length > 0 && (
        <div className="explore-message-enter flex min-w-0 flex-col gap-2">
          <div className="flex items-center gap-2.5 text-foreground/80">
            <Globe className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span>{searchedPapers ? "Searched" : "Loaded"}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 pl-6.5">
            {sources.slice(0, VISIBLE_SOURCES).map((source) => (
              <SourceChip key={`${source.kind}:${source.id || source.label}`} source={source} />
            ))}
            {hiddenSources > 0 && (
              <span
                title={sources
                  .slice(VISIBLE_SOURCES)
                  .map((source) => source.label)
                  .join(", ")}
                className="inline-flex items-center rounded-md border border-border/70 px-2 py-1 text-muted-foreground text-xs tabular-nums"
              >
                +{hiddenSources} more
              </span>
            )}
          </div>
        </div>
      )}

      {steps.length > 0 && (
        <ol className="flex min-w-0 flex-col">
          {steps.map((item, index) => {
            const last = index === steps.length - 1;
            const detail = index === analysisIndex ? analysisDetail : null;
            const active = last && !stopping && item.type !== "error";
            return (
              <li key={`${item.at}-${item.type}`} className="explore-message-enter flex min-w-0 items-stretch gap-2.5">
                <span aria-hidden="true" className="relative flex w-4 shrink-0 flex-col items-center">
                  {index > 0 && <span className="h-1.5 w-px bg-border" />}
                  <span
                    className={cn(
                      "mt-[3px] shrink-0",
                      index === 0 && "mt-[9px]",
                      active ? "explore-step-active size-2 rounded-[2px] bg-sky-500" : "size-1.5 rounded-full",
                      !active && (item.type === "error" ? "bg-destructive" : "bg-muted-foreground/50"),
                    )}
                  />
                  {!last && <span className="w-px flex-1 bg-border" />}
                </span>
                <div className={cn("flex min-w-0 flex-1 flex-col pb-3", last && "pb-0")}>
                  <span
                    className={cn(
                      "min-w-0 leading-6",
                      active && "explore-title-shimmer",
                      !active && (item.type === "error" ? "text-destructive" : "text-muted-foreground"),
                    )}
                  >
                    {stripProgressLabelMarkdown(item.label)}
                  </span>
                  {detail}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/** Tables in an answer look like the tables of a saved answer. */
const ANSWER_COMPONENTS: Components = {
  table: ({ children }) => (
    <div data-markdown-table="true" className="my-3 min-w-0 overflow-x-auto rounded-lg border border-border">
      <table className="w-full border-collapse text-[13px] leading-5">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-muted/60">{children}</thead>,
  tr: ({ children }) => <tr className="border-border border-b last:border-b-0">{children}</tr>,
  th: ({ children, style }) => (
    <th
      className="whitespace-nowrap border-border border-b px-4 py-3 text-left font-semibold text-foreground"
      style={style}
    >
      {children}
    </th>
  ),
  td: ({ children, style }) => (
    <td className="px-4 py-3 text-foreground/90 tabular-nums" style={style}>
      {children}
    </td>
  ),
};

/** One block of the answer; a finished block is not parsed or rendered again. */
const DraftBlock = memo(function DraftBlock({ source }: { source: string }) {
  return (
    <ReactMarkdown
      skipHtml
      remarkPlugins={DRAFT_REMARK_PLUGINS}
      rehypePlugins={DRAFT_REHYPE_PLUGINS}
      components={ANSWER_COMPONENTS}
    >
      {source}
    </ReactMarkdown>
  );
});

/** A block that was on screen before the answer grew: shown as it is, without fading in. */
const SettledBlock = memo(function SettledBlock({ source }: { source: string }) {
  return (
    <ReactMarkdown
      skipHtml
      remarkPlugins={DRAFT_REMARK_PLUGINS}
      rehypePlugins={SETTLED_REHYPE_PLUGINS}
      components={ANSWER_COMPONENTS}
    >
      {source}
    </ReactMarkdown>
  );
});

const DRAFT_ANSWER_CLASS =
  "explore-draft-answer min-w-0 text-foreground/95 text-sm leading-relaxed sm:text-[15px] [&_li]:min-w-0 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:min-w-0 [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5";

/**
 * The answer `text` so far, each word fading in as it appears. With `animate` false the text
 * there when it is first shown appears at once, and only what is added later fades in.
 * Set `fadeWords` to false for steady streaming without per-word blur transitions.
 */
export function DraftAnswerText({
  text,
  writing,
  animate = true,
  fadeWords = animate,
  className,
}: {
  text: string;
  writing: boolean;
  animate?: boolean;
  fadeWords?: boolean;
  className?: string;
}) {
  const isStatic = !writing && !animate;
  const [settled] = useState(() => (animate ? 0 : text.length));
  const [settledBlocks] = useState(() => (animate ? 0 : markdownBlocks(draftMarkdown(text)).length));
  const shown = useSmoothText(text, !writing, isStatic ? text.length : settled);
  const blocks = useMemo(() => markdownBlocks(draftMarkdown(isStatic ? text : shown)), [isStatic, shown, text]);
  if (!blocks.length) return null;
  const lastBlockIndex = blocks.length - 1;
  return (
    <div
      className={cn(DRAFT_ANSWER_CLASS, className)}
      data-draft-answer="true"
      data-writing={writing ? "true" : undefined}
    >
      {blocks.map((block, index) =>
        isStatic || !fadeWords || index < settledBlocks || index < lastBlockIndex ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: blocks only grow at the end
          <SettledBlock key={index} source={block} />
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: blocks only grow at the end
          <DraftBlock key={index} source={block} />
        ),
      )}
    </div>
  );
}

/**
 * The answer as the model writes it, before it is checked and saved, and after it the detailed
 * explanation as it is written (`explanation` streams the explanation's JSON).
 */
export function ExploreDraftAnswer({
  stream,
  explanation = null,
  writing,
}: {
  stream: DraftStream;
  explanation?: DraftStream | null;
  writing: boolean;
}) {
  const answer = useDraftText(stream);
  const explanationJson = useDraftText(explanation ?? EMPTY_STREAM);
  const text = [answer.trim(), detailAfter(answer, parsePartialJson(explanationJson))].filter(Boolean).join("\n\n");
  return text ? <DraftAnswerText text={text} writing={writing} /> : null;
}

const EMPTY_STREAM = createDraftStream();

const FENCE = "```";

/**
 * The block the analysis model is writing, or wrote last: the text inside its latest code fence
 * (its JSON plan, then its Python) and the fence's language; null before a fence has content.
 */
export function streamedCode(text: string): { code: string; language?: string } | null {
  const blocks: { code: string; language?: string }[] = [];
  let at = 0;
  for (;;) {
    const open = text.indexOf(FENCE, at);
    if (open === -1) break;
    const start = text.indexOf("\n", open);
    if (start === -1) break;
    const close = text.indexOf(FENCE, start);
    blocks.push({
      language: text.slice(open + FENCE.length, start).trim() || undefined,
      code: text.slice(start + 1, close === -1 ? undefined : close).replace(/\s+$/, ""),
    });
    if (close === -1) break;
    at = close + FENCE.length;
  }
  return blocks.findLast((block) => block.code.trim()) ?? null;
}

/** The analysis code as the model writes it, colored, its latest lines in view. */
export function ExploreCodeStream({ stream, writing }: { stream: DraftStream; writing: boolean }) {
  const block = streamedCode(useDraftText(stream));
  const boxRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const scroller = boxRef.current?.querySelector(".ui-code__scroll");
    if (scroller && block) scroller.scrollTop = scroller.scrollHeight;
  }, [block]);
  if (!block) return null;
  return (
    <div ref={boxRef} className="explore-message-enter flex min-w-0 flex-col gap-1 pt-1" data-code-stream="true">
      <div className="flex items-center gap-1.5 text-muted-foreground text-xs">
        <Code2 className="size-3 shrink-0" aria-hidden="true" />
        <span className={cn(writing && "explore-title-shimmer")}>{writing ? "Generating code" : "Code"}</span>
      </div>
      <CodeBlock
        className="explore-code-stream max-w-2xl"
        code={block.code}
        language={block.language ?? "python"}
        maxHeight={98}
        copyable={false}
      />
    </div>
  );
}
