import type { ExecutionContents, ExecutionState, HypothesisAnswer, Reading } from "@/lib/api/services/fetch-execution";
import type { Study, StudyLine, StudyRun } from "@/lib/api/services/fetch-research";
import type { WorkspaceKind } from "@/lib/api/services/fetch-workspaces";
import { type ProjectRef, projectUrl, runDigits } from "@/lib/projects/project-url";
import { STAGE_NAME } from "@/lib/projects/stage-name";

import { answerShown, worthOf } from "../../_components/execution/evidence";
import { type Comparison, comparisons, isDraft } from "../../_components/execution/execution-model";
import type { ChipTone } from "../../_components/execution/step-parts";

/* One study: a question of the project with the runs that answer it. */

export const STAGES: readonly WorkspaceKind[] = ["data", "question", "design", "execution"];

/** The run a study is named after: its question, or the design a study without one starts from. */
export const rootOf = (study: Study): StudyRun | null => study.hypothesis ?? study.lines[0]?.design ?? null;

export const titleOf = (study: Study) => study.question ?? rootOf(study)?.title ?? "Untitled study";

/** The number of its hypothesis run; its id where a number would not name one run. */
export const studySegment = (study: Study) =>
  study.hypothesis?.workspace.primary ? runDigits(study.hypothesis.number) : study.id;

/** "6" and "execution-2", as older addresses wrote them, with the zeros of today's. */
const withZeros = (segment: string) =>
  segment.replace(/^((?:execution|design)-)?(\d+)$/, (_, stage = "", digits) => `${stage}${runDigits(Number(digits))}`);

export const findStudy = (studies: readonly Study[], segment: string) =>
  studies.find((study) => studySegment(study) === withZeros(segment) || study.id === segment);

const tipOf = (line: StudyLine) => line.execution ?? line.design;

/** "execution-002": the run a line ends with. */
export function lineSegment(line: StudyLine): string {
  const tip = tipOf(line);
  return tip.workspace.primary ? `${line.execution ? "execution" : "design"}-${runDigits(tip.number)}` : tip.id;
}

/** The line an address names, else the one to read first. */
export const findLine = (study: Study, segment: string | null): StudyLine | null =>
  study.lines.find((line) => segment && lineSegment(line) === withZeros(segment)) ?? study.lines[0] ?? null;

export function studyUrl(project: ProjectRef, study: Study, line?: StudyLine): string {
  const query = line && line !== study.lines[0] ? `?result=${encodeURIComponent(lineSegment(line))}` : "";
  return projectUrl(project, `/report/${encodeURIComponent(studySegment(study))}${query}`);
}

export const runNumber = (run: Pick<StudyRun, "number">) => `#${runDigits(run.number)}`;

export function stageRunsOf(study: Study, line: StudyLine | null): Record<WorkspaceKind, StudyRun | null> {
  return {
    data: study.data,
    question: study.hypothesis,
    design: line?.design ?? null,
    execution: line?.execution ?? null,
  };
}

/** The stages whose run is still open: what they made so far is not their last word. */
export function openStages(runs: Record<WorkspaceKind, StudyRun | null>): ReadonlySet<string> {
  return new Set(STAGES.filter((kind) => runs[kind]?.status === "running"));
}

export interface Standing {
  kind: WorkspaceKind;
  run: StudyRun | null;
  label: string;
  tone: ChipTone;
  /** How many of the four stages have finished. */
  passed: number;
}

/** How far a study is. `open`: what its screens call the open execution run it ends with. */
export function standingOf(study: Study, line: StudyLine | null, open?: { label: string; yours: boolean }): Standing {
  const runs = stageRunsOf(study, line);
  const at = STAGES.findLastIndex((kind) => runs[kind]);
  const kind = STAGES[Math.max(at, 0)];
  const run = runs[kind];
  const done = run?.status === "completed";
  const said = { kind, run, passed: Math.max(at, 0) + (done ? 1 : 0) };
  if (run?.status === "running") {
    return { ...said, label: open?.label ?? "In progress", tone: open?.yours ? "amber" : "sky" };
  }
  if (run?.status === "failed") return { ...said, label: "Failed", tone: "rose" };
  if (!done) return { ...said, label: "Stopped", tone: "muted" };
  const next = STAGES[at + 1];
  return next
    ? { ...said, label: `Next: ${STAGE_NAME[next]}`, tone: "muted" }
    : { ...said, label: "Finished", tone: "emerald" };
}

