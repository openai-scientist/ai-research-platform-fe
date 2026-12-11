"use client";

import { Fragment, useMemo } from "react";

import { cn } from "cn";

import { tokenizeFormattedText } from "./explore-format";
import {
  type MarkdownTableAlign,
  normalizeCollapsedGfmTables,
  type ParsedMarkdownTable,
  parseGfmTableAt,
} from "./explore-markdown-tables";

/**
 * Renders prose with bolded key numbers, sensibly rounded floats/percentages
 * (e.g. `11.6984804583%` -> `11.7%`), and exact unrounded values in hover tooltips.
 */
export function FormattedRichText({ text, className }: { readonly text: string; readonly className?: string }) {
  const tokens = useMemo(() => tokenizeFormattedText(text), [text]);

  return (
    <span className={className}>
      {tokens.map((token, index) => {
        if (!token.bold) {
          // biome-ignore lint/suspicious/noArrayIndexKey: static token slice order from text
          return <span key={index}>{token.text}</span>;
        }
        return (
          <strong
            // biome-ignore lint/suspicious/noArrayIndexKey: static token slice order from text
            key={index}
            title={token.exact}
            className={cn(
              "font-semibold text-foreground tabular-nums",
              token.exact &&
                "cursor-help decoration-muted-foreground/45 decoration-dotted underline-offset-2 hover:underline",
            )}
          >
            {token.text}
          </strong>
        );
      })}
    </span>
  );
}

type InlineSegment = { kind: "code"; text: string } | { kind: "italic"; text: string } | { kind: "rich"; text: string };

const INLINE_CODE_RE = /`([^`]+)`/g;
const INLINE_ITALIC_RE = /(?<!\*)\*([^*]+)\*(?!\*)/g;

function parseInlineMarkdown(text: string): InlineSegment[] {
  if (!text) return [];
  const segments: InlineSegment[] = [];
  let cursor = 0;
  INLINE_CODE_RE.lastIndex = 0;

  const pushNonCode = (chunk: string) => {
    if (!chunk) return;
    let iCursor = 0;
    INLINE_ITALIC_RE.lastIndex = 0;
    let iMatch: RegExpExecArray | null = INLINE_ITALIC_RE.exec(chunk);
    while (iMatch !== null) {
      if (iMatch.index > iCursor) {
        segments.push({ kind: "rich", text: chunk.slice(iCursor, iMatch.index) });
      }
      segments.push({ kind: "italic", text: iMatch[1] });
      iCursor = iMatch.index + iMatch[0].length;
      iMatch = INLINE_ITALIC_RE.exec(chunk);
    }
    if (iCursor < chunk.length) {
      segments.push({ kind: "rich", text: chunk.slice(iCursor) });
    }
  };

  let match: RegExpExecArray | null = INLINE_CODE_RE.exec(text);
  while (match !== null) {
    if (match.index > cursor) {
      pushNonCode(text.slice(cursor, match.index));
    }
    segments.push({ kind: "code", text: match[1] });
    cursor = match.index + match[0].length;
    match = INLINE_CODE_RE.exec(text);
  }
  if (cursor < text.length) {
    pushNonCode(text.slice(cursor));
  }

  return segments;
}

/** Inline markdown span supporting `` `code` ``, `*italic*`, `**bold**`, and formatted key numbers. */
export function ExploreInlineMarkdown({ text, className }: { readonly text: string; readonly className?: string }) {
  const segments = useMemo(() => parseInlineMarkdown(text), [text]);
  if (segments.length === 0) return null;

  return (
    <span className={className}>
      {segments.map((segment, index) => {
        if (segment.kind === "code") {
          return (
            <code
              // biome-ignore lint/suspicious/noArrayIndexKey: static inline markdown token order
              key={index}
              className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em] text-foreground"
            >
              {segment.text}
            </code>
          );
        }
        if (segment.kind === "italic") {
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: static inline markdown token order
            <em key={index} className="italic">
              <FormattedRichText text={segment.text} />
            </em>
          );
        }
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: static inline markdown token order
          <Fragment key={index}>
            <FormattedRichText text={segment.text} />
          </Fragment>
        );
      })}
    </span>
  );
}

type MarkdownBlock =
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "ul"; items: string[] }
  | { kind: "ol"; items: string[] }
  | { kind: "table"; table: ParsedMarkdownTable }
  | { kind: "code"; text: string };

const MD_HEADING_RE = /^#{1,6}\s+(.+)$/;
const MD_UL_RE = /^[-*•]\s+(.+)$/;
const MD_OL_RE = /^\d+[.)]\s+(.+)$/;
const MD_FENCE_RE = /^(`{3,}|~{3,})/;

