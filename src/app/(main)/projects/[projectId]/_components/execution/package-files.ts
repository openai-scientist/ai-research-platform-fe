import type { ExecutionContents } from "@/lib/api/services/fetch-execution";

import { findingWords } from "../finding-words";
import { configName, figureText, inSentence, itemText, metricOf } from "./execution-model";
import { verdictMeta } from "./step-parts";

/* What a research package holds, read in the browser from the zip the server gives. */

export interface PackageFile {
  /** Inside the package folder: "tables/<design>/T1.csv". */
  path: string;
  size: number;
  bytes(): Promise<Uint8Array<ArrayBuffer>>;
}

const TEXT = new TextDecoder();

export const textOf = async (file: PackageFile) => TEXT.decode(await file.bytes());

async function inflate(packed: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The files of a zip, from its central directory; the folder they all share is left out of their paths. */
export function readZip(bytes: Uint8Array<ArrayBuffer>): PackageFile[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("The package could not be read.");
  const files: PackageFile[] = [];
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error("The package could not be read.");
    const method = view.getUint16(at + 10, true);
    const packedSize = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const header = view.getUint32(at + 42, true);
    const path = TEXT.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (path.endsWith("/")) continue;
    files.push({
      path,
      size,
      bytes: async () => {
        const start = header + 30 + view.getUint16(header + 26, true) + view.getUint16(header + 28, true);
        const packed = bytes.slice(start, start + packedSize);
        if (method === 0) return packed;
        if (method === 8) return inflate(packed);
        throw new Error("This file is packed in a way the browser cannot read.");
      },
    });
  }
  const root = files[0]?.path.split("/")[0];
  if (root && files.every((f) => f.path.startsWith(`${root}/`)))
    for (const file of files) file.path = file.path.slice(root.length + 1);
  return files;
}

/** Rows of a CSV file, quoted cells included; the first row is the header. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    if (row.length > 1 || row[0] !== "") rows.push(row);
    row = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n") endRow();
    else if (c !== "\r") cell += c;
  }
  if (cell || row.length) endRow();
  return rows;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** Long decimals are shortened to be read; the file itself keeps every digit. */
export function shownCell(value: string): string {
  if (/^-?\d+\.\d+(e[-+]?\d+)?$/i.test(value)) return String(Number(Number(value).toPrecision(4)));
  return value.replace(new RegExp(`${UUID}/(?:[a-z]+/)?`, "g"), "");
}

/* ---- tables -------------------------------------------------------------------------------------------------- */

type Plan = ExecutionContents["designs"][number] | undefined;

const HEADS: Record<string, string> = {
  label: "Comparison",
  result: "Comparison",
  config: "Model",
  part: "Rows read",
  rows: "Rows",
  dropped: "Left out",
  low: "From",
  high: "To",
  sd: "SD",
  q25: "25%",
  q75: "75%",
  mean: "Mean",
  lowest_fold: "Lowest fold",
  highest_fold: "Highest fold",
  holds: "Same conclusion",
  not_carried_out: "Why not run",
};

const STEPS: Record<string, string> = {
  version: "All rows of the data version",
  other_part: "After the rows kept aside",
  outcome_missing: "After rows without an outcome",
};

/** For the program that wrote the file, or said by another column. */
const INTERNAL = new Set(["order", "role", "kind", "name"]);

export function cellOf(column: string, value: string, design: Plan): string {
  const model = (id: string) => {
    const config = design?.configs.find((c) => c.id === id);
    return config ? configName(config, design?.configs) : id;
  };
  if (value === "") return "";
  switch (column) {
    case "label":
      return itemText(value, [design]);
    case "result": {
      const [compared, reference] = (value.split("/").at(-1) ?? "").split("-");
      return reference ? `${model(compared)} against ${inSentence(model(reference))}` : model(compared);
    }
    case "config":
      return model(value);
    case "metric":
      return metricOf(value).short;
    case "conclusion":
      return verdictMeta(value).label;
    case "part":
      return value === "development" ? "Development rows" : "Rows kept aside";
    case "step":
      return STEPS[value] ?? value.replaceAll("_", " ");
    case "analysis":
      return value === "main" ? "Main analysis" : value.replaceAll("_", " ");
    case "holds":
      return /^true$/i.test(value) ? "Yes" : "No";
    case "missing":
      return `${Number((Number(value) * 100).toFixed(1))}%`;
    default:
      return shownCell(value);
  }
}

