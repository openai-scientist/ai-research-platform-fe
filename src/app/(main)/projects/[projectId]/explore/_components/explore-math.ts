/** \[ … \] (display) and \( … \) (inline), the LaTeX delimiters answers use for formulas. */
const DISPLAY_MATH = /[\\][[]([\s\S]+?)[\\][\]]/g;
const INLINE_MATH = /[\\][(]([\s\S]+?)[\\][)]/g;

/**
 * Answers write formulas as LaTeX between \( \) or \[ \]; Markdown would drop the backslashes
 * and show the source. These become $$ … $$, the only math delimiter the answer renderer reads,
 * so a lone "$5" in prose stays text. Code spans and blocks are left as written.
 */
export function latexDelimitersToMath(markdown: string): string {
  return markdown
    .split(/(```[\s\S]*?```|`[^`\n]*`)/)
    .map((part, i) => {
      if (i % 2 === 1) return part;
      return part
        .replace(DISPLAY_MATH, (_, tex: string) => `\n$$\n${tex.trim()}\n$$\n`)
        .replace(INLINE_MATH, (_, tex: string) => `$$${tex.trim().replace(/\s*\n\s*/g, " ")}$$`);
    })
    .join("");
}
