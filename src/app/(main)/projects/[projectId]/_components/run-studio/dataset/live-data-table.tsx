"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import {
  AlertCircle,
  Check,
  ChevronDown,
  FileSpreadsheet,
  Info,
  Lock,
  Play,
  RotateCcw,
  ShieldAlert,
  X,
} from "lucide-react";
import { motion } from "motion/react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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

type SplitRole = "exploration" | "confirmation" | "reserve";

const SPLIT_META: Record<
  SplitRole,
  { label: string; shortLabel: string; text: string; rail: string; dot: string; bar: string }
> = {
  exploration: {
    label: "Exploration",
    shortLabel: "Explore",
    text: "text-teal-700 dark:text-teal-300",
    rail: "bg-teal-500",
    dot: "bg-teal-500",
    bar: "bg-teal-500",
  },
  confirmation: {
    label: "Confirmation",
    shortLabel: "Confirm",
    text: "text-violet-700 dark:text-violet-300",
    rail: "bg-violet-500",
    dot: "bg-violet-500",
    bar: "bg-violet-500",
  },
  reserve: {
    label: "Reserve",
    shortLabel: "Reserve",
    text: "text-amber-700 dark:text-amber-300",
    rail: "bg-amber-500",
    dot: "bg-amber-500",
    bar: "bg-amber-500",
  },
};

function assignPreviewSplits(rowCount: number, counts: Record<SplitRole, number>, seedText: string): SplitRole[] {
  const total = counts.exploration + counts.confirmation + counts.reserve;
  if (rowCount === 0) return [];
  if (total <= 0) return Array.from({ length: rowCount }, () => "exploration");

  const expTarget = Math.round((counts.exploration / total) * rowCount);
  const confTarget = Math.round((counts.confirmation / total) * rowCount);
  const resTarget = Math.max(0, rowCount - expTarget - confTarget);

  const pool: SplitRole[] = [
    ...Array.from({ length: expTarget }, () => "exploration" as const),
    ...Array.from({ length: confTarget }, () => "confirmation" as const),
    ...Array.from({ length: resTarget }, () => "reserve" as const),
  ];
  while (pool.length < rowCount) pool.push("exploration");
  pool.length = rowCount;

  // Deterministic Fisher-Yates shuffle keyed by the mask digest so proportions look stratified.
  let seed = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    seed ^= seedText.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(nextRand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool;
}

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
}

interface TableIssue {
  id: string;
  title: string;
  detail: string;
  column: string;
  affectedRows: number;
  share: number;
  tone: "error" | "warning";
  cells: { row: number; column: string }[];
  rows: number[];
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

  const idaChecks = records(record(artifacts.snapshot.ida_summary).checks);
  const rawChecks = idaChecks.length ? idaChecks : records(artifacts.snapshot.data_checks);
  for (const check of rawChecks) {
    if (string(check.result) !== "found") continue;
    const cols = strings(check.columns);
    const colName = cols[0];
    if (!colName || !columns.some((col) => col.name === colName)) continue;
    const checkId = string(check.check_id) ?? string(check.id) ?? "finding";
    const key = `check:${checkId}:${colName}`;
    if (usedKeys.has(key) || issues.some((item) => item.column === colName && item.id.startsWith("missing:"))) {
      continue;
    }
    usedKeys.add(key);
    const colIdx = preview.columns.indexOf(colName);
    let targetRow = 0;
    if (colIdx >= 0) {
      let bestAbs = -1;
      for (let r = 0; r < rows.length; r++) {
        const val = Number(rows[r]?.[colIdx]);
        if (Number.isFinite(val) && Math.abs(val) > bestAbs) {
          bestAbs = Math.abs(val);
          targetRow = r;
        }
      }
    }
    const nFindings = number(check.n_findings) ?? 1;
    const denom = totalRows > 0 ? totalRows : rows.length || 1;
    issues.push({
      id: key,
      title: `${colName} · ${words(checkId.replaceAll(":", " "))}`,
      detail: string(check.reason) ?? `${formatNum.format(nFindings)} flagged`,
      column: colName,
      affectedRows: nFindings,
      share: Math.min(100, (nFindings / denom) * 100),
      tone: "warning",
      cells: [{ row: targetRow, column: colName }],
      rows: [],
    });
  }

