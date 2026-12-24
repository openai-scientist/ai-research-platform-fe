"use client";

import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import type { HandoffDraft } from "@/lib/api/services/fetch-design";

import { type DraftForm, type HypothesisForm, hypothesisLabel, questionGroups } from "./new-design-draft";

const TEXTS = {
  prediction: "What do you expect to see?",
  contrast: "What is compared with what?",
  population: "Who does the result speak for?",
} as const;

/** Only what the handoff did not answer. `fields` are named as `formProblems` names them. */
export function MissingQuestions({
  draft,
  form,
  chosen,
  fields,
  invalid,
  disabled,
  onChange,
}: {
  draft: HandoffDraft;
  form: DraftForm;
  chosen: readonly string[];
  fields: readonly string[];
  invalid: string | null;
  disabled: boolean;
  onChange: (form: DraftForm) => void;
}) {
  if (!fields.length) return null;
  const columns = (draft.fields.data?.dictionary ?? []).map((c) => (
    <NativeSelectOption key={c.name} value={c.name}>
      {c.name}
    </NativeSelectOption>
  ));

  return (
    <FieldGroup className="gap-4">
      {questionGroups(form, chosen, fields).map((group) => {
        const [field] = group;
        if (field === "priorKnowledge") {
          return (
            <Field key={field} className="gap-1.5">
              <FieldLabel htmlFor="nd-priorKnowledge">What had you already seen of this data?</FieldLabel>
              <Textarea
                id="nd-priorKnowledge"
                value={form.priorKnowledge}
                disabled={disabled}
                aria-invalid={invalid === field}
                onChange={(e) => onChange({ ...form, priorKnowledge: e.target.value })}
              />
              <FieldDescription>Write "nothing else" if there was nothing.</FieldDescription>
            </Field>
          );
        }
        const [id, name] = field.split(".");
        const h = form.hypotheses[id];
        const ids = group.map((f) => f.split(".")[0]);
        // a question for every chosen hypothesis needs no label
        const prefix = ids.length < chosen.length ? `${ids.map((x) => hypothesisLabel(draft, x)).join(", ")}: ` : "";
        const set = (patch: Partial<HypothesisForm>) => {
          const answered = ids.map((x) => [x, { ...form.hypotheses[x], ...patch }] as const);
          onChange({ ...form, hypotheses: { ...form.hypotheses, ...Object.fromEntries(answered) } });
        };
        const control = { id: `nd-${field}`, disabled, "aria-invalid": invalid !== null && group.includes(invalid) };

        if (name === "outcome") {
          return (
            <Field key={field} className="gap-1.5">
              <FieldLabel htmlFor={control.id}>{prefix}Which column is the outcome?</FieldLabel>
              <NativeSelect
                {...control}
                className="w-full"
                value={h.outcome}
                onChange={(e) => set({ outcome: e.target.value })}
              >
                <NativeSelectOption value="">Choose a column</NativeSelectOption>
                {columns}
              </NativeSelect>
            </Field>
          );
        }
        if (name === "groups") {
          return (
            <Field key={field} className="gap-1.5">
              <FieldLabel htmlFor={control.id}>{prefix}Which two groups are compared?</FieldLabel>
              <div className="grid gap-2 sm:grid-cols-3">
                <NativeSelect
                  {...control}
                  className="w-full"
                  aria-label={`${prefix}Column that splits the groups`}
                  value={h.groupColumn}
                  onChange={(e) => set({ groupColumn: e.target.value })}
                >
                  <NativeSelectOption value="">Split by column</NativeSelectOption>
                  {columns}
                </NativeSelect>
                <Input
                  aria-label={`${prefix}Value of the first group`}
                  placeholder="Value of one group"
                  disabled={disabled}
                  value={h.groupA}
                  onChange={(e) => set({ groupA: e.target.value })}
                />
                <Input
                  aria-label={`${prefix}Value of the second group`}
                  placeholder="Value of the other"
                  disabled={disabled}
                  value={h.groupB}
                  onChange={(e) => set({ groupB: e.target.value })}
                />
              </div>
            </Field>
          );
        }
        const key = name as keyof typeof TEXTS;
        return (
          <Field key={field} className="gap-1.5">
            <FieldLabel htmlFor={control.id}>
              {prefix}
              {TEXTS[key]}
            </FieldLabel>
            <Textarea {...control} value={h[key]} onChange={(e) => set({ [key]: e.target.value })} />
          </Field>
        );
      })}
    </FieldGroup>
  );
}
