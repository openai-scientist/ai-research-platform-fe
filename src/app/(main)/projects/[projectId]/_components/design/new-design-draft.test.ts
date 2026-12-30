import { describe, expect, it, vi } from "vitest";

import type { HandoffDraft } from "@/lib/api/services/fetch-design";

import {
  buildFields,
  createInOrder,
  type DraftForm,
  defaultTitle,
  designJobs,
  formProblems,
  initialForm,
  missingFields,
  problemField,
  questionGroups,
  readColumns,
} from "./new-design-draft";

const A = "hypothesis-aaaaaaaaaaaaaaaa";
const B = "hypothesis-bbbbbbbbbbbbbbbb";

function hypothesis(id: string) {
  return {
    id,
    question_type: "predict" as const,
    claim: "predictive" as const,
    population: { text: "Students of the school" },
    contrast: { kind: "models" as const, text: "The proposed model against a baseline" },
    direction: "increase" as const,
    origin: { kind: "exploration" as const },
    outcome: { column: "grade", positive_class: null },
    mechanism: "Study time raises grades",
  };
}

const draft: HandoffDraft = {
  sha256: "f".repeat(64),
  hypotheses: [A, B].map((id) => ({
    id,
    statement: `Statement of ${id.slice(-1)}`,
    look: "after",
    prediction: "The error falls",
    refuted_if: "No gain",
  })),
  fields: {
    data: {
      rows: 320,
      unit: "one student",
      unit_keys: [],
      one_row_per_unit: null,
      time_zero: null,
      time_order_column: null,
      dictionary: [
        { name: "grade", meaning: "Grade", kind: "numeric", role: "outcome", measured: "at_outcome" },
        { name: "club", meaning: "Club member", kind: "binary", role: "covariate", measured: "unknown" },
      ],
    },
    hypotheses: [hypothesis(A), hypothesis(B)],
    researcher: { prior_knowledge: "The Data Card" },
  },
};

type Fields = {
  data: { dictionary: { name: string; role: string; measured: string }[]; unit_keys: string[]; time_zero: null };
  hypotheses: Record<string, unknown>[];
  researcher: Record<string, unknown>;
};

const build = (form: DraftForm, chosen = [A]) => buildFields(draft, form, chosen) as Fields;

function edited(patch: Partial<DraftForm["hypotheses"][string]>): DraftForm {
  const form = initialForm(draft);
  form.hypotheses[A] = { ...form.hypotheses[A], ...patch };
  return form;
}

