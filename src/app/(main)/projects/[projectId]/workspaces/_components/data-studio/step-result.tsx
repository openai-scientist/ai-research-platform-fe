"use client";

import { type ReactNode, useMemo, useState } from "react";

import { CalendarDays, Code2, Download, EyeOff } from "lucide-react";
import { toast } from "sonner";

import { CodeBlock } from "@/components/affectui/code-block";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { SchemaColumn } from "@/lib/api/services/fetch-data-ask";
import type { DataStep } from "@/lib/api/services/fetch-data-threads";

import { AskChart } from "./ask-chart";
import { availableChartKinds, CHART_KIND_LABEL, type ChartKind, planChart, withChartKind } from "./ask-chart-spec";
import { buildRowsHiddenSuggestions, formatStepSubtitle, stepTitle } from "./studio-model";

const CARD = "rounded-xl bg-card shadow-2xs ring-1 ring-foreground/10";

function TypeMark({ mark }: { mark: ColumnMark }) {
  if (mark === "date") return <CalendarDays className="size-3 shrink-0 text-muted-foreground" aria-label="date" />;
  return <span className="shrink-0 font-mono font-normal text-[10px] text-muted-foreground">{mark}</span>;
}

import { type ColumnMark, columnMark, csvFileName, toCsv } from "./thread-tree";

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
 * One selected step's result in the centre pane. A single toolbar row on top holds the open result tabs (left) and
 * the chart type switch, Code toggle and CSV download (right); below it a centred column (max 960px) shows the chart
 * card, the optional Python code and the typed result table.
 */
export function StepResult({
  step,
  stepNumber,
  parentNumber,
  tabs,
  schemaColumns = [],
  canWrite = false,
  askDisabled = false,
  onAskSuggestion,
}: {
  step: DataStep;
  stepNumber: string;
  parentNumber: string | null;
  tabs: ReactNode;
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
  const marks = useMemo(() => {
    const typeByName = new Map(schemaColumns.map((column) => [column.name, column.type]));
    return Object.fromEntries(
      step.columns.map((column) => [column, columnMark(column, step.rows, typeByName.get(column))]),
    ) as Record<string, ColumnMark>;
  }, [step, schemaColumns]);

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

  const subtitleRow = (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-xs">
      {subtitle}
      {isExplore && (
        <span className="inline-flex h-5 items-center rounded-full bg-muted px-2 font-medium text-[11px] text-foreground/80">
          Exploration part
        </span>
      )}
    </span>
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b bg-background px-2">
        <div className="min-w-0 flex-1">{tabs}</div>
        <div className="flex shrink-0 items-center gap-1.5">
          {activePlan && activeKind && chartKinds.length > 1 && (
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
              className="h-7"
            >
              {chartKinds.map((kind) => (
                <ToggleGroupItem key={kind} value={kind} className="h-7 whitespace-nowrap px-2.5 text-xs">
                  {CHART_KIND_LABEL[kind]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          )}
          {step.code && (
            <Button
              type="button"
              variant={codeOpen ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={codeOpen}
              onClick={() => setCodeOpen((open) => !open)}
              className="h-7"
            >
              <Code2 data-icon="inline-start" />
              Code
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={rowsHidden || step.rows.length === 0}
            onClick={() => downloadCsv(step)}
            className="h-7"
          >
            <Download data-icon="inline-start" />
            CSV
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto" role="tabpanel">
        <div className="mx-auto flex w-full min-w-0 max-w-[960px] flex-col gap-4 px-4 py-6 sm:px-6">
          {activePlan ? (
            <figure className={`flex flex-col gap-4 p-4 ${CARD}`}>
              <figcaption className="flex flex-col gap-1">
                <b className="font-semibold text-foreground text-sm">{title}</b>
                {subtitleRow}
              </figcaption>
              <AskChart plan={activePlan} />
            </figure>
          ) : (
            <div className={`flex flex-col gap-1 px-4 py-3 ${CARD}`}>
              <b className="font-semibold text-foreground text-sm">{title}</b>
              {subtitleRow}
            </div>
          )}

          {codeOpen && step.code && <CodeBlock code={step.code} language="python" maxHeight={360} />}

          {rowsHidden && (
            <div role="status" className={`flex flex-col gap-3 px-4 py-4 ${CARD}`}>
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
            <div className={`flex w-fit max-w-full flex-col overflow-hidden ${CARD}`}>
              <div className="max-h-96 min-w-0 overflow-auto">
                <table className="w-auto min-w-full border-separate border-spacing-0 text-sm">
                  <thead className="sticky top-0 z-10 bg-card">
                    <tr>
                      <th className="h-9 w-10 border-b px-3 text-center font-normal text-muted-foreground text-xs">
                        #
                      </th>
                      {step.columns.map((column) => {
                        const mark = marks[column];
                        const right = mark === "#" || mark === "1.2";
                        return (
                          <th
                            key={column}
                            scope="col"
                            className={`h-9 whitespace-nowrap border-b px-3 font-medium text-foreground text-xs ${right ? "text-right" : "text-left"}`}
                          >
                            <span className={`inline-flex items-center gap-1.5 ${right ? "flex-row-reverse" : ""}`}>
                              <TypeMark mark={mark} />
                              {column}
                            </span>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {step.rows.map((row, index) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: result rows have no stable key
                      <tr key={index} className="hover:bg-muted/50">
                        <td className="h-9 border-b px-3 text-center text-muted-foreground text-xs tabular-nums">
                          {index + 1}
                        </td>
                        {step.columns.map((column) => {
                          const mark = marks[column];
                          const right = mark === "#" || mark === "1.2";
                          return (
                            <td
                              key={column}
                              className={`h-9 whitespace-nowrap border-b px-3 text-xs ${right ? "text-right font-mono tabular-nums" : "text-left"}`}
                            >
                              {formatCell(row[column])}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="border-t bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
                {count.format(step.rows.length)} of {count.format(total)} rows
              </div>
            </div>
          )}

          {!rowsHidden && step.rows.length === 0 && (
            <div className={`px-4 py-6 text-center text-muted-foreground text-sm ${CARD}`}>
              The query returned no rows.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
