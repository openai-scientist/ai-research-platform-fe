import Link from "next/link";

import { cn } from "cn";
import { ArrowRight } from "lucide-react";

import { ManagementStatusBadge } from "@/components/management-status-badge";
import { Button } from "@/components/ui/button";

import { SectionCard } from "../../../admin/_components/admin-primitives";
import type { ProjectDashboard } from "./project-dashboard-data";
import { usageBarClass } from "./usage-tone";

function formatDate(value: string) {
  return value ? new Date(value).toLocaleDateString("en-US") : "";
}

export function ResearchLoopCard({ dashboard }: { readonly dashboard: ProjectDashboard }) {
  const { run, latestRunBudget } = dashboard;
  const startedAt = formatDate(run.startedAt);
  const percent = latestRunBudget
    ? Math.min(100, Math.round((latestRunBudget.used / latestRunBudget.limit) * 100))
    : null;
  const facts = [
    ...(dashboard.datasetVersion ? [{ label: "Dataset", value: dashboard.datasetVersion, href: undefined }] : []),
    { label: "Next move", value: dashboard.nextMove, href: dashboard.nextMoveHref },
    // A stopped or finished run has no open stage, and a dash would only look like missing data.
    ...(run.stage ? [{ label: "Stage", value: run.stage, href: undefined }] : []),
  ];

  return (
    <SectionCard
      title="Current research"
      description={startedAt ? `${run.id} · started ${startedAt}` : run.id}
      action={run.status ? <ManagementStatusBadge status={run.status} /> : undefined}
      contentClassName="flex flex-1 flex-col gap-4"
    >
      <div>
        <p className="text-muted-foreground text-xs">{dashboard.questionLabel ?? "Research question"}</p>
        <p className="mt-1 line-clamp-2 font-heading text-xl leading-snug" title={dashboard.researchQuestion}>
          {dashboard.researchQuestion}
        </p>
      </div>

      {percent !== null && latestRunBudget && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-3 text-xs">
            <span className="text-muted-foreground">Run budget</span>
            <span className="tabular-nums">
              {latestRunBudget.unit === "tokens"
                ? `${latestRunBudget.used.toLocaleString("en-US")} of ${latestRunBudget.limit.toLocaleString("en-US")} tokens`
                : `$${latestRunBudget.used.toFixed(2)} of $${latestRunBudget.limit.toFixed(2)}`}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <div className={cn("h-full rounded-full", usageBarClass(percent))} style={{ width: `${percent}%` }} />
          </div>
        </div>
      )}

      <dl className="mt-auto grid grid-cols-1 gap-3 border-t pt-4 sm:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))]">
        {facts.map((fact) => (
          <div key={fact.label} className="min-w-0">
            <dt className="text-muted-foreground text-xs">{fact.label}</dt>
            <dd className="mt-0.5 truncate font-medium text-sm" title={fact.value}>
              {fact.href ? (
                <Link prefetch={false} href={fact.href} className="underline-offset-2 hover:underline">
                  {fact.value}
                </Link>
              ) : (
                fact.value
              )}
            </dd>
          </div>
        ))}
      </dl>

      <Button asChild variant="outline" size="sm" className="self-start">
        <Link prefetch={false} href={run.href ?? dashboard.nextMoveHref ?? ""}>
          {run.href ? "Open run" : "Start a research run"}
          <ArrowRight data-icon="inline-end" />
        </Link>
      </Button>
    </SectionCard>
  );
}
