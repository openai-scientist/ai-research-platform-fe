export type MarkdownTableAlign = "left" | "center" | "right";

export interface ParsedMarkdownTable {
  headers: string[];
  alignments: MarkdownTableAlign[];
  rows: string[][];
}

const FENCE_RE = /^\s*(`{3,}|~{3,})/;
const DELIMITER_CELL_RE = /^:?-{3,}:?$/;
const DELIMITER_HINT_RE = /\|?\s*:?-{3,}:?\s*\|/;

/**
 * Splits a single Markdown table row into cell strings while respecting inline backtick spans
 * (`` `a | b` ``) and backslash-escaped pipes (`\|`).
 */
export function splitMarkdownTableRow(rawLine: string): string[] | null {
  const trimmed = rawLine.trim();
  if (!trimmed.includes("|")) return null;

  const cells: string[] = [];
  let current = "";
  let inBackticks = false;
  let backtickLen = 0;

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];

    if (ch === "`") {
      let run = 1;
      while (i + run < trimmed.length && trimmed[i + run] === "`") {
        run += 1;
      }
      if (!inBackticks) {
        inBackticks = true;
        backtickLen = run;
      } else if (run === backtickLen) {
        inBackticks = false;
        backtickLen = 0;
      }
      current += trimmed.slice(i, i + run);
      i += run - 1;
      continue;
    }

    if (!inBackticks && ch === "\\" && i + 1 < trimmed.length && trimmed[i + 1] === "|") {
      current += "|";
      i += 1;
      continue;
    }

    if (!inBackticks && ch === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }

    current += ch;
  }
  cells.push(current.trim());

  // Strip optional leading and trailing empty elements created by outer pipes `| a | b |`.
  if (trimmed.startsWith("|") && cells.length > 0 && cells[0] === "") {
    cells.shift();
  }
  if (trimmed.endsWith("|") && !trimmed.endsWith("\\|") && cells.length > 0 && cells[cells.length - 1] === "") {
    cells.pop();
  }

  return cells.length > 0 ? cells : null;
}

/**
 * Parses a GFM table alignment/delimiter row (e.g. `| --- | :---: | ---: |`).
 * Returns `null` if any cell is not a valid GFM delimiter cell.
 */
export function parseTableDelimiterRow(rawLine: string): MarkdownTableAlign[] | null {
  const trimmed = rawLine.trim();
  if (!trimmed.includes("-") || !trimmed.includes("|")) return null;
  const cells = splitMarkdownTableRow(trimmed);
  if (!cells || cells.length === 0) return null;

  // Require either >= 2 columns or explicit outer pipes on single-column tables to avoid false positives.
  const hasOuterPipes = trimmed.startsWith("|") && trimmed.endsWith("|");
  if (cells.length === 1 && !hasOuterPipes) return null;

  const alignments: MarkdownTableAlign[] = [];
  for (const cell of cells) {
    if (!DELIMITER_CELL_RE.test(cell)) return null;
    const startsColon = cell.startsWith(":");
    const endsColon = cell.endsWith(":");
    if (startsColon && endsColon) {
      alignments.push("center");
    } else if (endsColon) {
      alignments.push("right");
    } else {
      alignments.push("left");
    }
  }
  return alignments;
}

/**
 * Splits a single collapsed line at top-level `|\s*|` row boundaries outside backtick spans
 * and escaped pipes, restoring each split segment's outer pipes.
 */
function splitCollapsedPipeRows(trimmed: string): string[] | null {
  const segments: string[] = [];
  let start = 0;
  let inBackticks = false;
  let backtickLen = 0;

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];

    if (ch === "`") {
      let run = 1;
      while (i + run < trimmed.length && trimmed[i + run] === "`") {
        run += 1;
      }
      if (!inBackticks) {
        inBackticks = true;
        backtickLen = run;
      } else if (run === backtickLen) {
        inBackticks = false;
        backtickLen = 0;
      }
      i += run - 1;
      continue;
    }

    if (!inBackticks && ch === "\\" && i + 1 < trimmed.length && trimmed[i + 1] === "|") {
      i += 1;
      continue;
    }

    if (!inBackticks && ch === "|") {
      let wsEnd = i + 1;
      while (wsEnd < trimmed.length && (trimmed[wsEnd] === " " || trimmed[wsEnd] === "\t")) {
        wsEnd += 1;
      }
      if (wsEnd < trimmed.length && trimmed[wsEnd] === "|") {
        const segment = trimmed.slice(start, i + 1).trim();
        if (segment) segments.push(segment);
        start = wsEnd;
        i = wsEnd;
      }
    }
  }

  const tail = trimmed.slice(start).trim();
  if (tail) segments.push(tail);
  return segments.length >= 2 ? segments : null;
}

