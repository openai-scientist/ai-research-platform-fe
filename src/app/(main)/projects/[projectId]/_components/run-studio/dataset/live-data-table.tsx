"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import {
  AlertCircle,
  Check,
  FileSpreadsheet,
  Info,
  Lock,
  Maximize2,
  Minimize2,
  Play,
  RotateCcw,
  ShieldAlert,
  X,
} from "lucide-react";
import { motion } from "motion/react";
import { createPortal } from "react-dom";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { DatasetPreviewData } from "@/lib/api/services/fetch-datasets";
import { number, record, records, string, strings, words } from "@/lib/run-stream/dataset-model";

import { useSceneAutoPlay } from "../use-scene-auto-play";
import { Facts } from "./scene-ui";
import type { DatasetArtifacts } from "./use-artifacts";

const MAX_PREVIEW_ROWS = 40;
const formatNum = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const formatPct = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });
const cellKey = (row: number, column: string) => `${row}:${column}`;
/** Remember tables already animated so revisiting Intake shows the settled state instead of restarting. */
const completedProfileInspections = new Set<string>();
const landedTableKeys = new Set<string>();
const MotionRow = motion.create(TableRow);

export type TableProgress = {
  phase: "idle" | "reading" | "scanning" | "splitting";
  profiled: number;
  total: number;
  blankColumns: number;
  line: string | null;
};

type SplitRole = "exploration" | "confirmation" | "reserve";

const SPLIT_META: Record<SplitRole, { label: string }> = {
  exploration: { label: "Exploration" },
  confirmation: { label: "Confirmation" },
  reserve: { label: "Reserve" },
};

/** A column's role in the question map, in the colours the question-to-data map uses. */
const ROLE_META: Record<string, { label: string; chip: string }> = {
  exposure: {
    label: "Exposure",
    chip: "bg-sky-500/15 text-sky-800 dark:text-sky-200",
  },
  outcome: {
    label: "Outcome",
    chip: "bg-violet-500/15 text-violet-800 dark:text-violet-200",
  },
  population: {
    label: "Population",
    chip: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
  },
  covariate: {
    label: "Covariate",
    chip: "bg-muted text-foreground/80",
  },
};

function provenancePillClass(provenance?: string) {
  if (provenance === "Confirmed" || provenance === "Codebook" || provenance === "Researcher") {
    return "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300";
  }
  if (provenance === "Model") {
    return "bg-amber-500/15 text-amber-800 dark:text-amber-300";
  }
  return "bg-muted text-muted-foreground";
}

function formatDetailLabel(
  unit: string | undefined,
  min: number | undefined,
  max: number | undefined,
  distinct: number | undefined,
  labelsCount: number,
) {
  if (unit) return unit;
  if (min !== undefined && max !== undefined) return `${formatNum.format(min)}–${formatNum.format(max)}`;
  if (distinct !== undefined) return `${formatNum.format(distinct)} unique`;
  if (labelsCount > 0) return `${labelsCount} labels`;
  return "profiled";
}

function resolveProvenance(confirmed: boolean | undefined, rawOrigin: string | undefined) {
  if (confirmed === true) return "Confirmed";
  if (rawOrigin === "codebook") return "Codebook";
  if (rawOrigin === "file") return "File";
  if (rawOrigin === "researcher") return "Researcher";
  if (rawOrigin === "model") return "Model";
  return undefined;
}

function isBlankCell(raw: string | undefined) {
  if (raw === undefined || raw === null) return true;
  const trimmed = raw.trim().toLowerCase();
  return (
    trimmed === "" ||
    trimmed === "na" ||
    trimmed === "n/a" ||
    trimmed === "nan" ||
    trimmed === "null" ||
    trimmed === "none"
  );
}

interface ProfileColumnMeta {
  name: string;
  typeLabel: string;
  detailLabel: string;
  unit?: string;
  meaning?: string;
  provenance?: string;
  confirmed?: boolean;
  labels: string[];
  withheld: boolean;
  valid?: number;
  missing?: number;
  missingShare?: number;
  distinct?: number;
  min?: number;
  median?: number;
  max?: number;
  mean?: number;
  /** The role the question map gives the column: outcome, exposure, population, covariate. */
  role?: string;
}

interface TableIssue {
  id: string;
  title: string;
  detail: string;
  column: string;
  affectedRows: number;
  share: number;
  /** error: broken (a blank cell, a broken rule); warning: a suspect value; info: a rare value */
  tone: "error" | "warning" | "info";
  cells: { row: number; column: string }[];
  rows: number[];
}

/** The caveats as a reader takes them: one sentence said of many columns becomes that sentence once, with the columns
 * as a list, and the record's prefix ("dictionary: ") is left out. A caveat of one column stays as it was written. */
function groupNotes(notes: string[], columnNames: string[]) {
  const byLongest = [...columnNames].sort((a, b) => b.length - a.length);
  const groups = new Map<string, { text: string; columns: string[] }>();
  for (const note of notes) {
    const column = byLongest.find((name) => note.includes(name));
    const shape = column ? note.replace(column, "\uE000") : note;
    const group = groups.get(shape) ?? { text: note, columns: [] };
    if (column) group.columns.push(column);
    groups.set(shape, group);
  }
  return [...groups.entries()].map(([shape, group]) => {
    if (group.columns.length < 2)
      return { text: group.text.charAt(0).toUpperCase() + group.text.slice(1), columns: [] };
    const body = shape.replace(/^[a-z_ ]+:\s*/, "");
    // a column that opened the sentence as its subject becomes "each column below"; a column that labelled it
    // ("Course: \u2026") becomes "for each column below, \u2026"
    const sentence = (
      body.startsWith("\uE000 ")
        ? body.replace("\uE000", "each column below")
        : body.replace(/\uE000:\s*/, "for each column below, ").replace(/\uE000\s*/, "")
    ).trim();
    return { text: sentence.charAt(0).toUpperCase() + sentence.slice(1), columns: group.columns };
  });
}

