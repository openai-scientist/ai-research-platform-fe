export type ColumnPercentMode = "none" | "raw-percent" | "unit-ratio";

export interface FormattedCell {
  display: string;
  /** Original unrounded string when formatting changed the value (shown as tooltip). */
  exact: string | null;
}

export interface FormattedTextToken {
  text: string;
  bold: boolean;
  /** Original raw number string when rounded/reformatted for display (shown as tooltip). */
  exact?: string;
}

export interface ParsedExplanation {
  lead: string;
  bullets: string[];
}

const intFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const floatFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const tinyFloatFormat = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 2 });
const percentFormat = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const EXPLICIT_PERCENT_TOKENS = new Set(["pct", "percent", "percentage"]);
const RATE_LIKE_TOKENS = new Set([
  "rate",
  "ratio",
  "share",
  "proportion",
  "conversion",
  "churn",
  "retention",
  "ctr",
  "cvr",
  "roi",
  "margin",
  "yield",
  "growth",
]);
const IDENTIFIER_OR_YEAR_TOKENS = new Set(["id", "year", "yr", "zip", "postal", "code", "phone", "month", "day"]);

function splitColumnTokens(columnName: string): string[] {
  return columnName
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9%]+/)
    .filter(Boolean);
}

/** True when a column name represents a percentage, rate, ratio, share, or similar proportion. */
export function isPercentLikeColumn(columnName: string): boolean {
  if (!columnName) return false;
  if (columnName.includes("%")) return true;
  const tokens = splitColumnTokens(columnName);
  return tokens.some((token) => EXPLICIT_PERCENT_TOKENS.has(token) || RATE_LIKE_TOKENS.has(token));
}

function isExplicitPercentColumn(columnName: string): boolean {
  if (columnName.includes("%")) return true;
  return splitColumnTokens(columnName).some((token) => EXPLICIT_PERCENT_TOKENS.has(token));
}

function isIdentifierOrYearColumn(columnName: string | undefined): boolean {
  if (!columnName) return false;
  return splitColumnTokens(columnName).some((token) => IDENTIFIER_OR_YEAR_TOKENS.has(token));
}

/**
 * Determines whether a column should be formatted as a percentage and whether its numeric values
 * are already in 0-100 scale (`"raw-percent"`) or 0-1 proportions (`"unit-ratio"`).
 */
export function inferColumnPercentMode(columnName: string, values: readonly unknown[]): ColumnPercentMode {
  if (!isPercentLikeColumn(columnName)) return "none";
  if (isExplicitPercentColumn(columnName)) return "raw-percent";

  const nums: number[] = [];
  for (const val of values) {
    if (typeof val === "number" && Number.isFinite(val)) {
      nums.push(val);
    }
  }
  if (nums.length === 0) return "raw-percent";

  const allWithinUnit = nums.every((n) => Math.abs(n) <= 1);
  const hasFraction = nums.some((n) => Math.abs(n) > 0 && Math.abs(n) < 1);
  return allWithinUnit && hasFraction ? "unit-ratio" : "raw-percent";
}

function formatNumericFloat(value: number): string {
  if (value === 0) return "0";
  if (Math.abs(value) < 0.01) return tinyFloatFormat.format(value);
  return floatFormat.format(value);
}

const STANDALONE_PERCENT_RE = /^([+-]?\d+(?:,\d{3})*(?:\.\d+)?)\s*%$/;

/**
 * Formats one result-table cell for display:
 * - Percent-like columns and `"11.6984804583%"` strings -> 1 decimal with `%` (`"11.7%"`)
 * - Other floats -> max 2 decimals with thousands separators (`"1,234.57"`)
 * - Integers -> thousands separators (`"45,211"`), except year/ID columns
 * Returns `exact` whenever formatting altered the raw value so callers can attach a tooltip.
 */
export function formatResultCell(
  value: unknown,
  options?: { columnName?: string; percentMode?: ColumnPercentMode },
): FormattedCell {
  if (value === null || value === undefined) return { display: "", exact: null };

  if (typeof value === "number") {
    if (!Number.isFinite(value)) return { display: String(value), exact: null };
    const raw = String(value);
    const mode = options?.percentMode ?? "none";

    if (mode === "raw-percent") {
      const display = `${percentFormat.format(value)}%`;
      return { display, exact: display === raw ? null : raw };
    }
    if (mode === "unit-ratio") {
      const display = `${percentFormat.format(value * 100)}%`;
      return { display, exact: raw };
    }
    if (Number.isInteger(value)) {
      if (isIdentifierOrYearColumn(options?.columnName)) {
        return { display: raw, exact: null };
      }
      const display = intFormat.format(value);
      return { display, exact: display === raw ? null : raw };
    }
    const display = formatNumericFloat(value);
    return { display, exact: display === raw ? null : raw };
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    const pctMatch: RegExpExecArray | null = STANDALONE_PERCENT_RE.exec(trimmed);
    if (pctMatch !== null) {
      const numeric = Number(pctMatch[1].replace(/,/g, ""));
      if (Number.isFinite(numeric)) {
        const display = `${percentFormat.format(numeric)}%`;
        return { display, exact: display === trimmed ? null : trimmed };
      }
    }
    return { display: value, exact: null };
  }

  if (typeof value === "object") {
    return { display: JSON.stringify(value), exact: null };
  }

  return { display: String(value), exact: null };
}