/** The scores of the models and the differences between them share a file: they are two tables to read. */
export function splitTable([head = [], ...lines]: string[][]): string[][][] {
  const [model, comparison] = [head.indexOf("config"), head.indexOf("result")];
  if (model < 0 || comparison < 0) return [[head, ...lines]];
  return [lines.filter((l) => l[model] !== ""), lines.filter((l) => l[model] === "")]
    .filter((part) => part.length)
    .map((part) => [head, ...part]);
}

/** A file of the package as a table to read: no ids, no column that says nothing. */
export function readableTable(
  [head = [], ...lines]: string[][],
  design: Plan,
): { head: string[]; rows: string[][]; columns: string[] } {
  const kept = head
    .map((column, at) => ({ column, at }))
    .filter(({ column, at }) => {
      if (INTERNAL.has(column) || (column === "label" && head.includes("result"))) return false;
      const values = new Set(lines.map((l) => l[at] ?? ""));
      if (values.size === 1 && values.has("")) return false;
      return column !== "part" || values.size > 1;
    });
  return {
    columns: kept.map(({ column }) => column),
    head: kept.map(({ column }) => HEADS[column] ?? column.replaceAll("_", " ")),
    rows: lines.map((l) => kept.map(({ column, at }) => cellOf(column, l[at] ?? "", design))),
  };
}

/* ---- names --------------------------------------------------------------------------------------------------- */

export type FileGroupKey = "tables" | "figures";

export const FILE_GROUPS: { key: FileGroupKey; label: string }[] = [
  { key: "tables", label: "Tables" },
  { key: "figures", label: "Figures" },
];

export interface NamedFile {
  file: PackageFile;
  group: FileGroupKey;
  label: string;
  /** "H1": the hypothesis the file belongs to, when the package holds several. */
  tag: string | null;
}

/** The names the package itself gives its tables and figures, from the list of what the plan promised. */
export function promisedNames(csv: string): Map<string, string> {
  const [head = [], ...lines] = parseCsv(csv);
  const [name, where] = [head.indexOf("name"), head.indexOf("where")];
  return new Map(lines.filter((l) => l[where] && l[name]).map((l) => [`${l[where]}.csv`, l[name]]));
}

/** A table of an extra analysis. The first number is its place in the run's record, which says nothing to a reader. */
const ANALYSIS = /^analyses\/(\d+)(?:-(\d+))?\.csv$/;

/** Null for a file only a program reads: code, raw outputs, checksums, metadata. */
function nameOf(
  path: string,
  promised: ReadonlyMap<string, string>,
  analyses: readonly string[],
): [FileGroupKey, string] | null {
  const item = path.match(/^(tables|figures)\/.+\/[TF](\d+)\.csv$/);
  if (item) {
    const group = item[1] === "tables" ? "tables" : "figures";
    const name = promised.get(path);
    return [group, `${group === "tables" ? "Table" : "Figure"} ${item[2]}${name ? `. ${figureText(name)}` : ""}`];
  }
  const analysis = path.match(ANALYSIS);
  if (analysis) return ["tables", `Extra analysis ${analyses.indexOf(analysis[1]) + 1}, table ${analysis[2] ?? 1}`];
  return null;
}

