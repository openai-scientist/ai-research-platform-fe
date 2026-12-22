import { cn } from "cn";
import { AlertTriangle, CheckCircle2, Clock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  type CombineContribution,
  type CombineReport,
  formatCombineRefusal,
} from "@/lib/api/services/dataset-package-schemas";

import { ResourceRoleBadge } from "./dataset-package-badge";

function contributionSummary(item: CombineContribution): string {
  if (item.role === "aside") return "Kept as reference · not part of the table";
  if (item.role === "primary") {
    return `${item.rows_added.toLocaleString("en-US")} base rows`;
  }
  if (item.role === "stack") {
    return `+${item.rows_added.toLocaleString("en-US")} stacked rows`;
  }
  const parts: string[] = [];
  if (item.key) parts.push(`matched on ${item.key}`);
  if (item.matched_rows !== null) parts.push(`${item.matched_rows.toLocaleString("en-US")} matched`);
  if (item.missed_rows !== null) {
    parts.push(item.missed_rows === 0 ? "0 unmatched" : `${item.missed_rows.toLocaleString("en-US")} unmatched`);
  }
  if (item.columns_added !== null && item.columns_added > 0) {
    parts.push(`+${item.columns_added} ${item.columns_added === 1 ? "col" : "cols"}`);
  }
  return parts.length > 0 ? parts.join(" · ") : "Joined details";
}

function renderStatusBadge(refused: boolean, pending: boolean) {
  if (refused) {
    return (
      <Badge
        variant="outline"
        className="gap-1 border-amber-500/40 bg-amber-500/10 font-normal text-amber-900 dark:text-amber-200"
      >
        <AlertTriangle data-icon="inline-start" aria-hidden="true" />
        Needs adjustment
      </Badge>
    );
  }
  if (pending) {
    return (
      <Badge variant="secondary" className="gap-1 font-normal">
        <Clock data-icon="inline-start" aria-hidden="true" />
        Inspecting files
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="gap-1 border-emerald-500/40 bg-emerald-500/10 font-normal text-emerald-900 dark:text-emerald-200"
    >
      <CheckCircle2 data-icon="inline-start" aria-hidden="true" />
      Ready
    </Badge>
  );
}

function formatSummaryLine(report: CombineReport, refused: boolean): string {
  if (!refused && report.total_rows !== null) {
    const prefix = report.approximate ? "~" : "";
    const cols = report.total_columns !== null ? ` × ${report.total_columns} columns` : "";
    const approx = report.approximate ? " (estimated from file preview)" : "";
    return `${prefix}${report.total_rows.toLocaleString("en-US")} rows${cols}${approx}`;
  }
  if (refused) {
    return "Adjust the file roles or matching columns below before continuing.";
  }
  return "Files will be combined once inspected.";
}

/**
 * Displays how package files combine into one analysis table:
 * rows each file adds, lookup matches/misses, and combine refusals in plain words.
 */
export function DatasetPackageCombineReport({
  report,
  title = "How files combine",
  compact = false,
  bare = false,
}: {
  report: CombineReport | null;
  title?: string;
  compact?: boolean;
  /** Only the files and any refusals, where the caller already gives the title, the status and the total. */
  bare?: boolean;
}) {
  if (!report) {
    return (
      <Card size="sm">
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>Combine details will appear once the package files are inspected.</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const refused = report.status === "refused" || report.refusals.length > 0;
  const pending = report.status === "pending";
  const statusBadge = renderStatusBadge(refused, pending);
  const summaryLine = formatSummaryLine(report, refused);

  const content = (
    <div className="flex min-w-0 flex-col gap-3">
      {report.refusals.length > 0 && (
        <section
          aria-label="Combine refusals"
          className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-amber-950 text-xs dark:text-amber-100"
        >
          <p className="flex items-center gap-1.5 font-medium">
            <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
            Why these files cannot be combined yet
          </p>
          <ul className="flex list-disc flex-col gap-1 pl-5">
            {report.refusals.map((refusal, index) => {
              const text = formatCombineRefusal(refusal);
              return (
                <li key={`${refusal.reason}-${refusal.resource ?? index}`} className="break-words leading-relaxed">
                  {text}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {report.contributions.length > 0 && (
        <ul className="flex min-w-0 flex-col divide-y rounded-lg border" aria-label="File contributions">
          {report.contributions.map((item) => (
            <li
              key={item.resource}
              className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 text-xs"
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate font-medium" title={item.resource}>
                  {item.resource}
                </span>
                <ResourceRoleBadge role={item.role} />
              </div>
              <span
                className={cn(
                  "text-muted-foreground tabular-nums",
                  item.missed_rows !== null && item.missed_rows > 0 && "text-amber-800 dark:text-amber-300",
                )}
                title={
                  item.columns_added_names && item.columns_added_names.length > 0
                    ? `Columns added: ${item.columns_added_names.join(", ")}`
                    : undefined
                }
              >
                {contributionSummary(item)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  if (bare) return content;

  if (compact) {
    return (
      <div className="flex min-w-0 flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium text-sm">{title}</span>
          {statusBadge}
        </div>
        <p className="text-muted-foreground text-xs">{summaryLine}</p>
        {content}
      </div>
    );
  }

  return (
    <Card size="sm">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{title}</CardTitle>
          {statusBadge}
        </div>
        <CardDescription>{summaryLine}</CardDescription>
      </CardHeader>
      <CardContent>{content}</CardContent>
    </Card>
  );
}
