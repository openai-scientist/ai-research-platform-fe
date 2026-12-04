import type { ReactNode } from "react";

import { cn } from "cn";

import { Badge } from "@/components/ui/badge";
import type { DatasetActivity } from "@/lib/run-stream/dataset-model";

import { AgentAvatar } from "../run-bits";
import { datasetActor } from "./screens";

const laneColor = { A: "bg-teal-400/70", B: "bg-violet-400/70", C: "bg-amber-400/75" };

export function Lane({ lane }: { lane: keyof typeof laneColor }) {
  return (
    <span
      className={cn(
        "inline-grid size-4 shrink-0 place-items-center rounded-sm font-mono font-semibold text-[10px] text-black",
        laneColor[lane],
      )}
    >
      {lane}
    </span>
  );
}

export function ActorAvatar({ event }: { event: DatasetActivity }) {
  const actor = datasetActor(event);
  if (actor.role) return <AgentAvatar agent={actor.role} size="sm" />;
  return (
    <span
      title={actor.name}
      className="inline-grid size-5 shrink-0 place-items-center rounded-full bg-muted font-semibold text-[9px] text-muted-foreground ring-1 ring-foreground/10 ring-inset"
    >
      {actor.initials}
    </span>
  );
}

export function ActorCursor({ event }: { event: DatasetActivity }) {
  const actor = datasetActor(event);
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute -top-2 right-2 z-10 flex items-center gap-1 rounded-md border bg-background px-1.5 py-0.5 font-medium text-[10px] shadow-sm"
    >
      <ActorAvatar event={event} />
      {actor.name}
    </span>
  );
}

export function Pane({
  title,
  description,
  meta,
  children,
}: {
  title: string;
  description?: string;
  meta?: string;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0">
      <header className="mb-3 flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b pb-2">
        <div className="min-w-0">
          <h3 className="font-semibold text-sm">{title}</h3>
          {description && <p className="mt-1 text-muted-foreground text-xs">{description}</p>}
        </div>
        {meta && <span className="font-mono text-muted-foreground text-xs">{meta}</span>}
      </header>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export const twoColumns = "grid min-w-0 items-start gap-4 xl:grid-cols-2";
export const wideColumns = "grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]";

export function Facts({ rows }: { rows: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-x-4 gap-y-2 text-sm">
      {rows.map(([label, value]) => (
        <div className="contents" key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function DataTable({
  labels,
  rows,
  title,
  titleLevel = "h3",
  meta,
  columnWidths,
  rowHeaderMono = true,
}: {
  labels: readonly string[];
  rows: readonly (readonly ReactNode[])[];
  title?: string;
  titleLevel?: "h3" | "h4";
  meta?: string;
  columnWidths?: readonly string[];
  rowHeaderMono?: boolean;
}) {
  const Title = titleLevel;
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border bg-card">
      {title && (
        <header className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b bg-muted/45 px-3 py-2">
          <Title className="font-semibold text-xs">{title}</Title>
          {meta && <span className="text-muted-foreground text-xs">{meta}</span>}
        </header>
      )}
      <ul className="divide-y sm:hidden">
        {rows.map(([heading, ...values], index) => (
          <li key={index} className="bg-background p-3">
            <h4 className={cn("mb-2 break-words font-medium text-sm", rowHeaderMono && "font-mono")}>{heading}</h4>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
              {values.map((value, i) => (
                <div key={labels[i + 1]} className="min-w-0">
                  <dt className="mb-0.5 font-medium text-muted-foreground">{labels[i + 1]}</dt>
                  <dd className="break-words leading-relaxed">{value}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      <table className="hidden w-full table-fixed border-collapse text-left text-xs sm:table">
        {columnWidths && (
          <colgroup>
            {columnWidths.map((width, index) => (
              <col key={index} style={{ width }} />
            ))}
          </colgroup>
        )}
        <thead>
          <tr className="bg-muted/60">
            {labels.map((label) => (
              <th
                key={label}
                scope="col"
                className="border-b border-border/80 px-3 py-2.5 font-semibold text-[11px] text-foreground/75 uppercase tracking-wide"
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} className="border-b border-border/70 last:border-0">
              {row.map((value, i) =>
                i === 0 ? (
                  <th
                    key={labels[i]}
                    scope="row"
                    className={cn(
                      "break-words px-3 py-3 text-left align-top font-medium",
                      rowHeaderMono && "font-mono",
                    )}
                  >
                    {value}
                  </th>
                ) : (
                  <td key={labels[i]} className="break-words px-3 py-3 align-top leading-relaxed">
                    {value}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Signal({
  children,
  tone = "normal",
}: {
  children: ReactNode;
  tone?: "normal" | "good" | "warn" | "bad" | "info";
}) {
  return (
    <Badge
      variant={tone === "bad" ? "destructive" : tone === "normal" ? "secondary" : "outline"}
      className={cn(
        "max-w-full whitespace-normal text-left",
        tone === "warn" && "border-amber-600/25 bg-amber-500/15 text-amber-900 dark:text-amber-200",
        tone === "good" && "border-emerald-600/25 bg-emerald-500/15 text-emerald-900 dark:text-emerald-200",
        tone === "info" && "border-sky-500/30 bg-sky-500/10 text-sky-800 dark:text-sky-300",
      )}
    >
      {children}
    </Badge>
  );
}