export interface ResultLine {
  label: string;
  tone: ChipTone;
  /** "H1", when the hypotheses did not come out the same. */
  tags: string[];
}

/** The line that says where the study stands: a test still open keeps it open, whatever another one found. */
export const lineAtWork = (study: Study): StudyLine | null =>
  study.lines.find((line) => line.execution?.status === "running") ?? study.lines[0] ?? null;

export interface Finding {
  comparison: Comparison;
  reading: Reading;
  /** "H1": the hypotheses it answers, when only some of them rest on it. */
  tags: string[];
}

/** "H2" for each answer: from the title of its design, else by its place. */
export const tagsOf = (state: Pick<ExecutionState, "answers" | "family">): string[] =>
  state.answers.map(
    (answer, i) =>
      state.family?.members.find((m) => m.member === answer.member)?.title?.match(/^(H\d+):/)?.[1] ?? `H${i + 1}`,
  );

/** The hypothesis each answer is about. */
export const statementsOf = (state: Pick<ExecutionState, "answers" | "family">) =>
  state.answers.map((answer) => state.family?.members.find((m) => m.design_id === answer.design)?.statement);

/** The comparisons the answers were read from. Two hypotheses read from one comparison share it. */
export function findingsOf(state: ExecutionState, contents: ExecutionContents | undefined): Finding[] {
  const found = new Map<string, Finding>();
  const all = comparisons(state, contents);
  const names = tagsOf(state);
  state.answers.forEach((answer, i) => {
    for (const { key } of answer.results ?? []) {
      for (const comparison of all) {
        const reading = [comparison.confirmation, comparison.lead].find((r) => r?.key === key);
        if (!reading) continue;
        const { compared, reference, metric } = comparison;
        const same = [compared, reference, metric, reading.part, reading.decision?.estimate].join("|");
        const entry = found.get(same) ?? { comparison, reading, tags: [] };
        entry.tags.push(names[i]);
        found.set(same, entry);
      }
    }
  });
  return [...found.values()].map((finding) => ({
    ...finding,
    tags: new Set(finding.tags).size === state.answers.length ? [] : [...new Set(finding.tags)],
  }));
}

/** What the researcher concluded, each text once (`draft`: the assistant's words, accepted as they were), with the hypotheses it is about. */
export function conclusionsOf(state: ExecutionState): { text: string; tags: string[]; draft?: true }[] {
  const written = { ...state.initial, ...state.conclusions };
  const order = state.answers.map((answer) => answer.member);
  const names = tagsOf(state);
  const found = new Map<string, string[]>();
  for (const [member, { text }] of Object.entries(written)) {
    const at = order.indexOf(member);
    found.set(text, [...(found.get(text) ?? []), ...(at < 0 ? [] : [names[at]])]);
  }
  const several = Object.keys(written).length > 1;
  return [...found]
    .map(([text, tags]) => ({
      text,
      tags: several ? tags.sort() : [],
      ...(Object.entries(written).some(([member, own]) => own.text === text && isDraft(state, member, own))
        ? { draft: true as const }
        : {}),
    }))
    .sort((a, b) => (a.tags[0] ?? "").localeCompare(b.tags[0] ?? ""));
}

/** What came out, each answer once, and what it is worth when that is the same for all. */
export function resultOf(
  answers: readonly Pick<HypothesisAnswer, "answer" | "level" | "results" | "size_that_matters">[],
  names: readonly string[] = answers.map((_, i) => `H${i + 1}`),
  statements: readonly (string | null | undefined)[] = [],
): {
  answers: ResultLine[];
  worth: { label: string; tone: ChipTone } | null;
} {
  const found = new Map<string, ResultLine>();
  answers.forEach((a, i) => {
    const { label, tone } = answerShown(a, statements[i]);
    const entry = found.get(label) ?? { label, tone, tags: [] };
    entry.tags.push(names[i]);
    found.set(label, entry);
  });
  const lines = [...found.values()];
  const levels = new Set(answers.filter((a) => a.answer !== "not_answerable").map((a) => a.level ?? null));
  return {
    answers: lines.length > 1 ? lines : lines.map((line) => ({ ...line, tags: [] })),
    worth: levels.size === 1 ? worthOf({ level: [...levels][0] }) : null,
  };
}
