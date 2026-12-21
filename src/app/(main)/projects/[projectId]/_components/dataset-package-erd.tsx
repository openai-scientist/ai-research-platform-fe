"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { Database, KeyRound, Layers } from "lucide-react";

import {
  buildRelationDiagramModel,
  type CombineReport,
  cleanResourceStem,
  normalizeCoveragePercent,
  type PackageRelationSuggestion,
  type RelationDiagramResourceInput,
} from "@/lib/api/services/dataset-package-schemas";

import { buildErdLayout, type ErdEdge, type ErdTable } from "./dataset-package-erd-layout";

/** One color per table, the main table always sky (named Tailwind palette, both themes). */
const TABLE_TONES = [
  "text-violet-600 dark:text-violet-400",
  "text-amber-600 dark:text-amber-400",
  "text-emerald-600 dark:text-emerald-400",
  "text-rose-600 dark:text-rose-400",
  "text-teal-600 dark:text-teal-400",
  "text-orange-600 dark:text-orange-400",
  "text-indigo-600 dark:text-indigo-400",
] as const;
const MAIN_TONE = "text-sky-600 dark:text-sky-400";

const rowId = (table: string, key: string) => `${table}::${key}`;

function percent(value: number | null): string | null {
  const pct = normalizeCoveragePercent(value);
  return pct === null ? null : `${pct}% matched`;
}

function TableCard({
  table,
  tone,
  selected,
  dimmed,
  onSelect,
  onHover,
}: {
  table: ErdTable;
  tone: string;
  selected: boolean;
  dimmed: boolean;
  onSelect?: (name: string) => void;
  onHover: (name: string | null) => void;
}) {
  const name = cleanResourceStem(table.node.filename || table.node.name);
  const rows = table.node.row_count;
  const matched = percent(table.coverage);
  return (
    <button
      type="button"
      data-erd-table={table.node.name}
      onClick={() => onSelect?.(table.node.name)}
      onMouseEnter={() => onHover(table.node.name)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(table.node.name)}
      onBlur={() => onHover(null)}
      aria-pressed={selected}
      aria-label={`${name}${table.main ? ", main table" : ""}${rows !== null ? `, ${rows.toLocaleString("en-US")} rows` : ""}`}
      className={cn(
        "flex w-52 shrink-0 cursor-pointer flex-col overflow-hidden rounded-md border bg-background text-left text-xs shadow-xs outline-none transition-[opacity,box-shadow] focus-visible:ring-2 focus-visible:ring-ring",
        table.main && "border-sky-500/50 dark:border-sky-400/50",
        selected && "ring-2 ring-sky-500/40 dark:ring-sky-400/40",
        dimmed && "opacity-45",
      )}
    >
      <span className={cn("flex items-center gap-1.5 border-b px-2 py-1.5", table.main && "bg-sky-500/8")}>
        <Database className={cn("size-3.5 shrink-0", tone)} aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate font-medium text-foreground" title={name}>
          {name}
        </span>
        {rows !== null && (
          <span className="shrink-0 text-[10.5px] text-muted-foreground tabular-nums">
            {rows.toLocaleString("en-US")}
          </span>
        )}
      </span>
      {table.keys.map((key) => (
        <span
          key={key}
          data-erd-row={rowId(table.node.name, key)}
          className="flex items-center gap-1.5 border-b border-dashed px-2 py-1 font-mono text-[11px] text-foreground/85 last:border-b-0"
        >
          <KeyRound className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 truncate" title={key}>
            {key}
          </span>
        </span>
      ))}
      {(table.main || matched !== null || table.stacked.length > 0) && (
        <span className="flex flex-col gap-0.5 px-2 py-1 text-[10.5px] text-muted-foreground">
          {table.main && <span className="font-medium text-sky-700 dark:text-sky-300">Main table</span>}
          {table.stacked.length > 0 && (
            <span
              className="flex items-center gap-1"
              title={table.stacked.map((item) => cleanResourceStem(item.filename ?? item.name)).join(", ")}
            >
              <Layers className="size-3 shrink-0" aria-hidden="true" />+{table.stacked.length} stacked (more rows)
            </span>
          )}
          {matched && <span className="tabular-nums">{matched}</span>}
        </span>
      )}
    </button>
  );
}

interface Line {
  id: string;
  d: string;
  key: string;
  parent: string;
  child: string;
}

/**
 * Compact entity-relationship view of a Data Package: one small card per table with only its key
 * columns, joined by lines between the matching key rows. Reference-only files are left out.
 */
