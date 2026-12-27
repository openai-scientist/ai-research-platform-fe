"use client";

import type { Dispatch, ReactNode, SetStateAction } from "react";

import { Sparkles, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import type {
  Decisions,
  Design,
  Intercurrent,
  IntercurrentStrategy,
  RowFilter,
  Standard,
  VariableAnswer,
} from "@/lib/api/services/fetch-design";

import { patchSide, sideColumns } from "./design-groups";
import { QUESTION_TYPES, sizeUnit, words } from "./design-labels";

export interface Draft {
  decisions: Decisions;
  accepted: string[];
}

export function draftOf(design: Design): Draft {
  return {
    decisions: design.decisions ?? {
      level: "exploration",
      outcome: design.data.outcome,
      sesoi: null,
      sesoi_unknown: false,
      arms: [],
      variables: [],
      features: [],
    },
    accepted: [],
  };
}

/** The decisions as the API takes them: empty parts left out. */
export function cleaned(d: Decisions): Decisions {
  const out: Decisions = { level: d.level };
  if (d.outcome) out.outcome = d.outcome;
  if (d.primary_metric) out.primary_metric = d.primary_metric;
  if (d.sesoi_unknown) out.sesoi_unknown = true;
  else if (d.sesoi !== null && d.sesoi !== undefined && !Number.isNaN(d.sesoi)) out.sesoi = d.sesoi;
  if (d.groups) out.groups = d.groups;
  if (d.arms?.length) out.arms = d.arms;
  if (d.variables?.length) out.variables = d.variables;
  if (d.features?.length) out.features = d.features;
  if (d.horizon) out.horizon = d.horizon;
  if (d.target) out.target = d.target;
  if (d.population?.trim()) out.population = d.population.trim();
  const events = (d.intercurrent ?? []).filter((x) => x.event.trim().length >= 3);
  if (events.length) out.intercurrent = events;
  if (d.known_before?.trim()) out.known_before = d.known_before.trim();
  if (d.sesoi_basis) out.sesoi_basis = d.sesoi_basis;
  if (d.sesoi_source?.trim()) out.sesoi_source = d.sesoi_source.trim();
  if (d.forecast != null && !Number.isNaN(d.forecast)) out.forecast = d.forecast;
  if (d.forks_off?.length) out.forks_off = d.forks_off;
  // saving replaces every decision, so one left out here would be lost
  if (d.feature_sets?.length) out.feature_sets = d.feature_sets;
  if (d.full_against_baseline) out.full_against_baseline = true;
  if (d.assignment?.trim()) out.assignment = d.assignment.trim();
  if (d.rival_checks?.length) out.rival_checks = d.rival_checks;
  if (d.own_methods?.length) out.own_methods = d.own_methods;
  if (Object.keys(d.own_method_confirmations ?? {}).length) out.own_method_confirmations = d.own_method_confirmations;
  if (d.missing_mechanism) out.missing_mechanism = d.missing_mechanism;
  if (d.missing_reason?.trim()) out.missing_reason = d.missing_reason.trim();
  const subgroups = (d.subgroups ?? []).filter((x) => x.column && x.reason.trim().length >= 3);
  if (subgroups.length) out.subgroups = subgroups;
  return out;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
      <dt className="shrink-0 text-muted-foreground sm:w-40">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

const FORMED: Record<string, string> = {
  before: "Before looking at the data",
  after: "After looking at the data",
  unknown: "Not sure when",
};

/** Why a confirmation is held back, in the words of the stages a person knows; other reasons are shown as given. */
export function ceilingReason(reason: string): string {
  const level = reason.match(/^The data stage holds the columns used at (exploration|analysis)\b/)?.[1];
  return level
    ? `Data preparation cleared these columns for ${level} only. Its handoff lists what a confirmation still needs.`
    : reason;
}

/** Step B0: what the design was pinned on, and the level the researcher aims for. */
export function InputsStep({
  design,
  draft,
  setDraft,
  editable,
  facts = true,
}: {
  design: Design;
  draft: Draft;
  setDraft: Dispatch<SetStateAction<Draft>>;
  editable: boolean;
  /** The inputs as a list; off when a board draws them. */
  facts?: boolean;
}) {
  const q = design.question;
  const ceiling = design.protocol?.ceiling;
  // already chosen, it can still be read and left
  const closed = ceiling?.level === "exploration" && draft.decisions.level !== "confirmation";
  return (
    <div className="@container flex flex-col gap-5">
      {facts && (
        <dl className="flex flex-col gap-2 text-sm">
          <Row label="Question">
            {q.text}{" "}
            {q.external && (
              <Badge variant="outline" className="ml-1">
                Typed in by hand, not checked
              </Badge>
            )}
          </Row>
          <Row label="Kind">{QUESTION_TYPES[q.question_type].label}</Row>
          <Row label="Formed">{FORMED[q.looked] ?? FORMED.unknown}</Row>
          <Row label="Data">
            {design.data.rows.toLocaleString()} rows · outcome {design.data.outcome ?? "none"} (
            {design.data.outcome_kind}) · ready for {design.data.readiness}
          </Row>
          <Row label="Rows kept aside">
            {design.data.sealed_rows
              ? `${design.data.sealed_rows.toLocaleString()} rows, for one confirmation`
              : "None: a confirmation needs a blind analysis of all rows"}
          </Row>
          <Row label="Carried rules">
            {design.data.constraints.length
              ? design.data.constraints
                  .map((c) => `${words(c.kind)}${c.columns.length ? `: ${c.columns.join(", ")}` : ""}`)
                  .join(" · ")
              : "None"}
          </Row>
        </dl>
      )}
      <FieldSet>
        <FieldLegend variant="label">What do you aim for?</FieldLegend>
        <RadioGroup
          value={draft.decisions.level}
          disabled={!editable}
          onValueChange={(v) =>
            setDraft((d) => ({ ...d, decisions: { ...d.decisions, level: v as Decisions["level"] } }))
          }
          className="grid @md:grid-cols-2 gap-3"
        >
          {(
            [
              ["exploration", "Exploration", "Find out; any result is a lead, not a proof."],
              ["confirmation", "Confirmation", "Prove it, on rows nobody has looked at."],
            ] as const
          ).map(([value, label, hint]) => (
            <FieldLabel
              key={value}
              htmlFor={`level-${value}`}
              data-disabled={value === "confirmation" && closed}
              className="rounded-lg bg-muted/40 p-3 font-normal has-[[data-state=checked]]:bg-muted data-[disabled=true]:opacity-60"
            >
              <Field orientation="horizontal" className="items-start gap-3">
                <RadioGroupItem
                  value={value}
                  id={`level-${value}`}
                  disabled={!editable || (value === "confirmation" && closed)}
                />
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium">{label}</span>
                  <span className="text-muted-foreground text-sm">{hint}</span>
                </div>
              </Field>
            </FieldLabel>
          ))}
        </RadioGroup>
        {ceiling && (
          <FieldDescription>
            <span className="font-medium text-foreground">
              {ceiling.level === "confirmation" ? "Confirmation is possible." : "Confirmation is not possible yet."}
            </span>{" "}
            {ceiling.reasons.map(ceilingReason).join(" ")}
          </FieldDescription>
        )}
      </FieldSet>
    </div>
  );
}

export function metricOptions(
  design: Design,
  standard: Standard | undefined,
): { offered: string[]; locked: [string, string][] } {
  if (!standard) return { offered: [], locked: [] };
  const kind = design.data.outcome_kind;
  const m = standard.metrics;
  const qtype = design.question.question_type;
  const list = (value: unknown) => (Array.isArray(value) ? (value as string[]) : []);
  if (qtype === "compare_groups" || qtype === "describe") {
    const locked = qtype === "compare_groups" ? Object.entries(m.compare_groups.locked ?? {}) : [];
    return { offered: list(m[qtype][kind]), locked };
  }
  if (qtype === "cluster") return { offered: list(m.cluster.offered), locked: [] };
  if (qtype === "forecast") return { offered: list(m.forecast.offered), locked: [] };
  if (qtype === "explore") return { offered: [], locked: [] };
  return { offered: list(m[kind]?.offered), locked: Object.entries(m[kind]?.locked ?? {}) };
}

function shown(value: unknown): string {
  if (Array.isArray(value)) return value.map((v) => words(String(v).split(":").at(-1))).join(", ");
  return words(String(value));
}

/** The value filled in is the one proposed for the field, whatever the order of a list. */
function proposes(design: Design, field: string, value: unknown): boolean {
  if (value == null) return false;
  const key = (v: unknown) => (Array.isArray(v) ? v.map(String).sort().join("|") : String(v));
  const s = design.suggestions.find((x) => x.field === field);
  return s !== undefined && key(s.value) === key(value);
}

/** The assistant's proposal for a field: it waits for the researcher's "Use" (BR-ED-15). */
function Suggestion({
  design,
  field,
  editable,
  used = false,
  onUse,
}: {
  design: Design;
  field: string;
  editable: boolean;
  /** The proposed value is the one filled in: only its reason is left to read. */
  used?: boolean;
  onUse: (field: string, value: unknown) => void;
}) {
  const s = design.suggestions.find((x) => x.field === field);
  if (!s || !editable) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md bg-blue-500/8 p-2 text-sm">
      <Sparkles className="size-4 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1">
        {proposer(s.by)} proposes <span className="font-medium">{shown(s.value)}</span>
        {s.why ? `: ${proposalWhy(s.why)}` : ""}
      </span>
      {used ? (
        <span className="text-muted-foreground text-xs">Filled in above</span>
      ) : (
        <Button size="sm" variant="outline" onClick={() => onUse(field, s.value)}>
          Use
        </Button>
      )}
    </div>
  );
}

/** Who made a proposal, from the record's actor label. */
export function proposer(by: string | null): string {
  // the label ends in the account that handed the study on: an id says nothing to a reader
  if (by?.startsWith("input:")) return "The hypothesis";
  if (by?.startsWith("methodologist:")) return "The methodologist";
  return "The assistant";
}

/** Why a value is proposed, without the account id the design input starts it with. */
export function proposalWhy(why: string): string {
  return why.replace(/^Suggested by [0-9a-f]{8}-[0-9a-f-]{27} \((\w+)\): /i, "");
}

const OPS: RowFilter["op"][] = ["==", "!=", ">", ">=", "<", "<="];

function parseValue(text: string): unknown {
  const n = Number(text);
  return text.trim() !== "" && !Number.isNaN(n) ? n : text;
}

/** Step B1: the researcher's decisions. Nothing here is filled by the assistant: a proposal waits for "Use". */
export function DecisionsStep({
  design,
  standard,
  draft,
  setDraft,
  editable,
  part = "B1",
  only,
}: {
  design: Design;
  standard: Standard | undefined;
  draft: Draft;
  setDraft: Dispatch<SetStateAction<Draft>>;
  editable: boolean;
  /** B1: every decision (ed-1.1); B2 or S4: only the arms; S1, S2, S3, S5: the decisions of that step (ed-1.2). */
  part?: "B1" | "B2" | "S1" | "S2" | "S3" | "S4" | "S5";
  /** One field by itself, for a decision the plan waits for; `part` is then not read. */
  only?: "population" | "variables" | "known_before" | "sesoi";
}) {
  const d = draft.decisions;
  const qtype = design.question.question_type;
  const set = (patch: Partial<Decisions>) => setDraft((x) => ({ ...x, decisions: { ...x.decisions, ...patch } }));
  const columns = design.data.columns.filter((c) => c.name !== design.data.outcome);
  const usable = columns.filter((c) => !c.forbidden && !c.measured_after_outcome && !c.timing_open);
  const metrics = metricOptions(design, standard);

  function use(field: string, value: unknown) {
    setDraft((x) => ({
      decisions: { ...x.decisions, [field]: value } as Decisions,
      accepted: [...new Set([...x.accepted, field])],
    }));
  }

  const side = (key: "a" | "b") => {
    const filter = d.groups?.[key]?.[0] ?? { column: "", op: "==" as const, value: "" };
    const label = (key === "a" ? d.groups?.a_label : d.groups?.b_label) ?? "";
    const update = (patch: Partial<RowFilter>, newLabel?: string) =>
      set({ groups: patchSide(d.groups, key, patch, newLabel) });
    return (
      <FieldSet className="gap-2">
        <FieldLegend variant="label">{key === "a" ? "Side A" : "Side B"}</FieldLegend>
        <Input
          aria-label={`Name of side ${key.toUpperCase()}`}
          value={label}
          disabled={!editable}
          placeholder={key === "a" ? "e.g. Working more than 15 h" : "e.g. Not working"}
          onChange={(e) => update({}, e.target.value)}
        />
        <div className="grid grid-cols-[1fr_auto_1fr] gap-2">
          <NativeSelect
            aria-label="Column"
            value={filter.column}
            disabled={!editable}
            onChange={(e) => update({ column: e.target.value })}
          >
            {!filter.column && <NativeSelectOption value="">Choose a column</NativeSelectOption>}
            {sideColumns(
              usable.map((c) => c.name),
              filter.column,
            ).map((name) => (
              <NativeSelectOption key={name} value={name}>
                {name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <NativeSelect
            aria-label="Comparison"
            value={filter.op}
            disabled={!editable}
            onChange={(e) => update({ op: e.target.value as RowFilter["op"] })}
          >
            {OPS.map((op) => (
              <NativeSelectOption key={op} value={op}>
                {op}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <Input
            aria-label="Value"
            value={String(filter.value ?? "")}
            disabled={!editable}
            onChange={(e) => update({ value: parseValue(e.target.value) })}
          />
        </div>
      </FieldSet>
    );
  };

  const variables = d.variables ?? [];
  const groupColumns = new Set([...(d.groups?.a ?? []), ...(d.groups?.b ?? [])].map((f) => f.column));
  const candidates = usable.filter((c) => !groupColumns.has(c.name) && !variables.some((v) => v.column === c.name));
  const setVariable = (i: number, patch: Partial<VariableAnswer>) =>
    set({ variables: variables.map((v, j) => (j === i ? { ...v, ...patch } : v)) });

  const arms = Object.entries(standard?.arms ?? {});
  const factors = [...new Set(arms.map(([, a]) => a.factor))];
  const chosenFactor = d.arms?.[0] ? standard?.arms[d.arms[0]]?.factor : undefined;

  const arming = qtype === "compare_methods" && (
    <FieldSet className="gap-3">
      <FieldLegend variant="label">What you compare</FieldLegend>
      <FieldDescription>One factor, two or more of its levels. A baseline is always added.</FieldDescription>
      {factors.map((factor) => (
        <div key={factor} className="flex flex-col gap-2">
          <span className="font-medium text-sm">{words(factor)}</span>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {arms
              .filter(([, a]) => a.factor === factor)
              .map(([id, a]) => {
                const needsOther = a.needs && a.needs !== design.data.outcome_kind;
                const otherFactor = chosenFactor !== undefined && chosenFactor !== factor;
                return (
                  <Field key={id} orientation="horizontal" className="w-auto gap-2">
                    <Checkbox
                      id={`arm-${id}`}
                      checked={Boolean(d.arms?.includes(id))}
                      disabled={!editable || Boolean(needsOther) || otherFactor}
                      onCheckedChange={(v) =>
                        set({
                          arms: v === true ? [...(d.arms ?? []), id] : (d.arms ?? []).filter((x) => x !== id),
                        })
                      }
                    />
                    <FieldLabel htmlFor={`arm-${id}`} className="font-normal">
                      {a.label}
                    </FieldLabel>
                  </Field>
                );
              })}
          </div>
        </div>
      ))}
      <Suggestion
        design={design}
        field="arms"
        editable={editable}
        used={proposes(design, "arms", d.arms)}
        onUse={use}
      />
    </FieldSet>
  );
  const components = Object.entries(standard?.ablation?.components ?? {});
  const ablating = qtype === "ablation" && (
    <FieldSet className="gap-3">
      <FieldLegend variant="label">Components of the full pipeline to remove in turn</FieldLegend>
      <FieldDescription>
        The full pipeline holds every component you tick; each one is then removed alone, on the same splits.
      </FieldDescription>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {components.map(([name, c]) => {
          const id = `ablation:${name}`;
          const needsOther = c.needs && c.needs !== design.data.outcome_kind;
          return (
            <Field key={id} orientation="horizontal" className="w-auto gap-2">
              <Checkbox
                id={`arm-${id}`}
                checked={Boolean(d.arms?.includes(id))}
                disabled={!editable || Boolean(needsOther)}
                onCheckedChange={(v) =>
                  set({ arms: v === true ? [...(d.arms ?? []), id] : (d.arms ?? []).filter((x) => x !== id) })
                }
              />
              <FieldLabel htmlFor={`arm-${id}`} className="font-normal">
                {c.label}
              </FieldLabel>
            </Field>
          );
        })}
      </div>
    </FieldSet>
  );
  if (part === "B2" || part === "S4") return arming || ablating || null;

  const outcomeField = (
    <Field className="gap-1.5">
      <FieldLabel htmlFor="outcome">Outcome</FieldLabel>
      <NativeSelect
        id="outcome"
        value={d.outcome ?? ""}
        disabled={!editable || qtype === "cluster"}
        onChange={(e) => set({ outcome: e.target.value || null })}
      >
        <NativeSelectOption value="">None</NativeSelectOption>
        {design.data.columns.map((c) => (
          <NativeSelectOption key={c.name} value={c.name}>
            {c.name}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <FieldDescription>The data stage declared {design.data.outcome ?? "no outcome"}.</FieldDescription>
    </Field>
  );
  const metricField = qtype !== "explore" && (
    <Field className="gap-1.5">
      <FieldLabel htmlFor="metric">The one metric that decides</FieldLabel>
      <NativeSelect
        id="metric"
        value={d.primary_metric ?? ""}
        disabled={!editable}
        onChange={(e) => set({ primary_metric: e.target.value || null })}
      >
        <NativeSelectOption value="">Choose</NativeSelectOption>
        {metrics.offered.map((m) => (
          <NativeSelectOption key={m} value={m}>
            {words(m)}
          </NativeSelectOption>
        ))}
        {metrics.locked.map(([m]) => (
          <NativeSelectOption key={m} value={m} disabled>
            {words(m)} (not offered)
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <Suggestion
        design={design}
        field="primary_metric"
        editable={editable}
        used={proposes(design, "primary_metric", d.primary_metric)}
        onUse={use}
      />
      {metrics.locked.length > 0 && (
        <details className="text-muted-foreground text-sm">
          <summary className="w-fit cursor-pointer rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            Why not {metrics.locked.map(([m]) => words(m)).join(" or ")}?
          </summary>
          <ul className="mt-1.5 flex flex-col gap-1.5">
            {metrics.locked.map(([m, why]) => (
              <li key={m}>
                <span className="font-medium text-foreground">{words(m)}.</span> {why}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Field>
  );
  const sesoiField = ["compare_groups", "compare_methods", "ablation", "predict", "forecast"].includes(qtype) && (
    <Field className="gap-1.5">
      <FieldLabel htmlFor="sesoi">Smallest difference that matters</FieldLabel>
      <div className="flex flex-wrap items-center gap-3">
        <Input
          id="sesoi"
          type="number"
          step="any"
          min={0}
          className="w-40"
          value={d.sesoi ?? ""}
          disabled={!editable || d.sesoi_unknown}
          onChange={(e) => set({ sesoi: e.target.value === "" ? null : Number(e.target.value) })}
        />
        <Field orientation="horizontal" className="w-auto gap-2">
          <Checkbox
            id="sesoi-unknown"
            checked={Boolean(d.sesoi_unknown)}
            disabled={!editable}
            onCheckedChange={(v) => set({ sesoi_unknown: v === true, sesoi: v === true ? null : d.sesoi })}
          />
          <FieldLabel htmlFor="sesoi-unknown" className="font-normal">
            I don't know
          </FieldLabel>
        </Field>
      </div>
      <FieldDescription>
        {sizeUnit(d.primary_metric, d.outcome)} Would a difference half this size change anyone's decision? With "I
        don't know" the result is an interval only, with no verdict on whether it matters.
      </FieldDescription>
      <Suggestion
        design={design}
        field="sesoi"
        editable={editable && !d.sesoi_unknown}
        used={proposes(design, "sesoi", d.sesoi)}
        onUse={use}
      />
    </Field>
  );
  const sidesField = qtype === "compare_groups" && (
    <div className="grid @lg/field-group:grid-cols-2 gap-3">
      {side("a")}
      {side("b")}
    </div>
  );
  const variablesField = qtype === "compare_groups" && (
    <FieldSet className="gap-3">
      <FieldLegend variant="label">Variables to take into account</FieldLegend>
      <FieldDescription>
        Two plain questions per variable; the platform works out whether to adjust for it.
      </FieldDescription>
      {variables.map((v, i) => (
        <div key={v.column} className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center">
          <span className="min-w-28 font-medium text-sm">{v.column}</span>
          <NativeSelect
            aria-label={`Was ${v.column} there before the exposure?`}
            value={v.before}
            disabled={!editable}
            onChange={(e) => setVariable(i, { before: e.target.value as VariableAnswer["before"] })}
          >
            <NativeSelectOption value="yes">There before the exposure</NativeSelectOption>
            <NativeSelectOption value="no">Came after it</NativeSelectOption>
            <NativeSelectOption value="unknown">Not sure when</NativeSelectOption>
          </NativeSelect>
          <NativeSelect
            aria-label={`Can the exposure change ${v.column}?`}
            value={v.changed_by_exposure}
            disabled={!editable}
            onChange={(e) =>
              setVariable(i, { changed_by_exposure: e.target.value as VariableAnswer["changed_by_exposure"] })
            }
          >
            <NativeSelectOption value="no">The exposure cannot change it</NativeSelectOption>
            <NativeSelectOption value="yes">The exposure changes it</NativeSelectOption>
            <NativeSelectOption value="maybe">It might</NativeSelectOption>
            <NativeSelectOption value="unknown">Not sure</NativeSelectOption>
          </NativeSelect>
          {editable && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Remove ${v.column}`}
              onClick={() => set({ variables: variables.filter((_, j) => j !== i) })}
            >
              <Trash2 />
            </Button>
          )}
        </div>
      ))}
      {editable && candidates.length > 0 && (
        <NativeSelect
          aria-label="Add a variable"
          value=""
          className="sm:w-64"
          onChange={(e) =>
            e.target.value &&
            set({
              variables: [...variables, { column: e.target.value, before: "unknown", changed_by_exposure: "unknown" }],
            })
          }
        >
          <NativeSelectOption value="">Add a variable…</NativeSelectOption>
          {candidates.map((c) => (
            <NativeSelectOption key={c.name} value={c.name}>
              {c.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      )}
    </FieldSet>
  );
  const featuresField = ["cluster", "predict", "compare_methods", "ablation", "forecast"].includes(qtype) && (
    <FieldSet className="gap-2">
      <FieldLegend variant="label">Variables the models read</FieldLegend>
      <FieldDescription>
        {qtype === "cluster"
          ? "Choose at least two."
          : "Leave all unticked to use every usable column. Forbidden, late and unclear-timing columns are not offered."}
      </FieldDescription>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {usable.map((c) => (
          <Field key={c.name} orientation="horizontal" className="w-auto gap-2">
            <Checkbox
              id={`feature-${c.name}`}
              checked={Boolean(d.features?.includes(c.name))}
              disabled={!editable}
              onCheckedChange={(v) =>
                set({
                  features:
                    v === true ? [...(d.features ?? []), c.name] : (d.features ?? []).filter((x) => x !== c.name),
                })
              }
            />
            <FieldLabel htmlFor={`feature-${c.name}`} className="font-normal">
              {c.name}
            </FieldLabel>
          </Field>
        ))}
      </div>
    </FieldSet>
  );
  const horizonField = qtype === "forecast" && (
    <Field className="gap-1.5">
      <FieldLabel htmlFor="horizon">Forecast horizon (steps ahead)</FieldLabel>
      <Input
        id="horizon"
        type="number"
        min={1}
        className="w-32"
        value={d.horizon ?? ""}
        disabled={!editable}
        onChange={(e) => set({ horizon: e.target.value ? Number(e.target.value) : null })}
      />
    </Field>
  );
  const targetField = (qtype === "describe" || qtype === "cluster") && (
    <Field className="gap-1.5">
      <FieldLabel htmlFor="target">
        {qtype === "describe" ? "Precision you need (half-width of the interval)" : "Stability a group must reach"}
      </FieldLabel>
      <Input
        id="target"
        type="number"
        step="any"
        min={0}
        className="w-40"
        value={d.target ?? ""}
        disabled={!editable}
        onChange={(e) => set({ target: e.target.value ? Number(e.target.value) : null })}
      />
    </Field>
  );

  const populationField = (
    <Field className="gap-1.5">
      <FieldLabel htmlFor="population">Who the result speaks for</FieldLabel>
      <Textarea
        id="population"
        rows={2}
        value={d.population ?? ""}
        disabled={!editable}
        placeholder="e.g. Students who entered one of 17 courses between 2008 and 2019, final outcome known"
        onChange={(e) => set({ population: e.target.value })}
      />
      <FieldDescription>Leave empty to use every row of the data version.</FieldDescription>
    </Field>
  );
  const knownField = (
    <Field className="gap-1.5">
      <FieldLabel htmlFor="known-before">What you knew of these data before this plan</FieldLabel>
      <Textarea
        id="known-before"
        rows={3}
        value={d.known_before ?? ""}
        disabled={!editable}
        placeholder="e.g. We read the data descriptor and its feature importance; we looked at the column list and the class counts. No model was fit."
        onChange={(e) => set({ known_before: e.target.value })}
      />
      <FieldDescription>Papers, reports, tables you saw. "Nothing else" is a valid answer when true.</FieldDescription>
    </Field>
  );
  const basisField = !d.sesoi_unknown && (
    <Field className="gap-1.5">
      <FieldLabel htmlFor="sesoi-basis">Where the smallest difference comes from</FieldLabel>
      <NativeSelect
        id="sesoi-basis"
        value={d.sesoi_basis ?? ""}
        disabled={!editable}
        onChange={(e) => set({ sesoi_basis: (e.target.value || null) as Decisions["sesoi_basis"] })}
      >
        <NativeSelectOption value="">Choose</NativeSelectOption>
        {Object.entries(standard?.sesoi_bases ?? {}).map(([k, text]) => (
          <NativeSelectOption key={k} value={k}>
            {text}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <Input
        aria-label="The source of the smallest difference"
        value={d.sesoi_source ?? ""}
        disabled={!editable}
        placeholder="e.g. Advisers act on 5 more dropouts found in 100 flagged"
        onChange={(e) => set({ sesoi_source: e.target.value })}
      />
    </Field>
  );

  if (only === "population") return populationField;
  if (only === "known_before") return knownField;
  if (only === "variables") return variablesField || null;
  if (only === "sesoi")
    return (
      <FieldGroup className="gap-6">
        {sesoiField}
        {basisField}
      </FieldGroup>
    );

  if (part === "S1")
    return (
      <FieldGroup className="gap-6">
        {populationField}
        <div className="grid @lg/field-group:grid-cols-2 gap-6">
          {outcomeField}
          {metricField}
        </div>
        {sidesField}
        {horizonField}
        {targetField}
        <IntercurrentField
          value={d.intercurrent ?? []}
          editable={editable}
          onChange={(v) => set({ intercurrent: v })}
        />
      </FieldGroup>
    );
  if (part === "S2")
    return variablesField || featuresField ? (
      <FieldGroup className="gap-6">
        {variablesField}
        {featuresField}
      </FieldGroup>
    ) : null;
  if (part === "S3") return knownField;
  if (part === "S5")
    return (
      <FieldGroup className="gap-6">
        {sesoiField}
        {basisField}
        <Field className="gap-1.5">
          <FieldLabel htmlFor="forecast">
            Your forecast: how likely is it that the rule says the hypothesis holds?
          </FieldLabel>
          <div className="flex items-center gap-4">
            <Slider
              id="forecast"
              min={1}
              max={99}
              step={1}
              value={[Math.round((d.forecast ?? 0.5) * 100)]}
              disabled={!editable}
              onValueChange={([v]) => set({ forecast: v / 100 })}
              className="max-w-sm"
            />
            <span className="w-12 font-mono text-sm tabular-nums">
              {d.forecast != null ? `${Math.round(d.forecast * 100)}%` : "–"}
            </span>
          </div>
          <FieldDescription>
            Locked with the plan, so the result can be read against what you expected.
          </FieldDescription>
        </Field>
      </FieldGroup>
    );

  return (
    <FieldGroup className="gap-6">
      {outcomeField}
      {metricField}
      {sesoiField}
      {sidesField}
      {variablesField}
      {featuresField}
      {horizonField}
      {targetField}
    </FieldGroup>
  );
}

const STRATEGIES: { value: IntercurrentStrategy; label: string }[] = [
  { value: "excluded", label: "Leave those rows out" },
  { value: "treatment_policy", label: "Count the outcome as observed" },
  { value: "composite", label: "Count the event as part of the outcome" },
  { value: "while_observed", label: "Read the outcome while observed" },
  { value: "hypothetical", label: "As if the event had not happened" },
];

/** Events after the start that change what the outcome means, each with how it is handled (ICH E9(R1)). */
function IntercurrentField({
  value,
  editable,
  onChange,
}: {
  value: Intercurrent[];
  editable: boolean;
  onChange(v: Intercurrent[]): void;
}) {
  return (
    <FieldSet className="gap-2">
      <FieldLegend variant="label">Events that change what the outcome means</FieldLegend>
      <FieldDescription>
        For example a student still enrolled when the data were taken. A row with no outcome is always left out.
      </FieldDescription>
      {value.map((x, i) => (
        <div key={`event-${String(i)}`} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_16rem_auto]">
          <Input
            aria-label="Event"
            value={x.event}
            disabled={!editable}
            placeholder="e.g. Still enrolled at the data cut"
            onChange={(e) => onChange(value.map((y, j) => (j === i ? { ...y, event: e.target.value } : y)))}
          />
          <NativeSelect
            aria-label="How it is handled"
            value={x.strategy}
            disabled={!editable}
            onChange={(e) =>
              onChange(value.map((y, j) => (j === i ? { ...y, strategy: e.target.value as IntercurrentStrategy } : y)))
            }
          >
            {STRATEGIES.map((st) => (
              <NativeSelectOption key={st.value} value={st.value}>
                {st.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {editable && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Remove the event"
              onClick={() => onChange(value.filter((_, j) => j !== i))}
            >
              <Trash2 />
            </Button>
          )}
        </div>
      ))}
      {editable && (
        <Button
          variant="outline"
          size="sm"
          className="w-fit"
          onClick={() => onChange([...value, { event: "", strategy: "excluded" }])}
        >
          Add an event
        </Button>
      )}
    </FieldSet>
  );
}
