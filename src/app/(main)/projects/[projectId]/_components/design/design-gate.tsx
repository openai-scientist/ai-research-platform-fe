"use client";

import { useCallback, useEffect, useState } from "react";

import { cn } from "cn";
import { ArrowRight } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import type { Decisions, Design } from "@/lib/api/services/fetch-design";

import { AskButton } from "./design-ask";
import { DecisionsStep, type Draft, InputsStep, metricOptions, proposalWhy, proposer } from "./design-decisions";
import {
  type Ask,
  acceptedIn,
  asks,
  gateAnswer,
  gatesOf,
  gateView,
  type PlanGate,
  sizeGate,
  waitingGates,
  withOnlyLevel,
  withProposedSize,
} from "./design-gate-queue";
import { metricMeaning, words } from "./design-labels";
import { type Build, MechanismForm, SubgroupForm } from "./design-stream";

type Standard = Parameters<typeof DecisionsStep>[0]["standard"];

export const GATE_TITLE_ID = "design-gate-title";

/**
 * The gate of the plan: which decision it is, whether it shows, and what was typed in it. Held by the screen,
 * so a hidden gate and a change of step or tab lose nothing.
 */
export function useDesignGate({
  design,
  builds,
  editable,
  onStep,
}: {
  design: Design;
  builds: Build[];
  editable: boolean;
  /** The step that builds the plan is on screen. */
  onStep: boolean;
}) {
  const build = builds.findLast((b) => b.done);
  const asked = waitingGates(build, design.decisions);
  const size = build ? sizeGate(design, asked) : null;
  const queue = size ? [...asked, size] : asked;
  const [requested, setRequested] = useState<string | null>(null);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [revealed, setRevealed] = useState(false);
  const [typed, setTyped] = useState<Partial<Decisions>>({});
  const view = gateView({
    editable,
    queue,
    all: size ? [...gatesOf(build).filter((g) => g.field !== size.field), size] : gatesOf(build),
    requested,
    hidden,
    arrived: onStep && revealed,
  });
  // nothing left to decide: the next gate, of a later build, opens only where the plan is built
  const settled = Boolean(build) && queue.length === 0;
  useEffect(() => {
    if (settled) setRequested((r) => (r === "subgroups" ? r : null));
  }, [settled]);

  const onRevealed = useCallback(() => setRevealed(true), []);

  return {
    ...view,
    waiting: editable ? queue.length : 0,
    typed,
    type: (patch: Partial<Decisions>) => setTyped((x) => ({ ...x, ...patch })),
    /** Open the gate, on this decision or on the first that waits. */
    review: (field?: string) => {
      const next = field ?? view.gate?.field;
      if (next) setRequested(next);
    },
    setOpen: (open: boolean) => {
      const field = view.gate?.field;
      if (!field) return;
      if (open) return setRequested(field);
      setRequested(null);
      setHidden((x) => new Set([...x, field]));
    },
    onRevealed,
    saved: () => {
      setTyped({});
      setRequested((r) => (r === "subgroups" ? null : r));
    },
  };
}

