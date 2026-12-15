import { ArrowRight, TriangleAlert } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { type ColumnSummary, type FindingRef, formatNumber, type ImpactSummary, impactIsEmpty } from "./treat-model";

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-lg border bg-muted/20 px-3 py-2">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <span className="font-mono font-semibold text-sm tabular-nums">{value}</span>
      {hint && <span className="text-[11px] text-muted-foreground">{hint}</span>}
    </div>
  );
}

function SummaryCell({ summary }: { summary: ColumnSummary | null }) {
  if (!summary) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="flex flex-col gap-0.5 font-mono text-[11px] tabular-nums">
      <span>
        n {formatNumber(summary.n)} · missing {formatNumber(summary.missing)}
      </span>
      {summary.mean !== null && (
        <span className="text-muted-foreground">
          mean {formatNumber(summary.mean)} · sd {formatNumber(summary.sd)}
        </span>
      )}
      {summary.quantiles && (
        <span className="text-muted-foreground">
          min/Q1/med/Q3/max {summary.quantiles.map((q) => formatNumber(q)).join(" / ")}
        </span>
      )}
      {summary.distinct !== null && (
        <span className="text-muted-foreground">{formatNumber(summary.distinct)} distinct</span>
      )}
      {summary.top.length > 0 && (
        <span className="break-words text-muted-foreground">
          {summary.top.map((t) => `${t.level} ${formatNumber(t.count)}`).join(" · ")}
        </span>
      )}
    </div>
  );
}

function FindingList({ title, items, tone }: { title: string; items: FindingRef[]; tone: "gone" | "new" }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="font-medium text-xs">{title}</span>
      {items.length === 0 ? (
        <span className="text-muted-foreground text-xs">None</span>
      ) : (
        <ul className="flex flex-col gap-1">
          {items.map((f) => (
            <li
              key={`${f.check}:${f.kind}:${f.columns.join(",")}`}
              className="flex flex-wrap items-center gap-1.5 text-xs"
            >
              <Badge
                variant="outline"
                className={
                  tone === "gone"
                    ? "border-emerald-600/30 bg-emerald-500/10 font-mono text-[10px] text-emerald-800 dark:text-emerald-300"
                    : "border-amber-600/30 bg-amber-500/10 font-mono text-[10px] text-amber-900 dark:text-amber-300"
                }
              >
                {f.kind}
              </Badge>
              <span className="font-mono text-muted-foreground">{f.columns.join(", ") || "table"}</span>
              <span className="text-muted-foreground">· {f.check}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Counts and column-level summaries of what a change did: rows dropped or added, cells changed (and made
 * missing), columns added or removed, before/after summaries, findings that went away or appeared.
 * Never a row.
 */
export function ImpactView({ impact }: { impact: ImpactSummary }) {
  const empty = impactIsEmpty(impact);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {impact.outcomeTouched && (
        <p className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-900 text-xs leading-relaxed dark:text-amber-200">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          This change touches the outcome column. Approving it needs a reason on record.
        </p>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat
          label="Rows"
          value={
            impact.rowsBefore !== null && impact.rowsAfter !== null
              ? `${formatNumber(impact.rowsBefore)} → ${formatNumber(impact.rowsAfter)}`
              : "—"
          }
          hint={`${formatNumber(impact.rowsDropped)} dropped · ${formatNumber(impact.rowsAdded)} added`}
        />
        <Stat label="Rows changed" value={formatNumber(impact.rowsChanged)} />
        <Stat
          label="Cells changed"
          value={formatNumber(impact.cellsChanged)}
          hint={`${formatNumber(impact.cellsToMissing)} became missing`}
        />
        <Stat
          label="Columns"
          value={`+${impact.columnsAdded.length} / −${impact.columnsRemoved.length}`}
          hint={
            [...impact.columnsAdded.map((c) => `+${c}`), ...impact.columnsRemoved.map((c) => `−${c}`)].join(" ") ||
            undefined
          }
        />
      </div>

      {empty && (
        <p className="text-muted-foreground text-xs">
          This change leaves every measured cell, row and column as it was.
        </p>
      )}

      {impact.cellsByColumn.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="font-medium text-xs">Cells changed by column</span>
          <ul className="flex flex-col gap-1">
            {impact.cellsByColumn.map((entry) => {
              const max = Math.max(impact.cellsByColumn[0]?.cells ?? 0, 1);
              return (
                <li
                  key={entry.column}
                  className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-2 text-xs"
                >
                  <span className="truncate font-mono">{entry.column}</span>
                  <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                    <span
                      className="block h-full rounded-full bg-sky-500"
                      style={{ width: `${(entry.cells / max) * 100}%` }}
                    />
                  </span>
                  <span className="font-mono text-muted-foreground tabular-nums">{formatNumber(entry.cells)}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {impact.distributions.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="font-medium text-xs">Column summaries, before and after</span>
          <div className="overflow-x-auto rounded-lg border">
            <Table className="text-xs">
              <TableHeader>
                <TableRow>
                  <TableHead>Column</TableHead>
                  <TableHead>Before</TableHead>
                  <TableHead className="w-6" />
                  <TableHead>After</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {impact.distributions.map((d) => (
                  <TableRow key={d.column}>
                    <TableCell className="align-top font-mono">{d.column}</TableCell>
                    <TableCell className="whitespace-normal align-top">
                      <SummaryCell summary={d.before} />
                    </TableCell>
                    <TableCell className="align-top">
                      <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
                    </TableCell>
                    <TableCell className="whitespace-normal align-top">
                      <SummaryCell summary={d.after} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <FindingList title="Findings that go away" items={impact.findingsGone} tone="gone" />
        <FindingList title="Findings that appear" items={impact.findingsNew} tone="new" />
      </div>
    </div>
  );
}
