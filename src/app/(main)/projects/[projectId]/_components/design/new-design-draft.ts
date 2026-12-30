/** What "New run" makes of a handoff draft: the form, its checks and the bodies it sends. */

import type {
  Claim,
  Direction,
  DraftColumn,
  DraftData,
  DraftHypothesisFields,
  HandoffDesignBody,
  HandoffDraft,
  QuestionType,
  RowFilter,
} from "@/lib/api/services/fetch-design";

import { hypothesisBadge } from "./design-labels";

export const TITLE_MAX = 120;

const COMPARATIVE: readonly QuestionType[] = ["compare_groups", "compare_methods", "ablation", "predict", "forecast"];
const NO_COMPARISON = "No comparison";

export const isComparative = (type: QuestionType) => COMPARATIVE.includes(type);
/** Finding groups or exploring reads no single outcome. */
const needsOutcome = (type: QuestionType) => type !== "cluster" && type !== "explore";

export interface HypothesisForm {
  questionType: QuestionType;
  claim: Claim;
  prediction: string;
  outcome: string;
  horizon: string;
  contrast: string;
  direction: Direction;
  population: string;
  groupColumn: string;
  groupA: string;
  groupB: string;
  /** Of the columns a prediction reads, those already known: the rest are what it tests. */
  baseline: string[];
}

export interface DraftForm {
  hypotheses: Record<string, HypothesisForm>;
  priorKnowledge: string;
  intendedUse: string;
}

export interface FieldProblem {
  /** `<hypothesis id>.<field>`, or a shared field's name. */
  field: string;
  message: string;
}

/** "H1", "H2": hypothesis ids are long and mean nothing to a person. */
export function hypothesisLabel(draft: HandoffDraft, hypothesisId: string): string {
  return `H${draft.hypotheses.findIndex((h) => h.id === hypothesisId) + 1}`;
}

export function initialForm(draft: HandoffDraft): DraftForm {
  const hypotheses: Record<string, HypothesisForm> = {};
  for (const fields of draft.fields.hypotheses) {
    const handed = draft.hypotheses.find((h) => h.id === fields.id);
    const a = fields.contrast.groups?.a[0];
    const b = fields.contrast.groups?.b[0];
    hypotheses[fields.id] = {
      questionType: fields.question_type,
      claim: fields.claim,
      prediction: handed?.prediction ?? "",
      outcome: fields.outcome?.column ?? "",
      horizon: fields.outcome?.horizon ?? "",
      contrast: fields.contrast.text ?? "",
      direction: fields.direction,
      population: fields.population.text,
      groupColumn: a?.column ?? "",
      groupA: a ? String(a.value) : "",
      groupB: b ? String(b.value) : "",
      baseline: handed?.baseline ?? [],
    };
  }
  return {
    hypotheses,
    priorKnowledge: draft.fields.researcher.prior_knowledge,
    intendedUse: draft.fields.researcher.intended_use ?? "",
  };
}

/** Whether a hypothesis is tested as more against less of one amount: it has no two groups to name. */
export function byAmount(draft: HandoffDraft, form: DraftForm, id: string): boolean {
  const fields = draft.fields.hypotheses.find((h) => h.id === id);
  return fields?.contrast.kind === "amount" && form.hypotheses[id].questionType === fields.question_type;
}

/** The columns a prediction may read: those the hypothesis names, less any the plan would refuse. */
export function readColumns(draft: HandoffDraft, form: DraftForm, id: string): string[] {
  const h = form.hypotheses[id];
  if (h.questionType !== "predict") return [];
  const named = new Set(draft.hypotheses.find((x) => x.id === id)?.predictors);
  return (draft.fields.data?.dictionary ?? [])
    .filter(
      (c) =>
        named.has(c.name) &&
        c.name !== h.outcome &&
        !c.forbidden_reason &&
        c.measured !== "after_time_zero" &&
        c.measured !== "at_outcome",
    )
    .map((c) => c.name);
}