function buildProfileColumns(preview: DatasetPreviewData, artifacts: DatasetArtifacts): ProfileColumnMeta[] {
  const variables = records(artifacts.card.variables);
  const tableProfileCols = record(record(artifacts.snapshot.table_profile).columns);
  const dictionary = records(artifacts.snapshot.dictionary);
  const missingMapCols = records(
    records(artifacts.story.figures).find((entry) => entry.kind === "missing_map")?.columns,
  );
  const labelFig = records(artifacts.story.figures).find((entry) => entry.kind === "label_provenance");
  const labelCols = records(labelFig?.columns ?? record(labelFig?.data).columns);

  const varByName = new Map(
    variables.flatMap((entry) => {
      const name = string(entry.name);
      return name ? [[name, entry] as const] : [];
    }),
  );
  const dictByName = new Map(
    dictionary.flatMap((entry) => {
      const name = string(entry.column);
      return name ? [[name, entry] as const] : [];
    }),
  );
  const missingByName = new Map(
    missingMapCols.flatMap((entry) => {
      const name = string(entry.column);
      return name ? [[name, entry] as const] : [];
    }),
  );
  const labelByName = new Map(
    labelCols.flatMap((entry) => {
      const name = string(entry.column ?? entry.name);
      return name ? [[name, entry] as const] : [];
    }),
  );
  const roleByName = new Map<string, string>();
  for (const entry of records(artifacts.snapshot.question_map)) {
    const kind = string(entry.kind);
    if (!kind) continue;
    for (const name of [string(entry.column), ...strings(entry.columns)]) {
      if (name && !roleByName.has(name)) roleByName.set(name, kind);
    }
  }

  return preview.columns.map((name, colIdx) => {
    const cardVar = varByName.get(name) ?? {};
    const profileCol = record(tableProfileCols[name]);
    const dictCol = dictByName.get(name) ?? {};
    const missRow = missingByName.get(name) ?? {};
    const labelRow = labelByName.get(name) ?? {};
    const summary = record(cardVar.summary);
    const stats = record(profileCol.statistics);
    const origin = record(dictCol.origin);
    const withheld =
      missRow.withheld === true ||
      string(missRow.status)?.toLowerCase() === "withheld" ||
      strings(cardVar.flags).includes("missingness_withheld");

    const valid = number(summary.n_valid);
    const missing = withheld ? undefined : number(summary.n_missing);
    const distinct = number(summary.n_distinct) ?? number(profileCol.n_distinct);
    const rawType =
      string(dictCol.type) ??
      string(cardVar.type) ??
      string(cardVar.kind) ??
      string(profileCol.kind) ??
      string(profileCol.measure);
    const unit = string(dictCol.unit) ?? string(cardVar.unit) ?? string(cardVar.measure);
    const min = number(stats.min) ?? number(summary.min);
    const median = number(stats.median) ?? number(summary.median);
    const max = number(stats.max) ?? number(summary.max);
    const labels = strings(labelRow.labels ?? dictCol.levels ?? cardVar.levels);

    const previewValues = preview.rows.slice(0, MAX_PREVIEW_ROWS).map((row) => row[colIdx]);
    const inferredNumeric =
      previewValues.filter((val) => !isBlankCell(val)).length > 0 &&
      previewValues.filter((val) => !isBlankCell(val)).every((val) => Number.isFinite(Number(val)));

    const typeLabel = rawType ? words(rawType).toLowerCase() : inferredNumeric ? "number" : "text";
    const detailLabel = formatDetailLabel(unit, min, max, distinct, labels.length);

    const explicitShare = number(missRow.share ?? profileCol.missing_share);
    let missingShare: number | undefined;
    if (!withheld) {
      if (explicitShare !== undefined && explicitShare >= 0 && explicitShare <= 1) {
        missingShare = explicitShare;
      } else if (valid !== undefined && missing !== undefined && valid + missing > 0) {
        missingShare = missing / (valid + missing);
      }
    }

    const confirmed = typeof dictCol.confirmed === "boolean" ? dictCol.confirmed : undefined;
    const rawOrigin = string(origin.meaning)?.toLowerCase();
    const provenance = resolveProvenance(confirmed, rawOrigin);

    return {
      name,
      typeLabel,
      detailLabel,
      unit,
      meaning: string(dictCol.meaning) ?? string(cardVar.description),
      provenance,
      confirmed,
      labels,
      withheld,
      valid,
      missing,
      missingShare,
      distinct,
      min,
      median,
      max,
      mean: number(stats.mean) ?? number(summary.mean),
      role: roleByName.get(name),
    };
  });
}

function buildTableIssues(
  preview: DatasetPreviewData,
  rows: string[][],
  columns: ProfileColumnMeta[],
  artifacts: DatasetArtifacts,
  totalRows: number,
): TableIssue[] {
  const issues: TableIssue[] = [];
  const usedKeys = new Set<string>();

  for (let colIdx = 0; colIdx < columns.length; colIdx++) {
    const col = columns[colIdx];
    const blankCells: { row: number; column: string }[] = [];
    for (let r = 0; r < rows.length; r++) {
      if (isBlankCell(rows[r]?.[colIdx])) {
        blankCells.push({ row: r, column: col.name });
      }
    }
    const missingCount = col.missing ?? blankCells.length;
    if (missingCount > 0) {
      const denom = totalRows > 0 ? totalRows : rows.length || 1;
      const pct = Math.min(100, (missingCount / denom) * 100);
      const key = `missing:${col.name}`;
      usedKeys.add(key);
      issues.push({
        id: key,
        title: col.name,
        detail: `${formatNum.format(missingCount)} missing (${pct.toFixed(1).replace(/\.0$/, "")}%)`,
        column: col.name,
        affectedRows: missingCount,
        share: pct,
        tone: "error",
        cells: blankCells.length ? blankCells : [{ row: 0, column: col.name }],
        rows: [],
      });
    }
  }

  const seenRowSig = new Map<string, number>();
  const duplicateRows: number[] = [];
  for (let r = 0; r < rows.length; r++) {
    const sig = rows[r].join("\u001f");
    if (seenRowSig.has(sig)) {
      duplicateRows.push(r);
    } else {
      seenRowSig.set(sig, r);
    }
  }
  if (duplicateRows.length > 0 && columns[0]) {
    const denom = rows.length || 1;
    issues.push({
      id: "duplicates",
      title: "Duplicate rows",
      detail: `${duplicateRows.length} repeated in preview`,
      column: columns[0].name,
      affectedRows: duplicateRows.length,
      share: Math.min(100, (duplicateRows.length / denom) * 100),
      tone: "warning",
      cells: [],
      rows: duplicateRows,
    });
  }

  for (const issue of recordedIssues(preview, rows, columns, artifacts, totalRows)) {
    if (usedKeys.has(issue.id)) continue;
    usedKeys.add(issue.id);
    issues.push(issue);
  }

  return issues;
}

/** The value a finding names in its id (``code:<column>:<value>``), when it names one. */
function namedValue(id: string, column: string) {
  const prefix = `code:${column}:`;
  return id.startsWith(prefix) ? Number(id.slice(prefix.length)) : undefined;
}

/**
 * The findings and rule checks code recorded, each on the cells of the preview that meet it. A cell is marked only
 * when its own value shows the finding: the value a suspect code names, the end of the scale a floor or ceiling sits
 * at, the rare value of a two-value column, a row where one column exceeds the one it must not, a value outside a
 * rule's range. A finding no single cell shows (a near linear combination, a measure read from the codes) marks the
 * column only.
 */
