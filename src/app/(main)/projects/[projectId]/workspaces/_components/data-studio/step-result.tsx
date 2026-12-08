"use client";

import { useMemo, useState } from "react";

import { ChevronRight, Download, Search } from "lucide-react";
import { toast } from "sonner";

import { CodeBlock } from "@/components/affectui/code-block";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { DataStep } from "@/lib/api/services/fetch-data-threads";

import { AskChart } from "./ask-chart";
import { planChart } from "./ask-chart-spec";
import { columnKind, csvFileName, filterRows, goalText, toCsv } from "./thread-tree";

const count = new Intl.NumberFormat("en-US");

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(6)));
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function downloadCsv(step: DataStep, rows: DataStep["rows"]) {
  const blob = new Blob([toCsv(step.columns, rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = csvFileName(step.question);
  link.click();
  URL.revokeObjectURL(url);
  toast.success("CSV downloaded", { description: link.download });
}

/** One step's answer in the right panel: header, table, chart and the code behind them. */
export function StepResult({ step }: { step: DataStep }) {
  const [search, setSearch] = useState("");
  const [codeOpen, setCodeOpen] = useState(false);
  const plan = useMemo(() => planChart(step.chart, step.columns, step.rows), [step]);
  const rows = useMemo(() => filterRows(step.rows, step.columns, search), [step, search]);
  const kinds = useMemo(
    () => Object.fromEntries(step.columns.map((column) => [column, columnKind(column, step.rows)])),
    [step],
  );
  const total = step.row_count ?? step.rows.length;
  const goal = goalText(step.refined_goal);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="wrap-break-word min-w-0 font-medium text-base">{step.question}</h2>
          <Button variant="outline" size="sm" disabled={rows.length === 0} onClick={() => downloadCsv(step, rows)}>
            <Download data-icon="inline-start" />
            Download CSV
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-xs">
          <span>
            {count.format(total)} rows · {step.columns.length} columns
          </span>
          <span aria-hidden>·</span>
          <span>{step.part === "all" ? "All rows, without the outcome column" : "Exploration rows only"}</span>
          {step.with_outcome && step.label && <Badge variant="secondary">{step.label}</Badge>}
        </div>
        {goal && goal !== step.question && <p className="text-muted-foreground text-sm">{goal}</p>}
      </div>

      {step.chart &&
        (plan ? (
          <div className="rounded-xl border bg-card p-3">
            <AskChart plan={plan} />
          </div>
        ) : (
          <p className="rounded-md bg-muted px-3 py-2 text-muted-foreground text-xs">
            This chart type is not supported yet.
          </p>
        ))}

      {step.rows.length > 0 ? (
        <div className="flex min-w-0 flex-col gap-2">
          <div className="relative max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search in table"
              aria-label="Search in table"
              className="pl-8"
            />
          </div>
          <div className="max-h-96 min-w-0 overflow-auto rounded-md border">
            <Table>
              <TableHeader className="sticky top-0 bg-card">
                <TableRow>
                  <TableHead className="w-10 text-right text-muted-foreground">#</TableHead>
                  {step.columns.map((column) => (
                    <TableHead key={column} className="whitespace-nowrap">
                      <span className="mr-1.5 font-normal text-muted-foreground text-xs">
                        {kinds[column] === "number" ? "123" : "Aa"}
                      </span>
                      {column}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: result rows have no identity of their own
                  <TableRow key={index}>
                    <TableCell className="text-right text-muted-foreground text-xs tabular-nums">{index + 1}</TableCell>
                    {step.columns.map((column) => (
                      <TableCell
                        key={column}
                        className={kinds[column] === "number" ? "whitespace-nowrap tabular-nums" : "whitespace-nowrap"}
                      >
                        {formatCell(row[column])}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <p className="text-muted-foreground text-xs">
            {count.format(rows.length)} / {count.format(total)} rows
            {total > step.rows.length && ` (the first ${count.format(step.rows.length)} are shown)`}
          </p>
        </div>
      ) : (
        <p className="text-muted-foreground text-sm">The query returned no rows.</p>
      )}

      {step.code && (
        <Collapsible open={codeOpen} onOpenChange={setCodeOpen} className="flex flex-col gap-2">
          <CollapsibleTrigger className="flex w-fit items-center gap-1 rounded-sm text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50">
            <ChevronRight
              className={codeOpen ? "size-3.5 rotate-90 transition-transform" : "size-3.5 transition-transform"}
            />
            {codeOpen ? "Hide code" : "Show code"}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <CodeBlock code={step.code} language="python" maxHeight={360} />
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}