describe("the create body", () => {
  it("sends one hypothesis with every field of the draft", () => {
    const [job, ...rest] = designJobs(draft, initialForm(draft), [A], "Grades");
    expect(rest).toHaveLength(0);
    expect(job.body).toMatchObject({ title: "Grades", hypothesis_id: A, sha256: draft.sha256 });
    const fields = job.body.fields as Fields;
    expect(fields.hypotheses).toEqual([{ ...hypothesis(A), prediction: "The error falls" }]);
    expect(fields.data).toEqual(draft.fields.data);
    expect(fields.researcher).toEqual({ prior_knowledge: "The Data Card" });
  });

  it("sends the same fields for every hypothesis, each with its own title", () => {
    const jobs = designJobs(draft, initialForm(draft), [A, B], "x".repeat(120));
    expect(jobs.map((j) => j.body.hypothesis_id)).toEqual([A, B]);
    expect(jobs[0].body.fields).toBe(jobs[1].body.fields);
    expect((jobs[0].body.fields as Fields).hypotheses).toHaveLength(2);
    expect(jobs[1].body.title.startsWith("H2: ")).toBe(true);
    expect(jobs[1].body.title).toHaveLength(120);
  });

  it("numbers titles among the chosen hypotheses, also when a failed one is retried", async () => {
    const C = "hypothesis-cccccccccccccccc";
    const three = structuredClone(draft);
    three.hypotheses.push({ ...three.hypotheses[0], id: C });
    three.fields.hypotheses.push(hypothesis(C));
    const jobs = designJobs(three, initialForm(three), [A, C], "Grades");
    expect(jobs.map((j) => j.body.title)).toEqual(["H1: Grades", "H2: Grades"]);
    // the dialog still names them by their place in the handoff
    expect(jobs.map((j) => j.label)).toEqual(["H1", "H3"]);

    const done = new Map([[A, "design-a"]]);
    const create = vi.fn(async (job: (typeof jobs)[number]) => job.body.title);
    await createInOrder(designJobs(three, initialForm(three), [A, C], "Grades"), done, create);
    expect(done.get(C)).toBe("H2: Grades");
  });

  it("omits empty optional values and keeps a typed prediction", () => {
    const empty = edited({ prediction: "  ", horizon: "" });
    empty.intendedUse = " ";
    expect(build(empty).hypotheses[0]).not.toHaveProperty("prediction");
    expect(build(empty).hypotheses[0].outcome).not.toHaveProperty("horizon");
    expect(build(empty).researcher).not.toHaveProperty("intended_use");

    const typed = build(edited({ prediction: " Grades rise ", horizon: "end of term" })).hypotheses[0];
    expect(typed.prediction).toBe("Grades rise");
    expect(typed.outcome).toMatchObject({ column: "grade", horizon: "end of term" });
  });

  it("drops the outcome when none is chosen", () => {
    expect(build(edited({ questionType: "explore", outcome: "" })).hypotheses[0]).not.toHaveProperty("outcome");
  });

  it("keeps a hypothesis found after a look as exploration", () => {
    const changed = structuredClone(draft);
    changed.fields.hypotheses[0].origin = { kind: "theory" } as never;
    const fields = buildFields(changed, initialForm(changed), [A]) as Fields;
    expect(fields.hypotheses[0].origin).toEqual({ kind: "exploration" });
  });

  it("writes the two groups as row filters", () => {
    const form = edited({ questionType: "compare_groups", groupColumn: "club", groupA: "1", groupB: "0" });
    expect(build(form).hypotheses[0].contrast).toEqual({
      kind: "groups",
      text: "The proposed model against a baseline",
      groups: {
        a: [{ column: "club", op: "==", value: 1 }],
        b: [{ column: "club", op: "==", value: 0 }],
        a_label: "club = 1",
        b_label: "club = 0",
      },
    });
  });

  it("asks nothing about an amount and sends its comparison back as it came", () => {
    const base = structuredClone(draft);
    const [first, ...rest] = base.fields.hypotheses;
    const amount = { ...first, question_type: "compare_groups" as const, contrast: { kind: "amount" as const } };
    const handed = { ...base, fields: { ...base.fields, hypotheses: [amount, ...rest] } };
    const form = initialForm(handed);
    expect(formProblems(handed, form, [A]).filter((p) => /contrast|groups/.test(p.field))).toEqual([]);
    expect((buildFields(handed, form, [A]) as Fields).hypotheses[0].contrast).toEqual({ kind: "amount" });
  });

  it("gives a comparison a contrast and a description none", () => {
    expect(build(edited({ questionType: "describe" })).hypotheses[0].contrast).toEqual({
      kind: "none",
      text: "No comparison",
    });
    expect(build(edited({ questionType: "ablation" })).hypotheses[0].contrast).toMatchObject({ kind: "components" });
  });

  it("drops an order column that is not a time column", () => {
    const changed = structuredClone(draft);
    if (changed.fields.data) changed.fields.data.time_order_column = "club";
    expect(buildFields(changed, initialForm(changed), [A]).data).toMatchObject({ time_order_column: null });
  });
});

describe("what a prediction compares", () => {
  const withColumns = structuredClone(draft);
  withColumns.fields.data?.dictionary.push(
    { name: "hours", meaning: "Hours", kind: "numeric", role: "candidate_predictor", measured: "unknown" },
    { name: "late", meaning: "Late", kind: "numeric", role: "other", measured: "after_time_zero" },
  );
  for (const h of withColumns.hypotheses)
    Object.assign(h, { predictors: ["club", "hours", "late"], baseline: ["club"] });
  const contrastOf = (form: DraftForm) => (buildFields(withColumns, form, [A]) as Fields).hypotheses[0].contrast;

  it("reads the known columns, then the new ones as well, without a column known too late", () => {
    const form = initialForm(withColumns);
    expect(readColumns(withColumns, form, A)).toEqual(["club", "hours"]);
    expect(contrastOf(form)).toEqual({
      kind: "feature_sets",
      text: "A model that also reads hours against one that reads only club",
      sets: [
        { id: "known", label: "Known columns only", columns: ["club"] },
        { id: "with_new", label: "With the new columns", columns: ["club", "hours"] },
      ],
    });
  });

  it("compares with an empty baseline when all is new, and refuses when nothing is", () => {
    const form = initialForm(withColumns);
    form.hypotheses[A].baseline = [];
    expect(contrastOf(form)).toEqual({
      kind: "models",
      text: "A model that reads club, hours against a baseline that reads no column",
    });
    form.hypotheses[A].baseline = ["club", "hours"];
    expect(formProblems(withColumns, form, [A]).map((p) => p.field)).toEqual([`${A}.baseline`]);
  });
});

