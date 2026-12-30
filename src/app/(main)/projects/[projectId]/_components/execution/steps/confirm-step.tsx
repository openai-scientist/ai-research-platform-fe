"use client";

import { FlaskConical, Lock, LockOpen, PenLine, ShieldCheck, Target, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useMembersQuery } from "@/hooks/use-members-query";

import { initialKey, SEAL_KEY } from "../execution-gate-queue";
import {
  byHypothesis,
  comparisonName,
  comparisons,
  developmentDone,
  hypothesisTag,
  intervalName,
  keptAside,
  mayStopEarly,
  metricOf,
  missingInitial,
  sharedEdges,
  stoppedEarly,
  verdict,
  warningText,
} from "../execution-model";
import { HypothesisGroup } from "../hypothesis-group";
import { IntervalPlot } from "../interval-plot";
import { Reveal, useArrival } from "../live";
import { scoresOf } from "../scene-model";
import { Chip, Note, Panel, verdictMeta, when } from "../step-parts";
import { Ask } from "./ask";
import { BeforeOpening } from "./before-opening";
import { Blueprint, ChecksGhost, DifferenceGhost } from "./blueprint";
import { LeakChecks } from "./leak-checks";
import { RunRows } from "./run-rows";
import type { StepProps } from "./step-props";
import { TurnTable } from "./turn-table";
import { Zone } from "./zone";

