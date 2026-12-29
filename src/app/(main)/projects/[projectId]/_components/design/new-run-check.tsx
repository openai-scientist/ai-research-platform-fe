"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { HandoffDraft } from "@/lib/api/services/fetch-design";

import { type DraftForm, hypothesisLabel, TITLE_MAX } from "./new-design-draft";
import { ComparisonPicture, chipId, columnWords } from "./new-design-picture";
import { MissingQuestions } from "./new-design-questions";
import { comparisons, sealedLine } from "./new-run-model";

/** Step 2: the run's title, what is compared, the sealed rows and what the handoff did not answer. */
export function CheckAndStart({
  draft,
  form,
  chosen,
  asked,
  invalid,
  disabled,
  title,
  titleLocked,
  onTitle,
  onChange,
}: {
  draft: HandoffDraft;
  form: DraftForm;
  chosen: readonly string[];
  /** Fields asked about below. */
  asked: readonly string[];
  invalid: string | null;
  disabled: boolean;
  /** Null when it goes into a run that exists. */
  title: string | null;
  titleLocked: boolean;
  onTitle: (title: string) => void;
  onChange: (form: DraftForm) => void;
}) {
  const [opened, setOpened] = useState<readonly string[]>([]); // the first hypothesis of each opened picture
  const [announced, setAnnounced] = useState("");
  const moved = useRef<string | null>(null);
  // the chip is drawn anew on the other side, so focus is put back on it
  useEffect(() => {
    if (!moved.current) return;
    document.getElementById(moved.current)?.focus();
    moved.current = null;
  });

  const meanings = new Map((draft.fields.data?.dictionary ?? []).map((c) => [c.name, c.meaning]));
  const sealed = sealedLine(draft);
  const unopened = sealed !== null && !draft.fields.data?.sealed?.opened;
  const late = chosen.filter((id) => draft.hypotheses.find((h) => h.id === id)?.look === "after");
  const lateNames = late.length < chosen.length ? `${late.map((id) => hypothesisLabel(draft, id)).join(", ")}: ` : "";

  return (
    <div className="flex flex-col gap-4.5">
      {title !== null && (
        <Field>
          <FieldLabel htmlFor="nd-title">Run title</FieldLabel>
          <Input
            id="nd-title"
            autoFocus
            autoComplete="off"
            maxLength={TITLE_MAX}
            disabled={disabled || titleLocked}
            aria-invalid={invalid === "title"}
            value={title}
            onChange={(e) => onTitle(e.target.value)}
          />
        </Field>
      )}

      <section aria-label="What is compared" className="flex flex-col gap-3">
        {comparisons(draft, form, chosen).map((comparison) => {
          const [first] = comparison.ids;
          const { baseline } = form.hypotheses[first];
          const wrong =
            comparison.ids.some((id) => invalid === `${id}.baseline`) ||
            (comparison.columns.length > 0 && comparison.columns.every((c) => baseline.includes(c)));
          const open = comparison.columns.length > 0 && (wrong || opened.includes(first));
          return (
            <div key={first} className="flex flex-col gap-2">
              <p className="break-words text-base leading-relaxed">
                {comparison.label && <span className="mr-2 font-semibold text-sm">{comparison.label}</span>}
                {comparison.pieces.map((piece, i) =>
                  typeof piece === "string" ? (
                    piece
                  ) : (
                    // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of one sentence never reorder
                    <strong key={i} className="font-semibold">
                      {piece.strong}
                    </strong>
                  ),
                )}
                {comparison.columns.length > 0 && (
                  <Button
                    type="button"
                    variant="link"
                    className="ml-2 h-auto p-0 align-baseline"
                    aria-expanded={open}
                    aria-label={`Change what ${comparison.label || "the run"} compares`}
                    disabled={disabled || wrong}
                    onClick={() => setOpened(open ? opened.filter((id) => id !== first) : [...opened, first])}
                  >
                    {open && !wrong ? "Done" : "Change"}
                  </Button>
                )}
              </p>
              {form.hypotheses[first].questionType === "predict" &&
                draft.hypotheses.some((h) => h.as_prediction && comparison.ids.includes(h.id)) && (
                  <p className="text-pretty text-muted-foreground text-xs">
                    The relation is tested by what it adds to a prediction. The result does not say which way it goes,
                    or that one causes the other.
                  </p>
                )}
              {open && (
                <ComparisonPicture
                  id={first}
                  columns={comparison.columns}
                  baseline={baseline}
                  meanings={meanings}
                  invalid={wrong}
                  disabled={disabled}
                  onMove={(name) => {
                    const toKnown = !baseline.includes(name);
                    const next = comparison.columns.filter((c) => (c === name ? toKnown : baseline.includes(c)));
                    moved.current = chipId(first, name);
                    setOpened((now) => (now.includes(first) ? now : [...now, first]));
                    setAnnounced(`${columnWords(name)} moved to ${toKnown ? "Already known" : "Added to test"}.`);
                    onChange({
                      ...form,
                      hypotheses: {
                        ...form.hypotheses,
                        ...Object.fromEntries(
                          comparison.ids.map((id) => [id, { ...form.hypotheses[id], baseline: next }]),
                        ),
                      },
                    });
                  }}
                />
              )}
            </div>
          );
        })}
      </section>

      {(sealed !== null || late.length > 0) && (
        <div className="flex flex-col gap-1 rounded-lg border border-teal-600/20 bg-teal-500/[0.035] px-3 py-2.5 text-xs dark:border-teal-400/25">
          {sealed && <p>{sealed}</p>}
          {late.length > 0 && (
            <p className="text-muted-foreground">
              {lateNames}
              {unopened
                ? "Found after looking at the data, so only those rows can confirm it."
                : "Found after looking at the data, so the design counts as exploration."}
            </p>
          )}
        </div>
      )}

      <MissingQuestions
        draft={draft}
        form={form}
        chosen={chosen}
        fields={asked}
        invalid={invalid}
        disabled={disabled}
        onChange={onChange}
      />

      <p aria-live="polite" className="sr-only">
        {announced}
      </p>
    </div>
  );
}