function MetricChoices({
  design,
  standard,
  value,
  onChange,
}: {
  design: Design;
  standard: Standard;
  value: string;
  onChange(metric: string): void;
}) {
  const { offered, locked } = metricOptions(design, standard);
  const proposal = design.suggestions.find((s) => s.field === "primary_metric");
  return (
    <div className="flex flex-col gap-3">
      <RadioGroup aria-label="The one metric that decides" value={value} onValueChange={onChange} className="gap-2">
        {offered.map((m) => {
          const recommended = String(proposal?.value) === m;
          return (
            <label
              key={m}
              htmlFor={`gate-metric-${m}`}
              className="flex cursor-pointer items-start gap-3 rounded-xl p-3 ring-1 ring-foreground/10 hover:bg-muted/50 has-[[data-state=checked]]:bg-foreground/[0.04] has-[[data-state=checked]]:ring-foreground/50"
            >
              <RadioGroupItem value={m} id={`gate-metric-${m}`} className="mt-0.5" />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-2 font-medium text-sm">
                  {words(m)}
                  {recommended && <Badge variant="secondary">Recommended</Badge>}
                </span>
                {metricMeaning(m, design.decisions?.outcome) && (
                  <span className="text-muted-foreground text-xs leading-relaxed">
                    {metricMeaning(m, design.decisions?.outcome)}
                  </span>
                )}
                {recommended && proposal && (
                  <span className="text-muted-foreground text-xs leading-relaxed">
                    {proposer(proposal.by)} proposes it{proposal.why ? `: ${proposalWhy(proposal.why)}` : "."}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </RadioGroup>
      {locked.length > 0 && (
        <ul className="flex flex-col gap-1 text-muted-foreground text-xs leading-relaxed">
          {locked.map(([m, why]) => (
            <li key={m}>
              <span className="font-medium">{words(m)} is not offered:</span> {why}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function GateFields({
  ask,
  design,
  standard,
  draft,
  type,
}: {
  ask: Ask | null;
  design: Design;
  standard: Standard;
  draft: Draft;
  type(patch: Partial<Decisions>): void;
}) {
  const setDraft = (next: Draft | ((d: Draft) => Draft)) => {
    const value = typeof next === "function" ? next(draft) : next;
    const before = draft.decisions as unknown as Record<string, unknown>;
    type(Object.fromEntries(Object.entries(value.decisions).filter(([k, v]) => before[k] !== v)));
  };
  if (ask === "metric")
    return (
      <MetricChoices
        design={design}
        standard={standard}
        value={draft.decisions.primary_metric ?? ""}
        onChange={(m) => type({ primary_metric: m })}
      />
    );
  if (ask === "mechanism") return <MechanismForm draft={draft} set={type} />;
  if (ask === "subgroups") return <SubgroupForm design={design} draft={draft} set={type} />;
  if (ask === "level") return <InputsStep design={design} draft={draft} setDraft={setDraft} editable facts={false} />;
  if (!ask) return null;
  return <DecisionsStep design={design} standard={standard} draft={draft} setDraft={setDraft} editable only={ask} />;
}

/** The body of the sheet: what is missing, the smallest form that settles it, and saving. */
export function DesignGateBody({
  design,
  standard,
  gate,
  typed,
  type,
  saving,
  onSave,
  onRest,
}: {
  design: Design;
  standard: Standard;
  gate: PlanGate;
  typed: Partial<Decisions>;
  type(patch: Partial<Decisions>): void;
  saving: boolean;
  onSave(draft: Draft): void;
  /** Change what this part of the plan already holds. Absent when no part holds the decision. */
  onRest?: () => void;
}) {
  const ask = asks(gate);
  const given = withOnlyLevel(ask, withProposedSize(design, ask, typed));
  const draft: Draft = { decisions: gateAnswer(design, given), accepted: acceptedIn(design, given) };
  const changed = JSON.stringify(draft.decisions) !== JSON.stringify(gateAnswer(design, {}));
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-2">
            <h3 id={GATE_TITLE_ID} tabIndex={-1} className="min-w-0 flex-1 font-medium text-sm outline-none">
              {gate.message}
            </h3>
            <AskButton
              focus={{ kind: "part", label: `The decision: ${gate.field}`, text: gate.message }}
              text={`Help me with this decision of my plan: ${gate.message} What should I consider, with an example on my data?`}
            />
          </div>
          <GateFields ask={ask} design={design} standard={standard} draft={draft} type={type} />
          {!ask && <p className="text-muted-foreground text-sm">This one is settled in its part of the plan.</p>}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-4 gap-y-2 border-t px-4 py-2.5">
        {onRest && (
          <Button variant="link" className={cn("h-auto px-0 text-muted-foreground", ask && "mr-auto")} onClick={onRest}>
            Change the rest of this part
          </Button>
        )}
        {ask && (
          <Button disabled={saving || !changed} onClick={() => onSave(draft)}>
            {saving ? "Building again…" : "Save and build again"}
            {!saving && <ArrowRight data-icon="inline-end" />}
          </Button>
        )}
      </div>
    </>
  );
}