/** The comparison of a prediction in words, or null when it names no columns. */
export function comparison(columns: readonly string[], baseline: readonly string[]) {
  const known = columns.filter((c) => baseline.includes(c));
  const tested = columns.filter((c) => !baseline.includes(c));
  if (!tested.length) return null;
  const text = known.length
    ? `A model that also reads ${tested.join(", ")} against one that reads only ${known.join(", ")}`
    : `A model that reads ${tested.join(", ")} against a baseline that reads no column`;
  return { known, tested, text };
}

function contrastKind(draft: DraftHypothesisFields, type: QuestionType): DraftHypothesisFields["contrast"]["kind"] {
  const kept = draft.contrast.kind;
  if (type === draft.question_type && !(isComparative(type) && kept === "none")) return kept;
  if (type === "compare_groups") return "groups";
  if (type === "ablation") return "components";
  return isComparative(type) ? "models" : "none";
}

/** The value of a side as the column holds it: a number or a truth value when the column is one. */
function sideValue(column: DraftColumn | undefined, typed: string): unknown {
  const text = typed.trim();
  if (column && ["text", "id", "date"].includes(column.kind)) return text;
  if (column?.kind === "binary" && /^(true|false)$/i.test(text)) return text.toLowerCase() === "true";
  return text !== "" && Number.isFinite(Number(text)) ? Number(text) : text;
}

function side(column: DraftColumn | undefined, name: string, typed: string): { rows: RowFilter[]; label: string } {
  return {
    rows: [{ column: name, op: "==", value: sideValue(column, typed) }],
    label: `${name} = ${typed.trim()}`.slice(0, 80),
  };
}

function hypothesisFields(
  draft: HandoffDraft,
  data: DraftData,
  fields: DraftHypothesisFields,
  form: HypothesisForm,
  columns: readonly string[],
): Record<string, unknown> {
  const handed = draft.hypotheses.find((h) => h.id === fields.id);
  const type = form.questionType;
  const kind = contrastKind(fields, type);
  const { groups: draftGroups, text: draftText, kind: draftKind, ...rest } = fields.contrast;
  // arms, sets and groups belong to the kind they were written for
  const contrast: Record<string, unknown> = { ...(kind === draftKind ? rest : {}), kind };
  if (kind === "none") contrast.text = type === fields.question_type ? draftText : NO_COMPARISON;
  else if (kind !== "amount") contrast.text = form.contrast.trim();
  else if (draftText) contrast.text = draftText;
  const compared = kind === "models" ? comparison(columns, form.baseline) : null;
  if (compared) {
    contrast.text = compared.text;
    if (compared.known.length) {
      contrast.kind = "feature_sets";
      contrast.sets = [
        { id: "known", label: "Known columns only", columns: compared.known },
        { id: "with_new", label: "With the new columns", columns: [...compared.known, ...compared.tested] },
      ];
    }
  }
  if (type === "compare_groups" && kind !== "amount") {
    const column = data.dictionary.find((c) => c.name === form.groupColumn);
    const unchanged =
      draftGroups &&
      draftGroups.a[0]?.column === form.groupColumn &&
      String(draftGroups.a[0]?.value) === form.groupA &&
      String(draftGroups.b[0]?.value) === form.groupB;
    const a = side(column, form.groupColumn, form.groupA);
    const b = side(column, form.groupColumn, form.groupB);
    contrast.groups = unchanged ? draftGroups : { a: a.rows, b: b.rows, a_label: a.label, b_label: b.label };
  }

  const out: Record<string, unknown> = {
    ...fields,
    question_type: type,
    claim: form.claim,
    population: { ...fields.population, text: form.population.trim() },
    contrast,
    direction: form.direction,
    // a hypothesis found after looking at the data is exploration, whatever else changed
    origin: handed?.look === "after" ? { ...fields.origin, kind: "exploration" } : fields.origin,
  };
  delete out.prediction;
  delete out.outcome;
  if (form.prediction.trim()) out.prediction = form.prediction.trim();
  if (form.outcome) {
    const same = fields.outcome?.column === form.outcome;
    const outcome: Record<string, unknown> = { ...(same ? fields.outcome : {}), column: form.outcome };
    delete outcome.horizon;
    if (form.horizon.trim()) outcome.horizon = form.horizon.trim();
    out.outcome = outcome;
  }
  return out;
}