/** Opening the rows kept aside: what it means before, what it found after. */
export function ConfirmStep({
  openedBy,
  onReview,
  ...props
}: StepProps & {
  openedBy: string | null;
  /** Opens one of the run's decisions in the gate. */
  onReview(key: string): void;
}) {
  const { projectId, state, contents, canWrite } = props;
  const kept = keptAside(state);
  const rows = kept.rows;
  const seal = state.seal;
  const members = useMembersQuery(projectId, { limit: 100, status: "active" }, { enabled: Boolean(openedBy) });
  const person = members.data?.data.find((m) => m.user_id === openedBy);
  const confirmed = comparisons(state, contents).filter((c) => c.confirmation);
  const arrival = useArrival(`confirmed:${props.runId}`, confirmed.length > 0);

  if (!state.family?.confirms.length)
    return (
      <Panel title="Nothing to confirm" aside={<Chip tone="muted">Not applicable</Chip>}>
        <p className="text-muted-foreground text-sm leading-relaxed">
          The locked plan does not ask for a test on rows kept aside. Its results stay a lead.
          {kept.openedBefore && rows > 0 && ` The ${rows} rows kept aside were opened before, in earlier work.`}
        </p>
      </Panel>
    );

  const stopped = stoppedEarly(state);
  const underWay = props.work?.task === "test" || props.work?.task === "rules";
  const next = missingInitial(state)[0];
  const warnings = state.seal_warnings.map(warningText).filter(Boolean);
  const edges = sharedEdges(
    confirmed.map((c) => ({
      metric: c.metric,
      margin: c.margin,
      values: [c.confirmation?.decision?.estimate, ...(c.confirmation?.decision?.interval ?? [])],
    })),
  );

  const testing = (state.family?.members ?? []).flatMap((member) => {
    if (!state.family?.confirms.includes(member.design_id)) return [];
    const design = contents?.designs.find((d) => d.design === member.design_id);
    const run = state.runs.find((r) => r.design === member.design_id && r.part === "development" && !r.fork);
    return design && run?.result ? [{ member, design, scores: scoresOf(run, design) }] : [];
  });

  return (
    <div className="@container flex min-w-0 flex-col gap-9 pt-2">
      {!seal ? (
        <>
          <Zone
            icon={FlaskConical}
            tone="sky"
            title="The last test"
            note="The locked models, scored once on rows they have not met."
          >
            <Panel
              title={`The ${rows} rows kept aside`}
              aside={
                <>
                  <Ask
                    about="The rows kept aside"
                    question="Help me decide whether to open the rows kept aside now: what would I gain, what can I not undo, and is anything missing first?"
                  />
                  <Chip tone="amber">
                    <Lock className="size-3" aria-hidden />
                    {kept.openedBefore ? "Opened before" : "Still closed"}
                  </Chip>
                </>
              }
            >
              {testing.map(({ member, design, scores }) => (
                <HypothesisGroup
                  key={member.design_id}
                  tag={hypothesisTag(member.design_id, state.family?.members ?? [], contents)}
                  title={design.question}
                >
                  {contents && (
                    <TurnTable
                      design={design}
                      development={Math.max(0, contents.data.rows - rows)}
                      kept={kept}
                      scores={scores}
                      focus="last"
                      lastNote="Not opened yet"
                    />
                  )}
                </HypothesisGroup>
              ))}
              <p className="text-foreground/90 text-sm leading-relaxed">
                {kept.openedBefore
                  ? `These ${rows} rows were opened before. The locked models are run on them, which is not new confirmation. Opening them here is recorded with your reason.`
                  : `Nobody has looked at these ${rows} rows. Opening them tests the locked models on them, once: after that they never count as unseen again.`}
              </p>
            </Panel>
          </Zone>

          <Zone
            icon={TriangleAlert}
            tone="amber"
            title="Before you open them"
            note="What may make this last test hard to read."
          >
            <BeforeOpening state={state} contents={contents} />
            {warnings.map((text) => (
              <Note key={text} tone="warn">
                {text}
              </Note>
            ))}
          </Zone>

          <Zone
            icon={PenLine}
            tone="violet"
            title="The decision"
            note="Open the rows and say why, or conclude without them."
          >
            <Panel>
              {stopped && (
                <Note>
                  The conclusion was written with these rows closed, so the result is a lead, not confirmed. It is in
                  Read the results.
                </Note>
              )}
              {!developmentDone(state) && (
                <Note>This opens when every development run is done and its code check has passed.</Note>
              )}
              {developmentDone(state) && canWrite && (
                <div className="flex flex-wrap justify-end gap-2">
                  {next && mayStopEarly(state) && (
                    <Button size="sm" variant="ghost" onClick={() => onReview(initialKey(next.member))}>
                      Conclude without opening them
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => onReview(SEAL_KEY)}>
                    {stopped ? "Open the rows after all" : "Review decision"}
                  </Button>
                </div>
              )}
              {developmentDone(state) && !canWrite && <Note>Waiting for a researcher to open them.</Note>}
            </Panel>
          </Zone>
        </>
      ) : (
        <>
          <Zone icon={LockOpen} tone="amber" title="Opening the rows" note="Done once, with a reason on record.">
            <Panel
              title={
                <span className="inline-flex items-center gap-2">
                  <LockOpen className="size-4 text-teal-700 dark:text-teal-400" aria-hidden />
                  <span>The {rows} rows kept aside were opened</span>
                </span>
              }
              aside={
                <Chip tone={seal.opened_before ? "amber" : "emerald"}>
                  {seal.opened_before ? "Opened before" : "Confirmed seal"}
                </Chip>
              }
            >
              {seal.opened_before && (
                <Note tone="warn">
                  These rows had been opened before, so this result does not count as new confirmation.
                </Note>
              )}
              <p className="text-foreground/90 text-sm leading-relaxed">
                “{seal.reason}”
                <span className="block text-muted-foreground text-xs">
                  {person ? `${person.display_name || person.email} · ` : ""}
                  {when(seal.at)}
                </span>
              </p>
            </Panel>
          </Zone>

          <Zone
            icon={FlaskConical}
            tone="sky"
            title="The last test"
            note="The locked models, scored on the rows kept aside."
          >
            <RunRows {...props} part="sealed" arrival={arrival} />
          </Zone>

          <Zone
            icon={Target}
            tone="teal"
            title="What it found"
            note={
              seal.opened_before
                ? "Not new confirmation: these rows had been opened before."
                : "These test the comparisons locked in the plan."
            }
          >
            {underWay && !confirmed.length && (
              <Blueprint title="Results on the rows kept aside">
                <DifferenceGhost />
              </Blueprint>
            )}
            {confirmed.length > 0 && (
              <Reveal play={arrival.play}>
                <Panel
                  title="Results on the rows kept aside"
                  aside={
                    <>
                      <Ask
                        about="Results on the rows kept aside"
                        question="Explain the results on the rows kept aside: how do I read the chart, do they agree with the development runs, and what may I claim now?"
                      />
                      <Chip tone={seal.opened_before ? "amber" : "emerald"}>
                        {seal.opened_before ? "Not new confirmation" : "Confirmed test"}
                      </Chip>
                    </>
                  }
                >
                  <div className="flex flex-col gap-5">
                    {byHypothesis(confirmed, (c) => c.id.split("/")[0], state.family?.members ?? [], contents).map(
                      (group) => (
                        <HypothesisGroup key={group.tag ?? "all"} tag={group.tag} title={group.title}>
                          <div className="flex flex-col gap-4">
                            {group.items.map((c) => {
                              const reading = c.confirmation;
                              const d = reading?.decision;
                              const meta = verdictMeta(d?.conclusion, !c.reference);
                              return (
                                reading && (
                                  <div key={c.id} className="flex flex-col gap-2.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <Chip tone={meta.tone}>{meta.label}</Chip>
                                      <p className="font-medium text-foreground text-sm leading-snug">
                                        {verdict(c, reading)}
                                      </p>
                                    </div>
                                    {d && d.estimate !== null && (
                                      <>
                                        <IntervalPlot
                                          rows={[
                                            {
                                              label: comparisonName(c),
                                              estimate: d.estimate,
                                              low: d.interval?.[0] ?? null,
                                              high: d.interval?.[1] ?? null,
                                              tone: meta.plotTone,
                                            },
                                          ]}
                                          margin={c.margin}
                                          edge={edges.get(c.metric)}
                                          unit={metricOf(c.metric, c.compared).short}
                                          higherIsBetter={c.higherIsBetter ?? undefined}
                                        />
                                        <p className="text-muted-foreground text-xs">
                                          Dot: the difference. Bar: its {intervalName(d.alpha)}.
                                        </p>
                                      </>
                                    )}
                                  </div>
                                )
                              );
                            })}
                          </div>
                        </HypothesisGroup>
                      ),
                    )}
                  </div>
                </Panel>
              </Reveal>
            )}
          </Zone>

          <Zone
            icon={ShieldCheck}
            tone="violet"
            title="Is the test fair?"
            note="Checked by the platform, not by an AI: no answer may leak into the models."
          >
            {underWay && !confirmed.length ? (
              <Blueprint title="Checks on the test">
                <ChecksGhost />
              </Blueprint>
            ) : (
              <LeakChecks state={state} contents={contents} part="sealed" />
            )}
          </Zone>
        </>
      )}
    </div>
  );
}