/**
 * Matches either protected non-number spans (ISO dates, identifiers with digits like `col_1` or `Q2`)
 * or standalone numeric values with optional currency prefix and unit/percent suffix.
 * Uses positional capturing groups for ES2017 compatibility:
 * 1: iso date, 2: identifier, 3: currency prefix, 4: sign, 5: number, 6: unit/percent suffix.
 */
const TEXT_NUMBER_SCANNER_RE =
  /(\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?\b)|(\b[A-Za-z_][A-Za-z0-9_]*\d+[A-Za-z0-9_]*\b)|(?<![A-Za-z0-9_.])([$€£])?([+-])?(\d+(?:,\d{3})*(?:\.\d+)?)(%|(?:\s?[x×])|[kKmMbB](?![A-Za-z]))?(?![A-Za-z0-9_]|\.\d)/g;

function formatMatchedProseNumber(groups: {
  raw: string;
  prefix: string;
  sign: string;
  num: string;
  suffix: string;
}): FormattedTextToken {
  const { raw, prefix, sign, num, suffix } = groups;
  const cleanNum = num.replace(/,/g, "");
  const numeric = Number(cleanNum);
  if (!Number.isFinite(numeric)) {
    return { text: raw, bold: false };
  }

  const hasDecimal = cleanNum.includes(".");
  let formattedNumber: string;

  if (suffix === "%") {
    formattedNumber = hasDecimal ? percentFormat.format(numeric) : intFormat.format(numeric);
  } else if (hasDecimal) {
    formattedNumber = formatNumericFloat(numeric);
  } else if (
    !prefix &&
    !sign &&
    !suffix &&
    !num.includes(",") &&
    cleanNum.length === 4 &&
    numeric >= 1900 &&
    numeric <= 2099
  ) {
    // Keep 4-digit years like "2024" ungrouped without a thousands comma.
    formattedNumber = cleanNum;
  } else {
    formattedNumber = intFormat.format(numeric);
  }

  const display = `${prefix}${sign}${formattedNumber}${suffix}`;
  return {
    text: display,
    bold: true,
    ...(display !== raw ? { exact: raw } : {}),
  };
}

function tokenizeNumbersInSpan(text: string, forceBold: boolean): FormattedTextToken[] {
  const tokens: FormattedTextToken[] = [];
  let cursor = 0;
  TEXT_NUMBER_SCANNER_RE.lastIndex = 0;

  let match: RegExpExecArray | null = TEXT_NUMBER_SCANNER_RE.exec(text);
  while (match !== null) {
    const [, iso, ident, prefix, sign, num, suffix] = match;
    if (iso || ident || !num) {
      match = TEXT_NUMBER_SCANNER_RE.exec(text);
      continue;
    }

    if (match.index > cursor) {
      tokens.push({ text: text.slice(cursor, match.index), bold: forceBold });
    }

    const formatted = formatMatchedProseNumber({
      raw: match[0],
      prefix: prefix ?? "",
      sign: sign ?? "",
      num,
      suffix: suffix ?? "",
    });
    tokens.push({ ...formatted, bold: true });
    cursor = match.index + match[0].length;
    match = TEXT_NUMBER_SCANNER_RE.exec(text);
  }

  if (cursor < text.length) {
    tokens.push({ text: text.slice(cursor), bold: forceBold });
  }
  return tokens;
}

/**
 * Tokenizes a single line of explanation text:
 * - Honors markdown `**bold**` markers
 * - Formats floats (percents -> 1 decimal, other floats -> max 2 decimals, thousands separators)
 * - Bolds key numbers and attaches the original raw string in `exact` for tooltips
 */
