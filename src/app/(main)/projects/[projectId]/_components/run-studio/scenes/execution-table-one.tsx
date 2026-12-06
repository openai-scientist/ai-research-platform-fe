"use client";

import { useState } from "react";

import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

import { formatNumber, HypothesisTag } from "./execution-visuals";

/* Table 1 of the experiment report (STROBE 14a): for each hypothesis, the rows of each group of its exposure and,
 * for its outcome and the columns its plan adjusts for, the mean (SD) of a number or the count and share of each
 * level of a category. The numbers are the bundle's ``table_one`` record; groups or levels too small to show were
 * left out by the table operation before the record was written. Hypotheses whose tables hold the same rows share
 * one table. */

type Row = Record<string, unknown>;

const objectOf = (value: unknown): Row | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Row) : null;
const rowsOf = (value: unknown): Row[] =>
  Array.isArray(value) ? value.flatMap((item) => (objectOf(item) ? [item as Row] : [])) : [];
const textOf = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

/** A number the table operation gives as a size and a sign. */
function signedOf(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const row = objectOf(value);
  if (!row || typeof row.abs !== "number") return null;
  return row.negative === true ? -row.abs : row.abs;
}

const GROUP_WORDS: Record<string, string> = { low: "Low", middle: "Middle", high: "High" };
const SHOWN_ROLES = new Set(["outcome", "planned_covariate"]);

type Line = { key: string; label: string; detail: string; cells: string[]; lead?: boolean; heading?: boolean };
type Table = { ids: string[]; exposure: string; groups: { label: string; cut: string | null }[]; lines: Line[] };

function cutOf(group: Row) {
  const above = signedOf(group.above);
  const upTo = signedOf(group.up_to);
  if (above !== null && upTo !== null) return `${formatNumber(above, 4)} to ${formatNumber(upTo, 4)}`;
  if (upTo !== null) return `up to ${formatNumber(upTo, 4)}`;
  if (above !== null) return `above ${formatNumber(above, 4)}`;
  return null;
}

function linesOf(groups: Row[]): Line[] {
  const lines: Line[] = [
    {
      key: "rows",
      label: "Rows",
      detail: "",
      cells: groups.map((group) => (typeof group.n === "number" ? group.n.toLocaleString("en-US") : "—")),
      lead: true,
    },
  ];
  const names = [
    ...new Set(
      groups.flatMap((group) =>
        rowsOf(group.columns).flatMap((column) =>
          SHOWN_ROLES.has(String(column.role)) && textOf(column.column) ? [String(column.column)] : [],
        ),
      ),
    ),
  ];
  for (const name of names) {
    const cells = groups.map((group) => rowsOf(group.columns).find((column) => column.column === name) ?? null);
    const kind = cells.find(Boolean)?.kind;
    if (kind === "numeric") {
      lines.push({
        key: name,
        label: name,
        detail: "mean (SD)",
        cells: cells.map((cell) => {
          const mean = signedOf(cell?.mean);
          const sd = typeof cell?.sd === "number" ? cell.sd : null;
          return mean === null ? "—" : `${formatNumber(mean, 4)}${sd !== null ? ` (${formatNumber(sd, 3)})` : ""}`;
        }),
      });
      continue;
    }
    const totals = new Map<string, number>();
    for (const cell of cells)
      for (const level of rowsOf(cell?.levels)) {
        const label = String(level.label);
        totals.set(label, (totals.get(label) ?? 0) + (typeof level.count === "number" ? level.count : 0));
      }
    lines.push({ key: name, label: name, detail: "count (share)", cells: [], heading: true });
    [...totals.entries()]
      .sort((a, b) => b[1] - a[1])
      .forEach(([label]) => {
        lines.push({
          key: `${name}=${label}`,
          label: "",
          detail: label,
          cells: cells.map((cell) => {
            const level = rowsOf(cell?.levels).find((item) => String(item.label) === label);
            if (!level || typeof level.count !== "number") return "—";
            const share = typeof level.share === "number" ? ` (${(level.share * 100).toFixed(1)}%)` : "";
            return `${level.count.toLocaleString("en-US")}${share}`;
          }),
        });
      });
  }
  return lines;
}

