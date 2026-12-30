"use client";

import { type FormEvent, type ReactNode, useState } from "react";

import { useMutation } from "@tanstack/react-query";
import { Check, LockOpen } from "lucide-react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import { RunAnswerNotice, useRunAnswerGate } from "@/components/run-answer-gate";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { showApiError } from "@/hooks/use-api";
import { fetchExecution, type PhaseKey } from "@/lib/api/services/fetch-execution";

import { DecisionGateFrame } from "../../workspaces/_components/decision-gate-frame";
import { ActorAvatar } from "../design/design-agents";
import {
  conclusionKey,
  DEVIATION_KEY,
  decisionView,
  type ExecutionDecision,
  type GateMemory,
  initialKey,
} from "./execution-gate-queue";
import {
  hypothesisTag,
  isEstimate,
  itemText,
  keptAside,
  memberName,
  memberTitle,
  missingConclusions,
  missingInitial,
  warningText,
} from "./execution-model";
import type { DraftedAnswer } from "./round-two";
import { RoundTwoReasons } from "./round-two-reasons";
import { isWhole, opening } from "./short-text";
import { Note } from "./step-parts";
import { BeforeOpening } from "./steps/before-opening";
import type { StepProps } from "./steps/step-props";

const TITLE_ID = "execution-gate-title";
const NOTHING: GateMemory = { requested: null, hidden: new Set(), declined: new Set() };

/** The decisions of a run, one gate for all. What was typed is kept while the gate is hidden or a step changes. */
export function useExecutionGate(canWrite: boolean) {
  const [memory, setMemory] = useState(NOTHING);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const type = (key: string, text: string | null) =>
    setTyped(({ [key]: _old, ...rest }) => (text === null ? rest : { ...rest, [key]: text }));

  return {
    view: (state: StepProps["state"], active: PhaseKey) =>
      canWrite ? decisionView(state, active, memory) : { decision: null, open: false, count: undefined },
    typed,
    type,
    review: (key: string) => setMemory((m) => ({ ...m, requested: key })),
    setOpen: (key: string, open: boolean) =>
      setMemory((m) => ({
        ...m,
        requested: open ? key : null,
        hidden: open ? m.hidden : new Set([...m.hidden, key]),
      })),
    decline: (key: string) => setMemory((m) => ({ ...m, requested: null, declined: new Set([...m.declined, key]) })),
    /** Answered: forget what was typed, and go to `next` when one more waits. */
    done: (key: string, next: string | null = null) => {
      type(key, null);
      setMemory((m) => ({ ...m, requested: next }));
    },
  };
}
export type ExecutionGateControls = ReturnType<typeof useExecutionGate>;

function GateForm({
  title,
  note,
  children,
  footer,
  onSubmit,
}: {
  title: string;
  note: string;
  children: ReactNode;
  /** Its buttons, the main one last: it stands at the right. */
  footer: ReactNode;
  onSubmit(): void;
}) {
  return (
    <form
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        onSubmit();
      }}
      noValidate
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="@container flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 py-3">
        <div>
          <h3 id={TITLE_ID} tabIndex={-1} className="font-medium text-sm outline-none [overflow-wrap:anywhere]">
            {title}
          </h3>
          <p className="mt-0.5 text-muted-foreground text-xs leading-relaxed">{note}</p>
        </div>
        {children}
        <RunAnswerNotice />
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t px-4 py-2.5">{footer}</div>
    </form>
  );
}

interface BodyProps {
  props: StepProps;
  gate: ExecutionGateControls;
  decision: ExecutionDecision;
}