export function tokenizeFormattedText(text: string): FormattedTextToken[] {
  if (!text) return [];
  const tokens: FormattedTextToken[] = [];
  const boldPattern = /\*\*([^*]+)\*\*/g;
  let cursor = 0;
  let match: RegExpExecArray | null = boldPattern.exec(text);

  while (match !== null) {
    if (match.index > cursor) {
      tokens.push(...tokenizeNumbersInSpan(text.slice(cursor, match.index), false));
    }
    tokens.push(...tokenizeNumbersInSpan(match[1], true));
    cursor = match.index + match[0].length;
    match = boldPattern.exec(text);
  }

  if (cursor < text.length) {
    tokens.push(...tokenizeNumbersInSpan(text.slice(cursor), false));
  }

  return tokens;
}

const MARKDOWN_BULLET_RE = /^\s*(?:[-*•]|\d+[.)])\s+(.+)$/;
const ABBREVIATION_END_RE =
  /(?:\b(?:e\.g|i\.e|vs|etc|approx|avg|min|max|std|fig|no|dr|mr|mrs|ms|st|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec))\.$/i;

function splitPlainTextIntoClauses(text: string): string[] {
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (!collapsed) return [];

  // 1. Split on semicolons first (`; `), which often separate parallel findings.
  const semiParts = collapsed
    .split(/\s*;\s+/)
    .map((part) => part.trim())
    .filter(Boolean);

  // 2. Split each semicolon clause on sentence boundaries while protecting abbreviations and decimals.
  const clauses: string[] = [];
  for (const part of semiParts) {
    let start = 0;
    for (let i = 0; i < part.length; i += 1) {
      const ch = part[i];
      if (ch !== "." && ch !== "!" && ch !== "?") continue;
      // Must be followed by whitespace and a likely sentence start (capital letter, digit, currency, quote, or `**`).
      const rest = part.slice(i + 1);
      const nextMatch: RegExpExecArray | null = /^\s+([A-Z0-9$€£"'(*])/.exec(rest);
      if (nextMatch === null) continue;

      const candidate = part.slice(start, i + 1).trim();
      if (ch === "." && ABBREVIATION_END_RE.test(candidate)) continue;

      if (candidate) clauses.push(candidate);
      start = i + 1 + rest.indexOf(nextMatch[1]);
    }
    const tail = part.slice(start).trim();
    if (tail) clauses.push(tail);
  }

  return clauses;
}

/**
 * Turns a step explanation into a short lead sentence plus a scannable bullet list:
 * - Markdown input (lead line + `- ` / `* ` / numbered bullets) is parsed directly.
 * - Legacy plain-text paragraphs are split on `; ` and sentence boundaries so there is never a wall of text.
 */
export function parseExplanation(text: string): ParsedExplanation {
  const trimmed = text.trim();
  if (!trimmed) return { lead: "", bullets: [] };

  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const hasBullets = lines.some((line) => MARKDOWN_BULLET_RE.test(line));
  if (hasBullets) {
    const leadLines: string[] = [];
    const bullets: string[] = [];

    for (const line of lines) {
      const bulletMatch: RegExpExecArray | null = MARKDOWN_BULLET_RE.exec(line);
      if (bulletMatch !== null) {
        bullets.push(bulletMatch[1].trim());
      } else if (bullets.length === 0) {
        leadLines.push(line);
      } else {
        // Non-bullet line after bullets: append to the previous bullet so nothing is dropped.
        bullets[bullets.length - 1] = `${bullets[bullets.length - 1]} ${line}`;
      }
    }

    const joinedLead = leadLines.join(" ").trim();
    if (!joinedLead && bullets.length > 0) {
      return { lead: bullets[0], bullets: bullets.slice(1) };
    }
    // If the lead block itself has multiple sentences before the bullet list, promote extras into bullets.
    const leadClauses = splitPlainTextIntoClauses(joinedLead);
    if (leadClauses.length > 1) {
      return { lead: leadClauses[0], bullets: [...leadClauses.slice(1), ...bullets] };
    }
    return { lead: joinedLead, bullets };
  }

  const clauses = splitPlainTextIntoClauses(trimmed);
  if (clauses.length <= 1) {
    return { lead: clauses[0] ?? trimmed, bullets: [] };
  }
  const formatBulletStart = (clause: string) =>
    /^[a-z](?=[a-z\s])/.test(clause) ? `${clause[0].toUpperCase()}${clause.slice(1)}` : clause;
  return { lead: clauses[0], bullets: clauses.slice(1).map(formatBulletStart) };
}

/** Flattens a parsed explanation into a single readable string for the 3-line clamped summary in the chain. */
export function flattenExplanationForChain(text: string): string {
  const parsed = parseExplanation(text);
  if (!parsed.lead) return "";
  if (parsed.bullets.length === 0) return parsed.lead;
  return `${parsed.lead} ${parsed.bullets.join(" ")}`;
}