function recordedIssues(
  preview: DatasetPreviewData,
  rows: string[][],
  columns: ProfileColumnMeta[],
  artifacts: DatasetArtifacts,
  totalRows: number,
): TableIssue[] {
  const index = new Map(preview.columns.map((name, i) => [name, i] as const));
  const meta = new Map(columns.map((col) => [col.name, col] as const));
  const valueAt = (r: number, column: string) => {
    const i = index.get(column);
    const raw = i === undefined ? undefined : rows[r]?.[i];
    return raw === undefined || isBlankCell(raw) ? undefined : Number(raw);
  };
  const cellsWhere = (column: string, test: (value: number) => boolean) => {
    const cells: { row: number; column: string }[] = [];
    for (let r = 0; r < rows.length; r++) {
      const value = valueAt(r, column);
      if (value !== undefined && Number.isFinite(value) && test(value)) cells.push({ row: r, column });
    }
    return cells;
  };
  const share = (n: number | undefined) => {
    const denom = totalRows > 0 ? totalRows : rows.length || 1;
    return Math.min(100, ((n ?? 0) / denom) * 100);
  };
  const issues: TableIssue[] = [];
  const explorationRows = number(record(record(artifacts.snapshot.split).parts).exploration);

  for (const finding of records(artifacts.snapshot.findings)) {
    const id = string(finding.id);
    const checkId = string(finding.check_id) ?? "";
    const column = strings(finding.columns)[0];
    if (!id || !column || !index.has(column) || checkId.startsWith("cross:")) continue;
    const counts = record(finding.counts);
    const col = meta.get(column);
    let cells: { row: number; column: string }[] = [];
    const code = namedValue(id, column);
    if (code !== undefined && Number.isFinite(code)) cells = cellsWhere(column, (v) => v === code);
    else if (checkId === "zero_inflation") cells = cellsWhere(column, (v) => v === 0);
    else if (checkId === "floor_ceiling" && col?.min !== undefined && id.endsWith(":floor_share"))
      cells = cellsWhere(column, (v) => v === col.min);
    else if (checkId === "floor_ceiling" && col?.max !== undefined && id.endsWith(":ceiling_share"))
      cells = cellsWhere(column, (v) => v === col.max);
    else if (checkId === "rare_event" && col?.min !== undefined && col.max !== undefined && col.mean !== undefined) {
      // a two-value column: its mean sits nearer the common value
      const rare = col.mean - col.min < col.max - col.mean ? col.max : col.min;
      cells = cellsWhere(column, (v) => v === rare);
    }
    // the rows a check marks come first; ``n_rows`` is the rows it read (every row, or the exploration rows) unless a
    // finding has no other count, as a far-values finding
    const read = new Set([totalRows, explorationRows].filter((n): n is number => n !== undefined));
    const affected =
      number(counts.n_at_end) ??
      number(counts.n_minor) ??
      number(counts.n_zero) ??
      number(counts.n_on_five) ??
      number(counts.failing) ??
      number(read.has(Number(counts.n_rows)) ? undefined : counts.n_rows) ??
      cells.length;
    issues.push({
      id: `finding:${id}`,
      title: `${column} · ${words(checkId)}`,
      detail: string(finding.text) ?? words(checkId),
      column,
      affectedRows: affected,
      share: share(affected),
      tone: checkId === "rare_event" ? "info" : "warning",
      cells,
      rows: [],
    });
  }

  for (const check of records(artifacts.snapshot.data_checks)) {
    const run = record(check.run);
    if (string(run.status) !== "fail") continue;
    const cols = strings(check.columns).filter((name) => index.has(name));
    const [first, second] = cols;
    if (!first) continue;
    const kind = string(check.kind) ?? "";
    const params = record(check.params);
    const cells: { row: number; column: string }[] = [];
    if (kind === "not_greater" && second) {
      for (let r = 0; r < rows.length; r++) {
        const a = valueAt(r, first);
        const b = valueAt(r, second);
        if (a !== undefined && b !== undefined && a > b)
          cells.push({ row: r, column: first }, { row: r, column: second });
      }
    } else if (kind === "range") {
      const lo = number(params.min);
      const hi = number(params.max);
      cells.push(...cellsWhere(first, (v) => (lo !== undefined && v < lo) || (hi !== undefined && v > hi)));
    }
    const failing = number(run.failing) ?? cells.length / Math.max(1, kind === "not_greater" ? 2 : 1);
    issues.push({
      id: `rule:${string(check.id) ?? `${kind}:${cols.join("+")}`}`,
      title:
        kind === "not_greater" && second ? `${first} must not exceed ${second}` : `${first} · ${words(kind || "rule")}`,
      detail: `${formatNum.format(failing)} of ${formatNum.format(number(run.rows_checked) ?? totalRows)} rows checked break the rule`,
      column: first,
      affectedRows: failing,
      share: share(failing),
      tone: "error",
      cells,
      rows: [],
    });
  }
  return issues;
}

function formatColumnStats(col: ProfileColumnMeta) {
  const parts: string[] = [];
  if (col.valid !== undefined) parts.push(`${formatNum.format(col.valid)} valid`);
  if (col.withheld) {
    parts.push("missingness withheld");
  } else if (col.missing !== undefined) {
    const shareSuffix = col.missingShare !== undefined ? ` (${formatPct.format(col.missingShare)})` : "";
    parts.push(`${formatNum.format(col.missing)} missing${shareSuffix}`);
  } else if (col.missingShare !== undefined) {
    parts.push(`${formatPct.format(col.missingShare)} missing`);
  }
  if (col.min !== undefined && col.max !== undefined) {
    const medianPart = col.median !== undefined ? ` · med ${formatNum.format(col.median)}` : "";
    parts.push(`min ${formatNum.format(col.min)}${medianPart} · max ${formatNum.format(col.max)}`);
  }
  if (col.distinct !== undefined) parts.push(`${formatNum.format(col.distinct)} unique`);
  return parts.join(" · ");
}

function fmtText(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return formatNum.format(value);
  if (typeof value === "string" && value.trim()) return value.trim();
  return "–";
}

function scrollGridToColumn(grid: HTMLDivElement | null, columnName: string, hasSplit: boolean) {
  if (!grid) return;
  const th = grid.querySelector<HTMLElement>(`th[data-cursor="${CSS.escape(`col:${columnName}`)}"]`);
  if (!th) return;
  const stickyOffset = hasSplit ? 124 : 44;
  const thLeft = th.offsetLeft;
  const thRight = thLeft + th.offsetWidth;
  const visibleLeft = grid.scrollLeft + stickyOffset;
  const visibleRight = grid.scrollLeft + grid.clientWidth;
  const maxScrollLeft = Math.max(0, grid.scrollWidth - grid.clientWidth);

  if (thRight > visibleRight - 16) {
    const targetLeft = Math.min(maxScrollLeft, thRight - grid.clientWidth + 24);
    grid.scrollTo({ left: targetLeft, behavior: "smooth" });
  } else if (thLeft < visibleLeft + 8) {
    const targetLeft = Math.max(0, thLeft - stickyOffset - 12);
    grid.scrollTo({ left: targetLeft, behavior: "smooth" });
  }
}