/** The files a person reads, by name. The report is shown by itself; the rest stays in the zip. */
export function namedFiles(
  files: readonly PackageFile[],
  promised: ReadonlyMap<string, string>,
  tagOf: (design: string) => string | null,
): NamedFile[] {
  const analyses = [...new Set(files.flatMap((file) => file.path.match(ANALYSIS)?.[1] ?? []))].sort(
    (a, b) => Number(a) - Number(b),
  );
  return files
    .flatMap((file) => {
      const named = nameOf(file.path, promised, analyses);
      const design = file.path.match(new RegExp(UUID))?.[0];
      return named ? [{ file, group: named[0], label: named[1], tag: design ? tagOf(design) : null }] : [];
    })
    .sort(
      (a, b) =>
        Number(a.tag === null) - Number(b.tag === null) ||
        String(a.tag).localeCompare(String(b.tag), "en", { numeric: true }) ||
        a.file.path.localeCompare(b.file.path, "en", { numeric: true }),
    );
}

/* ---- the report ---------------------------------------------------------------------------------------------- */

export interface ReportSection {
  id: string;
  title: string;
  body: string;
}

const cellsOf = (line: string) => line.split(/(?<!\\)\|/).slice(1, -1);

/** The report's tables without the columns that hold hashes and the names of the platform's own fields. */
function withoutColumns(markdown: string, drop: readonly string[]): string {
  let left: number[] | null = null;
  return markdown
    .split("\n")
    .map((line) => {
      if (!line.startsWith("|")) {
        left = null;
        return line;
      }
      const cells = cellsOf(line);
      left ??= cells.flatMap((cell, at) => (drop.includes(cell.trim()) ? [] : [at]));
      return `|${left.map((at) => cells[at] ?? "").join("|")}|`;
    })
    .join("\n");
}