/** An order column that is not a time column would be refused. */
function dataFields(data: DraftData): DraftData {
  const column = data.dictionary.find((c) => c.name === data.time_order_column);
  return data.time_order_column && column?.role !== "time" ? { ...data, time_order_column: null } : data;
}

/** The `fields` of the create call, holding exactly the chosen hypotheses. */
export function buildFields(draft: HandoffDraft, form: DraftForm, chosen: readonly string[]): Record<string, unknown> {
  const data = draft.fields.data;
  if (!data) throw new Error("The handoff has no published data.");
  const researcher: Record<string, unknown> = {
    ...draft.fields.researcher,
    prior_knowledge: form.priorKnowledge.trim(),
  };
  delete researcher.intended_use;
  if (form.intendedUse.trim()) researcher.intended_use = form.intendedUse.trim();
  return {
    data: dataFields(data),
    hypotheses: draft.fields.hypotheses
      .filter((h) => chosen.includes(h.id))
      .map((h) => hypothesisFields(draft, data, h, form.hypotheses[h.id], readColumns(draft, form, h.id))),
    researcher,
  };
}

/** What the backend would refuse, found before anything is created (inputs.assess and the schema). */
export function formProblems(draft: HandoffDraft, form: DraftForm, chosen: readonly string[]): FieldProblem[] {
  const problems: FieldProblem[] = [];
  const names = new Set(draft.fields.data?.dictionary.map((c) => c.name));
  const many = chosen.length > 1;
  for (const id of chosen) {
    const h = form.hypotheses[id];
    const add = (field: string, message: string) =>
      problems.push({
        field: `${id}.${field}`,
        message: many ? `${hypothesisLabel(draft, id)}: ${message}` : message,
      });
    if (h.prediction.trim().length < 3) add("prediction", "Say what it expects to see.");
    if (needsOutcome(h.questionType) && !names.has(h.outcome)) add("outcome", "Choose the outcome column.");
    const columns = readColumns(draft, form, id);
    const amount = byAmount(draft, form, id);
    if (columns.length) {
      if (!comparison(columns, h.baseline)) add("baseline", "Choose at least one column that is new.");
    } else if (!amount && isComparative(h.questionType) && h.contrast.trim().length < 3)
      add("contrast", "Say what is compared.");
    if (!amount && h.questionType === "compare_groups") {
      if (!names.has(h.groupColumn)) add("groups", "Choose the column that splits the two groups.");
      else if (!h.groupA.trim() || !h.groupB.trim()) add("groups", "Give the value of each group.");
      else if (h.groupA.trim() === h.groupB.trim()) add("groups", "The two groups need different values.");
    }
    if (h.population.trim().length < 3) add("population", "Say who the result speaks for.");
  }
  if (form.priorKnowledge.trim().length < 3)
    problems.push({ field: "priorKnowledge", message: 'Say what was known before, or write "nothing else".' });
  return problems;
}

/**
 * The fields to ask about: those `formProblems` misses in the draft as handed over or as it is now, and those
 * asked already, so a question never goes away while it is being answered. What is new in a prediction is
 * chosen in the picture, and its comparison is then written from it, so neither is a question.
 */
export function missingFields(
  draft: HandoffDraft,
  form: DraftForm,
  chosen: readonly string[],
  asked: readonly string[],
): string[] {
  const found = [initialForm(draft), form].flatMap((f) => formProblems(draft, f, chosen).map((p) => p.field));
  return [...new Set([...asked, ...found])].filter((field) => {
    const [id, name] = field.split(".");
    if (!name) return true;
    if (!chosen.includes(id) || name === "baseline") return false;
    return name !== "contrast" || readColumns(draft, form, id).length === 0;
  });
}

