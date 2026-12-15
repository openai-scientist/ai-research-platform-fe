"use client";

import { useMemo, useState } from "react";

import { cn } from "cn";
import { AlertTriangle, Check, CheckCircle2, ChevronRight, Search, Sparkles, Target } from "lucide-react";
import { motion } from "motion/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { ColumnRole } from "@/lib/api/services/dsw";

import { AnimatedNumber } from "../../../../_components/run-studio/animated-number";
import { columnRoleTone, dswTone } from "../studio-tone";
import type { DataSheetWorkspaceController } from "./use-data-sheet-workspace";

const MotionRow = motion.create(TableRow);

type RoleFilter = "all" | "unconfirmed" | "outcome" | "measure" | "unit" | "time" | "unassigned";

const ID_LIKE_PATTERN = /(^id$|_id$|^uuid$|_uuid$|^guid$|_key$)/i;

function extractSamples(previewRows: readonly (readonly unknown[])[], colIndex: number): string[] {
  if (colIndex < 0 || previewRows.length === 0) return [];
  const seen = new Set<string>();
  const samples: string[] = [];
  for (const row of previewRows) {
    const raw = row[colIndex];
    if (raw === null || raw === undefined) continue;
    const text = String(raw).trim();
    if (!text || text === "…" || text === "...") continue;
    if (seen.has(text)) continue;
    seen.add(text);
    samples.push(text.length > 22 ? `${text.slice(0, 21)}…` : text);
    if (samples.length >= 3) break;
  }
  return samples;
}

