"use client";

import { Lock, LockOpen } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useMembersQuery } from "@/hooks/use-members-query";

import { initialKey, SEAL_KEY } from "../execution-gate-queue";
import {
  byHypothesis,
  comparisons,
  developmentDone,
  inSentence,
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
import { LOG_MS, Reveal, useArrival } from "../live";
import { Chip, Note, Panel, verdictMeta, when } from "../step-parts";
import { BeforeOpening } from "./before-opening";
import { RunRows } from "./run-rows";
import type { StepProps } from "./step-props";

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
  const next = missingInitial(state)[0];
  const warnings = state.seal_warnings.map(warningText).filter(Boolean);
  const edges = sharedEdges(
    confirmed.map((c) => ({
      metric: c.metric,
      margin: c.margin,
      values: [c.confirmation?.decision?.estimate, ...(c.confirmation?.decision?.interval ?? [])],
    })),
  );

  const rules = [
    {
      step: "01 · What it means",
      accent: "text-teal-800 dark:text-teal-300",
      text: kept.openedBefore
        ? `These ${rows} rows were opened before. The locked models are run on them, which is not new confirmation.`
        : `Nobody has looked at these ${rows} rows. The locked models are now tested on them.`,
    },
    kept.openedBefore
      ? {
          step: "02 · It is recorded",
          accent: "text-amber-800 dark:text-amber-300",
          text: "Opening them in this run is written down with your reason.",
        }
      : {
          step: "02 · It happens once",
          accent: "text-amber-800 dark:text-amber-300",
          text: "Once opened, they can never again count as unseen for this claim.",
        },
    {
      step: "03 · What follows",
      accent: "text-sky-800 dark:text-sky-300",
      text: "The confirmation runs start by themselves, then the results are read by the locked rules.",
    },
  ];

  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      {!seal ? (
        <Panel
          title={`Open the ${rows} rows kept aside`}
          note="One-time unsealing of held-out confirmation data."
          aside={
            <Chip tone="amber">
              <Lock className="size-3" aria-hidden />
              {kept.openedBefore ? "Opened before" : `Sealed · ${rows.toLocaleString("en-US")} rows`}
            </Chip>
          }
        >
          <div className="grid @xl:grid-cols-3 grid-cols-1 gap-3">
            {rules.map((rule) => (
              <div
                key={rule.step}
                className="flex flex-col gap-1.5 rounded-xl border border-border/75 bg-muted/20 p-3.5"
              >
                <span className={`font-medium font-mono text-[10px] uppercase tracking-wider ${rule.accent}`}>
                  {rule.step}
                </span>
                <p className="text-foreground/90 text-xs leading-relaxed">{rule.text}</p>
              </div>
            ))}
          </div>

          <BeforeOpening state={state} contents={contents} />
          {warnings.map((text) => (
            <Note key={text} tone="warn">
              {text}
            </Note>
          ))}

          {stopped && (
            <Note>
              You concluded with these rows closed, so the result is a lead, not confirmed. Your conclusion is in Read
              the results.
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
      ) : (
        <>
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
            <div className="border-teal-600/75 border-l-2 pl-3.5 dark:border-teal-400/75">
              <div className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">
                Recorded reason
              </div>
              <blockquote className="font-(family-name:--font-lora) mt-1 text-[15px] text-foreground leading-relaxed">
                {seal.reason}
              </blockquote>
            </div>
            <p className="text-muted-foreground text-xs">
              Opened {person ? `by ${person.display_name || person.email} · ` : ""}
              {when(seal.at)}
            </p>
          </Panel>

          <RunRows {...props} part="sealed" arrival={arrival} />

          {confirmed.length > 0 && (
            <Reveal play={arrival.play} after={LOG_MS}>
              <Panel
                title="Results on the rows kept aside"
                note={
                  seal.opened_before
                    ? "Not new confirmation: see above."
                    : "These test the comparisons locked in the plan."
                }
                aside={
                  <Chip tone={seal.opened_before ? "amber" : "emerald"}>
                    {seal.opened_before ? "Not new confirmation" : "Confirmed test"}
                  </Chip>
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
                            const meta = verdictMeta(d?.conclusion);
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
                                            label: `${c.compared} against ${inSentence(c.reference)}`,
                                            estimate: d.estimate,
                                            low: d.interval?.[0] ?? null,
                                            high: d.interval?.[1] ?? null,
                                            tone: meta.plotTone,
                                          },
                                        ]}
                                        margin={c.margin}
                                        edge={edges.get(c.metric)}
                                        unit={metricOf(c.metric).short}
                                        higherIsBetter={c.higherIsBetter}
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
        </>
      )}
    </div>
  );
}
