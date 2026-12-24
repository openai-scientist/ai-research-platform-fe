"use client";

import { type FormEvent, useState } from "react";

import { useMutation } from "@tanstack/react-query";
import { LockOpen } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { showApiError } from "@/hooks/use-api";
import { useMembersQuery } from "@/hooks/use-members-query";
import { fetchExecution } from "@/lib/api/services/fetch-execution";

import {
  byHypothesis,
  comparisons,
  developmentDone,
  inSentence,
  intervalName,
  keptAside,
  metricOf,
  plain,
  sharedEdges,
  verdict,
} from "../execution-model";
import { HypothesisGroup } from "../hypothesis-group";
import { IntervalPlot } from "../interval-plot";
import { Note, Panel, when } from "../step-parts";
import { RunRows } from "./run-rows";
import type { StepProps } from "./step-props";

const warningText = (warning: unknown) => {
  if (typeof warning === "string") return plain(warning);
  const said = warning as { message?: string; text?: string; why?: string };
  return plain(said.message ?? said.text ?? said.why ?? "");
};

/** Opening the rows kept aside: what it means before, what it found after. */
export function ConfirmStep({ openedBy, ...props }: StepProps & { openedBy: string | null }) {
  const { projectId, workspaceId, runId, state, contents, canWrite, refresh } = props;
  const [reason, setReason] = useState("");
  const kept = keptAside(state);
  const rows = kept.rows;
  const seal = state.seal;
  const members = useMembersQuery(projectId, { limit: 100, status: "active" }, { enabled: Boolean(openedBy) });
  const person = members.data?.data.find((m) => m.user_id === openedBy);

  const open = useMutation({
    mutationFn: () => fetchExecution.openSeal(projectId, workspaceId, runId, reason.trim()),
    onSuccess: () => toast.success(`${rows} rows kept aside opened.`),
    onError: showApiError,
    onSettled: refresh,
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    const length = reason.trim().length;
    if (length < 10) return void toast.error("Say why in at least 10 characters.");
    if (length > 4000) return void toast.error("Keep the reason under 4000 characters.");
    open.mutate();
  }

  if (!state.family?.confirms.length)
    return (
      <Panel title="Nothing to confirm">
        <p className="text-muted-foreground text-sm">
          The locked plan does not ask for a test on rows kept aside. Its results stay a lead.
          {kept.openedBefore && rows > 0 && ` The ${rows} rows kept aside were opened before, in earlier work.`}
        </p>
      </Panel>
    );

  const warnings = state.seal_warnings.map(warningText).filter(Boolean);
  const confirmed = comparisons(state, contents).filter((c) => c.confirmation);
  const edges = sharedEdges(
    confirmed.map((c) => ({
      metric: c.metric,
      margin: c.margin,
      values: [c.confirmation?.decision?.estimate, ...(c.confirmation?.decision?.interval ?? [])],
    })),
  );
  return (
    <>
      {!seal ? (
        <Panel title={`Open the ${rows} rows kept aside`}>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              [
                "What it means",
                kept.openedBefore
                  ? `These ${rows} rows were opened before. The locked models are run on them, which is not new confirmation.`
                  : `Nobody has looked at these ${rows} rows. The locked models are now tested on them.`,
              ],
              kept.openedBefore
                ? ["It is recorded", "Opening them in this run is written down with your reason."]
                : ["It happens once", "Once opened, they can never again count as unseen for this claim."],
              [
                "What follows",
                "The confirmation runs start by themselves, then the results are read by the locked rules.",
              ],
            ].map(([title, text]) => (
              <div key={title} className="rounded-xl bg-muted/45 p-3">
                <p className="font-medium text-sm">{title}</p>
                <p className="mt-1 text-muted-foreground text-xs leading-relaxed">{text}</p>
              </div>
            ))}
          </div>
          {warnings.map((text) => (
            <Note key={text} tone="warn">
              {text}
            </Note>
          ))}
          {!developmentDone(state) ? (
            <Note>This opens when every development run is done and its code check has passed.</Note>
          ) : canWrite ? (
            <form onSubmit={submit} noValidate>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="seal-reason">Why open them now?</FieldLabel>
                  <Textarea
                    id="seal-reason"
                    rows={3}
                    value={reason}
                    maxLength={4000}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="The plan is final and the development runs passed their checks."
                  />
                  <FieldDescription>At least 10 characters. It is recorded with your name.</FieldDescription>
                </Field>
                <Button type="submit" className="self-start" disabled={open.isPending}>
                  <LockOpen data-icon="inline-start" />
                  {open.isPending ? "Opening…" : `Open the ${rows} rows, once`}
                </Button>
              </FieldGroup>
            </form>
          ) : (
            <Note>Waiting for a researcher to open them.</Note>
          )}
        </Panel>
      ) : (
        <>
          <Panel title={`The ${rows} rows kept aside were opened`}>
            {seal.opened_before && (
              <Note tone="warn">
                These rows had been opened before, so this result does not count as new confirmation.
              </Note>
            )}
            <blockquote className="border-l-2 pl-3 text-sm">{seal.reason}</blockquote>
            <p className="text-muted-foreground text-xs">
              Opened {person ? `by ${person.display_name || person.email}, ` : ""}
              {when(seal.at)}
            </p>
          </Panel>
          <RunRows {...props} part="sealed" />
          {confirmed.length > 0 && (
            <Panel
              title="Results on the rows kept aside"
              note={
                seal.opened_before
                  ? "Not new confirmation: see above."
                  : "These test the comparisons locked in the plan."
              }
            >
              {byHypothesis(confirmed, (c) => c.id.split("/")[0], state.family?.members ?? [], contents).map(
                (group) => (
                  <HypothesisGroup key={group.tag ?? "all"} tag={group.tag} title={group.title}>
                    {group.items.map((c) => {
                      const reading = c.confirmation;
                      const d = reading?.decision;
                      return (
                        reading && (
                          <div key={c.id} className="flex flex-col gap-2">
                            <p className="font-medium text-sm">{verdict(c, reading)}</p>
                            {d && d.estimate !== null && (
                              <>
                                <IntervalPlot
                                  rows={[
                                    {
                                      label: `${c.compared} against ${inSentence(c.reference)}`,
                                      estimate: d.estimate,
                                      low: d.interval?.[0] ?? null,
                                      high: d.interval?.[1] ?? null,
                                    },
                                  ]}
                                  margin={c.margin}
                                  edge={edges.get(c.metric)}
                                  unit={metricOf(c.metric).short}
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
                  </HypothesisGroup>
                ),
              )}
            </Panel>
          )}
        </>
      )}
    </>
  );
}