function SealBody({ props, gate, decision }: BodyProps) {
  const { projectId, workspaceId, runId, state, contents, refresh } = props;
  const { rows, openedBefore } = keptAside(state);
  const reason = gate.typed[decision.key] ?? "";
  const { confirm } = useRunAnswerGate();
  const count = rows.toLocaleString("en-US");
  const first = missingInitial(state)[0];
  const open = useMutation({
    mutationFn: () => fetchExecution.openSeal(projectId, workspaceId, runId, reason.trim()),
    onSuccess: async () => {
      toast.success(`${count} rows kept aside opened.`);
      await refresh();
      gate.done(decision.key);
    },
    // it may have opened all the same: ask the server
    onError: (error) => {
      showApiError(error);
      void refresh();
    },
  });
  async function submit() {
    const length = reason.trim().length;
    if (length < 10) return void toast.error("Say why in at least 10 characters.");
    if (length > 4000) return void toast.error("Keep the reason under 4000 characters.");
    if (await confirm(`your reason, opening the ${count} rows kept aside`, { sealed: true })) open.mutate();
  }
  return (
    <GateForm
      title={`Open the ${count} rows kept aside?`}
      note={
        openedBefore
          ? "They were opened before, so what they show is not new confirmation. The tests start by themselves."
          : "This happens once: after it, they can never again count as unseen. The tests start by themselves."
      }
      onSubmit={() => void submit()}
      footer={
        <>
          {first && (
            <Button
              type="button"
              variant="ghost"
              disabled={open.isPending}
              onClick={() => gate.review(initialKey(first.member))}
            >
              Conclude without them
            </Button>
          )}
          <Button type="submit" disabled={open.isPending}>
            <LockOpen data-icon="inline-start" /> {open.isPending ? "Opening…" : `Open the ${count} rows`}
          </Button>
        </>
      }
    >
      <BeforeOpening state={state} contents={contents} />
      {state.seal_warnings
        .map(warningText)
        .filter(Boolean)
        .map((text) => (
          <Note key={text} tone="warn">
            {text}
          </Note>
        ))}
      <Field>
        <FieldLabel htmlFor="seal-reason">Why open them now?</FieldLabel>
        <Textarea
          id="seal-reason"
          rows={3}
          value={reason}
          maxLength={4000}
          onChange={(e) => gate.type(decision.key, e.target.value)}
          placeholder="The plan is final and the development runs passed their checks."
        />
        <FieldDescription>At least 10 characters. It is recorded with your name.</FieldDescription>
      </Field>
    </GateForm>
  );
}

/** What the assistant would write: its answer first, the caveats behind it one click away. */
function Draft({ text }: { text: string }) {
  const [whole, setWhole] = useState(false);
  const short = opening(text);
  const more = !isWhole(text, short);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-h-7 items-center gap-2 text-muted-foreground text-xs">
        <ActorAvatar actor="assistant" size="sm" />
        <span className="flex-1">The assistant's draft</span>
        {more && (
          <Button type="button" size="xs" variant="outline" aria-expanded={whole} onClick={() => setWhole(!whole)}>
            {whole ? "Show less" : "Read all of it"}
          </Button>
        )}
      </div>
      <p className="whitespace-pre-wrap border-sky-500/70 border-l-2 bg-sky-500/[0.04] py-2 pr-3 pl-3.5 text-foreground/90 text-sm leading-relaxed [overflow-wrap:anywhere] dark:border-sky-400/70">
        {whole ? text : short}
      </p>
    </div>
  );
}

function ConclusionBody({
  props,
  gate,
  decision,
  member: id,
  early = false,
}: BodyProps & {
  member: string;
  /** The rows kept aside stay closed: a first conclusion, not a confirmed one. */
  early?: boolean;
}) {
  const { projectId, workspaceId, runId, state, contents, refresh } = props;
  const members = state.family?.members ?? [];
  const member = members.find((m) => m.member === id);
  const tag = member ? hypothesisTag(member.design_id, members, contents) : null;
  const name = member ? memberName(member, members, contents) : "Hypothesis";
  const saved = (early ? state.initial : state.conclusions)[id]?.text;
  const first = early ? undefined : state.initial[id]?.text;
  const kept = keptAside(state).rows.toLocaleString("en-US");
  const said = state.drafts[id]?.text;
  const draft = said && itemText(said, contents?.designs ?? []);
  const value = gate.typed[decision.key] ?? saved ?? "";
  const { confirm } = useRunAnswerGate();
  const save = useMutation({
    mutationFn: () =>
      fetchExecution.conclude(projectId, workspaceId, runId, id, value.trim(), value.trim() === draft?.trim()),
    onSuccess: async () => {
      toast.success(early ? "First conclusion saved." : "Conclusion saved.", { description: name });
      const waiting = early ? missingInitial(state) : missingConclusions(state);
      const next = saved ? undefined : waiting.find((m) => m.member !== id);
      await refresh();
      gate.done(decision.key, next ? (early ? initialKey : conclusionKey)(next.member) : null);
    },
    onError: showApiError,
  });
  async function submit() {
    const length = value.trim().length;
    if (length < 10) return void toast.error("Write at least 10 characters.");
    if (length > 8000) return void toast.error("Keep the conclusion under 8000 characters.");
    if (await confirm(`your conclusion for "${name}"`)) save.mutate();
  }
  return (
    <GateForm
      title={`${tag ? `${tag}: ` : ""}${member ? memberTitle(member, contents).replace(/^H\d+:\s*/, "") : name}`}
      note={
        early
          ? `The ${kept} rows kept aside stay closed, so this is a lead, not a confirmed result. You can still open them later in this run.`
          : isEstimate(contents?.designs.find((d) => d.design === member?.design_id))
            ? "Check first that this number answers what the hypothesis claims."
            : "Check first that the comparisons answer this hypothesis: a plan can compare models without testing what the hypothesis claims."
      }
      onSubmit={() => void submit()}
      footer={
        <>
          {draft && value.trim() !== draft.trim() && (
            <Button type="button" variant="outline" onClick={() => gate.type(decision.key, draft)}>
              Use the draft
            </Button>
          )}
          <Button type="submit" disabled={save.isPending || value.trim() === saved}>
            <Check data-icon="inline-start" /> {save.isPending ? "Saving…" : "Save conclusion"}
          </Button>
        </>
      }
    >
      {first && !saved && (
        <Note>
          <strong className="font-semibold">Your first conclusion, before the rows were opened:</strong> {first}
        </Note>
      )}
      {draft && <Draft text={draft} />}
      <Field>
        <FieldLabel htmlFor="conclusion-text">Your conclusion</FieldLabel>
        <Textarea
          id="conclusion-text"
          rows={5}
          value={value}
          maxLength={8000}
          onChange={(e) => gate.type(decision.key, e.target.value)}
          placeholder={
            early
              ? "What do the development rows suggest, and why stop here?"
              : "What do these results mean for this hypothesis, and what do they not show?"
          }
        />
        <FieldDescription>
          It goes into the package under your name.
          {draft && " A draft you keep unchanged is marked as the assistant's."}
        </FieldDescription>
      </Field>
    </GateForm>
  );
}

