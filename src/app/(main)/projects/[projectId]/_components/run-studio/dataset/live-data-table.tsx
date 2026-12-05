"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { Check, FileSpreadsheet, Lock, Play, RotateCcw } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import { Button } from "@/components/ui/button";
import type { DatasetPreviewData } from "@/lib/api/services/fetch-datasets";
import { number, record, records, string, strings, words } from "@/lib/run-stream/dataset-model";

import { AnimatedNumber } from "../animated-number";
import { AgentCursor } from "../run-bits";
import type { DatasetArtifacts } from "./use-artifacts";

const MAX_PREVIEW_ROWS = 40;
const formatNum = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const cellKey = (row: number, column: string) => `${row}:${column}`;
/** Remember tables already animated so revisiting Profile or Split shows their final state instead of restarting. */
const completedProfileInspections = new Set<string>();
const completedSplitAnimations = new Set<string>();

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
  meaning?: string;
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

  return preview.columns.map((name, colIdx) => {
    const cardVar = varByName.get(name) ?? {};
    const profileCol = record(tableProfileCols[name]);
    const dictCol = dictByName.get(name) ?? {};
    const summary = record(cardVar.summary);
    const stats = record(profileCol.statistics);
    const withheld = strings(cardVar.flags).includes("missingness_withheld");

    const valid = number(summary.n_valid);
    const missing = withheld ? undefined : number(summary.n_missing);
    const distinct = number(summary.n_distinct) ?? number(profileCol.n_distinct);
    const rawType =
      string(cardVar.type) ?? string(cardVar.kind) ?? string(profileCol.kind) ?? string(profileCol.measure);
    const unit = string(dictCol.unit) ?? string(cardVar.unit) ?? string(cardVar.measure);
    const min = number(stats.min) ?? number(summary.min);
    const median = number(stats.median) ?? number(summary.median);
    const max = number(stats.max) ?? number(summary.max);

    const previewValues = preview.rows.slice(0, MAX_PREVIEW_ROWS).map((row) => row[colIdx]);
    const inferredNumeric =
      previewValues.filter((val) => !isBlankCell(val)).length > 0 &&
      previewValues.filter((val) => !isBlankCell(val)).every((val) => Number.isFinite(Number(val)));

    const typeLabel = rawType ? words(rawType).toLowerCase() : inferredNumeric ? "number" : "text";
    const detailLabel = unit
      ? unit
      : distinct !== undefined
        ? `${formatNum.format(distinct)} unique`
        : min !== undefined && max !== undefined
          ? `${formatNum.format(min)}–${formatNum.format(max)}`
          : "profiled";

    const missingShare =
      number(profileCol.missing_share) ??
      (valid !== undefined && missing !== undefined && valid + missing > 0 ? missing / (valid + missing) : undefined);

    return {
      name,
      typeLabel,
      detailLabel,
      meaning: string(cardVar.description) ?? string(dictCol.meaning),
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

  // 1. Missing values per column (prefer published card counts; anchor cells from preview).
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
        title: `Missing ${words(col.name).toLowerCase()}`,
        detail: `${formatNum.format(missingCount)} ${missingCount === 1 ? "row has" : "rows have"} no ${col.name}`,
        column: col.name,
        affectedRows: missingCount,
        share: pct,
        tone: "error",
        cells: blankCells.length ? blankCells : [{ row: 0, column: col.name }],
        rows: [],
      });
    }
  }

  // 2. Duplicate rows observed in the preview sample.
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
      detail: `${duplicateRows.length} ${duplicateRows.length === 1 ? "row repeats" : "rows repeat"} in preview`,
      column: columns[0].name,
      affectedRows: duplicateRows.length,
      share: Math.min(100, (duplicateRows.length / denom) * 100),
      tone: "warning",
      cells: [],
      rows: duplicateRows,
    });
  }

  // 3. Published data quality checks with findings (if already emitted on this run).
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
      title: words(checkId.replaceAll(":", " ")),
      detail: string(check.reason) ?? `${formatNum.format(nFindings)} flagged in ${colName}`,
      column: colName,
      affectedRows: nFindings,
      share: Math.min(100, (nFindings / denom) * 100),
      tone: "warning",
      cells: [{ row: targetRow, column: colName }],
      rows: [],
    });
  }

  return issues.slice(0, 8);
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-end">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="font-mono font-semibold text-[15px] tabular-nums">{children}</dd>
    </div>
  );
}

