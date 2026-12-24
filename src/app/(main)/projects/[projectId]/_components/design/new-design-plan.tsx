"use client";

import { useEffect, useRef, useState } from "react";

import { toast } from "sonner";

import { Checkbox } from "@/components/ui/checkbox";
import type { HandoffDraft } from "@/lib/api/services/fetch-design";

import {
  type DraftForm,
  hypothesisLabel,
  initialForm,
  isComparative,
  readColumns,
  sharesColumns,
} from "./new-design-draft";
import { ComparisonPicture, chipId, columnWords } from "./new-design-picture";

/** What will be tested: the hypotheses to choose from and, under them, what each one compares. */
export function TestPlan({
  draft,
  form,
  chosen,
  asked,
  invalid,
  disabled,
  onChoose,
  onChange,
}: {
  draft: HandoffDraft;
  form: DraftForm;
  chosen: readonly string[];
  /** Fields asked about below. */
  asked: readonly string[];
  invalid: string | null;
  disabled: boolean;
  onChoose: (chosen: string[]) => void;
  onChange: (form: DraftForm) => void;
}) {
  const [announced, setAnnounced] = useState("");
  const moved = useRef<string | null>(null);
  // the chip is drawn anew on the other side, so focus is put back on it
  useEffect(() => {
    if (!moved.current) return;
    document.getElementById(moved.current)?.focus();
    moved.current = null;
  });

  const data = draft.fields.data;
  if (!data) return null;
  const ids = draft.fields.hypotheses.map((h) => h.id);
  const many = ids.length > 1;
  // one picture only while every chosen hypothesis reads the same columns the same way
  const shared = sharesColumns(draft, initialForm(draft), chosen) && sharesColumns(draft, form, chosen);
  const meanings = new Map(data.dictionary.map((c) => [c.name, c.meaning]));

  const picture = (targets: readonly string[]) => {
    const [first] = targets;
    const columns = readColumns(draft, form, first);
    const { baseline } = form.hypotheses[first];
    return (
      <ComparisonPicture
        id={first}
        columns={columns}
        baseline={baseline}
        meanings={meanings}
        invalid={targets.some((id) => invalid === `${id}.baseline`)}
        disabled={disabled}
        onMove={(name) => {
          const toKnown = !baseline.includes(name);
          const next = columns.filter((c) => (c === name ? toKnown : baseline.includes(c)));
          moved.current = chipId(first, name);
          setAnnounced(`${columnWords(name)} moved to ${toKnown ? "Already known" : "Added to test"}.`);
          onChange({
            ...form,
            hypotheses: {
              ...form.hypotheses,
              ...Object.fromEntries(targets.map((id) => [id, { ...form.hypotheses[id], baseline: next }])),
            },
          });
        }}
      />
    );
  };

  /** A hypothesis without columns to show: the draft's own words for what it compares. */
  const words = (id: string) => {
    const { questionType, contrast } = form.hypotheses[id];
    if (!isComparative(questionType) || !contrast.trim() || asked.includes(`${id}.contrast`)) return null;
    return <p className="break-words text-muted-foreground text-xs">Compared: {contrast}</p>;
  };

  const toggle = (id: string, checked: boolean) => {
    const next = ids.filter((other) => (other === id ? checked : chosen.includes(other)));
    if (!next.length) {
      toast.error("Choose at least one hypothesis.");
      return;
    }
    onChoose(next);
  };

  const late = chosen.filter((id) => draft.hypotheses.find((h) => h.id === id)?.look === "after");
  const lateNames = late.length < chosen.length ? `${late.map((id) => hypothesisLabel(draft, id)).join(", ")}: ` : "";

  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col gap-3">
        {ids.map((id) => {
          const statement = draft.hypotheses.find((h) => h.id === id)?.statement ?? "";
          const on = chosen.includes(id);
          return (
            <li key={id} className="flex flex-col gap-2">
              <div className="flex items-start gap-2.5">
                {many && (
                  <Checkbox
                    id={`nd-use-${id}`}
                    className="mt-0.5"
                    checked={on}
                    disabled={disabled}
                    onCheckedChange={(next) => toggle(id, next === true)}
                  />
                )}
                <label htmlFor={many ? `nd-use-${id}` : undefined} title={statement} className="min-w-0">
                  <span className="font-(family-name:--font-lora) line-clamp-3 break-words font-normal text-base leading-snug sm:text-[17px]">
                    {many && <span className="mr-2 font-sans font-semibold text-sm">{hypothesisLabel(draft, id)}</span>}
                    {statement}
                  </span>
                </label>
              </div>
              {on && !shared && (
                <div className={many ? "flex flex-col gap-2 pl-6.5" : "flex flex-col gap-2"}>
                  {readColumns(draft, form, id).length ? picture([id]) : words(id)}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {shared && (
        <section className="flex flex-col gap-2">
          <h3 className="font-medium">What is compared</h3>
          {picture(chosen)}
        </section>
      )}

      {late.length > 0 && (
        <p className="text-muted-foreground text-xs">
          {lateNames}
          {data.sealed && data.sealed.rows > 0 && !data.sealed.opened
            ? `Found after looking at the data, so only the ${data.sealed.rows} sealed rows can confirm it.`
            : "Found after looking at the data, so the design counts as exploration."}
        </p>
      )}

      <p aria-live="polite" className="sr-only">
        {announced}
      </p>
    </div>
  );
}
