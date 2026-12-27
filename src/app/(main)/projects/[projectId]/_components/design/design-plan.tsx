"use client";

import { useState } from "react";

import { Lock } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import type { Deviation, Protocol } from "@/lib/api/services/fetch-design";

import { settingWords, words } from "./design-labels";

const ROLE: Record<string, string> = {
  baseline: "Baseline",
  compared: "Compared",
  reference: "Reference model",
  estimate: "Estimate",
};

function armText(protocol: Protocol, arm: string | null): string {
  if (arm) return words(arm);
  return protocol.question_type === "ablation" ? "Full pipeline" : "—";
}

/** Step B2: everything that will run, listed before anything runs. */
export function MatrixStep({ protocol }: { protocol: Protocol }) {
  const v = protocol.validation;
  let splits = v.folds ?? 1;
  if (v.scheme === "repeated_kfold") splits = (v.folds ?? 1) * (v.repeats ?? 1);
  if (v.scheme.startsWith("rolling")) splits = v.origins ?? 1;
  const modelled = protocol.matrix.some((c) => c.role !== "estimate");
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-14">ID</TableHead>
              <TableHead>Model</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Arm</TableHead>
              <TableHead className="hidden md:table-cell">Steps inside the folds</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {protocol.matrix.map((c) => (
              <TableRow key={c.id}>
                <TableCell className="font-mono text-xs">{c.id}</TableCell>
                <TableCell>{words(c.model.replace(/^registered:|^estimate:/, ""))}</TableCell>
                <TableCell>
                  <Badge variant={c.role === "baseline" ? "secondary" : "outline"}>{ROLE[c.role]}</Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">{armText(protocol, c.arm)}</TableCell>
                <TableCell className="hidden whitespace-normal text-muted-foreground md:table-cell">
                  {c.steps.map((s) => words(s)).join(", ") || "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {modelled && (
        <p className="text-muted-foreground text-sm">
          {protocol.matrix.length} configurations × {splits} splits = {protocol.matrix.length * splits} runs in the main
          analysis, plus {protocol.analysis.sensitivity.length} sensitivity analyses fixed now.
        </p>
      )}
    </div>
  );
}

function sealedText(sealed: boolean, blind: boolean): string {
  if (sealed) return "Used once, after the lock";
  return blind ? "Blind analysis of all rows" : "Not used";
}

const DEVIABLE: { field: string; label: string; kind: "number" | "text" }[] = [
  { field: "validation.folds", label: "Folds", kind: "number" },
  { field: "validation.repeats", label: "Repeats", kind: "number" },
  { field: "validation.origins", label: "Time origins", kind: "number" },
  { field: "validation.tuning", label: "Tuning", kind: "text" },
  { field: "validation.screening", label: "Screening on a subset (exploration only)", kind: "text" },
  { field: "analysis.test", label: "Test", kind: "text" },
  { field: "analysis.multiplicity", label: "Correction for several comparisons", kind: "text" },
];

function current(protocol: Protocol, field: string): unknown {
  const [head, tail] = field.split(".");
  const part = (head === "validation" ? protocol.validation : protocol.analysis) as unknown as Record<string, unknown>;
  return part[tail];
}

/** Step B3: the fair test the standard chose, why, and what is not allowed. Advanced: change a default, with a reason. */
export function ValidationStep({
  protocol,
  editable,
  saving,
  onDeviate,
}: {
  protocol: Protocol;
  editable: boolean;
  saving: boolean;
  onDeviate: (deviations: Deviation[]) => void;
}) {
  const v = protocol.validation;
  const [advanced, setAdvanced] = useState(protocol.deviations.length > 0);
  const [field, setField] = useState(DEVIABLE[0].field);
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const spec = DEVIABLE.find((d) => d.field === field) ?? DEVIABLE[0];

  function add() {
    if (reason.trim().length < 20) {
      toast.error("Say why in at least 20 characters: the reason goes into the plan and the critique.");
      return;
    }
    const parsed = spec.kind === "number" ? Number(value) : value.trim();
    const rest = protocol.deviations.filter((d) => d.field !== field);
    // the standard's value is the one before any deviation of this field
    const before = protocol.deviations.find((d) => d.field === field)?.standard_value ?? current(protocol, field);
    onDeviate([...rest, { field, standard_value: before, value: parsed, reason: reason.trim() }]);
    setValue("");
    setReason("");
  }

  return (
    <div className="flex flex-col gap-5">
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">Scheme</dt>
          <dd className="font-medium">{words(v.scheme)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Size</dt>
          <dd>
            {v.folds ? `${v.folds} folds` : ""}
            {v.repeats ? ` × ${v.repeats} repeats` : ""}
            {v.origins ? `${v.origins} time origins` : ""}
            {!v.folds && !v.origins ? "—" : ""}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Split by time</dt>
          <dd>{v.time_by.join(", ") || "No time order declared"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Units kept whole</dt>
          <dd>{v.group_by.join(", ") || "One row per unit"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Rows kept aside</dt>
          <dd>{sealedText(v.sealed, v.blind)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Tuning</dt>
          <dd>{settingWords("validation.tuning", v.tuning)}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-muted-foreground">Learned inside the folds</dt>
          <dd>{v.learned_in_fold.map((s) => words(s)).join(", ") || "Nothing is learned"}</dd>
        </div>
      </dl>
      {v.locked_out.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="font-medium text-sm">Not allowed with this data</h3>
          {v.locked_out.map((a) => (
            <p key={a.value} className="flex gap-2 text-sm">
              <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span>
                <span className="font-medium">{a.value}.</span>{" "}
                <span className="text-muted-foreground">{a.why_not}</span>
              </span>
            </p>
          ))}
        </div>
      )}
      {protocol.deviations.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="font-medium text-sm">Your changes to the standard</h3>
          {protocol.deviations.map((d) => (
            <div
              key={d.field}
              className="flex flex-col gap-1 rounded-lg bg-muted/40 p-3 text-sm sm:flex-row sm:items-start"
            >
              <span className="min-w-0 flex-1">
                <span className="font-medium">{DEVIABLE.find((x) => x.field === d.field)?.label ?? d.field}</span>:{" "}
                {settingWords(d.field, d.standard_value)} → {settingWords(d.field, d.value)}
                <span className="block text-muted-foreground">{d.reason}</span>
              </span>
              {editable && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={saving}
                  onClick={() => onDeviate(protocol.deviations.filter((x) => x.field !== d.field))}
                >
                  Undo
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
      {editable && (
        <Field orientation="horizontal" className="w-auto gap-2">
          <Switch id="advanced" checked={advanced} onCheckedChange={setAdvanced} />
          <FieldLabel htmlFor="advanced" className="font-normal">
            Change a default of the standard (advanced)
          </FieldLabel>
        </Field>
      )}
      {editable && advanced && (
        <FieldGroup className="gap-3 rounded-lg bg-muted/40 p-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field className="gap-1.5">
              <FieldLabel htmlFor="dev-field">Setting</FieldLabel>
              <NativeSelect id="dev-field" value={field} onChange={(e) => setField(e.target.value)}>
                {DEVIABLE.map((d) => (
                  <NativeSelectOption key={d.field} value={d.field}>
                    {d.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <FieldDescription>Now: {settingWords(field, current(protocol, field))}</FieldDescription>
            </Field>
            <Field className="gap-1.5">
              <FieldLabel htmlFor="dev-value">New value</FieldLabel>
              <Input
                id="dev-value"
                type={spec.kind === "number" ? "number" : "text"}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </Field>
          </div>
          <Field className="gap-1.5">
            <FieldLabel htmlFor="dev-reason">Why</FieldLabel>
            <Textarea id="dev-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
            <FieldDescription>
              At least 20 characters. The critique checks each change; rules the field agrees on cannot be changed.
            </FieldDescription>
          </Field>
          <Button className="self-start" variant="outline" disabled={saving || !value.trim()} onClick={add}>
            Record the change
          </Button>
        </FieldGroup>
      )}
    </div>
  );
}

/** Step B4: the decision rule, fixed now, and whether the data are enough to reach it. */
export function RuleStep({ protocol, showRule = true }: { protocol: Protocol; showRule?: boolean }) {
  const a = protocol.analysis;
  const p = protocol.precision;
  return (
    <div className="flex flex-col gap-4 text-sm">
      {showRule && (
        <blockquote className="border-primary border-l-2 pl-3 leading-relaxed">
          {[a.rule.text, a.rule.family].filter(Boolean).join(" ")}
        </blockquote>
      )}
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">Test</dt>
          <dd>{words(a.test)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Comparisons counted</dt>
          <dd>
            {a.comparisons}, corrected by {words(a.multiplicity).toLowerCase()}
          </dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-muted-foreground">
            Sensitivity analyses (they say whether it holds, never which to report)
          </dt>
          <dd>{a.sensitivity.map((s) => words(s)).join(" · ") || "None"}</dd>
        </div>
      </dl>
      {p && (
        <div className="flex flex-col gap-1 rounded-lg bg-muted/40 p-3">
          <span className="font-medium">
            Are the data enough? {p.enough === true && <Badge variant="secondary">Enough</Badge>}
            {p.enough === false && <Badge variant="destructive">Likely inconclusive</Badge>}
          </span>
          <span className="text-muted-foreground">{p.note}</span>
          {p.enough === false && (
            <span className="text-muted-foreground">
              Choose one: move to exploration (B0), compare fewer arms (B1), or ask the data stage for more data.
            </span>
          )}
        </div>
      )}
    </div>
  );
}