  return issues.slice(0, 12);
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
  const rowSplits = useMemo(
    () => (hasSplit ? assignPreviewSplits(rows.length, splitCounts, splitDigest ?? filename) : []),
    [filename, hasSplit, rows.length, splitCounts, splitDigest],
  );

  const unitOfObservation = string(artifacts.card.unit_of_observation);
  const cardDescription = string(artifacts.card.description);
  const caveats = [...new Set([...strings(artifacts.card.caveats), ...strings(artifacts.snapshot.table_limits)])];
  const gaps = strings(artifacts.card.gaps);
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
  const [assignedSplitRows, setAssignedSplitRows] = useState(initialPlayed ? rows.length : 0);
  const [splitSealed, setSplitSealed] = useState(initialPlayed);
  const [justSealed, setJustSealed] = useState(false);
  const [hoveredIssueId, setHoveredIssueId] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ id: string; at: number } | null>(null);
  const [flashRow, setFlashRow] = useState<number | null>(null);
  const [selectedColumn, setSelectedColumn] = useState<string | null>(null);
  const [activeSplitFilter, setActiveSplitFilter] = useState<SplitRole | null>(null);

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
    const stickyOffset = hasSplitRef.current ? 124 : 44;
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
      setAssignedSplitRows(rowsLengthRef.current);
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
      setAssignedSplitRows(0);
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
        const steps = 6;
        for (let step = 1; step <= steps; step++) {
          if (cancelled) return;
          setAssignedSplitRows(Math.min(totalPreviewRows, Math.ceil((totalPreviewRows * step) / steps)));
          await wait(140);
        }
        setSplitSealed(true);
        setJustSealed(true);
        await wait(650);
        if (cancelled) return;
        setJustSealed(false);
      } else {
        setAssignedSplitRows(totalPreviewRows);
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
    setRevealedIssueIds(issues.map((item) => item.id));
    setAssignedSplitRows(rows.length);
    setSplitSealed(true);
  }, [animating, columns.length, issues, rows.length]);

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
      : `${visibleIssues.length} ${visibleIssues.length === 1 ? "finding" : "findings"}`;

  function jumpToIssue(issue: TableIssue) {
    setSelectedColumn(issue.column);
    const row = issue.cells[0]?.row ?? issue.rows[0] ?? 0;
    const col = issue.cells[0]?.column ?? issue.column;
    const grid = gridRef.current;
    if (grid) {
      const tr = grid.querySelector<HTMLElement>(`tr[data-row="${row}"]`);
      const th = grid.querySelector<HTMLElement>(`th[data-cursor="${CSS.escape(`col:${col}`)}"]`);
      const stickyOffset = hasSplitRef.current ? 124 : 44;
      const maxScrollLeft = Math.max(0, grid.scrollWidth - grid.clientWidth);
      const nextLeft = th ? Math.min(maxScrollLeft, Math.max(0, th.offsetLeft - stickyOffset - 24)) : grid.scrollLeft;
      const nextTop = tr ? Math.max(0, tr.offsetTop - 90) : grid.scrollTop;
      grid.scrollTo({ top: nextTop, left: nextLeft, behavior: "smooth" });
    }
    setFlash({ id: issue.id, at: Date.now() });
    window.setTimeout(() => {
      setFlash((current) => (current?.id === issue.id ? null : current));
    }, 1100);
  }

  function focusPartition(role: SplitRole | null) {
    const next = role !== null && activeSplitFilter === role ? null : role;
    setActiveSplitFilter(next);
    if (!next) return;
    const firstIdx = rowSplits.findIndex((assigned) => assigned === next);
    if (firstIdx >= 0 && gridRef.current) {
      const tr = gridRef.current.querySelector<HTMLElement>(`tr[data-row="${firstIdx}"]`);
      if (tr) gridRef.current.scrollTo({ top: Math.max(0, tr.offsetTop - 100), behavior: "smooth" });
      setFlashRow(firstIdx);
      window.setTimeout(() => setFlashRow((cur) => (cur === firstIdx ? null : cur)), 900);
    }
  }

  const activeScanCol = activeScanColIdx !== null ? columns[activeScanColIdx] : undefined;
  let scanStatusLabel: string | null = null;
  if (scanPhase === "reading") {
    scanStatusLabel = "Reading CSV table…";
  } else if (scanPhase === "scanning" && activeScanCol) {
    scanStatusLabel = justMarkedCol
      ? `Flagged missing values in ${activeScanCol.name}`
      : `Scanning column ${(activeScanColIdx ?? 0) + 1}/${columns.length} · ${activeScanCol.name}`;
  } else if (scanPhase === "splitting") {
    scanStatusLabel = "Tagging & sealing row split…";
  }

  return (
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
          <FileSpreadsheet className="size-4 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden />
          <span className="truncate font-mono font-semibold text-sm">{filename}</span>
          <span className="font-mono text-muted-foreground text-xs tabular-nums">
            {totalRows.toLocaleString("en-US")} rows · {columns.length} cols
            {preview.masking_applied ? " · masked" : ""}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <Dialog>
            <DialogTrigger asChild>
              <Button type="button" size="xs" variant="ghost" className="h-7 gap-1 px-2 text-muted-foreground text-xs">
                <Info className="size-3.5" aria-hidden />
                Notes
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg">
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
                {(caveats.length > 0 || gaps.length > 0) && (
                  <div className="space-y-1.5">
                    <p className="font-medium text-foreground">Caveats &amp; limitations</p>
                    <ul className="space-y-1.5 text-muted-foreground leading-relaxed">
                      {[...caveats, ...gaps].map((note) => (
                        <li key={note} className="flex items-start gap-2">
                          <span aria-hidden className="mt-1.5 size-1.5 shrink-0 rounded-full bg-amber-500/70" />
                          <span className="min-w-0 break-words">{note}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </DialogContent>
          </Dialog>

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
            ) : hasSplit ? (
              <>
                <button
                  type="button"
                  onClick={() => focusPartition(null)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium whitespace-nowrap transition-colors",
                    activeSplitFilter === null
                      ? "bg-background text-foreground shadow-xs ring-1 ring-border/70"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  All
                </button>
                {visibleSplitRoles.map((role) => {
                  const meta = SPLIT_META[role];
                  const selected = activeSplitFilter === role;
                  return (
                    <button
                      key={role}
                      type="button"
                      onClick={() => focusPartition(role)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-medium whitespace-nowrap transition-colors",
                        selected
                          ? "bg-background text-foreground shadow-xs ring-1 ring-border/70"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <span className={cn("size-1.5 rounded-full", meta.dot)} aria-hidden />
                      <span>{meta.shortLabel}</span>
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {splitPct(splitCounts[role])}
                      </span>
                    </button>
                  );
                })}
              </>
            ) : !allProfiled ? (
              <span className="text-muted-foreground text-xs">
                Profiling {profiledCount} of {columns.length} columns…
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            {visibleIssues.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <motion.button
                    key={visibleIssues.length}
                    type="button"
                    initial={reducedMotion ? false : { scale: 0.86, opacity: 0.6 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: "spring", stiffness: 420, damping: 22 }}
                    className={cn(
                      "inline-flex h-6 items-center gap-1 rounded-md bg-rose-500/12 px-2 font-medium text-rose-700 text-xs transition-colors hover:bg-rose-500/20 dark:text-rose-300",
                      justMarkedCol && "ring-1 ring-rose-500/50",
                    )}
                  >
                    <AlertCircle className="size-3" aria-hidden />
                    {issueButtonLabel}
                    <ChevronDown className="size-3 opacity-70" aria-hidden />
                  </motion.button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  <DropdownMenuLabel className="text-xs">Jump to column issue</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {visibleIssues.map((issue) => (
                    <DropdownMenuItem
                      key={issue.id}
                      onMouseEnter={() => setHoveredIssueId(issue.id)}
                      onMouseLeave={() => setHoveredIssueId((cur) => (cur === issue.id ? null : cur))}
                      onSelect={() => jumpToIssue(issue)}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="truncate font-mono font-medium">{issue.title}</span>
                      <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                        {issue.detail}
                      </span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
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
                <DialogContent className="max-w-lg">
                  <DialogHeader>
                    <DialogTitle>Sealed allocation receipt</DialogTitle>
                    <DialogDescription>Deterministic row partition provenance recorded by code.</DialogDescription>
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

          {/* 2px proportional split hairline flush along toolbar bottom */}
          {hasSplit && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex h-[2px] bg-muted/60" aria-hidden>
              {visibleSplitRoles.map((role) => (
                <motion.span
                  key={role}
                  className={cn("h-full", SPLIT_META[role].bar)}
                  initial={false}
                  animate={{
                    width: `${assignedSplitRows > 0 ? (splitCounts[role] / splitTotal) * 100 : 0}%`,
                  }}
                  transition={{ duration: reducedMotion ? 0 : 0.55, ease: [0.16, 1, 0.3, 1] }}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Clean full-width spreadsheet grid */}
      <div
        ref={gridRef}
        className={cn(
          "relative min-w-0 overflow-auto bg-background",
          children ? "max-h-[min(50vh,460px)]" : "max-h-[min(70vh,680px)]",
        )}
      >
        <table className="w-full border-separate border-spacing-0 font-mono text-xs tabular-nums">
          <thead>
            <tr>
              <th className="sticky top-0 left-0 z-30 w-11 min-w-11 max-w-11 border-r border-b bg-background py-2 pr-2 pl-2.5 text-right align-middle font-normal text-[11px] text-muted-foreground">
                #
              </th>
              {hasSplit && (
                <th className="sticky top-0 left-11 z-30 w-20 min-w-20 border-r border-b bg-background px-2.5 py-2 text-left align-middle font-medium font-sans text-[11px] text-muted-foreground">
                  Split
                </th>
              )}
              {columns.map((col, colIdx) => {
                const isProfiled = colIdx < profiledCount;
                const isScanningCol = activeScanColIdx === colIdx;
                const isMarkingRed = justMarkedCol === col.name;
                const colIssue = visibleIssues.find((issue) => issue.column === col.name);
                const missingPct = col.missingShare !== undefined ? col.missingShare * 100 : 0;
                const issuePct = colIssue ? Math.max(colIssue.share, 3) : 0;
                const badPct = Math.max(missingPct, issuePct);
                const isSelected = selectedColumn === col.name;
                const showMissingChip = isProfiled && col.missingShare !== undefined && col.missingShare > 0;

                return (
                  <th
                    key={col.name}
                    data-cursor={`col:${col.name}`}
                    onClick={() => setSelectedColumn((cur) => (cur === col.name ? null : col.name))}
                    title={col.meaning ? `${col.name}: ${col.meaning}` : `Inspect ${col.name}`}
                    className={cn(
                      "sticky top-0 z-20 min-w-36 cursor-pointer border-b bg-background px-3.5 pt-2 pb-1.5 text-left align-top font-semibold transition-colors duration-300 hover:bg-muted/40",
                      isSelected && "bg-teal-500/8",
                      isScanningCol && !isMarkingRed && "bg-teal-500/12",
                      isMarkingRed && "bg-rose-500/14",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={cn("truncate transition-colors", isMarkingRed && "text-rose-700 dark:text-rose-300")}
                      >
                        {col.name}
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
                          {formatPct.format(col.missingShare)}
                        </motion.span>
                      ) : colIssue ? (
                        <motion.span
                          initial={reducedMotion ? false : { scale: 0.4, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          transition={{ type: "spring", stiffness: 460, damping: 20 }}
                          className="shrink-0 rounded bg-amber-500/15 px-1.5 py-px font-mono font-medium text-[10.5px] text-amber-800 dark:text-amber-300"
                        >
                          {colIssue.affectedRows}
                        </motion.span>
                      ) : null}
                    </div>

                    <span
                      className={cn(
                        "mt-0.5 block truncate font-normal font-sans text-[11px] text-muted-foreground transition-opacity duration-300",
                        !isProfiled ? "opacity-0" : "opacity-100",
                      )}
                    >
                      {col.typeLabel} · {col.detailLabel}
                    </span>

                    <span className="mt-1.5 flex h-[2.5px] overflow-hidden rounded-full bg-muted">
                      <span
                        className="bg-emerald-500/85 transition-[width] duration-500 ease-out"
                        style={{ width: isProfiled ? `${Math.max(0, 100 - badPct)}%` : "0%" }}
                      />
                      {badPct > 0 && (
                        <span
                          className={cn(
                            "transition-[width] duration-500 ease-out",
                            colIssue?.tone === "warning" ? "bg-amber-500" : "bg-rose-500",
                          )}
                          style={{ width: isProfiled ? `${badPct}%` : "0%" }}
                        />
                      )}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => {
              const rowIssue = issueRows.get(r);
              const splitRole = hasSplit ? (rowSplits[r] ?? "exploration") : null;
              const splitMeta = splitRole ? SPLIT_META[splitRole] : null;
              const dimmed = Boolean(activeSplitFilter && splitRole && activeSplitFilter !== splitRole);
              const isFlashingRow = flashRow === r;
              return (
                <motion.tr
                  key={`${r}-${row[0] ?? ""}`}
                  data-row={r}
                  initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: dimmed ? 0.25 : 1, y: 0 }}
                  transition={{ delay: Math.min(r, 14) * 0.014, duration: 0.2 }}
                  className={cn("group/row", isFlashingRow && "ring-2 ring-foreground ring-inset")}
                >
                  <td className="sticky left-0 z-10 w-11 min-w-11 max-w-11 border-r border-b bg-background py-1.5 pr-2 pl-2.5 text-right text-[11px] text-muted-foreground">
                    {r + 1}
                  </td>
                  {hasSplit && splitMeta && (
                    <td className="sticky left-11 z-10 w-20 min-w-20 border-r border-b bg-background p-0">
                      {r < assignedSplitRows ? (
                        <motion.div
                          initial={reducedMotion ? false : { opacity: 0, x: -6 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ duration: 0.22 }}
                          className="relative flex items-center py-1.5 pr-2 pl-3"
                        >
                          <span aria-hidden className={cn("absolute inset-y-0 left-0 w-[2.5px]", splitMeta.rail)} />
                          <span className={cn("font-medium font-sans text-[11px]", splitMeta.text)}>
                            {splitMeta.shortLabel}
                          </span>
                        </motion.div>
                      ) : (
                        <div className="py-1.5 pr-2 pl-3 text-[11px] text-muted-foreground/40">·</div>
                      )}
                    </td>
                  )}
                  {columns.map((col, c) => {
                    const value = row[c];
                    const key = cellKey(r, col.name);
                    const isColScanned = c < profiledCount;
                    const isScanningCol = activeScanColIdx === c;
                    const isMarkingCol = justMarkedCol === col.name;
                    const cellIssue = issueCells.get(key) ?? rowIssue;
                    const hovered = Boolean(cellIssue && hoveredIssueId === cellIssue.id);
                    const isFlashing = Boolean(cellIssue && flash?.id === cellIssue.id);
                    const isSelectedCol = selectedColumn === col.name;
                    const blank = isBlankCell(value);
                    const markedRed = isColScanned && (blank || cellIssue?.tone === "error");
                    const markedWarn = isColScanned && !markedRed && cellIssue?.tone === "warning";
                    return (
                      <td key={col.name} data-cursor={`cell:${key}`} className="whitespace-nowrap border-b p-0">
                        <div
                          className={cn(
                            "max-w-56 truncate px-3.5 py-1.5 transition-all duration-300",
                            "group-hover/row:bg-muted/45",
                            isSelectedCol && "bg-teal-500/[0.06]",
                            isScanningCol && !isMarkingCol && "bg-teal-500/[0.05]",
                            isMarkingCol && !markedRed && "bg-rose-500/[0.04]",
                            markedRed &&
                              !isMarkingCol &&
                              "border-l-2 border-l-rose-500/75 bg-rose-500/14 font-medium text-rose-700 dark:bg-rose-500/18 dark:text-rose-200",
                            markedRed &&
                              isMarkingCol &&
                              "border-l-2 border-l-rose-600 bg-rose-500/26 font-semibold text-rose-800 ring-1 ring-rose-500/55 ring-inset dark:bg-rose-500/30 dark:text-rose-100",
                            markedWarn &&
                              "border-l-2 border-l-amber-500/80 bg-amber-500/14 text-amber-800 dark:text-amber-200",
                            hovered && "ring-2 ring-rose-500/70 ring-inset",
                            isFlashing && "animate-pulse ring-2 ring-rose-600 ring-inset dark:ring-rose-400",
                          )}
                          title={blank ? "Missing value" : value}
                        >
                          {blank ? (
                            isColScanned ? (
                              <span className="inline-flex items-center gap-1.5">
                                <span>—</span>
                                <span className="font-sans font-medium text-[10px] opacity-80">missing</span>
                              </span>
                            ) : (
                              <span className="text-muted-foreground/50">—</span>
                            )
                          ) : (
                            value
                          )}
                        </div>
                      </td>
                    );
                  })}
                </motion.tr>
              );
            })}
          </tbody>
        </table>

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
          Showing first {rows.length} of {totalRows.toLocaleString("en-US")} rows · click any column header for details.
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
  );
}
