"use client";

import type { ExecutionFigure } from "@/lib/api/services/fetch-execution";

import { comparisons, hypothesisTag, memberName, metricOf, partRuns, runState, sharedEdges } from "../execution-model";
import { ConfigsFigure, FlowFigure } from "../figures";
import { figureOf, flowSteps } from "../figures-model";
import { HypothesisGroup } from "../hypothesis-group";
import { IntervalPlot, type IntervalRow } from "../interval-plot";
import { Chip, ExecutionRingCard, Note, Panel } from "../step-parts";
import { RunRows } from "./run-rows";
import type { StepProps } from "./step-props";

function runSummaryMeta(total: number, done: number, running: boolean, failed: boolean) {
  if (total === 0) return { tone: "amber" as const, title: "No development runs scheduled" };
  if (failed) return { tone: "rose" as const, title: "A development run did not finish" };
  if (running) return { tone: "sky" as const, title: "Running locked code on development rows" };
  if (done === total) return { tone: "teal" as const, title: "All development runs finished" };
  return { tone: "amber" as const, title: `${done} of ${total} development runs complete` };
}

/** The development runs and what they suggest. */
export function RunStep(props: StepProps) {
  const { state, contents } = props;
  const members = state.family?.members ?? [];
  const devRuns = partRuns(state, "development");
  const doneCount = devRuns.filter(({ run }) => runState(run) === "done").length;
  const passedChecks = devRuns.filter(({ run }) => run?.check?.status === "passed").length;
  const hasFailure = devRuns.some(({ run }) => {
    const s = runState(run);
    return s === "failed" || s === "interrupted";
  });
  const isRunning = devRuns.some(({ run }) => runState(run) === "running");

  const summary = runSummaryMeta(devRuns.length, doneCount, isRunning, hasFailure);
  const ringSubtitle =
    devRuns.length > 0
      ? `${passedChecks} of ${devRuns.length} code checks passed · Results on development rows are a lead, not proof`
      : undefined;

  const read = comparisons(state, contents);
  // before the reading there are only the runs' own estimates
  const leads = members.map((member) => {
    const run = state.runs.find((r) => r.design === member.design_id && r.part === "development" && !r.fork);
    const design = contents?.designs.find((d) => d.design === member.design_id);
    const found = read.filter((c) => c.member === member.member);
    const name = (config: string) => {
      const c = design?.configs.find((x) => x.id === config);
      return c?.arm_label ?? run?.result?.arms.find((a) => a.config === config)?.name.replaceAll("_", " ") ?? config;
    };
    const rows: IntervalRow[] = found.length
      ? found.flatMap((c) => {
          const d = c.lead?.decision;
          if (!d || d.estimate === null) return [];
          return [
            {
              label: `${c.compared} against ${c.reference.toLowerCase()}`,
              estimate: d.estimate,
              low: d.interval?.[0] ?? null,
              high: d.interval?.[1] ?? null,
              faint: true,
            },
          ];
        })
      : (run?.result?.items ?? []).map((item) => ({
          label: `${name(item.compared)} against ${name(item.reference)}`,
          estimate: item.evidence.estimate,
          low: null,
          high: null,
          faint: true,
        }));
    return { member, design, rows };
  });

  const edges = sharedEdges(
    leads.map(({ design, rows }) => ({
      metric: design?.metric ?? "",
      margin: design?.rule.smallest_difference,
      values: rows.flatMap((r) => [r.estimate, r.low, r.high]),
    })),
  );

  const drawn = leads.map(({ member, design }) => ({
    member,
    design,
    flow: figureOf(contents, member.design_id, "flow") || undefined,
    configs: figureOf(contents, member.design_id, "configs") || undefined,
  }));
  const firstFlow = drawn.find((d) => d.flow);
  // the designs of a run usually read the same rows: then they are counted once
  const flowText = (flow: ExecutionFigure) => JSON.stringify(flowSteps(flow, "development"));
  const sameFlow = drawn.every((d) => !d.flow || !firstFlow?.flow || flowText(d.flow) === flowText(firstFlow.flow));

  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      {devRuns.length > 0 && (
        <ExecutionRingCard
          passed={doneCount}
          total={devRuns.length}
          title={summary.title}
          subtitle={ringSubtitle}
          tone={summary.tone}
        />
      )}

      <RunRows {...props} part="development" />

      {leads.some((l) => l.rows.length) && (
        <Panel
          title="What the development rows suggest"
          note="Estimates from the rows used to build the models."
          aside={<Chip tone="amber">Lead, not proof</Chip>}
        >
          <Note tone="warn">A lead, not proof: these rows were used to build the models.</Note>
          <div className="flex flex-col gap-5">
            {leads.map(
              ({ member, design, rows }) =>
                rows.length > 0 && (
                  <HypothesisGroup
                    key={member.design_id}
                    tag={hypothesisTag(member.design_id, members, contents)}
                    title={design?.question ?? memberName(member, members, contents)}
                  >
                    <div className="flex flex-col gap-2">
                      <IntervalPlot
                        rows={rows}
                        margin={design?.rule.smallest_difference}
                        edge={edges.get(design?.metric ?? "")}
                        unit={design ? metricOf(design.metric).short : "the measure"}
                        higherIsBetter={design?.rule.higher_is_better}
                      />
                      {design && (
                        <p className="text-muted-foreground text-xs">
                          <strong className="font-medium text-foreground">{metricOf(design.metric).short}</strong> is{" "}
                          {metricOf(design.metric).meaning}. A difference above zero means the first model has the
                          higher value.
                        </p>
                      )}
                    </div>
                  </HypothesisGroup>
                ),
            )}
          </div>
        </Panel>
      )}

      {sameFlow && firstFlow?.flow && (
        <FlowFigure figure={firstFlow.flow} design={firstFlow.design} part="development" />
      )}
      {drawn.map(
        ({ member, design, flow, configs }) =>
          (configs || (flow && !sameFlow)) && (
            <HypothesisGroup
              key={member.design_id}
              tag={hypothesisTag(member.design_id, members, contents)}
              title={design?.question ?? memberName(member, members, contents)}
            >
              {flow && !sameFlow && <FlowFigure figure={flow} design={design} part="development" />}
              {configs && <ConfigsFigure figure={configs} design={design} part="development" />}
            </HypothesisGroup>
          ),
      )}
    </div>
  );
}
