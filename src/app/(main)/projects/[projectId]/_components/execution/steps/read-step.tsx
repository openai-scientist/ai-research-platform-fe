"use client";

import { type FormEvent, useState } from "react";

import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { showApiError } from "@/hooks/use-api";
import { type ExecutionDesign, type Fork, fetchExecution, type Review } from "@/lib/api/services/fetch-execution";

import {
  byHypothesis,
  type Comparison,
  comparisons,
  hypothesisTag,
  inSentence,
  intervalName,
  itemText,
  memberName,
  memberTitle,
  metricOf,
  plain,
  sharedEdges,
  signed,
  verdict,
} from "../execution-model";
import { HypothesisGroup } from "../hypothesis-group";
import { IntervalPlot, type IntervalRow } from "../interval-plot";
import { Chip, Note, Panel, when } from "../step-parts";
import type { StepProps } from "./step-props";

function ComparisonCard({ c, openedBefore, edge }: { c: Comparison; openedBefore: boolean; edge?: number }) {
  const main = c.confirmation ?? c.lead;
  if (!main) return null;
  const metric = metricOf(c.metric);
  const rows: IntervalRow[] = [];
  for (const [reading, label, faint] of [
    [c.confirmation, "On the rows kept aside", false],
    [c.lead, "On the development rows (a lead)", true],
  ] as const) {
    const d = reading?.decision;
    if (d && d.estimate !== null)
      rows.push({ label, estimate: d.estimate, low: d.interval?.[0] ?? null, high: d.interval?.[1] ?? null, faint });
  }
  const confirmed = Boolean(c.confirmation) && !openedBefore;
  return (
    <Panel
      title={`${c.compared} against ${inSentence(c.reference)}`}
      aside={<Chip tone={confirmed ? "emerald" : "muted"}>{confirmed ? "Confirmed test" : "A lead, not proof"}</Chip>}
    >
      <p className="text-sm leading-relaxed">{verdict(c, main)}</p>
      {rows.length > 0 && <IntervalPlot rows={rows} margin={c.margin} unit={metric.short} edge={edge} />}
      <p className="text-muted-foreground text-xs">
        {rows.length > 0 && `Dot: the difference. Bar: its ${intervalName(main.decision?.alpha)}. `}
        {metric.short} is {metric.meaning}.
      </p>
    </Panel>
  );
}

function ForkCheck({ f, design }: { f: Fork; design: ExecutionDesign | undefined }) {
  const interval = f.decision?.interval;
  const unit = metricOf(design?.metric ?? "").short;
  const noMargin = f.decision?.conclusion === "better_size_unclear" && !design?.rule.smallest_difference;
  return (
    <li className="flex flex-col gap-1 rounded-xl bg-muted/45 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium text-sm first-letter:uppercase">
          {f.name}
          <span className="ml-1.5 font-normal text-muted-foreground text-xs">
            {f.part === "sealed" ? "rows kept aside" : "development rows"}
          </span>
        </p>
        {f.holds !== null && (
          <Chip tone={f.holds ? "emerald" : "amber"}>{f.holds ? "Finding holds" : "Finding changes"}</Chip>
        )}
      </div>
      {f.item && <p className="text-muted-foreground text-xs">{itemText(f.item, [design])}</p>}
      {f.decision?.estimate != null && (
        <p className="text-xs tabular-nums">
          {noMargin ? "Better (the plan sets no smallest difference that matters)" : f.decision.text}: difference{" "}
          {signed(f.decision.estimate)} in {unit}
          {interval && ` (${intervalName(f.decision.alpha)} ${signed(interval[0])} to ${signed(interval[1])})`}
        </p>
      )}
      {f.why && <p className="text-muted-foreground text-xs">{itemText(f.why, [design])}</p>}
    </li>
  );
}

