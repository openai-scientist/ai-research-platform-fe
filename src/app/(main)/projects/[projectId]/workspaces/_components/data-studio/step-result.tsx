"use client";

import { useMemo, useState } from "react";

import { Code2, Download, EyeOff } from "lucide-react";
import { toast } from "sonner";

import { CodeBlock } from "@/components/affectui/code-block";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { SchemaColumn } from "@/lib/api/services/fetch-data-ask";
import type { DataStep } from "@/lib/api/services/fetch-data-threads";

import { AskChart } from "./ask-chart";
import {
  availableChartKinds,
  CHART_KIND_LABEL,
  type ChartKind,
  chartEncodingChips,
  planChart,
  withChartKind,
} from "./ask-chart-spec";
import { buildRowsHiddenSuggestions, formatStepSubtitle, stepTitle } from "./studio-model";
import { columnKind, csvFileName, toCsv } from "./thread-tree";

const count = new Intl.NumberFormat("en-US");

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(6)));
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function downloadCsv(step: DataStep) {
  const blob = new Blob([toCsv(step.columns, step.rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = csvFileName(step.question);
  link.click();
  URL.revokeObjectURL(url);
  toast.success("CSV downloaded", { description: link.download });
}

/**
 * One selected step's result in the centre area:
 * toolbar (chart type switch, Code toggle, CSV download), chart card with encodings,
 * optional Python code block, and typed result table with row numbers.
 */
export function StepResult({
  step,
  stepNumber,
  parentNumber,
  schemaColumns = [],
  canWrite = false,
  askDisabled = false,
  onAskSuggestion,
}: {
  step: DataStep;
  stepNumber: string;
  parentNumber: string | null;
  schemaColumns?: readonly SchemaColumn[];
  canWrite?: boolean;
  askDisabled?: boolean;
  onAskSuggestion?: (question: string) => void;
}) {
  const [codeOpen, setCodeOpen] = useState(false);
  const basePlan = useMemo(() => planChart(step.chart, step.columns, step.rows), [step]);
  const [chartOverride, setChartOverride] = useState<ChartKind | null>(null);

  const chartKinds = useMemo(() => (basePlan ? availableChartKinds(basePlan) : []), [basePlan]);
  const activeKind = chartOverride && chartKinds.includes(chartOverride) ? chartOverride : (basePlan?.kind ?? null);
  const activePlan = useMemo(
    () => (basePlan && activeKind ? withChartKind(basePlan, activeKind) : basePlan),
    [basePlan, activeKind],
  );
  const encodings = useMemo(() => chartEncodingChips(step.chart), [step.chart]);
  const kinds = useMemo(
    () => Object.fromEntries(step.columns.map((column) => [column, columnKind(column, step.rows)])),
    [step],
  );

  const title = stepTitle(step);
  const isExplore = step.with_outcome || step.part === "exploration";
  const subtitle = formatStepSubtitle({
    stepNumber,
    parentNumber,
    part: step.part,
    rowsRead: step.rows_read,
  });
  const total = step.row_count ?? step.rows.length;
  const rowsHidden = step.rows_hidden === true;
  const rowsHiddenMessage =
    step.message && step.message.trim().length > 0
      ? step.message
      : "This answer is the table itself; ask for a summary, a grouping or a chart.";
  const hiddenSuggestions = useMemo(
    () => (rowsHidden ? buildRowsHiddenSuggestions(schemaColumns, step.columns) : []),
    [rowsHidden, schemaColumns, step.columns],
  );

  return (
    <div className="flex min-w-0 flex-col gap-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {activePlan && activeKind && chartKinds.length > 1 ? (
          <ToggleGroup
            type="single"
            value={activeKind}
            onValueChange={(value) => {
              if (value) setChartOverride(value as ChartKind);
            }}
            variant="outline"
            size="sm"
            spacing={0}
            aria-label="Chart type"
          >
            {chartKinds.map((kind) => (
              <ToggleGroupItem key={kind} value={kind} className="whitespace-nowrap px-3 text-xs">
                {CHART_KIND_LABEL[kind]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        ) : (
          <div />
        )}

        <div className="flex items-center gap-1.5">
          {step.code && (
            <Button
              type="button"
              variant={codeOpen ? "secondary" : "outline"}
              size="sm"
              aria-pressed={codeOpen}
              onClick={() => setCodeOpen((open) => !open)}
            >
              <Code2 data-icon="inline-start" />
              Code
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={rowsHidden || step.rows.length === 0}
            onClick={() => downloadCsv(step)}
          >
            <Download data-icon="inline-start" />
            CSV
          </Button>
        </div>
      </div>

      {activePlan ? (
        <figure className="flex flex-col gap-3.5 rounded-xl bg-card px-5 py-4.5 shadow-2xs ring-1 ring-foreground/10">
          <figcaption className="flex flex-col gap-0.5 text-center">
            <b className="font-semibold text-foreground text-sm sm:text-base">{title}</b>
            <span className="text-muted-foreground text-xs">{subtitle}</span>
          </figcaption>

          <AskChart plan={activePlan} />

          {(encodings.length > 0 || isExplore) && (
            <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
              {encodings.map((chip) => (
                <span
                  key={`${chip.channel}:${chip.field}`}
                  className="inline-flex h-6.5 items-center gap-1.5 rounded-md bg-muted px-2"
                >
                  <span className="text-muted-foreground">{chip.channel}</span>
                  <b className="font-medium font-mono text-foreground">{chip.field}</b>
                </span>
              ))}
              {isExplore && (
                <span className="inline-flex h-6.5 items-center rounded-full bg-emerald-500/12 px-2.5 font-medium text-emerald-700 dark:text-emerald-300">
                  Exploration part
                </span>
              )}
            </div>
          )}
        </figure>
      ) : (
        <div className="flex flex-col gap-1 rounded-xl bg-card px-4 py-3 shadow-2xs ring-1 ring-foreground/10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b className="font-semibold text-foreground text-sm">{title}</b>
            {isExplore && (
              <span className="inline-flex h-6 items-center rounded-full bg-emerald-500/12 px-2.5 font-medium text-emerald-700 text-xs dark:text-emerald-300">
                Exploration part
              </span>
            )}
          </div>
          <span className="text-muted-foreground text-xs">{subtitle}</span>
        </div>
      )}

      {codeOpen && step.code && <CodeBlock code={step.code} language="python" maxHeight={360} />}

      {rowsHidden && (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-xl bg-card px-4 py-4 shadow-2xs ring-1 ring-foreground/10"
        >
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
              <EyeOff className="size-3.5" aria-hidden="true" />
            </span>
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className="font-medium text-foreground text-xs">{count.format(total)} rows · table hidden</p>
              <p className="text-muted-foreground text-xs leading-relaxed">{rowsHiddenMessage}</p>
            </div>
          </div>
          {hiddenSuggestions.length > 0 && onAskSuggestion && (
            <div className="flex flex-wrap gap-2 pl-8.5">
              {hiddenSuggestions.map((suggestion) => (
                <Button
                  key={suggestion}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!canWrite || askDisabled}
                  onClick={() => onAskSuggestion(suggestion)}
                  className="h-auto whitespace-normal rounded-full bg-background px-3 py-1 font-normal text-xs"
                >
                  {suggestion}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}

      {!rowsHidden && step.rows.length > 0 && (
        <div className="overflow-hidden rounded-xl bg-card shadow-2xs ring-1 ring-foreground/10">
          <div className="max-h-96 min-w-0 overflow-auto">
            <Table>
              <TableHeader className="sticky top-0 bg-card">
                <TableRow>
                  <TableHead className="w-10 text-center text-muted-foreground">#</TableHead>
                  {step.columns.map((column) => (
                    <TableHead
                      key={column}
                      className={kinds[column] === "number" ? "whitespace-nowrap text-right" : "whitespace-nowrap"}
                    >
                      <span className="mr-1.5 font-mono font-normal text-[10px] text-muted-foreground">
                        {kinds[column] === "number" ? "1.2" : "Abc"}
                      </span>
                      {column}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {step.rows.map((row, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: result rows have no stable key
                  <TableRow key={index}>
                    <TableCell className="text-center text-muted-foreground text-xs tabular-nums">
                      {index + 1}
                    </TableCell>
                    {step.columns.map((column) => (
                      <TableCell
                        key={column}
                        className={
                          kinds[column] === "number"
                            ? "whitespace-nowrap text-right font-mono text-xs tabular-nums"
                            : "whitespace-nowrap text-xs"
                        }
                      >
                        {formatCell(row[column])}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="border-t bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
            {count.format(step.rows.length)} of {count.format(total)} rows
          </div>
        </div>
      )}

      {!rowsHidden && step.rows.length === 0 && (
        <div className="rounded-xl bg-card px-4 py-6 text-center text-muted-foreground text-sm ring-1 ring-foreground/10">
          The query returned no rows.
        </div>
      )}
    </div>
  );
}