const WHY_KEY = "deviation:why";
const DESIGN_KEY = "deviation:design";
const TEST_KEY = "deviation:test";

/** Something was done otherwise than the locked plan says: written down, never undone. */
function DeviationBody({ props, gate, decision }: BodyProps) {
  const { projectId, workspaceId, runId, state, contents, refresh } = props;
  const members = state.family?.members ?? [];
  const design = gate.typed[DESIGN_KEY] ?? (members.length === 1 ? members[0].design_id : "");
  const what = gate.typed[DEVIATION_KEY] ?? "";
  const why = gate.typed[WHY_KEY] ?? "";
  const test = gate.typed[TEST_KEY] ?? "";
  const { confirm } = useRunAnswerGate();
  const save = useMutation({
    mutationFn: () =>
      fetchExecution.deviate(projectId, workspaceId, runId, {
        design,
        what: what.trim(),
        why: why.trim(),
        changes_test: test === "yes",
      }),
    onSuccess: async () => {
      toast.success("Departure from the plan recorded.");
      await refresh();
      for (const key of [WHY_KEY, DESIGN_KEY, TEST_KEY]) gate.type(key, null);
      gate.done(decision.key);
    },
    onError: showApiError,
  });
  async function submit() {
    if (!design) return void toast.error("Choose the hypothesis it is about.");
    if (what.trim().length < 5) return void toast.error("Say what was done differently in at least 5 characters.");
    if (why.trim().length < 20) return void toast.error("Say why in at least 20 characters.");
    if (!test) return void toast.error("Say whether it changes how the hypothesis is tested.");
    if (await confirm("a departure from the locked plan")) save.mutate();
  }
  return (
    <GateForm
      title="What was done differently from the plan?"
      note="The locked plan stays as it is. This is added beside it, in the package, and cannot be removed."
      onSubmit={() => void submit()}
      footer={
        <Button type="submit" disabled={save.isPending}>
          <Check data-icon="inline-start" /> {save.isPending ? "Recording…" : "Record it"}
        </Button>
      }
    >
      {members.length > 1 && (
        <Field>
          <FieldLabel htmlFor="deviation-design">Hypothesis</FieldLabel>
          <Select value={design} onValueChange={(value) => gate.type(DESIGN_KEY, value)}>
            <SelectTrigger id="deviation-design" className="w-full">
              <SelectValue placeholder="Choose one" />
            </SelectTrigger>
            <SelectContent>
              {members.map((m) => (
                <SelectItem key={m.design_id} value={m.design_id}>
                  {memberName(m, members, contents)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      )}
      <Field>
        <FieldLabel htmlFor="deviation-what">What changed</FieldLabel>
        <Textarea
          id="deviation-what"
          rows={2}
          value={what}
          maxLength={2000}
          onChange={(e) => gate.type(DEVIATION_KEY, e.target.value)}
          placeholder="12 rows from one school were left out."
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="deviation-why">Why</FieldLabel>
        <Textarea
          id="deviation-why"
          rows={2}
          value={why}
          maxLength={4000}
          onChange={(e) => gate.type(WHY_KEY, e.target.value)}
          placeholder="The school reported that its scores were entered twice."
        />
        <FieldDescription>At least 20 characters.</FieldDescription>
      </Field>
      <fieldset className="flex flex-col gap-2.5">
        <legend className="mb-2.5 font-medium text-sm">Does it change how the hypothesis is tested?</legend>
        <RadioGroup value={test} onValueChange={(value) => gate.type(TEST_KEY, value)}>
          {[
            ["yes", "Yes: the rows, the measure, the comparison or the rule"],
            ["no", "No: only how it is described or reported"],
          ].map(([value, label]) => (
            <div key={value} className="flex items-start gap-2.5">
              <RadioGroupItem id={`deviation-test-${value}`} value={value} className="mt-0.5" />
              <label htmlFor={`deviation-test-${value}`} className="cursor-pointer text-sm leading-snug">
                {label}
              </label>
            </div>
          ))}
        </RadioGroup>
      </fieldset>
      {test === "yes" && (
        <Note tone="warn">
          {state.reading
            ? "The results were already read, so a confirmed result for this hypothesis becomes a lead."
            : "Changing the test can lower what the result may claim."}
        </Note>
      )}
    </GateForm>
  );
}

function RoundBody({ props, gate, decision, answer }: BodyProps & { answer: DraftedAnswer }) {
  const { projectId, workspaceId, runId, state, contents, refresh } = props;
  const members = state.family?.members ?? [];
  const member = members.find((m) => m.design_id === answer.design);
  const tag = hypothesisTag(answer.design, members, contents);
  const name = member ? memberName(member, members, contents) : "Hypothesis";
  const note = gate.typed[decision.key] ?? "";
  const { confirm } = useRunAnswerGate();
  const approve = useMutation({
    mutationFn: () => fetchExecution.approveRoundTwo(projectId, workspaceId, runId, answer.member, note.trim()),
    onSuccess: async () => {
      toast.success("Second round approved.", { description: name });
      await refresh();
      gate.done(decision.key);
    },
    onError: showApiError,
  });
  async function submit() {
    if (await confirm(`approval of a second round for "${name}"`)) approve.mutate();
  }
  return (
    <GateForm
      title={`Plan a second round for ${tag ?? "this hypothesis"}?`}
      note="Approving records your decision. It does not start a run: the next step is a new design."
      onSubmit={() => void submit()}
      footer={
        <>
          <Button type="button" variant="ghost" disabled={approve.isPending} onClick={() => gate.decline(decision.key)}>
            Not now
          </Button>
          <Button type="submit" disabled={approve.isPending}>
            <Check data-icon="inline-start" /> {approve.isPending ? "Approving…" : "Approve second round"}
          </Button>
        </>
      }
    >
      <RoundTwoReasons answer={answer} />
      <Field>
        <FieldLabel htmlFor="round-two-note">Note (optional)</FieldLabel>
        <Textarea
          id="round-two-note"
          rows={2}
          value={note}
          maxLength={2000}
          onChange={(e) => gate.type(decision.key, e.target.value)}
          placeholder="Anything the next plan should keep in mind"
        />
      </Field>
    </GateForm>
  );
}

const WAITING: Record<ExecutionDecision["kind"], string> = {
  seal: "open the rows kept aside?",
  conclusion: "write your conclusion",
  initial: "write your first conclusion",
  deviation: "record a departure from the plan",
  round: "plan a second round?",
};

/** The gate at the foot of the middle column. `host` is a child of that column, which is positioned. */
export function ExecutionGate({
  host,
  gate,
  active,
  props,
}: {
  host: HTMLElement | null;
  gate: ExecutionGateControls;
  active: PhaseKey;
  props: StepProps;
}) {
  const { decision, open, count } = gate.view(props.state, active);
  if (!host) return null;
  let waitingLabel: string | undefined;
  // a second round is a choice: nothing waits for it
  if (decision?.kind === "round") waitingLabel = "Your choice:";
  else if (props.work?.task === "assistant" && decision?.kind === "conclusion") waitingLabel = "Wait for the draft, or";
  return createPortal(
    <DecisionGateFrame
      host={host}
      present={decision !== null}
      open={open}
      onOpenChange={(next) => decision && gate.setOpen(decision.key, next)}
      waitingLabel={waitingLabel}
      waitingFor={decision && WAITING[decision.kind]}
      count={count}
      focusId={TITLE_ID}
    >
      {decision?.kind === "seal" && <SealBody props={props} gate={gate} decision={decision} />}
      {decision?.kind === "conclusion" && (
        <ConclusionBody key={decision.key} props={props} gate={gate} decision={decision} member={decision.member} />
      )}
      {decision?.kind === "initial" && (
        <ConclusionBody
          key={decision.key}
          props={props}
          gate={gate}
          decision={decision}
          member={decision.member}
          early
        />
      )}
      {decision?.kind === "deviation" && <DeviationBody props={props} gate={gate} decision={decision} />}
      {decision?.kind === "round" && (
        <RoundBody key={decision.key} props={props} gate={gate} decision={decision} answer={decision.answer} />
      )}
    </DecisionGateFrame>,
    host,
  );
}
