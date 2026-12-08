"use client";

import { useMemo, useState } from "react";

import { useAuiState } from "@assistant-ui/react";
import { ChevronRight } from "lucide-react";

import { CodeBlock } from "@/components/affectui/code-block";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { DataAskAnswer } from "@/lib/api/services/fetch-data-ask";

import { AskChart } from "./ask-chart";
import { planChart } from "./ask-chart-spec";

const count = new Intl.NumberFormat("en-US");

/** What the page keeps on an assistant message besides its text. */
export interface AskMessageMeta {
  answer?: DataAskAnswer;
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(6)));
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function AnswerHeader({ answer }: { answer: DataAskAnswer }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-xs">
      <span>Read {count.format(answer.rows_read)} rows</span>
      <span aria-hidden>·</span>
      <span>{answer.part === "all" ? "All rows, without the outcome column" : "Exploration rows only"}</span>
      {answer.with_outcome && answer.label && <Badge variant="secondary">{answer.label}</Badge>}
    </div>
  );
}

function ResultTable({ answer }: { answer: DataAskAnswer }) {
  const shown = answer.rows.length;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="max-h-80 min-w-0 overflow-y-auto rounded-md border">
        <Table>
          <TableHeader className="sticky top-0 bg-card">
            <TableRow>
              {answer.columns.map((column) => (
                <TableHead key={column} className="whitespace-nowrap">
                  {column}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {answer.rows.map((row, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: result rows have no identity of their own
              <TableRow key={index}>
                {answer.columns.map((column) => (
                  <TableCell key={column} className="whitespace-nowrap tabular-nums">
                    {formatCell(row[column])}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-muted-foreground text-xs">
        {answer.row_count > shown
          ? `Showing ${count.format(shown)} of ${count.format(answer.row_count)} rows`
          : `${count.format(answer.row_count)} ${answer.row_count === 1 ? "row" : "rows"}`}
      </p>
    </div>
  );
}

function CodeDisclosure({ code }: { code: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="flex flex-col gap-2">
      <CollapsibleTrigger className="flex w-fit items-center gap-1 rounded-sm text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50">
        <ChevronRight className={open ? "size-3.5 rotate-90 transition-transform" : "size-3.5 transition-transform"} />
        {open ? "Hide code" : "Show code"}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <CodeBlock code={code} language="python" maxHeight={320} />
      </CollapsibleContent>
    </Collapsible>
  );
}

/** The rich part of an answer: where it was read from, the chart, the rows and the code behind them. */
export function AnswerCard({ answer }: { answer: DataAskAnswer }) {
  const plan = useMemo(() => planChart(answer.chart, answer.columns, answer.rows), [answer]);
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-3 sm:p-4">
      <AnswerHeader answer={answer} />
      {answer.chart &&
        (plan ? (
          <AskChart plan={plan} />
        ) : (
          <p className="rounded-md bg-muted px-3 py-2 text-muted-foreground text-xs">
            This chart type is not supported yet.
          </p>
        ))}
      {answer.rows.length > 0 ? (
        <ResultTable answer={answer} />
      ) : (
        <p className="text-muted-foreground text-sm">The query returned no rows.</p>
      )}
      {answer.code && <CodeDisclosure code={answer.code} />}
    </div>
  );
}

/** Reads the answer off the assistant message it sits under. */
export function AssistantAnswer() {
  const answer = useAuiState((state) => (state.message.metadata.custom as AskMessageMeta | undefined)?.answer);
  return answer ? <AnswerCard answer={answer} /> : null;
}
