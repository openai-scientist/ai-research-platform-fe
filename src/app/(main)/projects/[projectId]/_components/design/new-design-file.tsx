"use client";

import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

import { TITLE_MAX } from "./new-design-draft";
import { NEW_RUN, type RunChoice } from "./new-design-name";

/** The choice of every hypothesis of a file, read together. */
export const ALL = "__all__";

/** The part of a design input file the dialog reads before sending it whole. */
export type StandardInput = {
  schema?: string;
  data?: { rows?: number };
  hypotheses: { id: string; statement: string }[];
};

/** A design made from a design input file instead of a handoff. */
export function FileInputFields({
  title,
  doc,
  hypothesis,
  runs,
  runChoice,
  canStart,
  disabled,
  onTitle,
  onFile,
  onHypothesis,
  onRun,
}: {
  title: string;
  doc: { name: string; body: StandardInput } | null;
  hypothesis: string;
  runs: readonly RunChoice[];
  runChoice: string;
  canStart: boolean;
  disabled: boolean;
  onTitle: (title: string) => void;
  onFile: (file: File | undefined) => void;
  onHypothesis: (id: string) => void;
  onRun: (run: string) => void;
}) {
  return (
    <FieldGroup className="gap-4">
      <Field className="gap-1.5">
        <FieldLabel htmlFor="design-title-input">Title</FieldLabel>
        <Input
          id="design-title-input"
          value={title}
          onChange={(e) => onTitle(e.target.value)}
          placeholder="e.g. H1·a"
          maxLength={TITLE_MAX}
        />
      </Field>
      <Field className="gap-1.5">
        <FieldLabel htmlFor="design-input-file">Design input file</FieldLabel>
        <Input
          id="design-input-file"
          type="file"
          accept="application/json,.json"
          onChange={(e) => onFile(e.target.files?.[0])}
        />
        <FieldDescription>
          {doc
            ? `${doc.name}: ${doc.body.hypotheses.length} hypothesis${doc.body.hypotheses.length === 1 ? "" : "es"}, ${doc.body.data?.rows ?? "?"} rows`
            : "A JSON file of the design input standard (logos.design-input/1.0): hypotheses and the data version they were worked out on."}
        </FieldDescription>
      </Field>
      {doc && doc.body.hypotheses.length > 1 && (
        <Field className="gap-1.5">
          <FieldLabel htmlFor="design-hypothesis">Hypothesis</FieldLabel>
          <NativeSelect
            id="design-hypothesis"
            className="w-full"
            value={hypothesis}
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
      <Field className="gap-1.5">
        <FieldLabel htmlFor="nd-file-run">Design run</FieldLabel>
        {runs.length ? (
          <NativeSelect
            id="nd-file-run"
            className="w-full"
            value={runChoice}
            disabled={disabled}
            onChange={(e) => onRun(e.target.value)}
          >
            {runs.map((run) => (
              <NativeSelectOption key={run.id} value={run.id}>
                {run.label}
              </NativeSelectOption>
            ))}
            {canStart && <NativeSelectOption value={NEW_RUN}>Start a new run</NativeSelectOption>}
          </NativeSelect>
        ) : (
          <FieldDescription id="nd-file-run">No design run is open, so a new one is started for you.</FieldDescription>
        )}
      </Field>
    </FieldGroup>
  );
}