function ReviewPoints({ reviews, designs }: { reviews: Review[]; designs: readonly ExecutionDesign[] }) {
  const points = reviews.flatMap((r) => r.points);
  if (!points.length) return null;
  const took = {
    draft: "Answered in the draft",
    analysis: "Checked by a further analysis",
    request: "Sent back to Design",
  };
  return (
    <Panel title="What the reviewer raised" note="A second model read the work and looked for mistakes.">
      <ol className="flex flex-col gap-2">
        {points.map((point, i) => (
          <li key={point.id} className="flex gap-3 rounded-xl bg-muted/45 p-3">
            <span className="font-semibold text-muted-foreground text-xs tabular-nums">{i + 1}</span>
            <div className="min-w-0">
              <p className="text-sm leading-relaxed">{itemText(point.text, designs)}</p>
              <p className="mt-1 text-muted-foreground text-xs">
                {point.taken_up_by.length
                  ? [...new Set(point.taken_up_by.map((t) => took[t.kind as keyof typeof took] ?? "Taken up"))].join(
                      " · ",
                    )
                  : "Not taken up: weigh it yourself."}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

function Conclusion({
  member,
  title,
  name,
  props,
}: {
  member: string;
  title: string;
  /** The short name, for the toast. */
  name: string;
  props: StepProps;
}) {
  const { projectId, workspaceId, runId, state, canWrite, refresh } = props;
  const saved = state.conclusions[member];
  const designs = props.contents?.designs ?? [];
  const draft = state.drafts[member]?.text;
  const [text, setText] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const value = text ?? saved?.text ?? "";

  const save = useMutation({
    mutationFn: () => fetchExecution.conclude(projectId, workspaceId, runId, member, value.trim()),
    onSuccess: async () => {
      toast.success("Conclusion saved.", { description: name });
      await refresh();
      setEditing(false);
      setText(null);
    },
    onError: showApiError,
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    const length = value.trim().length;
    if (length < 10) return void toast.error("Write at least 10 characters.");
    if (length > 8000) return void toast.error("Keep the conclusion under 8000 characters.");
    save.mutate();
  }
  const writing = canWrite && (!saved || editing);
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-muted/45 p-3">
      <p className="font-medium text-sm">{title}</p>
      {draft && (
        <details className="text-sm" open={!saved}>
          <summary className="cursor-pointer text-muted-foreground text-xs">Draft by the assistant</summary>
          <p className="mt-1 whitespace-pre-wrap border-l-2 pl-3 leading-relaxed">{itemText(draft, designs)}</p>
        </details>
      )}
      {writing ? (
        <form onSubmit={submit} noValidate>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`conclusion-${member}`}>Your conclusion</FieldLabel>
              <Textarea
                id={`conclusion-${member}`}
                rows={6}
                value={value}
                maxLength={8000}
                className="bg-background"
                onChange={(e) => setText(e.target.value)}
                placeholder="What do these results mean for this hypothesis, and what do they not show?"
              />
              <FieldDescription>In your words. It goes into the package under your name.</FieldDescription>
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" disabled={save.isPending}>
                {save.isPending ? "Saving…" : "Save conclusion"}
              </Button>
              {draft && (
                <Button type="button" size="sm" variant="outline" onClick={() => setText(itemText(draft, designs))}>
                  Use the draft
                </Button>
              )}
              {saved && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setEditing(false);
                    setText(null);
                  }}
                >
                  Cancel
                </Button>
              )}
            </div>
          </FieldGroup>
        </form>
      ) : saved ? (
        <div className="flex flex-col items-start gap-2">
          <p className="whitespace-pre-wrap text-sm leading-relaxed">{saved.text}</p>
          {canWrite && (
            <Button size="xs" variant="outline" onClick={() => setEditing(true)}>
              Edit conclusion
            </Button>
          )}
        </div>
      ) : (
        <p className="text-muted-foreground text-sm">No conclusion was written.</p>
      )}
    </div>
  );
}

/** The findings of the locked rules, what was checked besides, and the researcher's conclusion. */
export function ReadStep(props: StepProps) {
  const { state, contents } = props;
  if (!state.reading)
    return (
      <Panel title="No results to read yet">
        <p className="text-muted-foreground text-sm">
          The platform reads the results by the locked rules once every run is in
          {state.family?.confirms.length && !state.seal ? ", including the runs on the rows kept aside" : ""}.
        </p>
      </Panel>
    );
  const forks = state.reading.forks;
  const designs = contents?.designs ?? [];
  const read = comparisons(state, contents);
  const edges = sharedEdges(
    read.map((c) => ({
      metric: c.metric,
      margin: c.margin,
      values: [c.confirmation, c.lead].flatMap((r) => [r?.decision?.estimate, ...(r?.decision?.interval ?? [])]),
    })),
  );
  const members = state.family?.members ?? [];
  return (
    <>
      {byHypothesis(read, (c) => c.id.split("/")[0], members, contents).map((group) => (
        <HypothesisGroup key={group.tag ?? "all"} tag={group.tag} title={group.title}>
          {group.items.map((c) => (
            <ComparisonCard
              key={c.id}
              c={c}
              openedBefore={Boolean(state.seal?.opened_before)}
              edge={edges.get(c.metric)}
            />
          ))}
        </HypothesisGroup>
      ))}

      {forks.length > 0 && (
        <Panel title="Extra checks the plan asked for" note="Locked before the results: does the finding survive them?">
          {byHypothesis(forks, (f) => f.design, members, contents).map((group) => (
            <HypothesisGroup key={group.tag ?? "all"} tag={group.tag} title={group.title}>
              <ul className="flex flex-col gap-2">
                {group.items.map((f) => (
                  <ForkCheck
                    key={`${f.design}-${f.part}-${f.fork}-${f.item}`}
                    f={f}
                    design={designs.find((d) => d.design === f.design)}
                  />
                ))}
              </ul>
            </HypothesisGroup>
          ))}
        </Panel>
      )}

      {state.analyses.length > 0 && (
        <Panel
          title="The assistant's own analyses"
          note="Chosen after seeing results, so they explore. They do not test or confirm anything."
          className="border border-dashed bg-muted/20 ring-0"
        >
          <ul className="flex flex-col gap-2">
            {state.analyses.map((a) => (
              <li key={a.seq} className="rounded-xl bg-muted/45 p-3">
                <details>
                  <summary className="cursor-pointer text-sm leading-relaxed">{plain(a.purpose)}</summary>
                  <div className="mt-2 flex flex-col gap-1.5 text-xs">
                    {a.failure ? <p className="text-rose-700 dark:text-rose-300">This analysis failed.</p> : null}
                    {a.result?.items?.map((item) => (
                      <p key={item.label} className="flex flex-wrap justify-between gap-x-3 tabular-nums">
                        <span className="min-w-0 text-muted-foreground">{itemText(item.label, designs)}</span>
                        <span>
                          {item.estimate === null ? "–" : item.estimate.toFixed(2)}
                          {item.low != null &&
                            item.high != null &&
                            ` (${item.low.toFixed(2)} to ${item.high.toFixed(2)})`}
                        </span>
                      </p>
                    ))}
                    {a.result?.notes && <p className="text-muted-foreground">{plain(a.result.notes)}</p>}
                    <p className="text-muted-foreground">
                      {a.part === "sealed" ? "Rows kept aside" : "Development rows"} · {when(a.at)}
                    </p>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {(state.deviations.length > 0 || state.requests.length > 0) && (
        <Panel title="Departures from the plan and requests">
          {state.deviations.map((d) => (
            <Note key={`${d.design}-${d.at}`} tone="warn">
              <b className="font-medium">Departed from the plan:</b> {plain(d.what)} {plain(d.why)}
            </Note>
          ))}
          {state.requests.map((r) => (
            <Note key={r.at}>
              <b className="font-medium">Asked of {r.to === "design" ? "Design" : r.to}:</b> {plain(r.what)}
            </Note>
          ))}
        </Panel>
      )}

      <ReviewPoints reviews={state.reviews} designs={designs} />

      <Panel title="Your conclusion" note="One for each hypothesis. Writing again replaces it.">
        <Note tone="warn">
          Before you write, check whether the comparisons above answer this hypothesis. A locked plan can compare models
          without testing what the hypothesis claims.
        </Note>
        {members.map((m) => (
          <Conclusion
            key={m.member}
            member={m.member}
            title={[hypothesisTag(m.design_id, members, contents), memberTitle(m, contents).replace(/^H\d+:\s*/, "")]
              .filter(Boolean)
              .join(" · ")}
            name={memberName(m, members, contents)}
            props={props}
          />
        ))}
      </Panel>
    </>
  );
}