export function LiveProfileTable({
  preview,
  versionNumber,
  artifacts,
  active,
  reducedMotion,
}: {
  preview: DatasetPreviewData;
  versionNumber: number | null;
  artifacts: DatasetArtifacts;
  active: boolean;
  reducedMotion: boolean;
}) {
  const sceneRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => preview.rows.slice(0, MAX_PREVIEW_ROWS), [preview.rows]);
  const columns = useMemo(() => buildProfileColumns(preview, artifacts), [preview, artifacts]);
  const source = record(artifacts.card.source);
  const filename = string(source.filename) ?? "Dataset table";
  const totalRows = number(artifacts.card.n_rows) ?? preview.rows.length;
  const issues = useMemo(
    () => buildTableIssues(preview, rows, columns, artifacts, totalRows),
    [preview, rows, columns, artifacts, totalRows],
  );

  const colSignature = columns.map((c) => c.name).join("|");
  const profileKey = colSignature;
  const initialPlayed = !active || reducedMotion || completedProfileInspections.has(profileKey);

  const [replayNonce, setReplayNonce] = useState(0);
  const [animating, setAnimating] = useState(!initialPlayed);
  const [profiledCount, setProfiledCount] = useState(initialPlayed ? columns.length : 0);
  const [revealedIssues, setRevealedIssues] = useState(initialPlayed ? issues.length : 0);
  const [cursorTarget, setCursorTarget] = useState<string | null>(null);
  const [clickKey, setClickKey] = useState(0);
  const [scrollTick, setScrollTick] = useState(0);
  const [hoveredIssueId, setHoveredIssueId] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ id: string; at: number } | null>(null);
  const [selectedColumn, setSelectedColumn] = useState<string | null>(null);

  const columnsRef = useRef(columns);
  columnsRef.current = columns;
  const issuesRef = useRef(issues);
  issuesRef.current = issues;
  const rowsLengthRef = useRef(rows.length);
  rowsLengthRef.current = rows.length;
  const activeRef = useRef(active);
  activeRef.current = active;

  const shouldPlay = (replayNonce > 0 || (active && !completedProfileInspections.has(profileKey))) && !reducedMotion;

  useEffect(() => {
    void colSignature;
    void replayNonce;
    const currentColumns = columnsRef.current;
    const currentIssues = issuesRef.current;
    if (!shouldPlay) {
      if (currentColumns.length > 0) completedProfileInspections.add(profileKey);
      setAnimating(false);
      setProfiledCount(currentColumns.length);
      setRevealedIssues(currentIssues.length);
      setCursorTarget(null);
      return;
    }
    let cancelled = false;
    let started = false;
    const timers: number[] = [];
    const wait = (ms: number) =>
      new Promise<void>((resolve) => {
        const id = window.setTimeout(resolve, ms);
        timers.push(id);
      });

    async function runInspection() {
      started = true;
      setAnimating(true);
      setProfiledCount(0);
      setRevealedIssues(0);
      setCursorTarget(null);
      await wait(500);

      const cols = columnsRef.current;
      for (let i = 0; i < cols.length; i++) {
        if (cancelled) return;
        const col = cols[i];
        const th = gridRef.current?.querySelector<HTMLElement>(`th[data-cursor="${CSS.escape(`col:${col.name}`)}"]`);
        th?.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" });
        setCursorTarget(`col:${col.name}`);
        await wait(i === 0 ? 750 : 540);
        if (cancelled) return;
        setClickKey((n) => n + 1);
        setProfiledCount(i + 1);
        await wait(360);
      }

      const latestIssues = issuesRef.current;
      const latestRowCount = rowsLengthRef.current;
      if (latestIssues.length > 0) {
        for (let i = 0; i < latestIssues.length; i++) {
          if (cancelled) return;
          const issue = latestIssues[i];
          const firstCell =
            issue.cells[0] ?? (issue.rows[0] !== undefined ? { row: issue.rows[0], column: issue.column } : null);
          if (firstCell) {
            const tr = gridRef.current?.querySelector<HTMLElement>(`tr[data-row="${firstCell.row}"]`);
            if (tr && gridRef.current) {
              gridRef.current.scrollTo({ top: Math.max(0, tr.offsetTop - 90), behavior: "smooth" });
            }
            await wait(240);
            if (cancelled) return;
            setCursorTarget(`cell:${cellKey(firstCell.row, firstCell.column)}`);
            await wait(660);
            if (cancelled) return;
            setClickKey((n) => n + 1);
          }
          setRevealedIssues(i + 1);
          await wait(600);
        }
      } else if (latestRowCount > 0 && cols.length > 0) {
        // Clean dataset: inspect 2 representative sample cells so Steward's click-check is still tangible.
        const sampleSpots = [
          { row: 0, column: cols[0].name },
          { row: Math.min(2, latestRowCount - 1), column: cols[Math.min(cols.length - 1, 3)].name },
        ];
        for (const spot of sampleSpots) {
          if (cancelled) return;
          setCursorTarget(`cell:${cellKey(spot.row, spot.column)}`);
          await wait(660);
          if (cancelled) return;
          setClickKey((n) => n + 1);
          await wait(540);
        }
      }

      await wait(750);
      if (cancelled) return;
      completedProfileInspections.add(profileKey);
      setAnimating(false);
      setProfiledCount(columnsRef.current.length);
      setRevealedIssues(issuesRef.current.length);
      if (!activeRef.current) setCursorTarget(null);
    }

    void runInspection();
    return () => {
      cancelled = true;
      for (const id of timers) window.clearTimeout(id);
      if (started && columnsRef.current.length > 0) completedProfileInspections.add(profileKey);
    };
  }, [colSignature, profileKey, replayNonce, shouldPlay]);

  useEffect(() => {
    if (animating) return;
    setProfiledCount(columns.length);
    setRevealedIssues(issues.length);
  }, [animating, columns.length, issues.length]);

  const visibleIssues = issues.slice(0, revealedIssues);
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

  const cleanCellsPct = useMemo(() => {
    const measured = columns.filter((col) => col.valid !== undefined && col.missing !== undefined);
    if (measured.length > 0) {
      const validSum = measured.reduce((sum, col) => sum + (col.valid ?? 0), 0);
      const missingSum = measured.reduce((sum, col) => sum + (col.missing ?? 0), 0);
      const total = validSum + missingSum;
      if (total > 0) return `${((validSum / total) * 100).toFixed(1).replace(/\.0$/, "")}%`;
    }
    if (rows.length > 0 && columns.length > 0) {
      let total = 0;
      let blanks = 0;
      for (const row of rows) {
        for (let c = 0; c < columns.length; c++) {
          total++;
          if (isBlankCell(row[c])) blanks++;
        }
      }
      if (total > 0) return `${(((total - blanks) / total) * 100).toFixed(1).replace(/\.0$/, "")}%`;
    }
    return "–";
  }, [columns, rows]);

  const allProfiled = profiledCount >= columns.length && columns.length > 0;
  const activeColMeta = columns.find((col) => col.name === selectedColumn);

  function jumpToIssue(issue: TableIssue) {
    const row = issue.cells[0]?.row ?? issue.rows[0] ?? 0;
    const col = issue.cells[0]?.column ?? issue.column;
    const tr = gridRef.current?.querySelector<HTMLElement>(`tr[data-row="${row}"]`);
    if (tr && gridRef.current) {
      gridRef.current.scrollTo({ top: Math.max(0, tr.offsetTop - 90), behavior: "smooth" });
    }
    const td = gridRef.current?.querySelector<HTMLElement>(
      `td[data-cursor="${CSS.escape(`cell:${cellKey(row, col)}`)}"]`,
    );
    td?.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" });
    setFlash({ id: issue.id, at: Date.now() });
    window.setTimeout(() => {
      setFlash((current) => (current?.id === issue.id ? null : current));
    }, 1100);
  }

  return (
    <section
      ref={sceneRef}
      className="relative flex min-w-0 flex-col gap-4 rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10"
    >
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-teal-500/12 text-teal-700 dark:text-teal-300">
          <FileSpreadsheet className="size-4" />
        </span>
        <div className="flex min-w-0 flex-wrap items-baseline gap-2.5">
          <span className="truncate font-mono font-semibold text-sm">{filename}</span>
          <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-muted-foreground text-xs">
            v{versionNumber ?? 1} · as uploaded
          </span>
          {preview.masking_applied && (
            <span className="rounded-md bg-teal-500/10 px-1.5 py-0.5 text-[11px] text-teal-700 dark:text-teal-300">
              Personal values masked
            </span>
          )}
        </div>
        <dl className="ml-auto flex flex-wrap gap-5 text-right sm:gap-6">
          <Stat label="Rows">{totalRows ? <AnimatedNumber value={totalRows} /> : "–"}</Stat>
          <Stat label="Columns">{profiledCount || "–"}</Stat>
          <Stat label="Problems">{allProfiled ? visibleIssues.length : "–"}</Stat>
          <Stat label="Clean cells">{allProfiled ? cleanCellsPct : "–"}</Stat>
        </dl>
      </div>

      <div className="flex min-h-11 flex-wrap items-stretch gap-2">
        {visibleIssues.length === 0 && !allProfiled && (
          <p className="self-center text-muted-foreground text-xs">
            Profiling every column… Findings will appear here. Click one to jump straight to it in the table.
          </p>
        )}
        {visibleIssues.length === 0 && allProfiled && (
          <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/8 px-3 py-1.5 text-xs">
            <span className="grid size-5 place-items-center rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
              <Check className="size-3" strokeWidth={3} />
            </span>
            <span className="font-medium text-emerald-800 dark:text-emerald-200">
              All {columns.length} columns profiled cleanly · click any column header to inspect details
            </span>
          </div>
        )}
        <AnimatePresence>
          {visibleIssues.map((issue, idx) => (
            <motion.button
              key={issue.id}
              type="button"
              layout={!reducedMotion}
              initial={reducedMotion ? false : { scale: 0.78, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: "spring", stiffness: 420, damping: 24 }}
              onMouseEnter={() => setHoveredIssueId(issue.id)}
              onMouseLeave={() => setHoveredIssueId((cur) => (cur === issue.id ? null : cur))}
              onClick={() => jumpToIssue(issue)}
              className="grid grid-cols-[22px_auto] items-center gap-2.5 rounded-xl border bg-background py-1.5 pr-3 pl-2 text-left outline-none transition-[border-color,box-shadow] hover:border-foreground/25 hover:shadow-xs focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span
                className={cn(
                  "grid size-[22px] place-items-center rounded-md font-mono font-semibold text-[11px]",
                  issue.tone === "error"
                    ? "bg-rose-500/12 text-rose-700 dark:text-rose-300"
                    : "bg-amber-500/15 text-amber-800 dark:text-amber-300",
                )}
              >
                {idx + 1}
              </span>
              <span className="flex flex-col leading-tight">
                <span className="font-semibold text-xs">{issue.title}</span>
                <span className="text-[11.5px] text-muted-foreground">{issue.detail}</span>
              </span>
            </motion.button>
          ))}
        </AnimatePresence>
      </div>

      <div
        ref={gridRef}
        onScroll={() => {
          if (animating) setScrollTick((n) => n + 1);
        }}
        className="relative max-h-[min(58vh,520px)] min-w-0 overflow-auto rounded-lg border bg-background"
      >
        <table className="w-full border-separate border-spacing-0 font-mono text-xs tabular-nums">
          <thead>
            <tr>
              <th className="sticky top-0 left-0 z-30 w-12 border-r border-b bg-background py-2.5 pr-2.5 pl-3 text-right font-normal text-[11px] text-muted-foreground">
                #
              </th>
              {columns.map((col, colIdx) => {
                const isProfiled = colIdx < profiledCount;
                const colIssue = visibleIssues.find((issue) => issue.column === col.name);
                const badPct = colIssue ? Math.max(colIssue.share, 3) : 0;
                const isSelected = selectedColumn === col.name;
                return (
                  <th
                    key={col.name}
                    data-cursor={`col:${col.name}`}
                    onClick={() => setSelectedColumn((cur) => (cur === col.name ? null : col.name))}
                    className={cn(
                      "sticky top-0 z-20 min-w-36 cursor-pointer border-b bg-background px-3.5 pt-2.5 pb-2 text-left align-top font-semibold transition-colors hover:bg-muted/40",
                      isSelected && "bg-teal-500/8",
                    )}
                  >
                    <span className="block pr-7">{col.name}</span>
                    <span
                      className={cn(
                        "mt-0.5 block font-medium font-sans text-[11px] text-muted-foreground transition-all duration-300",
                        !isProfiled ? "-translate-y-1 opacity-0" : "opacity-100",
                      )}
                    >
                      {col.typeLabel} · {col.detailLabel}
                    </span>
                    <span className="mt-2 flex h-1 overflow-hidden rounded-full bg-muted">
                      <span
                        className="bg-emerald-500 transition-[width] duration-700 ease-out"
                        style={{ width: isProfiled ? `${Math.max(0, 100 - badPct)}%` : "0%" }}
                      />
                      <span
                        className={cn(
                          "transition-[width] duration-500 ease-out",
                          colIssue?.tone === "warning" ? "bg-amber-500" : "bg-rose-500",
                        )}
                        style={{ width: isProfiled ? `${badPct}%` : "0%" }}
                      />
                    </span>
                    {colIssue && (
                      <motion.span
                        initial={reducedMotion ? false : { scale: 0.5, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        className={cn(
                          "absolute top-2.5 right-2.5 grid h-[18px] min-w-5 place-items-center rounded-full px-1.5 font-semibold text-[10.5px]",
                          colIssue.tone === "error"
                            ? "bg-rose-500/12 text-rose-700 dark:text-rose-300"
                            : "bg-amber-500/15 text-amber-800 dark:text-amber-300",
                        )}
                      >
                        {colIssue.affectedRows}
                      </motion.span>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => {
              const rowIssue = issueRows.get(r);
              return (
                <motion.tr
                  key={`${r}-${row[0] ?? ""}`}
                  data-row={r}
                  initial={reducedMotion ? false : { opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(r, 16) * 0.02, duration: 0.28 }}
                  className="group/row"
                >
                  <td className="sticky left-0 z-10 border-r border-b bg-background py-1.5 pr-2.5 pl-3 text-right text-[11px] text-muted-foreground">
                    {r + 1}
                  </td>
                  {columns.map((col, c) => {
                    const value = row[c];
                    const key = cellKey(r, col.name);
                    const cellIssue = issueCells.get(key) ?? rowIssue;
                    const hovered = Boolean(cellIssue && hoveredIssueId === cellIssue.id);
                    const isFlashing = Boolean(cellIssue && flash?.id === cellIssue.id);
                    const isSelectedCol = selectedColumn === col.name;
                    const blank = isBlankCell(value);
                    return (
                      <td key={col.name} data-cursor={`cell:${key}`} className="whitespace-nowrap border-b p-0">
                        <div
                          className={cn(
                            "max-w-56 truncate px-3.5 py-1.5 transition-colors duration-300",
                            "group-hover/row:bg-muted/50",
                            isSelectedCol && "bg-teal-500/6",
                            cellIssue?.tone === "error" &&
                              "bg-rose-500/10 text-rose-700 ring-1 ring-rose-500/35 ring-inset dark:text-rose-300",
                            cellIssue?.tone === "warning" &&
                              "bg-amber-500/12 text-amber-800 ring-1 ring-amber-500/40 ring-inset dark:text-amber-300",
                            hovered && "ring-2 ring-foreground/50 ring-inset",
                            isFlashing && "animate-pulse ring-2 ring-foreground ring-inset",
                          )}
                          title={blank ? "Missing value" : value}
                        >
                          {blank ? <span className="text-muted-foreground">—</span> : value}
                        </div>
                      </td>
                    );
                  })}
                </motion.tr>
              );
            })}
          </tbody>
        </table>
        {animating && profiledCount < columns.length && !reducedMotion && (
          <motion.div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-12 z-20 h-11 bg-gradient-to-b from-transparent via-teal-500/15 to-teal-500/35"
            initial={{ y: 0, opacity: 1 }}
            animate={{ y: 440, opacity: [1, 1, 0] }}
            transition={{ duration: 3.4, ease: [0.2, 0.8, 0.2, 1] }}
          />
        )}
      </div>

      {activeColMeta && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/35 px-3 py-2 text-xs">
          <div className="min-w-0">
            <span className="font-mono font-semibold text-teal-700 dark:text-teal-300">{activeColMeta.name}</span>
            <span className="mx-1.5 text-muted-foreground">·</span>
            <span className="text-foreground">{activeColMeta.meaning ?? `${activeColMeta.typeLabel} column`}</span>
          </div>
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {[
              activeColMeta.valid !== undefined ? `${formatNum.format(activeColMeta.valid)} valid` : undefined,
              activeColMeta.missing !== undefined ? `${formatNum.format(activeColMeta.missing)} missing` : undefined,
              activeColMeta.min !== undefined && activeColMeta.max !== undefined
                ? `range ${formatNum.format(activeColMeta.min)}–${formatNum.format(activeColMeta.max)}`
                : undefined,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
      )}

      <div className="-mt-1 flex flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs">
        <span>
          Showing the first {rows.length} of {totalRows.toLocaleString("en-US")} rows. Scroll the table for more.
        </span>
        <div className="flex items-center gap-3">
          <span>
            {visibleIssues.length
              ? `${visibleIssues.length} ${visibleIssues.length === 1 ? "finding" : "findings"} across ${new Set(visibleIssues.map((i) => i.column)).size} columns`
              : allProfiled
                ? `${columns.length} columns profiled`
                : `Profiling ${profiledCount} of ${columns.length} columns`}
          </span>
          {!reducedMotion && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={animating}
              onClick={() => setReplayNonce((n) => n + 1)}
            >
              {animating ? <RotateCcw className="size-3 animate-spin" /> : <Play className="size-3" />}
              {animating ? "Inspecting…" : "Replay inspection"}
            </Button>
          )}
        </div>
      </div>

      <AgentCursor
        agent={animating && !reducedMotion ? "steward" : null}
        container={sceneRef}
        target={cursorTarget}
        version={`${profiledCount}:${revealedIssues}:${clickKey}:${scrollTick}`}
        clickKey={clickKey}
      />
    </section>
  );
}

type SplitRole = "exploration" | "confirmation" | "reserve";

const SPLIT_META: Record<SplitRole, { label: string; badge: string; rowBg: string; dot: string; bar: string }> = {
  exploration: {
    label: "Exploration",
    badge: "bg-teal-500/15 text-teal-800 ring-1 ring-teal-500/30 dark:text-teal-300",
    rowBg: "bg-teal-500/6",
    dot: "bg-teal-500",
    bar: "bg-teal-500",
  },
  confirmation: {
    label: "Confirmation",
    badge: "bg-violet-500/15 text-violet-800 ring-1 ring-violet-500/30 dark:text-violet-300",
    rowBg: "bg-violet-500/7",
    dot: "bg-violet-500",
    bar: "bg-violet-500",
  },
  reserve: {
    label: "Reserve",
    badge: "bg-amber-500/15 text-amber-900 ring-1 ring-amber-500/30 dark:text-amber-300",
    rowBg: "bg-amber-500/8",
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

export function LiveSplitTable({
  preview,
  artifacts,
  active,
  reducedMotion,
}: {
  preview: DatasetPreviewData;
  artifacts: DatasetArtifacts;
  active: boolean;
  reducedMotion: boolean;
}) {
  const sceneRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => preview.rows.slice(0, MAX_PREVIEW_ROWS), [preview.rows]);
  const source = record(artifacts.card.source);
  const filename = string(source.filename) ?? "Dataset table";
  const split = record(artifacts.card.split);
  const expanded = record(artifacts.snapshot.split);
  const partsObj = record(expanded.parts);
  const expCount = number(partsObj.exploration ?? split.n_exploration) ?? 0;
  const confCount = number(partsObj.confirmation ?? split.n_confirmation) ?? 0;
  const resCount = number(partsObj.reserve ?? split.n_reserve) ?? 0;
  const counts = useMemo<Record<SplitRole, number>>(
    () => ({ exploration: expCount, confirmation: confCount, reserve: resCount }),
    [confCount, expCount, resCount],
  );
  const splitTotal = counts.exploration + counts.confirmation + counts.reserve;
  const totalRows = number(expanded.n_rows ?? artifacts.card.n_rows) ?? (splitTotal || preview.rows.length);
  const digest = string(split.mask_sha256 ?? expanded.mask_digest);

  const assignments = useMemo(
    () => assignPreviewSplits(rows.length, counts, digest ?? filename),
    [rows.length, counts, digest, filename],
  );

  const splitKey = `${preview.columns.join("|")}:${rows.length}`;
  const splitAlreadyPlayed = !active || reducedMotion || completedSplitAnimations.has(splitKey);

  const [replayNonce, setReplayNonce] = useState(0);
  const [animating, setAnimating] = useState(!splitAlreadyPlayed);
  const [assignedCount, setAssignedCount] = useState(splitAlreadyPlayed ? rows.length : 0);
  const [sealed, setSealed] = useState(splitAlreadyPlayed);
  const [cursorTarget, setCursorTarget] = useState<string | null>(null);
  const [clickKey, setClickKey] = useState(0);
  const [scrollTick, setScrollTick] = useState(0);
  const [activeFilter, setActiveFilter] = useState<SplitRole | null>(null);
  const [flashRow, setFlashRow] = useState<number | null>(null);

  const activeRef = useRef(active);
  activeRef.current = active;

  const shouldPlay = (replayNonce > 0 || (active && !completedSplitAnimations.has(splitKey))) && !reducedMotion;

  useEffect(() => {
    void replayNonce;
    if (!shouldPlay) {
      if (rows.length > 0) completedSplitAnimations.add(splitKey);
      setAnimating(false);
      setAssignedCount(rows.length);
      setSealed(true);
      setCursorTarget(null);
      return;
    }
    let cancelled = false;
    let started = false;
    const timers: number[] = [];
    const wait = (ms: number) =>
      new Promise<void>((resolve) => {
        const id = window.setTimeout(resolve, ms);
        timers.push(id);
      });

    async function runSplitAnimation() {
      started = true;
      setAnimating(true);
      setAssignedCount(0);
      setSealed(false);
      setCursorTarget(null);
      await wait(550);

      // Step through batches of rows with Methodologist clicking representative rows to assign partitions.
      const stops = [0, 3, 7, 12, 18, rows.length - 1]
        .filter((idx) => idx >= 0 && idx < rows.length)
        .filter((idx, i, arr) => arr.indexOf(idx) === i);

      for (let i = 0; i < stops.length; i++) {
        if (cancelled) return;
        const rowIdx = stops[i];
        const tr = gridRef.current?.querySelector<HTMLElement>(`tr[data-row="${rowIdx}"]`);
        if (tr && gridRef.current) {
          gridRef.current.scrollTo({ top: Math.max(0, tr.offsetTop - 90), behavior: "smooth" });
        }
        await wait(240);
        if (cancelled) return;
        setCursorTarget(`split-row:${rowIdx}`);
        await wait(i === 0 ? 820 : 640);
        if (cancelled) return;
        setClickKey((n) => n + 1);
        setAssignedCount(i === stops.length - 1 ? rows.length : Math.min(rows.length, stops[i + 1] ?? rows.length));
        await wait(560);
      }

      setSealed(true);
      await wait(500);
      if (cancelled) return;
      setCursorTarget("split-seal");
      await wait(780);
      if (cancelled) return;
      setClickKey((n) => n + 1);
      await wait(950);
      if (cancelled) return;
      completedSplitAnimations.add(splitKey);
      setAnimating(false);
      if (!activeRef.current) setCursorTarget(null);
    }

    void runSplitAnimation();
    return () => {
      cancelled = true;
      for (const id of timers) window.clearTimeout(id);
      if (started && rows.length > 0) completedSplitAnimations.add(splitKey);
    };
  }, [replayNonce, rows.length, shouldPlay, splitKey]);

  function focusPartition(role: SplitRole) {
    const next = activeFilter === role ? null : role;
    setActiveFilter(next);
    const firstIdx = assignments.findIndex((assigned) => assigned === role);
    if (firstIdx >= 0 && gridRef.current) {
      const tr = gridRef.current.querySelector<HTMLElement>(`tr[data-row="${firstIdx}"]`);
      if (tr) gridRef.current.scrollTo({ top: Math.max(0, tr.offsetTop - 90), behavior: "smooth" });
      setFlashRow(firstIdx);
      window.setTimeout(() => setFlashRow((cur) => (cur === firstIdx ? null : cur)), 900);
    }
  }

  const pct = (value: number) => (splitTotal > 0 ? `${Math.round((value / splitTotal) * 100)}%` : "–");

  return (
    <section
      ref={sceneRef}
      className="relative flex min-w-0 flex-col gap-4 rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10"
    >
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-blue-500/12 text-blue-700 dark:text-blue-300">
          <FileSpreadsheet className="size-4" />
        </span>
        <div className="flex min-w-0 flex-wrap items-baseline gap-2.5">
          <span className="truncate font-mono font-semibold text-sm">{filename}</span>
          <motion.span
            key={sealed ? "sealed" : "splitting"}
            initial={reducedMotion ? false : { scale: 0.85, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className={cn(
              "rounded-md px-1.5 py-0.5 font-mono text-xs",
              sealed ? "bg-blue-500/12 text-blue-700 dark:text-blue-300" : "bg-muted text-muted-foreground",
            )}
          >
            {sealed ? "split · sealed" : "partitioning rows…"}
          </motion.span>
        </div>
        <dl className="ml-auto flex flex-wrap gap-5 text-right sm:gap-6">
          <Stat label="Rows">{totalRows ? <AnimatedNumber value={totalRows} /> : "–"}</Stat>
          <Stat label="Exploration">{counts.exploration ? <AnimatedNumber value={counts.exploration} /> : "–"}</Stat>
          <Stat label="Confirmation">{counts.confirmation ? <AnimatedNumber value={counts.confirmation} /> : "–"}</Stat>
          <Stat label="Reserve">{counts.reserve ? <AnimatedNumber value={counts.reserve} /> : "–"}</Stat>
        </dl>
      </div>

      <div className="flex flex-wrap items-stretch gap-2">
        {(["exploration", "confirmation", "reserve"] as const).map((role, idx) => {
          const meta = SPLIT_META[role];
          const selected = activeFilter === role;
          return (
            <button
              key={role}
              type="button"
              onClick={() => focusPartition(role)}
              className={cn(
                "grid grid-cols-[22px_auto] items-center gap-2.5 rounded-xl border bg-background py-1.5 pr-3 pl-2 text-left outline-none transition-[border-color,box-shadow] hover:border-foreground/25 hover:shadow-xs focus-visible:ring-2 focus-visible:ring-ring",
                selected && "border-foreground/40 ring-1 ring-foreground/20",
              )}
            >
              <span
                className={cn(
                  "grid size-[22px] place-items-center rounded-md font-mono font-semibold text-[11px]",
                  meta.badge,
                )}
              >
                {idx + 1}
              </span>
              <span className="flex flex-col leading-tight">
                <span className="font-semibold text-xs">{meta.label}</span>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {counts[role].toLocaleString("en-US")} rows · {pct(counts[role])}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {splitTotal > 0 && (
        <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
          {(["exploration", "confirmation", "reserve"] as const).map((role) => (
            <motion.span
              key={role}
              className={cn("h-full", SPLIT_META[role].bar)}
              initial={false}
              animate={{
                width: `${assignedCount > 0 ? (counts[role] / splitTotal) * 100 : 0}%`,
              }}
              transition={{ duration: reducedMotion ? 0 : 0.6, ease: [0.16, 1, 0.3, 1] }}
            />
          ))}
        </div>
      )}

      <div
        ref={gridRef}
        onScroll={() => {
          if (animating) setScrollTick((n) => n + 1);
        }}
        className="relative max-h-[min(54vh,460px)] min-w-0 overflow-auto rounded-lg border bg-background"
      >
        <table className="w-full border-separate border-spacing-0 font-mono text-xs tabular-nums">
          <thead>
            <tr>
              <th className="sticky top-0 left-0 z-30 w-12 border-r border-b bg-background py-2.5 pr-2.5 pl-3 text-right font-normal text-[11px] text-muted-foreground">
                #
              </th>
              <th className="sticky top-0 left-12 z-30 min-w-32 border-r border-b bg-background px-3 py-2.5 text-left font-semibold">
                Partition
              </th>
              {preview.columns.map((col) => (
                <th
                  key={col}
                  className="sticky top-0 z-20 min-w-32 border-b bg-background px-3.5 py-2.5 text-left font-semibold"
                >
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => {
              const role = assignments[r] ?? "exploration";
              const assigned = r < assignedCount;
              const meta = SPLIT_META[role];
              const dimmed = Boolean(activeFilter && activeFilter !== role);
              const flashing = flashRow === r;
              return (
                <tr
                  key={`${r}-${row[0] ?? ""}`}
                  data-row={r}
                  className={cn(
                    "transition-opacity duration-300",
                    dimmed && "opacity-30",
                    flashing && "ring-2 ring-foreground ring-inset",
                  )}
                >
                  <td className="sticky left-0 z-10 border-r border-b bg-background py-1.5 pr-2.5 pl-3 text-right text-[11px] text-muted-foreground">
                    {r + 1}
                  </td>
                  <td
                    data-cursor={`split-row:${r}`}
                    className="sticky left-12 z-10 border-r border-b bg-background px-3 py-1.5"
                  >
                    {assigned ? (
                      <motion.span
                        initial={reducedMotion ? false : { scale: 0.7, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-sans font-medium text-[10.5px]",
                          meta.badge,
                        )}
                      >
                        <span className={cn("size-1.5 rounded-full", meta.dot)} />
                        {meta.label}
                      </motion.span>
                    ) : (
                      <span className="font-sans text-[11px] text-muted-foreground">Pending…</span>
                    )}
                  </td>
                  {preview.columns.map((col, c) => (
                    <td key={col} className="whitespace-nowrap border-b p-0">
                      <div
                        className={cn(
                          "max-w-52 truncate px-3.5 py-1.5 transition-colors duration-300",
                          assigned && meta.rowBg,
                        )}
                      >
                        {isBlankCell(row[c]) ? <span className="text-muted-foreground">—</span> : row[c]}
                      </div>
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        {animating && !sealed && !reducedMotion && (
          <motion.div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-10 z-20 h-11 bg-gradient-to-b from-transparent via-blue-500/15 to-blue-500/35"
            initial={{ y: 0, opacity: 1 }}
            animate={{ y: 400, opacity: [1, 1, 0] }}
            transition={{ duration: 3.2, ease: [0.2, 0.8, 0.2, 1] }}
          />
        )}
      </div>

      {sealed && splitTotal > 0 && (
        <motion.div
          data-cursor="split-seal"
          initial={reducedMotion ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-wrap items-center gap-4 rounded-xl border bg-background px-4 py-3"
        >
          <span className="flex flex-col gap-0.5 text-xs">
            <span className="flex items-center gap-1.5 font-mono font-semibold text-sm">
              <Lock className="size-3 text-muted-foreground" />
              Complete rows
            </span>
            <span className="text-muted-foreground">{totalRows.toLocaleString("en-US")} source rows</span>
          </span>
          <span className="flex w-32 flex-col items-center gap-0.5">
            <svg
              aria-hidden="true"
              viewBox="0 0 140 12"
              preserveAspectRatio="none"
              className="h-3 w-full overflow-visible"
            >
              <motion.path
                d="M0 6H136 M130 1 L137 6 L130 11"
                className="fill-none stroke-blue-600 dark:stroke-blue-400"
                strokeWidth={1.5}
                initial={reducedMotion ? false : { pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.65 }}
              />
            </svg>
            <span className="text-[11px] text-muted-foreground">3 sealed parts</span>
          </span>
          <span className="flex flex-col gap-0.5 rounded-lg px-2.5 py-1.5 text-xs ring-1 ring-blue-600/60 dark:ring-blue-400/60">
            <span className="font-mono font-semibold text-blue-700 text-sm dark:text-blue-300">Sealed split</span>
            <span className="font-mono text-muted-foreground">
              {digest ? `sha256 ${digest.slice(0, 12)}…` : `${splitTotal.toLocaleString("en-US")} allocated rows`}
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-muted-foreground text-xs">
            <Lock className="size-3 shrink-0" />
            Confirmation and reserve rows are locked before exploration begins.
          </span>
        </motion.div>
      )}

      <div className="-mt-1 flex flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs">
        <span>
          Preview illustrates the recorded split proportions ({pct(counts.exploration)} / {pct(counts.confirmation)} /{" "}
          {pct(counts.reserve)}); exact row membership stays sealed.
        </span>
        {!reducedMotion && (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={animating}
            onClick={() => setReplayNonce((n) => n + 1)}
          >
            {animating ? <RotateCcw className="size-3 animate-spin" /> : <Play className="size-3" />}
            {animating ? "Partitioning…" : "Replay split"}
          </Button>
        )}
      </div>

      <AgentCursor
        agent={animating && !reducedMotion ? "methodologist" : null}
        container={sceneRef}
        target={cursorTarget}
        version={`${assignedCount}:${sealed ? 1 : 0}:${clickKey}:${scrollTick}`}
        clickKey={clickKey}
      />
    </section>
  );
}