/** The report in its numbered sections. Text before the first one, apart from the title, keeps no heading. */
export function reportSections(markdown: string): ReportSection[] {
  const [before, ...parts] = markdown.split(/^## /m);
  const intro = before.replace(/^# .*$/m, "").trim();
  const sections = parts.map((part, i) => {
    const [heading, ...body] = part.split("\n");
    return { id: `report-${i + 1}`, title: heading.replace(/^\d+\.\s*/, "").trim(), body: body.join("\n").trim() };
  });
  // how to run the checksums is for someone who has the folder
  const shown = sections.filter((s) => s.title !== "How to check it");
  return intro ? [{ id: "report-0", title: "", body: intro }, ...shown] : shown;
}

const STAGES = { data: "Data", question: "Hypothesis", design: "Design", execution: "Execution" };

const PARTS: Record<string, string> = { development: "development rows", sealed: "rows kept aside" };

/** The report with "H1" for a hypothesis' id, and the names of the screen for the models in its tables. */
export function readableReport(
  markdown: string,
  members: readonly { id: string; design: string; tag: string | null }[],
  designs: Parameters<typeof itemText>[1],
): string {
  const planOf = (design: string | undefined) => designs.find((d) => d?.design === design);
  let text = withoutColumns(markdown, ["Kind", "sha256", "In the package"])
    .replace(new RegExp(`Data version ${UUID}`, "g"), "The published version of the data")
    .replace(/^\| (data|question|design|execution) (?=\|)/gm, (_, stage: keyof typeof STAGES) => `| ${STAGES[stage]} `)
    // "Evidence (<design>/sealed/C3-C2)": which comparison the numbers are of
    .replace(new RegExp(` \\((${UUID})/(?:sealed|development)/([^)\\s]+)\\)`, "g"), (_, id: string, key: string) => {
      const plan = planOf(id);
      return plan ? ` (${cellOf("result", key, plan)}, difference in ${metricOf(plan.metric).short})` : "";
    })
    // the reviewer's model is a setting of the platform; what it read is said in words
    .replace(/^(- An independent reviewer)(?: \([^)]*\))? noted, on ([^:,]+)/gm, (_, reviewer: string, on: string) => {
      const plan = planOf(members.find((m) => on.includes(m.id) || on.includes(m.design))?.design);
      const parts = on
        .split("/")
        .map((part) => part.trim())
        // the design is the one the report is about, unless nothing else is named
        .filter((part, _i, all) => all.length === 1 || !members.some((m) => m.design === part))
        .map((part) => {
          const member = members.find((m) => m.id === part);
          if (member) return member.tag ?? "the hypothesis";
          if (members.some((m) => m.design === part)) return "the plan";
          if (/^\d+$/.test(part)) return `the assistant's analysis #${part}`;
          return PARTS[part] ?? (plan ? cellOf("result", part, plan) : part);
        });
      return `${reviewer} noted, on ${parts.join(", ")}`;
    });
  if (!members.some((m) => m.tag)) {
    // one hypothesis: every line is about it, and naming it again says nothing
    text = withoutColumns(text, ["Hypothesis"]);
    for (const { id } of members)
      text = text
        .replaceAll(`\n_${id}_\n`, "\n")
        .replaceAll(`| ${id} on the `, "| The test on the ")
        .replaceAll(`(${id}, `, "(")
        .replace(
          new RegExp(`^\\*{0,2}${id}\\*{0,2} \\((the assistant's draft[^)]*|the researcher's own words)\\): `, "gm"),
          (_, kept: string) => `_${kept.replace(/^t/, "T")}:_ `,
        );
  }
  for (const { id, design, tag } of members) {
    text = text.replaceAll(`${id}: `, tag ? `${tag}: ` : "").replaceAll(id, tag ?? "the hypothesis");
    // a design whose title already starts with the tag
    if (tag) text = text.replaceAll(`${tag}: ${tag}: `, `${tag}: `);
    // the plan's own id is told by its heading
    text = text.replaceAll(`- Design: \`${design}\`\n`, "");
  }
  text = text
    // the name under an answer goes in front of its claim
    .replace(
      /^\*\*(.+)\*\*$([\s\S]*?)\n_(H\d+)_$/gm,
      (_, claim: string, answer: string, tag: string) =>
        `**${claim.startsWith(`${tag}:`) ? "" : `${tag}: `}${claim}**${answer}`,
    )
    .replace(/^- Validation:.*$/gm, (line) => line.replace(/_t\b/g, "_t-test").replaceAll("_", " "))
    .replace(/benjamini[_ ]hochberg/g, "Benjamini–Hochberg")
    .replace(
      /\b(better_meaningful|better_size_unclear|worse|equivalent|inconclusive)(?= \|)/g,
      (code) => verdictMeta(code).label,
    );
  text = text
    .replace(/\| (rmse|mae|r2|auc|brier|accuracy) (?=\|)/g, (_, code: string) => `| ${metricOf(code).short} `)
    .replace(
      /\bdifference in (rmse|mae|r2|auc|brier|accuracy)\b/g,
      (_, code: string) => `difference in ${metricOf(code).short}`,
    )
    .replace(/\| constant (?=\|)/g, "| a constant guess ")
    .replace(/\bminus constant\b/g, "minus a constant guess")
    .replace(/\bsealed rows\b/g, "rows kept aside")
    .replace(/^- (?=(?:a|an|the|when|no|not) )[a-z]/gm, (start) => start.toUpperCase());
  for (const design of designs) {
    // a title stored cut is shown whole
    const full = design?.question;
    if (full)
      text = text.replace(/([^|*\n]{20,}?)\s*(?:…|\.\.\.)(?=\s*(?:\||$))/gm, (cut, start: string) =>
        full.startsWith(start.trim()) ? ` ${full}` : cut,
      );
  }
  text = findingWords(text);
  // a report that names the comparison itself, with the platform's names of the models in it
  text = text.replace(
    /^Evidence \((.*features:.*)\)(?=: )/gm,
    (_, item: string) => `Evidence (${itemText(item, designs)})`,
  );
  return text.replace(/^\|.*features:.*\|$/gm, (line) =>
    line
      .split("|")
      .map((cell) => (cell.includes("features:") ? ` ${itemText(cell, designs)} ` : cell))
      .join("|"),
  );
}