/** Finds the index of the first unescaped `|` outside inline backtick spans, or `-1` if none exists. */
function findFirstTopLevelPipe(trimmed: string): number {
  let inBackticks = false;
  let backtickLen = 0;

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === "`") {
      let run = 1;
      while (i + run < trimmed.length && trimmed[i + run] === "`") {
        run += 1;
      }
      if (!inBackticks) {
        inBackticks = true;
        backtickLen = run;
      } else if (run === backtickLen) {
        inBackticks = false;
        backtickLen = 0;
      }
      i += run - 1;
      continue;
    }
    if (!inBackticks && ch === "\\" && i + 1 < trimmed.length && trimmed[i + 1] === "|") {
      i += 1;
      continue;
    }
    if (!inBackticks && ch === "|") {
      return i;
    }
  }
  return -1;
}

/**
 * Attempts to recover a collapsed single-line GFM table, supporting:
 * 1. Collapsed tables with a GFM delimiter row (with optional leading/trailing prose on the same line):
 *    `Here is a summary [1]: | Col A | Col B | | --- | ---: | | Foo | 42 [1] |`
 * 2. Legacy pre-3ec619d9f flattened paper-answer tables whose uncited header/delimiter rows were dropped
 *    by sentence filtering, leaving >= 2 strict pipe-bounded rows of equal column count (>= 2):
 *    `| Self-Attention | O(n^2) [1] | | Recurrent | O(n) [2] |`
 *    (recovers with an empty header row so no fake column headings are invented and all rows stay in `tbody`).
 * Returns `null` unless strict structural validation passes, leaving normal prose and code untouched.
 */
function expandCollapsedTableLine(rawLine: string): string[] | null {
  const trimmed = rawLine.trim();
  const firstPipe = findFirstTopLevelPipe(trimmed);
  if (firstPipe === -1) return null;

  const leadingProse = firstPipe > 0 ? trimmed.slice(0, firstPipe).trim() : "";
  const tableCandidate = trimmed.slice(firstPipe).trim();
  if (!tableCandidate.startsWith("|")) return null;

  const candidateRows = splitCollapsedPipeRows(tableCandidate);
  if (!candidateRows || candidateRows.length < 2) return null;

  const headerCells = splitMarkdownTableRow(candidateRows[0]);
  const alignments = DELIMITER_HINT_RE.test(candidateRows[1]) ? parseTableDelimiterRow(candidateRows[1]) : null;

  // Path 1: Standard collapsed GFM table with an explicit delimiter row.
  if (headerCells && alignments && headerCells.length === alignments.length) {
    if (headerCells.every((cell) => cell.length === 0)) return null;

    const expanded: string[] = [];
    if (leadingProse) {
      expanded.push(leadingProse, "");
    }
    expanded.push(candidateRows[0], candidateRows[1]);
    let trailingProse: string | null = null;

    for (let i = 2; i < candidateRows.length; i += 1) {
      const row = candidateRows[i];
      const isLast = i === candidateRows.length - 1;
      let tableRow = row;

      if (isLast && !row.endsWith("|")) {
        const lastPipe = row.lastIndexOf("|");
        if (lastPipe > 0) {
          const maybeRow = row.slice(0, lastPipe + 1).trim();
          const maybeTail = row.slice(lastPipe + 1).trim();
          const maybeCells = splitMarkdownTableRow(maybeRow);
          if (maybeCells && maybeCells.length === alignments.length && maybeTail) {
            tableRow = maybeRow;
            trailingProse = maybeTail;
          }
        }
      }

      const cells = splitMarkdownTableRow(tableRow);
      if (!cells || cells.length === 0) return null;
      expanded.push(tableRow);
    }

    if (trailingProse) {
      expanded.push("", trailingProse);
    }
    return expanded;
  }

  // Path 2: Legacy headerless flattened table (strictly >= 2 outer-pipe-bounded rows with identical colCount >= 2).
  if (!headerCells || headerCells.length < 2) return null;
  const colCount = headerCells.length;
  const bodyRows: string[] = [];
  let trailingProse: string | null = null;

  for (let i = 0; i < candidateRows.length; i += 1) {
    const row = candidateRows[i];
    const isLast = i === candidateRows.length - 1;
    let tableRow = row;

    if (!tableRow.startsWith("|")) return null;
    if (isLast && !tableRow.endsWith("|")) {
      const lastPipe = tableRow.lastIndexOf("|");
      if (lastPipe <= 0) return null;
      const maybeRow = tableRow.slice(0, lastPipe + 1).trim();
      const maybeTail = tableRow.slice(lastPipe + 1).trim();
      const maybeCells = splitMarkdownTableRow(maybeRow);
      if (!maybeCells || maybeCells.length !== colCount || !maybeTail) return null;
      tableRow = maybeRow;
      trailingProse = maybeTail;
    } else if (!tableRow.endsWith("|")) {
      return null;
    }

    if (parseTableDelimiterRow(tableRow) !== null) return null;
    const cells = splitMarkdownTableRow(tableRow);
    if (!cells || cells.length !== colCount) return null;
    if (cells.filter((cell) => cell.length > 0).length < 2) return null;
    bodyRows.push(tableRow);
  }

  if (bodyRows.length < 2) return null;

  const emptyHeaderRow = `| ${Array<string>(colCount).fill("").join(" | ")} |`;
  const syntheticDelimiterRow = `| ${Array<string>(colCount).fill("---").join(" | ")} |`;
  const expanded: string[] = [];
  if (leadingProse) {
    expanded.push(leadingProse, "");
  }
  expanded.push(emptyHeaderRow, syntheticDelimiterRow, ...bodyRows);
  if (trailingProse) {
    expanded.push("", trailingProse);
  }
  return expanded;
}