export function DatasetPackageErd({
  resources,
  suggestion = null,
  combineReport = null,
  selectedResource,
  onSelectResource,
  className,
}: {
  resources: readonly RelationDiagramResourceInput[];
  suggestion?: PackageRelationSuggestion | null;
  combineReport?: CombineReport | null;
  selectedResource?: string;
  onSelectResource?: (name: string) => void;
  className?: string;
}) {
  const layout = useMemo(
    () => buildErdLayout(buildRelationDiagramModel(resources, suggestion, combineReport)),
    [resources, suggestion, combineReport],
  );
  const canvasRef = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hovered, setHovered] = useState<string | null>(null);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !layout) return;
    const measure = () => {
      const box = canvas.getBoundingClientRect();
      const rect = (selector: string) => canvas.querySelector<HTMLElement>(selector)?.getBoundingClientRect();
      const next: Line[] = [];
      for (const edge of layout.edges as ErdEdge[]) {
        const from =
          rect(`[data-erd-row="${CSS.escape(rowId(edge.parent, edge.key))}"]`) ??
          rect(`[data-erd-table="${CSS.escape(edge.parent)}"]`);
        const to =
          rect(`[data-erd-row="${CSS.escape(rowId(edge.child, edge.key))}"]`) ??
          rect(`[data-erd-table="${CSS.escape(edge.child)}"]`);
        if (!from || !to) continue;
        const right = edge.side === "right";
        const x1 = (right ? from.right : from.left) - box.left;
        const x2 = (right ? to.left : to.right) - box.left;
        const y1 = from.top + from.height / 2 - box.top;
        const y2 = to.top + to.height / 2 - box.top;
        const bend = Math.max(16, Math.abs(x2 - x1) / 2);
        const c1 = right ? x1 + bend : x1 - bend;
        const c2 = right ? x2 - bend : x2 + bend;
        next.push({
          id: `${edge.parent}->${edge.child}`,
          d: `M ${x1} ${y1} C ${c1} ${y1}, ${c2} ${y2}, ${x2} ${y2}`,
          key: edge.key,
          parent: edge.parent,
          child: edge.child,
        });
      }
      setLines(next);
      setSize({ width: canvas.scrollWidth, height: canvas.scrollHeight });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [layout]);

  if (!layout) return null;
  const toneOf = new Map<string, string>();
  let toneIndex = 0;
  for (const column of layout.columns) {
    for (const table of column) {
      toneOf.set(table.node.name, table.main ? MAIN_TONE : TABLE_TONES[toneIndex++ % TABLE_TONES.length]);
    }
  }
  const linked = (name: string) =>
    !hovered ||
    name === hovered ||
    layout.edges.some((e) => (e.parent === hovered && e.child === name) || (e.child === hovered && e.parent === name));

  return (
    <div className={cn("min-w-0 overflow-x-auto", className)} data-slot="package-erd">
      <div ref={canvasRef} className="relative mx-auto flex w-max items-center gap-12 px-1 py-1">
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-visible"
          width={size.width}
          height={size.height}
        >
          {lines.map((line) => {
            const lit = hovered !== null && (line.parent === hovered || line.child === hovered);
            return (
              <path
                key={line.id}
                d={line.d}
                fill="none"
                className={cn(
                  "transition-[stroke,opacity]",
                  lit ? "stroke-sky-500 dark:stroke-sky-400" : "stroke-muted-foreground/45",
                  hovered !== null && !lit && "opacity-40",
                )}
                strokeWidth={lit ? 2 : 1.5}
              />
            );
          })}
        </svg>
        {layout.columns.map((column, index) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional (left to right).
            key={index}
            className="relative flex flex-col gap-3"
          >
            {column.map((table) => (
              <TableCard
                key={table.node.name}
                table={table}
                tone={toneOf.get(table.node.name) ?? MAIN_TONE}
                selected={selectedResource === table.node.name}
                dimmed={!linked(table.node.name)}
                onSelect={onSelectResource}
                onHover={setHovered}
              />
            ))}
          </div>
        ))}
      </div>
      <ul className="sr-only" aria-label="How the files of this dataset join">
        {layout.edges.map((edge) => (
          <li key={`${edge.parent}-${edge.child}`}>
            {cleanResourceStem(edge.child)} joins {cleanResourceStem(edge.parent)} by {edge.key}
          </li>
        ))}
      </ul>
    </div>
  );
}