export function LiveProfileTable({
  preview,
  versionNumber,
  artifacts,
  active,
  paused = false,
  reducedMotion,
  stageId,
  externalSelectColumn,
  onInspectionStart,
  onInspectionComplete,
  onProgress,
  onOpenRisks,
  risksOpen = false,
  children,
}: {
  preview: DatasetPreviewData;
  versionNumber: number | null;
  artifacts: DatasetArtifacts;
  active: boolean;
  paused?: boolean;
  reducedMotion: boolean;
  stageId?: string;
  externalSelectColumn?: { name: string; at: number } | null;
  onInspectionStart?: () => void;
  onInspectionComplete?: () => void;
  /** Where the replay of code's pass over the table is, for the intake summary above it. */
  onProgress?: (progress: TableProgress) => void;
  /** Opens or closes the list of the screening's risks beside the table. */
  onOpenRisks?: () => void;
  risksOpen?: boolean;
  children?: ReactNode;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => preview.rows.slice(0, MAX_PREVIEW_ROWS), [preview.rows]);
  const columns = useMemo(() => buildProfileColumns(preview, artifacts), [preview, artifacts]);
  const source = record(artifacts.card.source);
  const sourceRecords = records(artifacts.snapshot.sources);
  const primarySource = sourceRecords.find((entry) => entry.role === "primary") ?? sourceRecords[0];
  const filename = string(primarySource?.filename) ?? string(source.filename) ?? "Dataset table";
  const format = string(primarySource?.format) ?? string(source.format);
  const sourceRole = string(primarySource?.role);
  const sourceOrigin = string(primarySource?.origin);
  const totalRows = number(primarySource?.rows ?? artifacts.card.n_rows) ?? preview.rows.length;
  const issues = useMemo(
    () => buildTableIssues(preview, rows, columns, artifacts, totalRows),
    [preview, rows, columns, artifacts, totalRows],
  );

  const cardSplit = record(artifacts.card.split);
  const snapshotSplit = record(artifacts.snapshot.split);
  const splitPartsObj = record(snapshotSplit.parts);
  const expCount = number(splitPartsObj.exploration ?? cardSplit.n_exploration) ?? 0;
  const confCount = number(splitPartsObj.confirmation ?? cardSplit.n_confirmation) ?? 0;
  const resCount = number(splitPartsObj.reserve ?? cardSplit.n_reserve) ?? 0;
  const splitCounts = useMemo<Record<SplitRole, number>>(
    () => ({ exploration: expCount, confirmation: confCount, reserve: resCount }),
    [confCount, expCount, resCount],
  );
  const splitTotal = splitCounts.exploration + splitCounts.confirmation + splitCounts.reserve;
  const hasSplit = splitTotal > 0;
  const visibleSplitRoles = (["exploration", "confirmation", "reserve"] as const).filter(
    (role) => splitCounts[role] > 0,
  );
  const splitDigest = string(cardSplit.mask_sha256 ?? snapshotSplit.mask_digest);

  const unitOfObservation = string(artifacts.card.unit_of_observation);
  const cardDescription = string(artifacts.card.description);
  const caveats = [...new Set([...strings(artifacts.card.caveats), ...strings(artifacts.snapshot.table_limits)])];
  const gaps = strings(artifacts.card.gaps);
  const noteGroups = groupNotes(
    [...caveats, ...gaps],
    columns.map((col) => col.name),
  );
  const sensitiveColumns = strings(artifacts.snapshot.sensitive_columns ?? artifacts.card.sensitive);

  const profileKey = stageId ?? filename;
  const autoPlay = useSceneAutoPlay(
    `dataset-profile:${profileKey}`,
    active,
    columns.length > 0,
    reducedMotion,
    completedProfileInspections.has(profileKey),
  );
  const initialPlayed = !autoPlay || completedProfileInspections.has(profileKey);

  const landingKey = stageId ?? filename;
  const [flyIn] = useState(() => !reducedMotion && active && !landedTableKeys.has(landingKey));
  const [justLanded, setJustLanded] = useState(false);

  const [replayNonce, setReplayNonce] = useState(0);
  const [animating, setAnimating] = useState(!initialPlayed);
  const [scanPhase, setScanPhase] = useState<"idle" | "reading" | "scanning" | "splitting">(
    initialPlayed ? "idle" : "reading",
  );
  const [profiledCount, setProfiledCount] = useState(initialPlayed ? columns.length : 0);
  const [activeScanColIdx, setActiveScanColIdx] = useState<number | null>(null);
  const [justMarkedCol, setJustMarkedCol] = useState<string | null>(null);
  const [revealedIssueIds, setRevealedIssueIds] = useState<string[]>(() =>
    initialPlayed ? issues.map((item) => item.id) : [],
  );
  const [splitSealed, setSplitSealed] = useState(initialPlayed);
  const [justSealed, setJustSealed] = useState(false);
  const [hoveredIssueId, setHoveredIssueId] = useState<string | null>(null);
  const [selectedColumn, setSelectedColumn] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    const close = (event: KeyboardEvent) => event.key === "Escape" && setExpanded(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [expanded]);

  useEffect(() => {
    if (!flyIn || landedTableKeys.has(landingKey)) return;
    landedTableKeys.add(landingKey);
    setJustLanded(true);
    const timer = window.setTimeout(() => setJustLanded(false), 1100);
    return () => window.clearTimeout(timer);
  }, [flyIn, landingKey]);

  const columnsRef = useRef(columns);
  columnsRef.current = columns;
  const issuesRef = useRef(issues);
  issuesRef.current = issues;
  const hasSplitRef = useRef(hasSplit);
  hasSplitRef.current = hasSplit;
  const rowsLengthRef = useRef(rows.length);
  rowsLengthRef.current = rows.length;
  const onStartRef = useRef(onInspectionStart);
  onStartRef.current = onInspectionStart;
  const onCompleteRef = useRef(onInspectionComplete);
  onCompleteRef.current = onInspectionComplete;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    if (!externalSelectColumn?.name) return;
    setSelectedColumn(externalSelectColumn.name);
    sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    const grid = gridRef.current;
    if (!grid) return;
    const th = grid.querySelector<HTMLElement>(`th[data-cursor="${CSS.escape(`col:${externalSelectColumn.name}`)}"]`);
    if (!th) return;
    const stickyOffset = 44;
    const maxScrollLeft = Math.max(0, grid.scrollWidth - grid.clientWidth);
    const centeredLeft = Math.min(
      maxScrollLeft,
      Math.max(0, th.offsetLeft - stickyOffset - (grid.clientWidth - stickyOffset - th.offsetWidth) / 2),
    );
    grid.scrollTo({ left: centeredLeft, behavior: "smooth" });
  }, [externalSelectColumn]);

  const shouldPlay = (replayNonce > 0 || (autoPlay && !completedProfileInspections.has(profileKey))) && !reducedMotion;

  useEffect(() => {
    void replayNonce;
    const currentColumns = columnsRef.current;
    const currentIssues = issuesRef.current;
    if (!shouldPlay) {
      if (currentColumns.length > 0 && reducedMotion) completedProfileInspections.add(profileKey);
      setAnimating(false);
      setScanPhase("idle");
      setActiveScanColIdx(null);
      setJustMarkedCol(null);
      setProfiledCount(currentColumns.length);
      setRevealedIssueIds(currentIssues.map((item) => item.id));
      setSplitSealed(true);
      setJustSealed(false);
      onCompleteRef.current?.();
      return;
    }
    let cancelled = false;
    const timers: number[] = [];
    const rawWait = (ms: number) =>
      new Promise<void>((resolve) => {
        const id = window.setTimeout(resolve, ms);
        timers.push(id);
      });
    const wait = async (ms: number) => {
      await rawWait(ms);
      while (!cancelled && pausedRef.current && replayNonce === 0) {
        await rawWait(180);
      }
    };

    async function runInspection() {
      onStartRef.current?.();
      setAnimating(true);
      setScanPhase("reading");
      setProfiledCount(0);
      setActiveScanColIdx(null);
      setJustMarkedCol(null);
      setRevealedIssueIds([]);
      setSplitSealed(false);
      setJustSealed(false);

      // Phase 1: reset scroll to top-left & let the table land cleanly
      gridRef.current?.scrollTo({ left: 0, top: 0, behavior: "smooth" });
      await wait(520);
      if (cancelled) return;

      // Phase 2: column-by-column scan & red marking of missing/flagged cells
      setScanPhase("scanning");
      const cols = columnsRef.current;
      const perColMs = Math.min(340, Math.max(190, Math.round(2400 / Math.max(cols.length, 1))));
      const discovered = new Set<string>();

      for (let i = 0; i < cols.length; i++) {
        if (cancelled) return;
        const col = cols[i];
        setActiveScanColIdx(i);
        scrollGridToColumn(gridRef.current, col.name, hasSplitRef.current);

        await wait(Math.round(perColMs * 0.45));
        if (cancelled) return;

        setProfiledCount(i + 1);
        const colIssues = issuesRef.current.filter((item) => item.column === col.name);
        const hasRedMark = colIssues.length > 0 || (col.missingShare ?? 0) > 0;

        if (hasRedMark) {
          for (const item of colIssues) discovered.add(item.id);
          setRevealedIssueIds([...discovered]);
          setJustMarkedCol(col.name);
          await wait(perColMs + 260);
          if (cancelled) return;
          setJustMarkedCol(null);
        } else {
          await wait(Math.round(perColMs * 0.55));
        }
      }

      // Reveal any remaining non-column issues (e.g. duplicates)
      const allIds = issuesRef.current.map((item) => item.id);
      setRevealedIssueIds(allIds);
      setActiveScanColIdx(null);

      // Phase 3: stamp row splits top-to-bottom and lock the seal
      const totalPreviewRows = rowsLengthRef.current;
      if (hasSplitRef.current && totalPreviewRows > 0) {
        setScanPhase("splitting");
        await wait(600);
        if (cancelled) return;
        setSplitSealed(true);
        setJustSealed(true);
        await wait(650);
        if (cancelled) return;
        setJustSealed(false);
      } else {
        setSplitSealed(true);
        await wait(420);
      }

      if (cancelled) return;
      completedProfileInspections.add(profileKey);
      setScanPhase("idle");
      setAnimating(false);
      setProfiledCount(columnsRef.current.length);
      setRevealedIssueIds(issuesRef.current.map((item) => item.id));
      onCompleteRef.current?.();
    }

    void runInspection();
    return () => {
      cancelled = true;
      for (const id of timers) window.clearTimeout(id);
    };
  }, [profileKey, reducedMotion, replayNonce, shouldPlay]);

  useEffect(() => {
    if (animating) return;
    setProfiledCount(columns.length);
    const ids = issues.map((item) => item.id);
    setRevealedIssueIds((current) =>
      current.length === ids.length && current.every((id, i) => id === ids[i]) ? current : ids,
    );
    setSplitSealed(true);
  }, [animating, columns.length, issues]);

  const revealedSet = useMemo(() => new Set(revealedIssueIds), [revealedIssueIds]);
  const visibleIssues = useMemo(() => issues.filter((item) => revealedSet.has(item.id)), [issues, revealedSet]);
  const issueCells = useMemo(() => {
    const map = new Map<string, TableIssue>();
    for (const issue of visibleIssues) {
      for (const c of issue.cells) map.set(cellKey(c.row, c.column), issue);
    }
    return map;
  }, [visibleIssues]);
  const issueRows = useMemo(() => {
    const map = new Map<number, TableIssue>();
    for (const issue of visibleIssues) {
      for (const r of issue.rows) map.set(r, issue);
    }
    return map;
  }, [visibleIssues]);

  const allProfiled = profiledCount >= columns.length && columns.length > 0;
  const activeColMeta = columns.find((col) => col.name === selectedColumn);
  const splitPct = (value: number) => (splitTotal > 0 ? `${Math.round((value / splitTotal) * 100)}%` : "–");
  const missingIssuesCount = visibleIssues.filter((item) => item.id.startsWith("missing:")).length;
  const issueButtonLabel =
    missingIssuesCount === visibleIssues.length && missingIssuesCount > 0
      ? `${missingIssuesCount} missing ${missingIssuesCount === 1 ? "col" : "cols"}`
      : `${visibleIssues.length} ${visibleIssues.length === 1 ? "risk" : "risks"}`;
  // what each mark in the table means, only for the marks the table shows
  const marks = visibleIssues.filter((issue) => issue.cells.length > 0 || issue.rows.length > 0);
  const legend = [
    ...(marks.some((issue) => issue.tone === "error") ? [{ label: "Broken", swatch: "bg-rose-500/25" }] : []),
    ...(marks.some((issue) => issue.tone === "warning") ? [{ label: "Suspect value", swatch: "bg-amber-500/25" }] : []),
    ...(marks.some((issue) => issue.tone === "info") ? [{ label: "Rare value", swatch: "bg-sky-500/25" }] : []),
    ...(visibleIssues.some((issue) => issue.cells.length === 0 && issue.rows.length === 0)
      ? [{ label: "Risk on the whole column", swatch: "" }]
      : []),
  ];

  const activeScanCol = activeScanColIdx !== null ? columns[activeScanColIdx] : undefined;
  let scanStatusLabel: string | null = null;
  if (scanPhase === "reading") {
    scanStatusLabel = "Reading CSV table…";
  } else if (scanPhase === "scanning" && activeScanCol) {
    const marked = justMarkedCol ? visibleIssues.filter((issue) => issue.column === justMarkedCol) : [];
    const markedWords = [
      ...new Set(
        marked.map((issue) =>
          issue.id.startsWith("missing:")
            ? "blank cells"
            : issue.id.startsWith("rule:")
              ? "a broken rule"
              : (issue.title.split(" · ")[1] ?? "a finding").toLowerCase(),
        ),
      ),
    ];
    scanStatusLabel = justMarkedCol
      ? `${activeScanCol.name}: ${markedWords.join(", ") || "flagged"}`
      : `Scanning column ${(activeScanColIdx ?? 0) + 1}/${columns.length} · ${activeScanCol.name}`;
  } else if (scanPhase === "splitting") {
    scanStatusLabel = "Sealing the row split. The platform draws the parts; the confirmation rows stay hidden.";
  }

  const blankColumns = columns.filter((col) => (col.missingShare ?? 0) > 0).length;
  const progressRef = useRef(onProgress);
  progressRef.current = onProgress;
  useEffect(() => {
    progressRef.current?.({
      phase: scanPhase,
      profiled: profiledCount,
      total: columns.length,
      blankColumns,
      line: scanStatusLabel,
    });
  }, [scanPhase, profiledCount, columns.length, blankColumns, scanStatusLabel]);

  const card = (
    <>
      {expanded && (
        <div
          aria-hidden
          className="fixed inset-0 z-40 bg-background/80 backdrop-blur-sm"
          onClick={() => setExpanded(false)}
        />
      )}
      <motion.section
        ref={sectionRef}
        key={landingKey}
        data-intake-animating={animating ? "true" : undefined}
        initial={flyIn ? { opacity: 0, x: 96, y: -16, scale: 0.97, rotate: 0.6 } : false}
        animate={{ opacity: 1, x: 0, y: 0, scale: 1, rotate: 0 }}
        transition={flyIn ? { type: "spring", stiffness: 220, damping: 24, mass: 0.9 } : { duration: 0 }}
        className={cn(
          "relative flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card text-card-foreground transition-[border-color,box-shadow] duration-700",
          justLanded ? "border-teal-500/50 shadow-sm" : "border-border/80",
          expanded && "fixed inset-3 z-50 shadow-2xl sm:inset-6",
        )}
      >
        {flyIn && (
          <motion.span
            aria-hidden
            initial={{ x: "-100%", opacity: 0.7 }}
            animate={{ x: "220%", opacity: 0 }}
            transition={{ duration: 0.85, delay: 0.2, ease: "easeOut" }}
            className="pointer-events-none absolute inset-y-0 left-0 z-40 w-1/3 bg-gradient-to-r from-transparent via-teal-500/12 to-transparent"
          />
        )}

        {/* Row 1: Compact single-line header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5 sm:px-4">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <FileSpreadsheet className="size-4 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden />
            <span className="truncate font-mono font-semibold text-sm">{filename}</span>
            <span className="font-mono text-muted-foreground text-xs tabular-nums">
              {totalRows.toLocaleString("en-US")} rows · {columns.length} cols
              {preview.masking_applied ? " · masked" : ""}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <Dialog>
              <DialogTrigger asChild>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  className="h-7 gap-1 px-2 text-muted-foreground text-xs"
                >
                  <Info className="size-3.5" aria-hidden />
                  Notes
                </Button>
              </DialogTrigger>
              <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
                <DialogHeader>
                  <DialogTitle>{filename}</DialogTitle>
                  <DialogDescription>
                    Source details, data card summary, and caveats recorded during intake.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4 text-xs">
                  <Facts
                    rows={[
                      ["Version", `v${versionNumber ?? 1}${format ? ` · ${format.toUpperCase()}` : ""}`],
                      ...(sourceRole ? [["Role", words(sourceRole)] as [string, string]] : []),
                      ...(sourceOrigin ? [["Origin", words(sourceOrigin)] as [string, string]] : []),
                      ...(unitOfObservation ? [["Unit of observation", unitOfObservation] as [string, string]] : []),
                      ...(preview.masking_applied ? [["Privacy", "Personal values masked"] as [string, string]] : []),
                    ]}
                  />
                  {cardDescription && <p className="text-foreground/90 leading-relaxed">{cardDescription}</p>}
                  {sensitiveColumns.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="inline-flex items-center gap-1.5 font-medium text-amber-800 dark:text-amber-300">
                        <ShieldAlert className="size-3.5" aria-hidden />
                        Sensitive columns
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {sensitiveColumns.map((col) => (
                          <span key={col} className="rounded bg-amber-500/12 px-2 py-0.5 font-mono text-[11px]">
                            {col}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {noteGroups.length > 0 && (
                    <section className="space-y-2">
                      <h4 className="font-medium text-foreground text-sm">Caveats &amp; limitations</h4>
                      <ul className="divide-y rounded-lg ring-1 ring-foreground/10">
                        {noteGroups.map((group) => (
                          <li key={group.text} className="space-y-1.5 px-3 py-2.5">
                            <p className="text-pretty text-foreground/90 leading-relaxed">{group.text}</p>
                            {group.columns.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {group.columns.map((column) => (
                                  <Badge key={column} variant="secondary" className="font-normal">
                                    {column}
                                  </Badge>
                                ))}
                              </div>
                            )}
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                </div>
              </DialogContent>
            </Dialog>

            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="h-7 gap-1 px-2 text-muted-foreground text-xs"
              aria-pressed={expanded}
              onClick={() => setExpanded((on) => !on)}
            >
              {expanded ? <Minimize2 className="size-3" /> : <Maximize2 className="size-3" />}
              {expanded ? "Exit full screen" : "Full screen"}
            </Button>
            {!reducedMotion && (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="h-7 gap-1 px-2 text-muted-foreground text-xs"
                disabled={animating}
                onClick={() => setReplayNonce((n) => n + 1)}
              >
                {animating ? <RotateCcw className="size-3 animate-spin" /> : <Play className="size-3" />}
                {animating ? "Inspecting…" : "Replay"}
              </Button>
            )}
          </div>
        </div>

        {/* Row 2: Slim unified toolbar (Live scan status or Split filter on left, Missing dropdown + Sealed receipt on right) */}
        {(hasSplit || visibleIssues.length > 0 || !allProfiled || animating) && (
          <div className="relative flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-3.5 py-1.5 sm:px-4">
            <div className="flex flex-wrap items-center gap-1 text-xs">
              {scanStatusLabel ? (
                <span className="inline-flex items-center gap-2 py-0.5 font-mono text-[11.5px] text-foreground">
                  <span
                    aria-hidden
                    className={cn(
                      "size-2 rounded-full motion-safe:animate-pulse",
                      justMarkedCol ? "bg-rose-500" : scanPhase === "splitting" ? "bg-violet-500" : "bg-teal-500",
                    )}
                  />
                  <span className={cn(justMarkedCol && "font-medium text-rose-700 dark:text-rose-300")}>
                    {scanStatusLabel}
                  </span>
                </span>
              ) : legend.length > 0 ? (
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1.5 py-1 text-muted-foreground">
                  {legend.map((entry) => (
                    <span key={entry.label} className="inline-flex items-center gap-1.5">
                      {entry.swatch ? (
                        <span aria-hidden className={cn("h-3 w-4 rounded", entry.swatch)} />
                      ) : (
                        <AlertCircle aria-hidden className="size-3" />
                      )}
                      {entry.label}
                    </span>
                  ))}
                </span>
              ) : !allProfiled ? (
                <span className="text-muted-foreground text-xs">
                  Profiling {profiledCount} of {columns.length} columns…
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              {visibleIssues.length > 0 && onOpenRisks && (
                <motion.button
                  key={visibleIssues.length}
                  type="button"
                  aria-pressed={risksOpen}
                  onClick={onOpenRisks}
                  initial={reducedMotion ? false : { scale: 0.86, opacity: 0.6 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: "spring", stiffness: 420, damping: 22 }}
                  className={cn(
                    "inline-flex h-6 items-center gap-1 rounded-md px-2 font-medium text-xs transition-colors",
                    visibleIssues.some((issue) => issue.tone === "error")
                      ? "bg-rose-500/12 text-rose-700 hover:bg-rose-500/20 dark:text-rose-300"
                      : "bg-amber-500/12 text-amber-800 hover:bg-amber-500/20 dark:text-amber-300",
                  )}
                >
                  <AlertCircle className="size-3" aria-hidden />
                  {risksOpen ? "Hide risks" : issueButtonLabel}
                </motion.button>
              )}

              {hasSplit && splitDigest ? (
                <Dialog>
                  <DialogTrigger asChild>
                    <button
                      type="button"
                      className={cn(
                        "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[11px] transition-colors hover:bg-background hover:text-foreground",
                        justSealed
                          ? "bg-teal-500/15 text-teal-700 ring-1 ring-teal-500/40 dark:text-teal-300"
                          : "text-muted-foreground",
                      )}
                    >
                      <Lock className="size-3" aria-hidden />
                      {splitSealed ? "Sealed" : "Sealing…"}
                    </button>
                  </DialogTrigger>
                  <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                      <DialogTitle>Sealed allocation receipt</DialogTitle>
                      <DialogDescription>
                        The platform drew the parts once and stored only this digest, so nobody can look at the
                        confirmation rows before the test.
                      </DialogDescription>
                    </DialogHeader>
                    <Facts
                      rows={[
                        [
                          "Split counts",
                          visibleSplitRoles
                            .map(
                              (role) =>
                                `${SPLIT_META[role].label}: ${splitCounts[role].toLocaleString("en-US")} (${splitPct(splitCounts[role])})`,
                            )
                            .join(" · "),
                        ],
                        [
                          "Mask digest",
                          <code key="mask" className="break-all text-xs">
                            {splitDigest}
                          </code>,
                        ],
                        ["Method", fmtText(cardSplit.method ?? snapshotSplit.method)],
                        ["Unit column", fmtText(cardSplit.unit_column ?? snapshotSplit.unit_column)],
                      ]}
                    />
                  </DialogContent>
                </Dialog>
              ) : hasSplit ? (
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[11px]",
                    justSealed
                      ? "bg-teal-500/15 text-teal-700 ring-1 ring-teal-500/40 dark:text-teal-300"
                      : "text-muted-foreground",
                  )}
                >
                  <Lock className="size-3" aria-hidden />
                  {splitSealed ? "Sealed" : "Sealing…"}
                </span>
              ) : null}
            </div>
          </div>
        )}

        {/* Clean full-width spreadsheet grid */}
        <div
          ref={gridRef}
          className={cn(
            "relative min-w-0 overflow-auto bg-background [&>[data-slot=table-container]]:overflow-visible",
            expanded ? "max-h-none flex-1" : children ? "max-h-[min(50vh,460px)]" : "max-h-[min(70vh,680px)]",
          )}
        >
          <Table className="border-separate border-spacing-0 text-[13px] tabular-nums">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="sticky top-0 left-0 z-30 h-auto w-11 min-w-11 max-w-11 border-b bg-muted py-2 pr-2 pl-2.5 text-right align-middle font-normal text-[11px] text-muted-foreground">
                  #
                </TableHead>
                {columns.map((col, colIdx) => {
                  const isProfiled = colIdx < profiledCount;
                  const isScanningCol = activeScanColIdx === colIdx;
                  const isMarkingRed = justMarkedCol === col.name;
                  // the column's weightiest finding: a broken rule first, then the one on the most rows; one with a count wins
                  const colIssue = visibleIssues
                    .filter((issue) => issue.column === col.name)
                    .sort(
                      (a, b) =>
                        Number(b.affectedRows > 0) - Number(a.affectedRows > 0) ||
                        Number(b.tone === "error") - Number(a.tone === "error") ||
                        b.affectedRows - a.affectedRows,
                    )[0];
                  const isSelected = selectedColumn === col.name;
                  const columnRisks = visibleIssues.filter(
                    (issue) => issue.column === col.name && issue.cells.length === 0 && issue.rows.length === 0,
                  );
                  const showMissingChip = isProfiled && col.missingShare !== undefined && col.missingShare > 0;
                  const role = col.role ? ROLE_META[col.role] : undefined;

                  return (
                    <TableHead
                      key={col.name}
                      data-cursor={`col:${col.name}`}
                      onClick={() => setSelectedColumn((cur) => (cur === col.name ? null : col.name))}
                      title={col.meaning ? `${col.name}: ${col.meaning}` : `Inspect ${col.name}`}
                      className={cn(
                        "sticky top-0 z-20 h-auto min-w-36 cursor-pointer border-b bg-muted px-3.5 pt-2 pb-2 text-left align-top font-medium transition-colors duration-300 hover:bg-accent",
                        // the tint lies over the solid header, so the cells scrolling under it never show through
                        (isSelected || (isScanningCol && !isMarkingRed) || isMarkingRed) && "bg-linear-to-b",
                        isSelected && "from-teal-500/8 to-teal-500/8",
                        isScanningCol && !isMarkingRed && "from-teal-500/12 to-teal-500/12",
                        isMarkingRed && "from-rose-500/14 to-rose-500/14",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span
                            className={cn(
                              "truncate transition-colors",
                              isMarkingRed && "text-rose-700 dark:text-rose-300",
                            )}
                          >
                            {col.name}
                          </span>
                          {columnRisks.length > 0 && (
                            <span
                              className="shrink-0 text-amber-700 dark:text-amber-400"
                              title={columnRisks.map((issue) => issue.detail).join("\n")}
                            >
                              <AlertCircle className="size-3" aria-label="Risk on the whole column" />
                            </span>
                          )}
                        </span>
                        {showMissingChip && col.missingShare !== undefined ? (
                          <motion.span
                            initial={reducedMotion ? false : { scale: 0.4, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={{ type: "spring", stiffness: 460, damping: 20 }}
                            className={cn(
                              "shrink-0 rounded px-1.5 py-px font-mono font-semibold text-[10.5px]",
                              isMarkingRed
                                ? "bg-rose-500 text-white shadow-xs"
                                : "bg-rose-500/15 text-rose-700 dark:text-rose-300",
                            )}
                          >
                            {formatPct.format(col.missingShare)} blank
                          </motion.span>
                        ) : colIssue && colIssue.affectedRows > 0 ? (
                          <motion.span
                            initial={reducedMotion ? false : { scale: 0.4, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={{ type: "spring", stiffness: 460, damping: 20 }}
                            title={colIssue.detail}
                            className={cn(
                              "shrink-0 rounded px-1.5 py-px font-mono font-medium text-[10.5px]",
                              colIssue.tone === "error"
                                ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                                : "bg-amber-500/15 text-amber-800 dark:text-amber-300",
                            )}
                          >
                            {formatNum.format(colIssue.affectedRows)} flagged
                          </motion.span>
                        ) : null}
                      </div>

                      <span
                        className={cn(
                          "mt-0.5 block truncate font-normal font-sans text-[11px] text-muted-foreground transition-opacity duration-300",
                          !isProfiled ? "opacity-0" : "opacity-100",
                        )}
                      >
                        {role && (
                          <motion.span
                            initial={reducedMotion ? false : { opacity: 0, y: -2 }}
                            animate={{ opacity: 1, y: 0 }}
                            className={cn("mr-1.5 rounded px-1 py-px font-medium text-[10px]", role.chip)}
                          >
                            {role.label}
                          </motion.span>
                        )}
                        {col.typeLabel} · {col.detailLabel}
                      </span>
                    </TableHead>
                  );
                })}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row, r) => {
                const rowIssue = issueRows.get(r);
                return (
                  <MotionRow
                    key={`${r}-${row[0] ?? ""}`}
                    data-row={r}
                    initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(r, 14) * 0.014, duration: 0.2 }}
                    className="group/row"
                  >
                    <TableCell className="sticky left-0 z-10 w-11 min-w-11 max-w-11 border-b bg-background py-1.5 pr-2 pl-2.5 text-right text-[11px] text-muted-foreground group-hover/row:bg-muted">
                      {r + 1}
                    </TableCell>
                    {columns.map((col, c) => {
                      const value = row[c];
                      const key = cellKey(r, col.name);
                      const isColScanned = c < profiledCount;
                      const isScanningCol = activeScanColIdx === c;
                      const isMarkingCol = justMarkedCol === col.name;
                      const cellIssue = issueCells.get(key) ?? rowIssue;
                      const hovered = Boolean(cellIssue && hoveredIssueId === cellIssue.id);
                      const isSelectedCol = selectedColumn === col.name;
                      const blank = isBlankCell(value);
                      const markedRed = isColScanned && (blank || cellIssue?.tone === "error");
                      const markedWarn = isColScanned && !markedRed && cellIssue?.tone === "warning";
                      const markedRare = isColScanned && !markedRed && cellIssue?.tone === "info";
                      const marked = isColScanned && cellIssue && (markedRed || markedWarn || markedRare);
                      return (
                        <TableCell
                          key={col.name}
                          data-cursor={`cell:${key}`}
                          className="border-b p-0"
                          onMouseEnter={marked ? () => setHoveredIssueId(cellIssue.id) : undefined}
                          onMouseLeave={
                            marked ? () => setHoveredIssueId((cur) => (cur === cellIssue.id ? null : cur)) : undefined
                          }
                        >
                          <div
                            className={cn(
                              "px-3.5 py-1 transition-colors duration-300",
                              isSelectedCol && "bg-muted/60",
                              isScanningCol && !isMarkingCol && "bg-teal-500/[0.06]",
                            )}
                            title={marked ? `${cellIssue.title}: ${cellIssue.detail}` : blank ? "Missing value" : value}
                          >
                            <span
                              className={cn(
                                "-mx-1.5 inline-block max-w-56 truncate rounded-md px-1.5 py-0.5 align-middle transition-colors duration-300",
                                markedRed &&
                                  "bg-rose-500/15 font-medium text-rose-700 dark:bg-rose-500/20 dark:text-rose-200",
                                markedRed && isMarkingCol && "ring-1 ring-rose-500/50",
                                markedWarn && "bg-amber-500/15 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200",
                                markedRare && "bg-sky-500/15 text-sky-800 dark:bg-sky-500/20 dark:text-sky-200",
                                hovered && "ring-2 ring-foreground/30",
                              )}
                            >
                              {blank ? (
                                isColScanned ? (
                                  "— missing"
                                ) : (
                                  <span className="text-muted-foreground">—</span>
                                )
                              ) : (
                                value
                              )}
                            </span>
                          </div>
                        </TableCell>
                      );
                    })}
                  </MotionRow>
                );
              })}
            </TableBody>
          </Table>

          {scanPhase === "reading" && !reducedMotion && (
            <motion.div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 top-10 z-20 h-12 bg-gradient-to-b from-transparent via-teal-500/15 to-teal-500/35"
              initial={{ y: 0, opacity: 1 }}
              animate={{ y: 560, opacity: [1, 1, 0] }}
              transition={{ duration: 0.9, ease: [0.2, 0.8, 0.2, 1] }}
            />
          )}
          {justMarkedCol && !reducedMotion && (
            <motion.div
              key={`red-sweep:${justMarkedCol}`}
              aria-hidden
              className="pointer-events-none absolute inset-x-0 top-10 z-20 h-14 bg-gradient-to-b from-transparent via-rose-500/12 to-rose-500/28"
              initial={{ y: 0, opacity: 1 }}
              animate={{ y: 560, opacity: [0.95, 0.8, 0] }}
              transition={{ duration: 0.55, ease: [0.2, 0.8, 0.2, 1] }}
            />
          )}
        </div>

        {/* Expandable column detail bar (only opens when user clicks a column header) */}
        {activeColMeta && (
          <div className="flex flex-col gap-1.5 border-t bg-muted/30 px-3.5 py-2.5 text-xs sm:px-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold text-teal-700 dark:text-teal-300">{activeColMeta.name}</span>
                  <span className="text-[11px] text-muted-foreground">
                    {activeColMeta.typeLabel}
                    {activeColMeta.unit ? ` · ${activeColMeta.unit}` : ""}
                  </span>
                  {activeColMeta.provenance && (
                    <span
                      className={cn(
                        "rounded px-1.5 py-px font-medium text-[10.5px]",
                        provenancePillClass(activeColMeta.provenance),
                      )}
                    >
                      {activeColMeta.provenance}
                    </span>
                  )}
                </div>
                <p className="text-foreground/90 leading-relaxed">
                  {activeColMeta.meaning ?? `No dictionary meaning recorded yet for ${activeColMeta.name}.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedColumn(null)}
                aria-label="Close column details"
                className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {formatColumnStats(activeColMeta)}
              </span>
              {activeColMeta.labels.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  {activeColMeta.labels.slice(0, 8).map((label) => (
                    <span key={label} className="rounded bg-background px-1.5 py-0.5 text-[10.5px] text-foreground">
                      {label}
                    </span>
                  ))}
                  {activeColMeta.labels.length > 8 && (
                    <span className="text-[10.5px] text-muted-foreground">+{activeColMeta.labels.length - 8}</span>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Minimal footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3.5 py-2 text-muted-foreground text-xs sm:px-4">
          <span>
            Showing first {rows.length} of {totalRows.toLocaleString("en-US")} rows · click any column header for
            details.
          </span>
          {allProfiled && visibleIssues.length === 0 && (
            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
              <Check className="size-3" strokeWidth={2.5} aria-hidden />
              All {columns.length} columns complete
            </span>
          )}
        </div>

        {children}
      </motion.section>
    </>
  );
  // full screen sits above the studio's panels, so it leaves their stacking context
  return expanded ? createPortal(card, document.body) : card;
}