/**
 * Normalizes malformed single-line / collapsed GFM table lines into valid newline-separated
 * GFM tables while strictly preserving fenced code blocks, inline code, and normal prose.
 */
export function normalizeCollapsedGfmTables(markdown: string): string {
  if (!markdown.includes("|")) {
    return markdown;
  }

  const lines = markdown.split(/\r?\n/);
  const output: string[] = [];
  let activeFence: { char: string; len: number } | null = null;
  let changed = false;

  for (const line of lines) {
    const fenceMatch: RegExpExecArray | null = FENCE_RE.exec(line);
    if (fenceMatch !== null) {
      const marker = fenceMatch[1];
      const char = marker[0];
      if (!activeFence) {
        activeFence = { char, len: marker.length };
      } else if (activeFence.char === char && marker.length >= activeFence.len) {
        activeFence = null;
      }
      output.push(line);
      continue;
    }

    if (activeFence) {
      output.push(line);
      continue;
    }

    const expanded = expandCollapsedTableLine(line);
    if (expanded) {
      changed = true;
      output.push(...expanded);
    } else {
      output.push(line);
    }
  }

  return changed ? output.join("\n") : markdown;
}

const STOP_TABLE_LINE_RE = /^(?:#{1,6}\s+|[-*•]\s+|\d+[.)]\s+|```|~~~)/;

/**
 * Parses a GFM pipe table starting at `startIndex` in `lines`.
 * Returns `null` if `lines[startIndex]` and `lines[startIndex + 1]` do not form a valid header + delimiter pair.
 */
export function parseGfmTableAt(
  lines: readonly string[],
  startIndex: number,
): { table: ParsedMarkdownTable; nextIndex: number } | null {
  if (startIndex + 1 >= lines.length) return null;

  const headerLine = lines[startIndex].trim();
  const delimiterLine = lines[startIndex + 1].trim();
  if (!headerLine || !delimiterLine) return null;
  if (STOP_TABLE_LINE_RE.test(headerLine)) return null;

  const headers = splitMarkdownTableRow(headerLine);
  const alignments = parseTableDelimiterRow(delimiterLine);
  if (!headers || !alignments || headers.length !== alignments.length) return null;
  const allHeadersEmpty = headers.every((cell) => cell.length === 0);

  const colCount = headers.length;
  const rows: string[][] = [];
  let cursor = startIndex + 2;

  while (cursor < lines.length) {
    const trimmed = lines[cursor].trim();
    if (!trimmed || STOP_TABLE_LINE_RE.test(trimmed) || !trimmed.includes("|")) {
      break;
    }
    // Stop if another header+delimiter table immediately starts here.
    if (parseTableDelimiterRow(trimmed) !== null) {
      break;
    }
    const cells = splitMarkdownTableRow(trimmed);
    if (!cells) break;
    const normalizedRow =
      cells.length >= colCount
        ? cells.slice(0, colCount)
        : [...cells, ...Array<string>(colCount - cells.length).fill("")];
    rows.push(normalizedRow);
    cursor += 1;
  }

  if (allHeadersEmpty && rows.length === 0) return null;

  return {
    table: { headers, alignments, rows },
    nextIndex: cursor,
  };
}

/** True when `markdown` contains at least one valid (or collapsed recoverable) GFM table outside code fences. */
export function containsMarkdownTable(markdown: string): boolean {
  if (!markdown.includes("|")) return false;
  const normalized = normalizeCollapsedGfmTables(markdown);
  const lines = normalized.split(/\r?\n/);
  let activeFence: { char: string; len: number } | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const fenceMatch: RegExpExecArray | null = FENCE_RE.exec(lines[i]);
    if (fenceMatch !== null) {
      const marker = fenceMatch[1];
      const char = marker[0];
      if (!activeFence) activeFence = { char, len: marker.length };
      else if (activeFence.char === char && marker.length >= activeFence.len) activeFence = null;
      continue;
    }
    if (activeFence) continue;
    if (parseGfmTableAt(lines, i) !== null) return true;
  }
  return false;
}
