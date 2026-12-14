"use client";

import { useMemo, useState } from "react";

import { AlertTriangle, Check, Lock, ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import { compareSplits, outcomeCandidates, sketchColumn } from "./setup-adapter";
import type { SetupFlow } from "./setup-flow";
import { formatCount } from "./workspace-model";

function Spark({ bars, className }: { bars: readonly number[]; className?: string }) {
  const w = bars.length * 5;
  return (
    <svg
      viewBox={`0 0 ${w} 16`}
      className={className ?? "h-4 w-14 text-muted-foreground"}
      aria-hidden
      preserveAspectRatio="none"
    >
      {bars.map((bar, index) => (
        <rect
          key={index}
          x={index * 5}
          y={16 - bar * 16}
          width={4}
          height={bar * 16}
          rx={0.5}
          className="fill-current"
        />
      ))}
    </svg>
  );
}

function Panel({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-medium text-sm">{title}</h3>
        {note && <span className="text-muted-foreground text-xs">{note}</span>}
      </div>
      {children}
    </section>
  );
}

function bytes(value: number | undefined) {
  if (value === undefined) return "—";
  return value < 1024 ** 2 ? `${(value / 1024).toFixed(0)} KB` : `${(value / 1024 ** 2).toFixed(1)} MB`;
}

function ChoosePreview({ flow }: { flow: SetupFlow }) {
  const item = flow.choice;
  const version = item?.latest_version;
  const sketches = useMemo(
    () => flow.columns.slice(0, 4).map((c) => sketchColumn(c, flow.rows)),
    [flow.columns, flow.rows],
  );
  if (!item || !version) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyTitle>Select a dataset to preview it</EmptyTitle>
          <EmptyDescription>Shape, columns and who already uses it appear here. No rows are shown.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  const estimate = sketches.length ? sketches.reduce((sum, s) => sum + (s.missing ?? 0), 0) / sketches.length : 0;
  const candidates = outcomeCandidates(flow.columns);
  return (
    <div className="flex flex-col gap-3">
      <Panel title={item.name} note={`v${version.version_number}`}>
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            ["Rows", formatCount(version.row_count)],
            ["Columns", String(version.column_names.length)],
            ["Size", bytes(version.size_bytes)],
            ["Licence", "Unknown"],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-muted-foreground text-xs">{label}</dt>
              <dd className="font-medium text-sm tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </Panel>
      <Panel title="Column shapes" note="Estimated · exact after intake">
        <ul className="grid grid-cols-2 gap-3">
          {sketches.map((s) => (
            <li key={s.name} className="flex min-w-0 flex-col gap-1">
              <span className="truncate font-mono text-xs">{s.name}</span>
              <Spark bars={s.bars} className="h-8 w-full text-muted-foreground" />
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-1">
          <Progress value={estimate * 100} aria-label="Estimated share of missing values" />
          <p className="text-muted-foreground text-xs">
            About {Math.round(estimate * 100)}% of cells look empty (estimate).
          </p>
        </div>
      </Panel>
      <Panel title="Could be the outcome">
        {candidates.length ? (
          <ul className="flex flex-wrap gap-1.5">
            {candidates.map((name) => (
              <li key={name}>
                <Badge variant="secondary" className="font-mono">
                  {name}
                </Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground text-sm">
            No yes/no column detected. You can still choose one at the Seal step.
          </p>
        )}
      </Panel>
      <Panel title="Seal and use">
        <p className="flex items-start gap-2 text-sm">
          {flow.sealedElsewhere ? (
            <>
              <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>
                <b className="font-medium">Sealed by {flow.sealedElsewhere.name}.</b> This workspace will inherit that
                seal.
              </span>
            </>
          ) : (
            <>
              <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <span>No seal yet. You decide the holdout at the Seal step.</span>
            </>
          )}
        </p>
        <p className="text-muted-foreground text-xs">
          {flow.usedBy.length
            ? `Already used by ${flow.usedBy.map((w) => w.name).join(", ")}.`
            : "No other workspace uses this version yet."}
        </p>
      </Panel>
    </div>
  );
}

function IntakePreview({ flow }: { flow: SetupFlow }) {
  const [confirmed, setConfirmed] = useState<ReadonlySet<string>>(new Set());
  const columns = flow.columns;
  const loaded = flow.checking ? Math.ceil((flow.progress / 100) * columns.length) : columns.length;
  const sketches = useMemo(() => columns.map((c) => sketchColumn(c, flow.rows)), [columns, flow.rows]);
  if (columns.length === 0) {
    return (
      <Panel title="Column profile">
        <div role="status" className="flex flex-col gap-2">
          {[0, 1, 2, 3].map((key) => (
            <Skeleton key={key} className="h-8 rounded-md" />
          ))}
        </div>
      </Panel>
    );
  }
  const flagged = sketches.slice(0, loaded).filter((s) => s.ambiguous && !confirmed.has(s.name));
  return (
    <Panel title="Column profile" note={`${Math.min(loaded, columns.length)} of ${columns.length} read`}>
      {flagged.length > 0 && (
        <p className="flex items-start gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-amber-900 text-xs dark:text-amber-200">
          <AlertTriangle aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {flagged.length} column{flagged.length === 1 ? "" : "s"} to confirm before the seal.
        </p>
      )}
      <div className="max-h-[30rem] overflow-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Column</TableHead>
              <TableHead>Type</TableHead>
              <TableHead className="text-right">Missing</TableHead>
              <TableHead className="text-right">Distinct</TableHead>
              <TableHead>Shape</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sketches.map((s, index) =>
              index >= loaded ? (
                <TableRow key={s.name}>
                  <TableCell className="font-mono text-xs">{s.name}</TableCell>
                  <TableCell colSpan={4}>
                    <Skeleton className="h-4 w-full" />
                  </TableCell>
                </TableRow>
              ) : (
                <TableRow key={s.name}>
                  <TableCell className="font-mono text-xs">
                    {s.name}
                    {s.ambiguous && (
                      <div className="mt-1 flex items-center gap-1.5 font-sans">
                        {confirmed.has(s.name) ? (
                          <Badge variant="secondary">
                            <Check data-icon="inline-start" />
                            Confirmed
                          </Badge>
                        ) : (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="outline"
                                size="xs"
                                onClick={() => setConfirmed((current) => new Set(current).add(s.name))}
                              >
                                Confirm
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>{s.ambiguous}</TooltipContent>
                          </Tooltip>
                        )}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground text-xs">{s.type}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">
                    {s.missing === null ? "—" : `${Math.round(s.missing * 1000) / 10}%`}
                    {!s.measured && <span className="sr-only"> estimated</span>}
                  </TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{formatCount(s.distinct)}</TableCell>
                  <TableCell>
                    <Spark bars={s.bars} />
                  </TableCell>
                </TableRow>
              ),
            )}
          </TableBody>
        </Table>
      </div>
      <p className="text-muted-foreground text-xs">
        Names, types and missing shares are read from the dataset. Distinct counts and shapes are estimates until the
        profile endpoint exists. No row values are shown.
      </p>
    </Panel>
  );
}

function SealPreview({ flow }: { flow: SetupFlow }) {
  const outcome = flow.outcome || outcomeCandidates(flow.columns)[0] || "";
  const options = useMemo(
    () => compareSplits(flow.columns, outcome, flow.rows, flow.validFraction && flow.fraction ? flow.fraction : 0.2),
    [flow.columns, outcome, flow.rows, flow.fraction, flow.validFraction],
  );
  if (flow.sealedElsewhere) {
    return (
      <Panel title="Seal">
        <p className="flex items-start gap-2 text-sm">
          <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
          This dataset is sealed by {flow.sealedElsewhere.name}. No new split is made, so there is nothing to compare.
        </p>
      </Panel>
    );
  }
  const pct = (value: number) => `${(value * 100).toFixed(1)}%`;
  return (
    <Panel title="Compare split strategies" note={outcome ? `Outcome: ${outcome}` : "Choose an outcome to compare"}>
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-28" />
              {options.map((o) => (
                <TableHead key={o.method} className="min-w-36 align-top whitespace-normal">
                  <div className="flex flex-col items-start gap-1.5 py-1">
                    <span className="text-foreground">{o.title}</span>
                    {o.recommended && <Badge>Recommended</Badge>}
                    <Button
                      size="xs"
                      variant={flow.method === o.method && flow.splitColumn === o.column ? "secondary" : "outline"}
                      onClick={() => {
                        flow.setMethod(o.method);
                        flow.setSplitColumn(o.column);
                      }}
                    >
                      {flow.method === o.method && flow.splitColumn === o.column ? "Selected" : "Use this"}
                    </Button>
                  </div>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableHead className="text-muted-foreground">Working side</TableHead>
              {options.map((o) => (
                <TableCell key={o.method} className="tabular-nums">
                  {pct(o.working)} positive
                </TableCell>
              ))}
            </TableRow>
            <TableRow>
              <TableHead className="text-muted-foreground">Sealed side</TableHead>
              {options.map((o) => (
                <TableCell key={o.method} className="tabular-nums">
                  {pct(o.sealed)} positive
                </TableCell>
              ))}
            </TableRow>
            <TableRow>
              <TableHead className="text-muted-foreground">Coverage</TableHead>
              {options.map((o) => (
                <TableCell key={o.method} className="whitespace-normal text-xs">
                  {o.coverage}
                </TableCell>
              ))}
            </TableRow>
            {options[0].checks.map((check, index) => (
              <TableRow key={check.label}>
                <TableHead className="whitespace-normal text-muted-foreground">{check.label}</TableHead>
                {options.map((o) => {
                  const item = o.checks[index];
                  return (
                    <TableCell key={o.method} className="whitespace-normal">
                      <span className="flex items-start gap-1.5 text-xs">
                        {item.state === "ok" ? (
                          <Check
                            aria-hidden
                            className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                          />
                        ) : (
                          <AlertTriangle
                            aria-hidden
                            className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400"
                          />
                        )}
                        <span>
                          <span className="sr-only">{item.state === "ok" ? "Passes. " : "Risk. "}</span>
                          {item.detail}
                        </span>
                      </span>
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-muted-foreground text-xs">
        Outcome balance and leakage checks are placeholders until the backend runs them. They use column names and types
        only; the holdout is not decided yet, so no row values are read.
      </p>
    </Panel>
  );
}

/** Right half of the setup centre: aggregates only, never row-level values. */
export function SetupPreview({ flow }: { flow: SetupFlow }) {
  if (flow.step === 0) return <ChoosePreview flow={flow} />;
  if (flow.step === 1) return <IntakePreview flow={flow} />;
  return <SealPreview flow={flow} />;
}