describe("checks before creating", () => {
  it("passes a sound draft", () => {
    expect(formProblems(draft, initialForm(draft), [A, B])).toEqual([]);
  });

  it("names what is missing", () => {
    const form = edited({ questionType: "compare_groups", outcome: "", prediction: "" });
    expect(formProblems(draft, form, [A]).map((p) => p.field)).toEqual([
      `${A}.prediction`,
      `${A}.outcome`,
      `${A}.groups`,
    ]);
    expect(problemField("hypotheses.contrast.groups", A)).toBe(`${A}.groups`);
    expect(problemField("data.sealed", A)).toBeNull();
  });

  it("asks only what is missing, and keeps asking while it is answered", () => {
    expect(missingFields(draft, initialForm(draft), [A, B], [])).toEqual([]);
    const changed = structuredClone(draft);
    changed.fields.hypotheses[0].outcome = undefined as never;
    const form = initialForm(changed);
    expect(missingFields(changed, form, [A, B], [])).toEqual([`${A}.outcome`]);
    form.hypotheses[A].outcome = "grade";
    expect(missingFields(changed, form, [A], [])).toEqual([`${A}.outcome`]);
    expect(missingFields(changed, form, [B], [`${A}.outcome`])).toEqual([]);
  });

  it("asks once what several hypotheses miss alike", () => {
    const form = initialForm(draft);
    for (const id of [A, B]) form.hypotheses[id].outcome = "";
    const fields = [`${B}.outcome`, `${B}.prediction`, `${A}.outcome`, `${A}.prediction`];
    expect(questionGroups(form, [A, B], fields)).toEqual([
      [`${A}.outcome`, `${B}.outcome`],
      [`${B}.prediction`],
      [`${A}.prediction`],
    ]);
    form.hypotheses[A].outcome = "grade";
    expect(questionGroups(form, [A, B], [`${A}.outcome`, `${B}.outcome`])).toHaveLength(2);
  });

  it("prefills a title", () => {
    expect(defaultTitle(draft, [A])).toBe("Statement of a");
    const [first, second] = draft.hypotheses;
    const long = { ...draft, hypotheses: [{ ...first, statement: "seven words ".repeat(12) }, second] };
    expect(defaultTitle(long, [A])).toBe(`${"seven words ".repeat(9)}seven…`);
    expect(defaultTitle(draft, [A, B])).toBe("Study of grade");
  });
});

describe("creating in order", () => {
  const jobs = designJobs(draft, initialForm(draft), [A, B], "Grades");

  it("keeps what was created and does not create it again", async () => {
    const done = new Map<string, string>();
    const create = vi.fn(async (job: (typeof jobs)[number]) => {
      if (job.hypothesisId === B) throw new Error("refused");
      return "design-a";
    });
    const failed = await createInOrder(jobs, done, create);
    expect(failed.map((f) => f.job.label)).toEqual(["H2"]);
    expect([...done]).toEqual([[A, "design-a"]]);

    const retry = vi.fn(async () => "design-b");
    expect(await createInOrder(jobs, done, retry)).toEqual([]);
    expect(retry).toHaveBeenCalledTimes(1);
    expect([...done.keys()]).toEqual([A, B]);
  });

  it("stops at an error every later call would meet", async () => {
    const create = vi.fn(async () => {
      throw new Error("stale");
    });
    await createInOrder(jobs, new Map<string, never>(), create, () => true);
    expect(create).toHaveBeenCalledTimes(1);
  });
});