export function ColumnReview({ controller }: { controller: DataSheetWorkspaceController }) {
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [search, setSearch] = useState("");
  const {
    dictionary,
    dictionaryLoading,
    dictionaryError,
    retryDictionary,
    columns,
    schema,
    previewRows,
    allFindings,
    declaredOutcome,
    handleHeaderClick,
    handleConfirmRole,
    understandBusy,
    focusedColumn,
    reducedMotion,
    canWrite,
  } = controller;

  const entries = useMemo(() => new Map(dictionary?.columns.map((entry) => [entry.column, entry])), [dictionary]);
  const schemaTypes = useMemo(() => new Map((schema?.columns ?? []).map((c) => [c.name, c.type])), [schema]);
  const findingCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of allFindings) {
      for (const col of f.columns) {
        counts.set(col, (counts.get(col) ?? 0) + 1);
      }
    }
    return counts;
  }, [allFindings]);

  const names = useMemo(() => (columns.length ? columns : Array.from(entries.keys())), [columns, entries]);

  const rows = useMemo(() => {
    return names.map((name, index) => {
      const entry = entries.get(name);
      const isOutcome = name === declaredOutcome;
      const effectiveRole = isOutcome ? "outcome" : (entry?.role ?? "unassigned");
      const confirmed = Boolean(entry?.confirmed_by);
      const samples = extractSamples(previewRows, columns.indexOf(name) >= 0 ? columns.indexOf(name) : index);
      const type = schemaTypes.get(name) ?? null;
      const findings = findingCounts.get(name) ?? 0;
      const conflict =
        isOutcome &&
        (ID_LIKE_PATTERN.test(name) || Boolean(entry?.meaning && /conflict|identifier/i.test(entry.meaning)));
      return { name, entry, isOutcome, effectiveRole, confirmed, samples, type, findings, conflict };
    });
  }, [names, entries, declaredOutcome, previewRows, columns, schemaTypes, findingCounts]);

  const counts = useMemo(() => {
    let confirmed = 0;
    let outcome = 0;
    let measure = 0;
    let unit = 0;
    let time = 0;
    let unassigned = 0;
    for (const r of rows) {
      if (r.confirmed) confirmed += 1;
      if (r.effectiveRole === "outcome") outcome += 1;
      else if (r.effectiveRole === "measure") measure += 1;
      else if (r.effectiveRole === "unit") unit += 1;
      else if (r.effectiveRole === "time") time += 1;
      else unassigned += 1;
    }
    return {
      all: rows.length,
      confirmed,
      unconfirmed: rows.length - confirmed,
      outcome,
      measure,
      unit,
      time,
      unassigned,
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (roleFilter === "unconfirmed" && r.confirmed) return false;
      if (roleFilter !== "all" && roleFilter !== "unconfirmed" && r.effectiveRole !== roleFilter) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        (r.entry?.meaning ?? "").toLowerCase().includes(q) ||
        (r.entry?.unit ?? "").toLowerCase().includes(q) ||
        r.samples.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [rows, roleFilter, search]);

  if (dictionaryError) {
    return (
      <div className="p-5">
        <Button variant="outline" size="sm" onClick={() => void retryDictionary()}>
          Retry loading dictionary
        </Button>
      </div>
    );
  }
  if (dictionaryLoading) {
    return (
      <div className="flex flex-col gap-2.5 p-4">
        <Skeleton className="h-10 w-full rounded-xl" />
        <Skeleton className="h-12 w-full rounded-xl" />
        <Skeleton className="h-12 w-full rounded-xl" />
        <Skeleton className="h-12 w-full rounded-xl" />
      </div>
    );
  }

  const needsDefinitions = names.some((name) => !entries.has(name));
  const conflictRow = rows.find((r) => r.conflict);
  const confirmedPct = counts.all > 0 ? Math.round((counts.confirmed / counts.all) * 100) : 0;

  const filterChips: { value: RoleFilter; label: string; count: number; tone?: string }[] = [
    { value: "all", label: "All", count: counts.all },
    {
      value: "unconfirmed",
      label: "Unconfirmed",
      count: counts.unconfirmed,
      tone: counts.unconfirmed > 0 ? dswTone.attention : undefined,
    },
    ...(counts.outcome > 0
      ? [{ value: "outcome" as const, label: "Outcome", count: counts.outcome, tone: dswTone.analysis }]
      : []),
    ...(counts.measure > 0
      ? [{ value: "measure" as const, label: "Measure", count: counts.measure, tone: dswTone.data }]
      : []),
    ...(counts.unit > 0 ? [{ value: "unit" as const, label: "Unit / ID", count: counts.unit }] : []),
    ...(counts.time > 0 ? [{ value: "time" as const, label: "Time", count: counts.time }] : []),
    ...(counts.unassigned > 0 ? [{ value: "unassigned" as const, label: "Unassigned", count: counts.unassigned }] : []),
  ];

  return (
    <section aria-label="Column dictionary" className="flex min-h-0 flex-1 flex-col">
      {/* Understanding summary + role conflict alert */}
      <div className="flex shrink-0 flex-col gap-3 border-b px-5 py-3.5 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            {declaredOutcome ? (
              <button
                type="button"
                onClick={() => handleHeaderClick(declaredOutcome)}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-xs transition-colors hover:opacity-90",
                  conflictRow ? dswTone.attention : dswTone.analysis,
                )}
              >
                {conflictRow ? (
                  <AlertTriangle className="size-3 shrink-0" aria-hidden />
                ) : (
                  <Target className="size-3 shrink-0" aria-hidden />
                )}
                <span>Outcome: {declaredOutcome}</span>
              </button>
            ) : (
              <Badge variant="secondary" className={dswTone.attention}>
                No outcome selected
              </Badge>
            )}

            <div className="flex items-center gap-2 text-xs">
              <div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted" aria-hidden>
                <div
                  className="h-full bg-emerald-500 transition-[width] duration-300"
                  style={{ width: `${confirmedPct}%` }}
                />
              </div>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                <AnimatedNumber value={counts.confirmed} duration={450} />/{counts.all} confirmed
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {needsDefinitions && canWrite && (
              <Button
                size="xs"
                variant="secondary"
                disabled={!controller.onRequestDefinitions}
                onClick={controller.onRequestDefinitions}
                title={
                  controller.onRequestDefinitions
                    ? "Ask Steward to propose missing column meanings, units, and roles"
                    : "Answer Steward's open question or wait for the current turn to finish first"
                }
              >
                <Sparkles data-icon="inline-start" className={dswTone.analysisIcon} />
                Ask Steward to fill gaps
              </Button>
            )}
            <div className="relative w-48 sm:w-56">
              <Search
                aria-hidden
                className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-muted-foreground"
              />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Filter ${counts.all} columns…`}
                aria-label="Filter columns"
                className="h-7 bg-background pl-8 text-xs"
              />
            </div>
          </div>
        </div>

        {/* Role conflict callout (editorial left-accent strip) */}
        {conflictRow && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-l-2 border-amber-500/75 py-1 pl-3 text-xs">
            <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
              <AlertTriangle className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
              <span>
                <strong className="font-mono text-foreground">{conflictRow.name}</strong> is set as Outcome, but looks
                like an identifier.
              </span>
            </span>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => handleHeaderClick(conflictRow.name)}
              className="h-6 px-2 text-amber-800 text-xs hover:bg-amber-500/10 dark:text-amber-300"
            >
              Review {conflictRow.name}
            </Button>
          </div>
        )}

        {/* Role filter pills */}
        <fieldset className="flex flex-wrap items-center gap-1.5" aria-label="Filter by column role">
          {filterChips.map((chip) => {
            const active = roleFilter === chip.value;
            return (
              <button
                key={chip.value}
                type="button"
                aria-pressed={active}
                onClick={() => setRoleFilter(chip.value)}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                  active
                    ? "border-foreground/30 bg-foreground text-background"
                    : "border-border/80 bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                )}
              >
                <span>{chip.label}</span>
                <span className={cn("font-mono text-[10px] tabular-nums", active ? "opacity-80" : "opacity-70")}>
                  {chip.count}
                </span>
              </button>
            );
          })}
        </fieldset>
      </div>

      {/* Structured Data Dictionary Table */}
      <div className="overflow-x-auto">
        {filteredRows.length === 0 ? (
          <p className="px-4 py-8 text-center text-muted-foreground text-xs">
            {names.length === 0 ? "No column metadata available." : "No columns match the current filter."}
          </p>
        ) : (
          <Table className="text-xs">
            <TableHeader>
              <TableRow className="bg-muted/35 hover:bg-muted/35">
                <TableHead className="sticky top-0 z-10 w-[24%] bg-muted/95 pl-4 text-[11px] backdrop-blur">
                  Column &amp; type
                </TableHead>
                <TableHead className="sticky top-0 z-10 w-[26%] bg-muted/95 text-[11px] backdrop-blur">
                  Sample values
                </TableHead>
                <TableHead className="sticky top-0 z-10 bg-muted/95 text-[11px] backdrop-blur">
                  Meaning &amp; unit
                </TableHead>
                <TableHead className="sticky top-0 z-10 w-44 bg-muted/95 pr-4 text-right text-[11px] backdrop-blur">
                  Role &amp; confirm
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredRows.map(
                ({ name, entry, isOutcome, effectiveRole, confirmed, samples, type, findings, conflict }, idx) => {
                  const selected = focusedColumn === name;
                  return (
                    <MotionRow
                      key={name}
                      initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { duration: 0.2, delay: Math.min(idx, 12) * 0.018, ease: [0.16, 1, 0.3, 1] }
                      }
                      onClick={() => handleHeaderClick(name)}
                      className={cn(
                        "cursor-pointer transition-colors hover:bg-muted/35",
                        selected && "bg-sky-500/[0.08]",
                        conflict && !selected && "bg-amber-500/[0.05]",
                      )}
                    >
                      {/* Column + Type + Findings */}
                      <TableCell className="py-2.5 pl-4 align-top">
                        <div className="flex flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="break-all font-mono font-semibold text-foreground">{name}</span>
                            {conflict && (
                              <AlertTriangle
                                className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400"
                                aria-label="Role conflict"
                              />
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {type && (
                              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                                {type}
                              </span>
                            )}
                            {findings > 0 && (
                              <span className="font-mono text-[10px] text-amber-700 dark:text-amber-400">
                                {findings} {findings === 1 ? "finding" : "findings"}
                              </span>
                            )}
                          </div>
                        </div>
                      </TableCell>

                      {/* Real Sample Values */}
                      <TableCell className="py-2.5 align-top">
                        {samples.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {samples.map((val) => (
                              <span
                                key={val}
                                className="max-w-36 truncate rounded-md border border-border/70 bg-muted/40 px-1.5 py-0.5 font-mono text-[10.5px] text-foreground/85"
                                title={val}
                              >
                                {val}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>

                      {/* Meaning & Unit */}
                      <TableCell className="py-2.5 align-top whitespace-normal">
                        <p
                          title={entry?.meaning ?? undefined}
                          className={cn(
                            "line-clamp-2 leading-relaxed",
                            entry?.meaning ? "text-foreground/90" : "text-muted-foreground italic",
                          )}
                        >
                          {entry?.meaning || "No definition yet"}
                        </p>
                        {entry?.unit && (
                          <span className="mt-1 inline-block rounded bg-muted/70 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                            unit: {entry.unit}
                          </span>
                        )}
                      </TableCell>

                      {/* Role + 1-click Confirm */}
                      <TableCell className="py-2.5 pr-4 align-top text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Badge
                            variant="secondary"
                            className={cn("h-5 px-2 text-[10.5px] capitalize", columnRoleTone(effectiveRole))}
                          >
                            {isOutcome ? "Outcome" : effectiveRole}
                          </Badge>

                          {confirmed ? (
                            <span
                              className="inline-flex size-6 items-center justify-center rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                              title="Role confirmed"
                            >
                              <CheckCircle2 className="size-3.5" aria-label="Confirmed" />
                            </span>
                          ) : canWrite && entry ? (
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="outline"
                              disabled={understandBusy}
                              aria-label={`Confirm ${name} as ${entry.role}`}
                              title={`Confirm ${name} as ${entry.role}`}
                              onClick={(event) => {
                                event.stopPropagation();
                                void handleConfirmRole(name, entry.role as ColumnRole);
                              }}
                              className="size-6 rounded-full hover:border-emerald-500/50 hover:bg-emerald-500/10 hover:text-emerald-700 dark:hover:text-emerald-300"
                            >
                              <Check className="size-3" />
                            </Button>
                          ) : null}

                          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/60" aria-hidden />
                        </div>
                      </TableCell>
                    </MotionRow>
                  );
                },
              )}
            </TableBody>
          </Table>
        )}
      </div>
    </section>
  );
}