/**
 * Hypotheses of one handoff mostly share the outcome and whom the result speaks for, so these are asked once
 * for all that miss them. Answers that already differ stay apart. The ids of a group follow `chosen`.
 */
export function questionGroups(form: DraftForm, chosen: readonly string[], fields: readonly string[]): string[][] {
  const groups: string[][] = [];
  const done = new Set<string>();
  for (const field of fields) {
    if (done.has(field)) continue;
    const [id, name] = field.split(".");
    let group = [field];
    if (name === "outcome" || name === "population") {
      group = chosen
        .filter((x) => fields.includes(`${x}.${name}`) && form.hypotheses[x][name] === form.hypotheses[id][name])
        .map((x) => `${x}.${name}`);
    }
    for (const f of group) done.add(f);
    groups.push(group);
  }
  return groups;
}

/** The form's field for a field the backend names, such as `hypotheses.contrast.groups`. */
export function problemField(backendField: string, hypothesisId: string): string | null {
  const known: Record<string, string> = {
    "hypotheses.outcome": "outcome",
    "hypotheses.contrast": "contrast",
    "hypotheses.contrast.groups": "groups",
  };
  return known[backendField] ? `${hypothesisId}.${known[backendField]}` : null;
}

export function clampTitle(title: string): string {
  return title.trim().slice(0, TITLE_MAX);
}

/** A statement whole when a title can hold it; a longer one ends at a whole word. */
function shortened(text: string, max = TITLE_MAX): string {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 0 ? cut.lastIndexOf(" ") : cut.length).replace(/[,;:.]+$/, "")}…`;
}

export function defaultTitle(draft: HandoffDraft, chosen: readonly string[]): string {
  if (chosen.length === 1) {
    return shortened(draft.hypotheses.find((h) => h.id === chosen[0])?.statement ?? "Design");
  }
  const outcome = draft.fields.hypotheses.find((h) => h.id === chosen[0])?.outcome?.column;
  return clampTitle(outcome ? `Study of ${outcome}` : "Study of the hypotheses");
}

export interface DesignJob {
  hypothesisId: string;
  label: string;
  body: HandoffDesignBody;
}

/** One call per chosen hypothesis, each with the same `fields`: the backend reads that as one family. */
export function designJobs(
  draft: HandoffDraft,
  form: DraftForm,
  chosen: readonly string[],
  title: string,
): DesignJob[] {
  const fields = buildFields(draft, form, chosen);
  // The family holds only the chosen hypotheses, in the handoff's order, and each design's badge counts in it.
  const family = draft.fields.hypotheses.filter((h) => chosen.includes(h.id)).map((h) => ({ hypothesis: h.id }));
  return chosen.map((id) => {
    const label = hypothesisLabel(draft, id);
    return {
      hypothesisId: id,
      label,
      body: {
        title: clampTitle(chosen.length > 1 ? `${hypothesisBadge(id, family)}: ${title.trim()}` : title),
        hypothesis_id: id,
        sha256: draft.sha256,
        fields,
      },
    };
  });
}

/**
 * Creates the designs one by one, skipping those already in `done` and adding each new one to it,
 * so a retry never creates a finished one again. `stops` names an error every later call would meet.
 */
export async function createInOrder<T>(
  jobs: readonly DesignJob[],
  done: Map<string, T>,
  create: (job: DesignJob) => Promise<T>,
  stops: (error: unknown) => boolean = () => false,
): Promise<{ job: DesignJob; error: unknown }[]> {
  const failed: { job: DesignJob; error: unknown }[] = [];
  for (const job of jobs) {
    if (done.has(job.hypothesisId)) continue;
    try {
      done.set(job.hypothesisId, await create(job));
    } catch (error) {
      failed.push({ job, error });
      if (stops(error)) break;
    }
  }
  return failed;
}