/** The tables of the bundle, one per distinct set of rows, in the order of the hypotheses. */
export function tableOneOf(bundle: Row | null, order: readonly string[]): Table[] {
  const record = rowsOf(bundle?.tables_and_figures).find((entry) => entry.chart_key === "table_one");
  const hypotheses = objectOf(objectOf(record?.data)?.hypotheses) ?? {};
  const ids = [
    ...order.filter((id) => id in hypotheses),
    ...Object.keys(hypotheses).filter((id) => !order.includes(id)),
  ];
  const tables: Table[] = [];
  const seen = new Map<string, Table>();
  for (const id of ids) {
    const entry = objectOf(hypotheses[id]);
    const groups = rowsOf(entry?.groups);
    if (!entry || groups.length === 0) continue;
    const table: Table = {
      ids: [id],
      exposure: textOf(entry.exposure) ?? "the exposure",
      groups: groups.map((group) => ({
        label: GROUP_WORDS[String(group.label)] ?? String(group.label ?? ""),
        cut: cutOf(group),
      })),
      lines: linesOf(groups),
    };
    const key = JSON.stringify([
      table.exposure,
      table.groups,
      [...table.lines].map((line) => `${line.key}:${line.cells.join("|")}`).sort(),
    ]);
    const same = seen.get(key);
    if (same) {
      same.ids.push(id);
      continue;
    }
    seen.set(key, table);
    tables.push(table);
  }
  return tables;
}

export function TableOne({ tables }: { tables: Table[] }) {
  const [chosen, setChosen] = useState(0);
  const table = tables[Math.min(chosen, tables.length - 1)];
  if (!table) return null;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        {tables.length > 1 && (
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            spacing={0}
            value={String(chosen)}
            onValueChange={(value) => value && setChosen(Number(value))}
            aria-label="Hypothesis"
          >
            {tables.map((item, index) => (
              <ToggleGroupItem key={item.ids.join("-")} value={String(index)} className="px-3 font-mono text-xs">
                {item.ids.join(" · ")}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
        <p className="min-w-0 text-foreground/75 text-sm">
          Grouped by <span className="font-medium text-foreground">{table.exposure}</span>
          {table.ids.length > 1 && <> · the same rows for {table.ids.join(" and ")}</>}
        </p>
      </div>
      <div className="min-w-0 overflow-x-auto rounded-xl border">
        <table className="w-full border-collapse text-xs sm:min-w-[34rem] sm:text-sm">
          <thead>
            <tr className="border-b bg-muted/50 text-left text-foreground/75 text-xs">
              <th className="px-2 py-2.5 font-medium sm:px-3">
                {table.ids.length === 1 ? <HypothesisTag id={table.ids[0]} /> : "Column"}
              </th>
              {table.groups.map((group) => (
                <th key={group.label} className="px-2 py-2.5 text-right font-medium sm:px-3">
                  <span className="block text-foreground">{group.label}</span>
                  {group.cut && <span className="block font-mono font-normal tabular-nums">{group.cut}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.lines.map((line) =>
              line.heading ? (
                <tr key={line.key} className="border-t">
                  <td colSpan={table.groups.length + 1} className="px-2 pt-2.5 pb-1 sm:px-3">
                    <span className="font-medium text-foreground">{line.label}</span>
                    <span className="ml-1.5 text-foreground/65 text-xs">{line.detail}</span>
                  </td>
                </tr>
              ) : (
                <tr key={line.key} className={line.label || line.lead ? "border-t first:border-t-0" : ""}>
                  <td className="max-w-[16rem] px-2 py-2 align-top sm:px-3">
                    {line.label && <span className="font-medium text-foreground">{line.label}</span>}
                    {line.detail && (
                      <span
                        className={
                          line.label ? "ml-1.5 text-foreground/65 text-xs" : "pl-3 font-mono text-foreground/80 text-xs"
                        }
                      >
                        {line.detail}
                      </span>
                    )}
                  </td>
                  {line.cells.map((cell, index) => (
                    <td
                      // biome-ignore lint/suspicious/noArrayIndexKey: the groups are fixed columns of one table
                      key={index}
                      className={
                        line.lead
                          ? "px-2 py-2 text-right font-mono font-semibold tabular-nums sm:px-3"
                          : "px-2 py-2 text-right font-mono text-foreground/85 tabular-nums sm:px-3"
                      }
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
      <p className="text-foreground/65 text-xs">
        A number reads mean (SD); a category reads count (share of the group). Groups and levels held by too few rows to
        show are left out.
      </p>
    </div>
  );
}
