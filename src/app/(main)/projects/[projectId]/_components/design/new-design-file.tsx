"use client";

import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

import { TITLE_MAX } from "./new-design-draft";

/** The choice of every hypothesis of a file, read together. */
export const ALL = "__all__";

/** The part of a design input file the dialog reads before sending it whole. */
export type StandardInput = {
  schema?: string;
  data?: { rows?: number };
  hypotheses: { id: string; statement: string }[];
};

/** A run whose designs are made from a design input file instead of a handoff. */
export function FileInputFields({
  title,
  doc,
  hypothesis,
  disabled,
  onTitle,
  onFile,
  onHypothesis,
}: {
  /** Null when it goes into a run that exists. */
  title: string | null;
  doc: { name: string; body: StandardInput } | null;
  hypothesis: string;
  disabled: boolean;
  onTitle: (title: string) => void;
  onFile: (file: File | undefined) => void;
  onHypothesis: (id: string) => void;
}) {
  return (
    <FieldGroup className="gap-4">
      {title !== null && (
        <Field>
          <FieldLabel htmlFor="design-title-input">Run title</FieldLabel>
          <Input
            id="design-title-input"
            autoFocus
            autoComplete="off"
            value={title}
            disabled={disabled}
            onChange={(e) => onTitle(e.target.value)}
            maxLength={TITLE_MAX}
          />
        </Field>
      )}
      <Field>
        <FieldLabel htmlFor="design-input-file">Design input file</FieldLabel>
        <Input
          id="design-input-file"
          type="file"
          accept="application/json,.json"
          disabled={disabled}
          onChange={(e) => onFile(e.target.files?.[0])}
        />
        <FieldDescription>
          {doc
            ? `${doc.name}: ${doc.body.hypotheses.length} ${doc.body.hypotheses.length === 1 ? "hypothesis" : "hypotheses"}, ${doc.body.data?.rows ?? "?"} rows`
            : "A JSON file of the design input standard (logos.design-input/1.0): hypotheses and the data version they were worked out on."}
        </FieldDescription>
      </Field>
      {doc && doc.body.hypotheses.length > 1 && (
        <Field>
          <FieldLabel htmlFor="design-hypothesis">Hypothesis</FieldLabel>
          <NativeSelect
            id="design-hypothesis"
            className="w-full"
            value={hypothesis}
            disabled={disabled}
            onChange={(e) => onHypothesis(e.target.value)}
          >
            <NativeSelectOption value={ALL}>
              All {doc.body.hypotheses.length} hypotheses, read together
            </NativeSelectOption>
            {doc.body.hypotheses.map((h, index) => (
              <NativeSelectOption key={h.id} value={h.id}>
                H{index + 1} only: {h.statement}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      )}
    </FieldGroup>
  );
}
