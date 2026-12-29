"use client";

import Link from "next/link";

import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";

import { RunsByStageChart, type StageRunCounts } from "@/components/runs-by-stage-chart";
import { ShareDonut } from "@/components/share-donut";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { shouldRetryApiQuery } from "@/hooks/use-api";
import { workspaceKeys } from "@/lib/api/query-keys";
import { fetchWorkspaceSettings } from "@/lib/api/services/fetch-workspace-settings";

import { SectionCard } from "../../../admin/_components/admin-primitives";
import { resultOf, statementsOf, tagsOf } from "../report/_components/study-model";
import { useTests } from "../report/_components/use-tests";
import { allowanceWords } from "./token-allowance-words";
import { useStudies } from "./use-studies";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

/** In the order the ring shows them; a lead is the paler shade of the answer it leans to. */
const ANSWER_COLORS: Record<string, string> = {
  Holds: "var(--color-emerald-500)",
  "Fits so far": "var(--color-emerald-300)",
  "Right direction, size unclear": "var(--color-sky-400)",
  "Not settled": "var(--color-amber-400)",
  "Does not fit so far": "var(--color-rose-300)",
  "Does not fit": "var(--color-rose-400)",
  "Does not hold": "var(--color-rose-500)",
  "No answer": "var(--color-slate-400)",
};

/** Every answer the tests of the project gave, one for each hypothesis of a test. */
function Answers({ projectId }: { readonly projectId: string }) {
  const studies = useStudies(projectId);
  const runs = (studies.data?.studies ?? []).flatMap((study) => study.lines.flatMap((line) => line.execution ?? []));
  const tests = useTests(projectId, runs);
  if (studies.isPending || [...tests.values()].some((test) => test.pending))
    return <Skeleton className="mx-auto size-44 rounded-full" />;

  const counts = new Map<string, number>();
  for (const { state } of tests.values()) {
    if (!state) continue;
    for (const { label, tags } of resultOf(state.answers, tagsOf(state), statementsOf(state)).answers)
      counts.set(label, (counts.get(label) ?? 0) + (tags.length || state.answers.length));
  }
  const total = [...counts.values()].reduce((sum, value) => sum + value, 0);
  return (
    <>
      <ShareDonut
        center={total}
        caption={total === 1 ? "answer" : "answers"}
        shares={Object.entries(ANSWER_COLORS).map(([label, color]) => ({
          key: label,
          label,
          color,
          value: counts.get(label) ?? 0,
        }))}
      />
      {total === 0 && (
        <p className="mt-5 text-center text-muted-foreground text-sm">
          The first answer appears when an Execution run has its result.
        </p>
      )}
    </>
  );
}

const usedColor = (percent: number) => {
  if (percent >= 90) return "var(--destructive)";
  return percent >= 80 ? "var(--color-amber-400)" : "var(--color-violet-500)";
};

/** The month's tokens against the limit of the project. Not shown until the month is counted. */
function useAllowance(projectId: string) {
  return useQuery({
    queryKey: workspaceKeys.allowance(projectId),
    queryFn: ({ signal }) => fetchWorkspaceSettings.allowance(projectId, signal),
    retry: shouldRetryApiQuery,
  });
}

/** The project in three charts: how its runs stand, what they answered and what they cost. */
export function OverviewCharts({
  projectId,
  stages,
  reportHref,
  spendingHref,
}: {
  readonly projectId: string;
  readonly stages: readonly StageRunCounts[];
  readonly reportHref: string;
  /** Left out for those who may not open it. */
  readonly spendingHref?: string;
}) {
  const allowance = useAllowance(projectId).data;
  const words = allowance && allowanceWords(allowance);
  const left = allowance?.remaining ?? 0;
  const used = (allowance?.token_limit ?? 0) - left;
  const link = (href: string, label: string) => (
    <Button asChild variant="ghost" size="sm">
      <Link prefetch={false} href={href}>
        {label}
        <ArrowRight data-icon="inline-end" />
      </Link>
    </Button>
  );
  return (
    <div className={words ? "grid gap-4 md:grid-cols-2 xl:grid-cols-4" : "grid gap-4 xl:grid-cols-3"}>
      <SectionCard title="Runs by stage" divided={false} contentClassName="pt-0" className="md:col-span-2">
        <RunsByStageChart stages={stages} className="h-60" />
      </SectionCard>
      <SectionCard title="Answers so far" action={link(reportHref, "Reports")} divided={false} contentClassName="pt-0">
        <Answers projectId={projectId} />
      </SectionCard>
      {words && (
        <SectionCard
          title="Tokens this month"
          action={spendingHref ? link(spendingHref, "Spending") : undefined}
          divided={false}
          contentClassName="pt-0"
        >
          <ShareDonut
            center={`${words.percent}%`}
            caption="of the limit"
            format={(value) => compact.format(value)}
            shares={[
              { key: "used", label: "Used", value: used, color: usedColor(words.percent) },
              { key: "left", label: "Left", value: left, color: "var(--color-border)" },
            ]}
          />
        </SectionCard>
      )}
    </div>
  );
}