function tableCellAlignClass(align: MarkdownTableAlign): string {
  if (align === "right") return "text-right tabular-nums";
  if (align === "center") return "text-center";
  return "text-left";
}

/** Semantic, horizontally scrollable GFM table rendered with inline markdown + number formatting in every cell. */
export function ExploreMarkdownTable({
  table,
  className,
}: {
  readonly table: ParsedMarkdownTable;
  readonly className?: string;
}) {
  if (table.headers.length === 0) return null;
  const hasHeaderText = table.headers.some((header) => header.trim().length > 0);

  return (
    <div
      data-markdown-table="true"
      className={cn("my-1 min-w-0 overflow-x-auto rounded-xl border border-border/70 bg-card/85 shadow-2xs", className)}
    >
      <table className="w-full border-collapse text-xs">
        {hasHeaderText && (
          <thead>
            <tr className="border-border/65 border-b bg-muted/40">
              {table.headers.map((header, colIndex) => (
                <th
                  // biome-ignore lint/suspicious/noArrayIndexKey: static parsed markdown table header order
                  key={colIndex}
                  scope="col"
                  className={cn(
                    "whitespace-nowrap px-3 py-2 font-medium text-foreground",
                    tableCellAlignClass(table.alignments[colIndex] ?? "left"),
                  )}
                >
                  <ExploreInlineMarkdown text={header} />
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {table.rows.map((row, rowIndex) => (
            <tr
              // biome-ignore lint/suspicious/noArrayIndexKey: static parsed markdown table row order
              key={rowIndex}
              className="border-border/50 border-b transition-colors last:border-b-0 hover:bg-muted/25"
            >
              {row.map((cell, colIndex) => (
                <td
                  // biome-ignore lint/suspicious/noArrayIndexKey: static parsed markdown table cell order
                  key={colIndex}
                  className={cn(
                    "px-3 py-2 text-foreground/90",
                    tableCellAlignClass(table.alignments[colIndex] ?? "left"),
                  )}
                >
                  <ExploreInlineMarkdown text={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function parseExploreMarkdownBlocks(text: string): MarkdownBlock[] {
  const normalized = normalizeCollapsedGfmTables(text);
  const lines = normalized.split(/\r?\n/);
  const blocks: MarkdownBlock[] = [];
  let paragraph: string[] = [];
  let listKind: "ul" | "ol" | null = null;
  let listItems: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    blocks.push({ kind: "paragraph", text: paragraph.join(" ") });
    paragraph = [];
  };

  const flushList = () => {
    if (!listKind || listItems.length === 0) {
      listKind = null;
      listItems = [];
      return;
    }
    blocks.push({ kind: listKind, items: listItems });
    listKind = null;
    listItems = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }

    const fenceMatch: RegExpExecArray | null = MD_FENCE_RE.exec(trimmed);
    if (fenceMatch !== null) {
      flushParagraph();
      flushList();
      const fenceMarker = fenceMatch[1];
      const fenceChar = fenceMarker[0];
      const codeLines: string[] = [];
      let cursor = i + 1;
      while (cursor < lines.length) {
        const closeMatch: RegExpExecArray | null = MD_FENCE_RE.exec(lines[cursor].trim());
        if (closeMatch !== null && closeMatch[1][0] === fenceChar && closeMatch[1].length >= fenceMarker.length) {
          break;
        }
        codeLines.push(lines[cursor]);
        cursor += 1;
      }
      blocks.push({ kind: "code", text: codeLines.join("\n") });
      i = cursor;
      continue;
    }

    const parsedTable = parseGfmTableAt(lines, i);
    if (parsedTable) {
      flushParagraph();
      flushList();
      blocks.push({ kind: "table", table: parsedTable.table });
      i = parsedTable.nextIndex - 1;
      continue;
    }

    const headingMatch: RegExpExecArray | null = MD_HEADING_RE.exec(trimmed);
    if (headingMatch !== null) {
      flushParagraph();
      flushList();
      blocks.push({ kind: "heading", text: headingMatch[1].trim() });
      continue;
    }

    const ulMatch: RegExpExecArray | null = MD_UL_RE.exec(trimmed);
    if (ulMatch !== null) {
      flushParagraph();
      if (listKind !== "ul") {
        flushList();
        listKind = "ul";
      }
      listItems.push(ulMatch[1].trim());
      continue;
    }

    const olMatch: RegExpExecArray | null = MD_OL_RE.exec(trimmed);
    if (olMatch !== null) {
      flushParagraph();
      if (listKind !== "ol") {
        flushList();
        listKind = "ol";
      }
      listItems.push(olMatch[1].trim());
      continue;
    }

    if (listKind && listItems.length > 0) {
      listItems[listItems.length - 1] = `${listItems[listItems.length - 1]} ${trimmed}`;
    } else {
      paragraph.push(trimmed);
    }
  }

  flushParagraph();
  flushList();
  return blocks;
}

/**
 * Multi-line markdown block renderer built on `FormattedRichText`:
 * supports headings, paragraphs, GFM tables (including collapsed single-line tables), fenced code,
 * bullet/ordered lists, inline `` `code` ``, `*italic*`, `**bold**`, and smart number rounding.
 */
export function ExploreMarkdown({ text, className }: { readonly text: string; readonly className?: string }) {
  const blocks = useMemo(() => parseExploreMarkdownBlocks(text), [text]);
  if (blocks.length === 0) return null;

  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5 text-foreground/90 text-sm leading-relaxed", className)}>
      {blocks.map((block, index) => {
        if (block.kind === "heading") {
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: static parsed markdown order
            <h4 key={index} className="pt-0.5 font-semibold text-foreground text-xs">
              <ExploreInlineMarkdown text={block.text} />
            </h4>
          );
        }
        if (block.kind === "table") {
          // biome-ignore lint/suspicious/noArrayIndexKey: static parsed markdown order
          return <ExploreMarkdownTable key={index} table={block.table} />;
        }
        if (block.kind === "code") {
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: static parsed markdown order
            <pre key={index} className="overflow-x-auto rounded-lg bg-muted/60 p-2.5 font-mono text-foreground text-xs">
              <code>{block.text}</code>
            </pre>
          );
        }
        if (block.kind === "ul") {
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: static parsed markdown order
            <ul key={index} className="flex list-disc flex-col gap-1 pl-4.5 marker:text-muted-foreground/70">
              {block.items.map((item, itemIndex) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: static parsed markdown list order
                <li key={itemIndex} className="min-w-0">
                  <ExploreInlineMarkdown text={item} />
                </li>
              ))}
            </ul>
          );
        }
        if (block.kind === "ol") {
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: static parsed markdown order
            <ol key={index} className="flex list-decimal flex-col gap-1 pl-4.5 marker:text-muted-foreground">
              {block.items.map((item, itemIndex) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: static parsed markdown list order
                <li key={itemIndex} className="min-w-0">
                  <ExploreInlineMarkdown text={item} />
                </li>
              ))}
            </ol>
          );
        }
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: static parsed markdown order
          <p key={index} className="wrap-break-word min-w-0">
            <ExploreInlineMarkdown text={block.text} />
          </p>
        );
      })}
    </div>
  );
}
