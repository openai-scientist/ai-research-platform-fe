"use client";

import { useState } from "react";

import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useApiQuery } from "@/hooks/use-api";
import { workspaceKeys } from "@/lib/api/query-keys";
import { fetchWorkspaceSettings } from "@/lib/api/services/fetch-workspace-settings";

import { SettingsSpending } from "./settings-system";
import { BudgetMeter, UsageByMember } from "./spending-charts";
import { OpenTokenRequests } from "./token-request-dialog";
import { WorkspaceMonthPicker } from "./workspace-month-picker";
import { timeZoneLabel, workspaceMonth } from "./workspace-settings-format";
import { WorkspaceSettingsLoading, WorkspaceSettingsReload } from "./workspace-settings-state";

const BUDGET_LABELS = {
  within_budget: "Within budget",
  warning: "Near limit",
  exceeded: "Limit reached",
  unknown: "Budget usage incomplete",
};
const tokens = (value: number | null | undefined) =>
  value === null || value === undefined ? "—" : value.toLocaleString("en-US");

export function WorkspaceSpending({
  projectId,
  timezone,
  readOnly,
}: {
  projectId: string;
  timezone: string;
  readOnly: boolean;
}) {
  const [month, setMonth] = useState<string>();
  const query = useApiQuery(
    workspaceKeys.usage(projectId, month),
    (signal) => fetchWorkspaceSettings.usage(projectId, month, signal),
    { refetchInterval: 60_000 },
  );
  const usage = query.data?.data;
  const currentMonth = workspaceMonth(timezone);
  const budget = usage?.budget;

  return (
    <div className="flex min-w-0 flex-col gap-8">
      <section aria-label="Spending overview" className="flex min-w-0 flex-col gap-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="font-semibold text-lg">Usage overview</h2>
            <p className="text-muted-foreground text-sm">
              AI tokens used by this project · times in {timeZoneLabel(usage?.timezone ?? timezone)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <WorkspaceMonthPicker
              value={month ?? usage?.month ?? currentMonth}
              max={currentMonth}
              onChange={setMonth}
            />
            <Button
              variant="outline"
              size="icon"
              aria-label="Refresh usage"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              <RefreshCw />
            </Button>
          </div>
        </div>
        {query.isPending ? (
          <WorkspaceSettingsLoading />
        ) : !usage ? (
          <WorkspaceSettingsReload pending={query.isFetching} onReload={() => void query.refetch()} />
        ) : (
          <>
            {usage.coverage.status !== "complete" && (
              <p className="max-w-prose text-muted-foreground text-sm">
                {usage.coverage.status === "partial"
                  ? "Some usage is not recorded yet, so totals are a minimum."
                  : "No usage records are available for this month."}
              </p>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              {[
                {
                  label: usage.coverage.status === "partial" ? "Recorded tokens (minimum)" : "Tokens used this month",
                  value: tokens(usage.totals.tokens),
                  hint:
                    usage.totals.input_tokens === null || usage.totals.output_tokens === null
                      ? ""
                      : `${tokens(usage.totals.input_tokens)} input · ${tokens(usage.totals.output_tokens)} output`,
                },
                {
                  label: "Budget remaining",
                  value: tokens(budget?.remaining ?? null),
                  hint: budget ? `of ${tokens(budget.token_limit)} this month` : "Only the current month has a budget",
                },
              ].map((metric) => (
                <Card key={metric.label}>
                  <CardHeader>
                    <CardDescription>{metric.label}</CardDescription>
                    <CardTitle>
                      <span className="break-words text-2xl tabular-nums">{metric.value}</span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {metric.hint && <p className="text-muted-foreground text-xs">{metric.hint}</p>}
                  </CardContent>
                </Card>
              ))}
            </div>
            {budget && (
              <BudgetMeter
                usage={usage}
                statusLabel={budget.status === "unknown" ? null : BUDGET_LABELS[budget.status]}
              />
            )}
            {usage.coverage.status !== "unavailable" && <UsageByMember members={usage.by_member} />}
            <Card>
              <CardHeader>
                <CardTitle>Usage by model</CardTitle>
                <CardDescription>Which AI models used the tokens in this month.</CardDescription>
              </CardHeader>
              <CardContent>
                {usage.by_model.length === 0 ? (
                  <Empty>
                    <EmptyHeader>
                      <EmptyTitle>
                        {usage.coverage.status === "unavailable" ? "Usage unavailable" : "No model usage recorded"}
                      </EmptyTitle>
                      <EmptyDescription>
                        Model usage appears after costs are reported by a research run.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Model</TableHead>
                        <TableHead className="hidden text-right md:table-cell">Input tokens</TableHead>
                        <TableHead className="hidden text-right md:table-cell">Output tokens</TableHead>
                        <TableHead className="text-right">Tokens</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {usage.by_model.map((model) => (
                        <TableRow key={`${model.provider}:${model.model_id}`}>
                          <TableCell className="whitespace-normal break-words">
                            <p className="font-medium">{model.display_name}</p>
                            {model.provider && <p className="text-muted-foreground text-xs">{model.provider}</p>}
                          </TableCell>
                          <TableCell className="hidden text-right tabular-nums md:table-cell">
                            {tokens(model.input_tokens)}
                          </TableCell>
                          <TableCell className="hidden text-right tabular-nums md:table-cell">
                            {tokens(model.output_tokens)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{tokens(model.tokens)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
            <p className="text-muted-foreground text-xs">
              Updated{" "}
              {new Intl.DateTimeFormat("en-US", {
                timeZone: usage.timezone,
                dateStyle: "medium",
                timeStyle: "short",
              }).format(new Date(usage.as_of))}
              .
            </p>
            {query.isError && (
              <WorkspaceSettingsReload pending={query.isFetching} onReload={() => void query.refetch()} />
            )}
          </>
        )}
      </section>
      {!readOnly && <OpenTokenRequests projectId={projectId} />}
      <SettingsSpending readOnly={readOnly} />
    </div>
  );
}
