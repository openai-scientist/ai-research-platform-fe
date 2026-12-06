// Pipeline runs: the Platform (logos) runs a research run as stages on engines (`hypothesis`) and relays each
// engine's events in one envelope (`class`, `step_key`, `phase`, `stage_run_id`). The engine's content events
// (`<stage_key>.<kind>`, `logos_contract.activity`) carry the payloads the scenes draw; its progress events
// (`<stage_key>.progress`) become the live narration; the run, stage, step and gate events do not map one to one. This
// adapter turns the envelopes into the run studio's events, so the reducer and every scene work as they do for Popper.

import type {
  AgentRole,
  CertaintyCheckRow,
  FindingsCheckRow,
  Gate,
  GateAnswer,
  GateKind,
  HarnessActivity,
  HarnessCheckItem,
  LiveProposal,
  PiAdvice,
  PlannedStage,
  ResearcherCheck,
  ReviewFinding,
  ReviewMode,
  RoundKind,
  RunEvent,
  RunStage,
  ScreeningCheckRow,
  SearchProgress,
  StagePlan,
  StagePlanStep,
} from "./contract";

/** A stored event of a pipeline run, as the backend sends it. */
export interface PipelineEnvelope {
  seq: number;
  run_id: string;
  ts: string;
  type: string;
  stage_key?: string | null;
  stage_run_id?: string | null;
  step_key?: string | null;
  phase?: string | null;
  class?: "lifecycle" | "activity" | "platform";
  refs?: string[];
  iteration?: number;
  actor?: string | null;
  /** A line the backend wrote about the event, such as the PI's reasoning for a decision. */
  summary?: string | null;
  payload: Record<string, unknown>;
}

/** Where an answer goes: a gate of the engine, or the accept of a finished stage. */
export type GateRoute =
  | {
      to: "gate";
      stageRunId: string;
      kind: "question" | "artifact_review";
      /** For a hypotheses gate: the set under review, and the reviewer's findings as the engine sent them. */
      artifactId?: string;
      findings?: Record<string, unknown>[];
    }
  | { to: "accept"; stageRunId: string; hypothesisIds: string[]; artifactId?: string }
  /** The PI's charter: endorse its draft, or write it yourself; `retry` asks the PI again after it failed. */
  | { to: "charter"; consultationId: string };

type Step = Omit<StagePlanStep, "id">;

// The steps the run studio shows for the engine's work, plus the independent review and the accept.
const STEPS: Record<string, Step> = {
  charter: {
    title: "Draft the plan",
    actor: "pi",
    pipeline_stage: 1,
    gate: "charter",
    artifact: "Charter",
    explain: "The PI drafts the question, the scope and the criteria every later stage is judged by.",
  },
  goal: {
    title: "Set the goal",
    actor: "strategist",
    pipeline_stage: 1,
    artifact: "Research goal",
    explain: "Writes the goal: problem, objective, scope and success criteria.",
  },
  decompose: {
    title: "Split it into sub-questions",
    actor: "strategist",
    pipeline_stage: 2,
    artifact: "Sub-question tree",
    explain: "Prioritised sub-questions, each linked to the goal, with their risks.",
  },
  evaluate: {
    title: "Rate the topic",
    actor: "pi",
    pipeline_stage: 2,
    artifact: "Topic score",
    explain: "Scores novelty, specificity and feasibility before any search starts.",
  },
  strategy: {
    title: "Translate Data Card into search protocol",
    actor: "librarian",
    pipeline_stage: 3,
    artifact: "Search protocol",
    explain: "Maps dataset roles and columns to scholarly concepts, synonyms, and PECO rules, then locks the queries.",
  },
  collect: {
    title: "Query scholarly sources & deduplicate",
    actor: "code",
    pipeline_stage: 4,
    artifact: "Candidate list",
    explain: "Code sends every locked query to the configured scholarly databases and merges duplicates.",
  },
  score: {
    title: "Score every paper",
    actor: "librarian",
    pipeline_stage: 5,
    artifact: "Screened scores",
    explain: "Relevance and quality scores from 0 to 1.",
  },
  reject: {
    title: "Reject wrong-field matches",
    actor: "librarian",
    pipeline_stage: 5,
    explain: "Papers that share words but not the field are excluded with a reason.",
  },
  shortlist: {
    title: "Keep the shortlist",
    actor: "librarian",
    pipeline_stage: 5,
    artifact: "Shortlist",
    explain: "What clears both bars is kept with a one-line reason.",
  },
  screen_gate: {
    title: "Human check: shortlist",
    actor: "pi",
    pipeline_stage: 5,
    gate: "screen",
    explain: "Approve the papers, remove ones you do not trust, or search again.",
  },
  extract: {
    title: "Extract a card per paper",
    actor: "librarian",
    pipeline_stage: 6,
    artifact: "Knowledge cards",
    explain: "Problem, method, data, metrics, findings and limitations from the abstract.",
  },
  cluster: {
    title: "Group into schools of thought",
    actor: "theorist",
    pipeline_stage: 7,
    explain: "Cards are grouped by approach.",
  },
  overview: { title: "Sum up the field", actor: "theorist", pipeline_stage: 7, explain: "Where the evidence stands." },
  tension: {
    title: "Find where they disagree",
    actor: "theorist",
    pipeline_stage: 7,
    explain: "Where two groups pull in different directions.",
  },
  gaps: {
    title: "Name the gaps",
    actor: "theorist",
    pipeline_stage: 7,
    artifact: "Gap map",
    explain: "Each gap is traced to the cards that point to it.",
  },
  rank: { title: "Rank the opportunities", actor: "theorist", pipeline_stage: 7, explain: "Gaps ordered by priority." },
  debate: {
    title: "Compare the perspectives",
    actor: "theorist",
    pipeline_stage: 8,
    artifact: "Perspectives",
    explain:
      "Each perspective proposes hypotheses; in debate rounds they challenge each other, answer every challenge, and review the answers.",
  },
  write: {
    title: "Write each hypothesis",
    actor: "theorist",
    pipeline_stage: 8,
    artifact: "Hypotheses",
    explain: "Statement, gap, evidence, prediction and the result that would falsify it.",
  },
  check: {
    title: "Check novelty",
    actor: "librarian",
    pipeline_stage: 8,
    artifact: "Novelty check",
    explain: "Searches the literature for each prediction and judges whether a paper already tests it.",
  },
  select: { title: "Pick the set", actor: "pi", pipeline_stage: 8, explain: "The final hypotheses of this run." },
  review: {
    title: "Independent review",
    actor: "reviewer",
    pipeline_stage: 8,
    artifact: "Review findings",
    explain: "A second model, separate from the writers, checks each hypothesis and reports what must change.",
  },
  hypotheses_gate: {
    title: "Human check: hypotheses",
    actor: "pi",
    pipeline_stage: 8,
    gate: "hypotheses",
    explain: "Read the hypotheses with their review findings and map, then approve the set or send it back.",
  },
  questions: {
    title: "Lay out the questions",
    actor: "strategist",
    pipeline_stage: 9,
    explain: "Your topic and the sub-questions it decomposes into, from stages 1 and 2.",
  },
  foundation: {
    title: "Lay the research foundation",
    actor: "librarian",
    pipeline_stage: 9,
    explain: "The findings from stage 6, the claims they support or contradict, and the gaps from stage 7.",
  },
  reasoning: {
    title: "Tie in the hypotheses",
    actor: "theorist",
    pipeline_stage: 9,
    artifact: "Semantic graph",
    explain:
      "Each hypothesis from stage 8: the sub-question it answers, the gap it addresses, and the claims that give it a rationale or challenge it.",
  },
  contribution: {
    title: "State what each would contribute",
    actor: "theorist",
    pipeline_stage: 9,
    explain: "What each hypothesis would add if it holds. Expected only: nothing has been tested.",
  },
  canvas: {
    title: "Fill the research canvas",
    actor: "reporter",
    pipeline_stage: 9,
    artifact: "Research canvas",
    explain:
      "The nine pieces of the AMJ Management Research Canvas, filled from the run. Findings stay open until something is tested.",
  },
  accept: {
    title: "Accept the hypotheses",
    actor: "pi",
    pipeline_stage: 9,
    gate: "accept",
    explain: "Pick the hypotheses that go forward; the run ends once you accept.",
  },
  stage_outcome: {
    title: "Accept the Hypothesis stage",
    actor: "pi",
    pipeline_stage: 8,
    gate: "decision",
    artifact: "Published hypotheses",
    explain: "Review the published hypotheses and accept the stage to hand them to the next stage.",
  },
  eligibility: {
    title: "Check candidate eligibility",
    actor: "librarian",
    pipeline_stage: 5,
    artifact: "Eligibility decisions",
    explain: "Each candidate has the eligibility score and inclusion reason emitted by the backend.",
  },
  read: {
    title: "Review the available literature",
    actor: "librarian",
    pipeline_stage: 6,
    artifact: "Literature base",
    explain: "Review the literature and evidence the current stage made available.",
  },
  gap_choice: {
    title: "Choose literature gaps",
    actor: "pi",
    pipeline_stage: 7,
    gate: "decision",
    explain: "Light mode pauses for the researcher to choose from the ranked gaps.",
  },
  develop: {
    title: "Develop hypotheses",
    actor: "theorist",
    pipeline_stage: 8,
    artifact: "Hypothesis candidates",
    explain: "Develop hypotheses from the selected literature gaps.",
  },
  hypothesis_choice: {
    title: "Choose hypotheses",
    actor: "pi",
    pipeline_stage: 8,
    gate: "decision",
    explain: "Light mode pauses for the researcher to choose hypotheses for experiment design.",
  },
  independent_review: {
    title: "Independent review",
    actor: "reviewer",
    pipeline_stage: 8,
    artifact: "Review findings",
    explain: "The independent review artifact reports any findings and whether the review passed.",
  },
  stage_review: {
    title: "Review the Hypothesis stage",
    actor: "pi",
    pipeline_stage: 8,
    gate: "decision",
    explain: "Light mode asks the researcher to approve the completed Hypothesis stage or send it back.",
  },
};

interface Screen {
  key: string;
  stage: RunStage;
  round?: number;
  round_kind?: RoundKind;
  title: string;
  pipeline: number[];
  cast: AgentRole[];
  purpose: string;
  reads: string[];
  steps: string[];
}

// The screens of a hypothesis stage, keyed as a Popper run keys them.
const SCREENS: Screen[] = [
  {
    key: "scope",
    stage: "scope",
    title: "Scope the question",
    pipeline: [1, 2],
    cast: ["strategist", "pi"],
    purpose:
      "Your topic becomes a research goal and a tree of prioritised sub-questions, and the topic is rated before any search starts.",
    reads: ["Your topic", "Your fields"],
    steps: ["charter", "goal", "decompose", "evaluate"],
  },
  {
    key: "search",
    stage: "search",
    title: "Search the literature",
    pipeline: [3, 4],
    cast: ["librarian"],
    purpose:
      "Queries derived from the sub-questions go to the configured scholarly sources and everything found is merged into one deduplicated list.",
    reads: ["Sub-question tree"],
    steps: ["strategy", "collect"],
  },
  {
    key: "screen",
    stage: "screen",
    title: "Screen the papers",
    pipeline: [5],
    cast: ["librarian", "pi"],
    purpose:
      "Every candidate is scored for relevance and quality; only papers that clear both bars are kept and every decision carries a reason.",
    reads: ["Candidate list", "Sub-question tree"],
    steps: ["score", "reject", "shortlist", "screen_gate"],
  },
  {
    key: "read",
    stage: "read",
    title: "Read and extract",
    pipeline: [6],
    cast: ["librarian"],
    purpose: "Each shortlisted paper becomes one knowledge card; fields the abstract does not support stay empty.",
    reads: ["Shortlist"],
    steps: ["extract"],
  },
  {
    key: "synthesize",
    stage: "synthesize",
    title: "Find the gaps",
    pipeline: [7],
    cast: ["theorist"],
    purpose: "Cards are grouped into schools of thought and research gaps are traced back to the cards behind them.",
    reads: ["Knowledge cards", "Sub-question tree"],
    steps: ["cluster", "overview", "tension", "gaps", "rank"],
  },
  {
    key: "r1-hypothesize",
    stage: "hypothesize",
    title: "Hypothesize",
    pipeline: [8],
    cast: ["theorist", "methodologist", "skeptic", "librarian", "reviewer", "pi"],
    purpose:
      "Several perspectives propose hypotheses; the final set links each one to a gap, to evidence and to the result that would prove it wrong. An independent reviewer checks the set, then each prediction is checked against the literature.",
    reads: ["Gap map", "Shortlist"],
    steps: ["debate", "write", "select", "review", "check"],
  },
  {
    key: "map",
    stage: "map",
    title: "Map the argument",
    pipeline: [9],
    cast: ["strategist", "librarian", "theorist", "reporter"],
    purpose:
      "Everything the run found is drawn as one semantic graph, from the evidence to what each hypothesis would contribute, and laid out on the nine pieces of a research canvas.",
    reads: ["Sub-question tree", "Knowledge cards", "Gap map", "Hypotheses"],
    steps: ["questions", "foundation", "reasoning", "contribution", "canvas", "hypotheses_gate", "accept"],
  },
];

/**
 * The engine's steps (`step_key`) and the screen each one starts. `verify` checks novelty (the hypotheses screen) and
 * then draws the argument map (the map screen), so its content picks the screen instead.
 */
const SCREEN_OF: Record<string, string> = {
  understand: "scope",
  search: "search",
  screen: "screen",
  extract: "read",
  read: "read",
  synthesize: "synthesize",
  // Each round of hypotheses has its own screen, `r1-hypothesize`, `r2-hypothesize`…
  hypothesize: "hypothesize",
  critique: "hypothesize",
  lock: "map",
};

/** The content kinds of the hypothesis engine (`logos_contract.activity.hypothesis`). */
const CONTENT = new Set([
  "scope.goal",
  "problem.subquestion",
  "problem.risk",
  "topic.evaluated",
  "search.protocol",
  "search.strategy",
  "search.query",
  "search.sources",
  "literature.batch",
  "literature.request",
  "literature.merged",
  "literature.collected",
  "screen.criteria",
  "screen.eligibility",
  "screen.flow",
  "screen.scored",
  "screen.rejected",
  "screen.kept",
  "card.extracted",
  "synthesis.cluster",
  "synthesis.set_aside",
  "synthesis.overview",
  "synthesis.tension",
  "synthesis.gap",
  "synthesis.ranked",
  "debate.turn",
  "hypothesis.drafted",
  "idea.set_aside",
  "hypothesis.selected",
  "hypothesis.checked",
  "rule.checked",
  "map.node",
  "map.edge",
  "canvas.piece",
]);

/** The rows of a check of the review a question carries as data, or undefined for any other question. */
function researcherCheck(raw: unknown): ResearcherCheck | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const data = raw as Record<string, unknown>;
  const key = typeof data.key === "string" ? data.key : "";
  const rows = Array.isArray(data.rows)
    ? data.rows.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object")
    : [];
  if (!key || !rows.length) return undefined;
  const ok = rows.every((row) => typeof row.id === "string");
  if (!ok) return undefined;
  switch (data.check) {
    case "screening":
      return { check: "screening", key, rows: rows as unknown as ScreeningCheckRow[] };
    case "findings":
      return { check: "findings", key, rows: rows as unknown as FindingsCheckRow[] };
    case "certainty":
      return {
        check: "certainty",
        key,
        rows: rows as unknown as CertaintyCheckRow[],
        noteNeeded: data.note_needed === true,
      };
    default:
      return undefined;
  }
}

/** Withdraws the content of one scope: the engine is doing that work again. */
const RESET = "content.reset";

/** The screen that shows each content scope (a stage of the engine's science). */
const SCOPE_SCREEN: Record<string, string> = {
  "stage-01": "scope",
  "stage-02": "scope",
  "stage-03": "search",
  "stage-04": "search",
  "stage-05": "screen",
  "stage-06": "read",
  "stage-07": "synthesize",
  "stage-08": "hypothesize",
  "stage-09": "map",
};

/** The step each progress event of the engine narrates. */
const PROGRESS_STEP: Record<string, string> = {
  queries: "collect",
  query: "collect",
  screen_plan: "score",
  screen_batch: "score",
  cards_plan: "extract",
  card: "extract",
  perspectives_plan: "debate",
  perspective: "debate",
  critique: "debate",
  review: "debate",
  judged: "debate",
  merge: "write",
  novelty: "check",
};

/** The step each of the engine's nine science stages starts, and what is said while its model works. */
const STARTED: Record<number, { step: string; text: string }> = {
  1: { step: "goal", text: "Turning your topic into a research goal: problem, objective, scope and success." },
  2: { step: "decompose", text: "Splitting the goal into sub-questions and noting the risks of each." },
  3: { step: "strategy", text: "Planning search angles and short queries for each sub-question." },
  4: { step: "collect", text: "Sending the queries to the literature sources." },
  5: { step: "score", text: "Scoring every candidate for relevance and quality." },
  6: { step: "extract", text: "Reading the shortlisted papers, one knowledge card each." },
  7: { step: "cluster", text: "Grouping the cards into schools of thought to find the gaps." },
  8: { step: "debate", text: "The perspectives are reading the gaps to propose hypotheses." },
  9: {
    step: "questions",
    text: "Drawing the argument map: the questions, the foundation, the reasoning and the contribution.",
  },
};

/** The agent who speaks for each perspective of the debate (prompt domains name them differently). */
const PERSPECTIVE: Record<string, AgentRole> = {
  innovator: "theorist",
  pragmatist: "methodologist",
  contrarian: "skeptic",
  theorist: "theorist",
  phenomenologist: "methodologist",
  experimentalist: "skeptic",
  model_builder: "theorist",
  fba_analyst: "methodologist",
};

/**
 * Content that starts a step. Narration starts steps too (its `message_id` ends with the step id), so content that
 * also comes during another step, such as papers rejected while the scores come in, starts none.
 */
const OPENS: Record<string, string> = {
  "scope.goal": "goal",
  "problem.subquestion": "decompose",
  "topic.evaluated": "evaluate",
  "search.strategy": "strategy",
  "literature.request": "collect",
  "literature.batch": "collect",
  "screen.criteria": "score",
  "screen.eligibility": "score",
  "screen.scored": "score",
  "screen.kept": "shortlist",
  "card.extracted": "extract",
  "synthesis.cluster": "cluster",
  "synthesis.overview": "overview",
  "synthesis.tension": "tension",
  "synthesis.gap": "gaps",
  "synthesis.ranked": "rank",
  "debate.turn": "debate",
  "hypothesis.drafted": "write",
  "hypothesis.checked": "check",
  "hypothesis.selected": "select",
  "review.finding": "review",
  "canvas.piece": "canvas",
};

/** The map step that draws each kind of node and relation (idea2hypothesis `platform_events._MAP_STEP`). */
const MAP_STEP: Record<string, string> = {
  question: "questions",
  decomposes_into: "questions",
  evidence: "foundation",
  claim: "foundation",
  gap: "foundation",
  supports: "foundation",
  contradicts: "foundation",
  motivates: "foundation",
  hypothesis: "reasoning",
  assumption: "reasoning",
  proposes_answer_to: "reasoning",
  provides_rationale_for: "reasoning",
  addresses: "reasoning",
  depends_on: "reasoning",
  contribution: "contribution",
  informs: "contribution",
  targets: "contribution",
};

const ROLES = new Set<string>([
  "steward",
  "strategist",
  "librarian",
  "theorist",
  "methodologist",
  "skeptic",
  "pi",
  "interpreter",
  "reporter",
  "reviewer",
  "code",
]);

/** Gates of a pipeline run: the shortlist, the hypotheses, then the accept. */
const STOPS: GateKind[] = ["charter", "screen", "hypotheses", "accept"];

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The first stop among a screen's steps, if it has one. */
const firstGate = (steps: string[]) => steps.map((id) => STEPS[id].gate).find(Boolean);

function stagePlan(screen: Screen): StagePlan {
  return {
    key: screen.key,
    stage: screen.stage,
    ...(screen.round ? { round: screen.round, round_kind: screen.round_kind } : {}),
    title: screen.title,
    has_gate: screen.steps.some((id) => STEPS[id].gate),
    ...(firstGate(screen.steps) ? { gate: firstGate(screen.steps) } : {}),
    pipeline: screen.pipeline,
    purpose: screen.purpose,
    reads: screen.reads,
    cast: screen.cast,
    steps: screen.steps.map((id) => ({ id, ...STEPS[id] })),
  };
}

function planned(screen: Screen): PlannedStage {
  const { purpose: _purpose, reads: _reads, cast: _cast, steps: _steps, ...rest } = stagePlan(screen);
  return rest;
}

/**
 * A finding of the engine's own review (`<stage_key>.review.finding`) in the Platform's shape, numbered as the engine
 * numbers it in the review it publishes: `F<round>-<n>`, anchored to one field of one hypothesis or to the whole set.
 */
function reviewFinding(raw: Record<string, unknown>, n: number, artifactId?: string): Record<string, unknown> {
  // the harness review names the record a finding bears on (`subject`, "H2") and its path in the object
  // ("candidates.1.falsify.text"); the part of the hypothesis is the first named step of that path
  const hypothesis = raw.hypothesis_id ? String(raw.hypothesis_id) : raw.subject ? String(raw.subject) : null;
  const field = raw.hypothesis_id
    ? String(raw.field ?? "")
    : (String(raw.field ?? "")
        .split(".")
        .find((part) => part && part !== "candidates" && !/^\d+$/.test(part)) ?? "");
  return {
    finding_id: `F${Number(raw.round ?? 1)}-${n}`,
    anchor: {
      artifact_id: artifactId ?? null,
      locator: hypothesis ? `item:${hypothesis}/${field}` : "document:hypotheses",
    },
    severity: raw.severity ?? "minor",
    kind: raw.kind ?? "fix",
    category: raw.category ?? "other",
    issue: String(raw.issue ?? ""),
    ...(raw.suggestion ? { suggestion: String(raw.suggestion) } : {}),
    author: "reviewer",
    evidence_refs: [],
  };
}

/** What a progress event of the engine says while the work goes on, or null when it says nothing new. */
function narration(kind: string, p: Record<string, unknown>, sources: string[]): string | null {
  const n = (key: string) => Number(p[key] ?? 0);
  switch (kind) {
    case "queries": {
      const total = n("planned") + n("expanded");
      const names =
        sources.length > 2 ? `${sources.slice(0, -1).join(", ")} and ${sources.at(-1)}` : sources.join(" and ");
      return `Sending ${plural(total, "query", "queries")} to ${names || "the sources"}.`;
    }
    case "query": {
      const hits = Object.values((p.hits ?? {}) as Record<string, number>).reduce((a, b) => a + Number(b), 0);
      const text = String(p.text ?? "");
      const short = text.length > 60 ? `${text.slice(0, 57).trimEnd()}…` : text;
      return `Query ${n("index")} of ${n("total")}: “${short}”, ${plural(hits, "hit")} (${n("raw")} so far).`;
    }
    case "scout":
      return `Following the citations of ${plural(n("papers"), "paper")} for more candidates.`;
    case "screen_plan": {
      const aside = ((p.prefiltered ?? []) as unknown[]).length;
      return `Scoring ${plural(n("to_screen"), "paper")} in ${plural(n("batches"), "batch", "batches")} against the relevance and quality bars${aside ? `; ${plural(aside, "paper")} set aside before scoring` : ""}.`;
    }
    case "screen_batch": {
      const rows = (p.decisions ?? []) as { decision?: string }[];
      const clear = rows.filter((d) => d.decision === "kept").length;
      return `Batch ${n("index")} of ${n("total")} scored: ${clear} of ${rows.length} clear both bars.`;
    }
    case "cards_plan": {
      const cached = n("cached");
      return `Reading ${plural(n("total"), "abstract")}, one knowledge card each${cached ? ` (${cached} already read)` : ""}.`;
    }
    case "perspectives_plan": {
      const roles = ((p.roles ?? []) as string[]).map((r) => AGENT_NAME[PERSPECTIVE[r] ?? "theorist"]);
      return `${roles.length ? `The ${roles.join(", ")}` : "Each perspective"} ${roles.length === 1 ? "is" : "are"} proposing hypotheses from the gaps.`;
    }
    case "perspective":
    case "critique":
    case "review": {
      const who = AGENT_NAME[PERSPECTIVE[String(p.role)] ?? "theorist"];
      const round = n("round");
      if (kind === "critique") return `The ${who} challenged the other perspectives' hypotheses in round ${round}.`;
      if (kind === "review") return `The ${who} reviewed the answers to its challenges in round ${round}.`;
      return round ? `The ${who} answered the challenges in round ${round}.` : `The ${who} proposed its hypotheses.`;
    }
    case "judged":
      return "An independent reviewer model ranked the positions.";
    case "merge":
      return "Merging the positions into one set of hypotheses.";
    case "novelty":
      return `Searching the literature for each of the ${plural(n("hypotheses"), "hypothesis", "hypotheses")}.`;
    case "restart":
      return "Starting this step again.";
    default:
      return null;
  }
}

const AGENT_NAME: Record<string, string> = { theorist: "Theorist", methodologist: "Methodologist", skeptic: "Skeptic" };

const SOURCE_LABELS: Record<string, string> = {
  arxiv: "arXiv",
  crossref: "Crossref",
  openalex: "OpenAlex",
  semantic_scholar: "Semantic Scholar",
  s2: "Semantic Scholar",
  pubmed: "PubMed",
  europe_pmc: "Europe PMC",
};

const HARNESS_ITEMS: Record<string, { stage: RunStage; label: string; actor: AgentRole }> = {
  protocol: { stage: "search", label: "Search protocol", actor: "librarian" },
  search_log: { stage: "search", label: "Search log", actor: "code" },
  stopping: { stage: "search", label: "Stopping rule", actor: "code" },
  screening: { stage: "screen", label: "Screening agreement", actor: "code" },
  cards: { stage: "read", label: "Knowledge cards", actor: "code" },
  appraisal: { stage: "read", label: "Evidence appraisal", actor: "code" },
  evidence_map: { stage: "synthesize", label: "Evidence map", actor: "theorist" },
  brief: { stage: "synthesize", label: "Evidence brief", actor: "theorist" },
  selected_gaps: { stage: "synthesize", label: "Selected gaps", actor: "theorist" },
  hypotheses: { stage: "hypothesize", label: "Hypotheses", actor: "theorist" },
  literature_hypotheses: { stage: "hypothesize", label: "Literature hypotheses", actor: "theorist" },
  data_hypotheses: { stage: "hypothesize", label: "Data-driven hypotheses", actor: "theorist" },
  selected_set: { stage: "hypothesize", label: "Selected hypothesis set", actor: "pi" },
};

interface HarnessToolMeta {
  stage?: RunStage;
  step?: string;
  actor: AgentRole;
  title: string;
  milestone?: boolean;
}

const HARNESS_TOOLS: Record<string, HarnessToolMeta> = {
  write_protocol: {
    stage: "search",
    step: "strategy",
    actor: "librarian",
    title: "Drafted search protocol",
    milestone: true,
  },
  lock_protocol: {
    stage: "search",
    step: "strategy",
    actor: "librarian",
    title: "Locked search protocol",
    milestone: true,
  },
  run_search: { stage: "search", step: "collect", actor: "code", title: "Ran literature search", milestone: true },
  review_round: {
    stage: "search",
    step: "collect",
    actor: "librarian",
    title: "Completed literature review round",
    milestone: true,
  },
  screen: {
    stage: "screen",
    step: "eligibility",
    actor: "code",
    title: "Screened candidate papers",
    milestone: true,
  },
  extract_cards: {
    stage: "read",
    step: "read",
    actor: "code",
    title: "Extracted knowledge cards",
    milestone: true,
  },
  appraise: { stage: "read", step: "read", actor: "code", title: "Appraised evidence strength", milestone: true },
  build_map: { stage: "synthesize", step: "rank", actor: "theorist", title: "Built evidence map", milestone: true },
  write_brief: { stage: "synthesize", step: "rank", actor: "theorist", title: "Wrote evidence brief", milestone: true },
  record_gap_choice: {
    stage: "synthesize",
    step: "rank",
    actor: "theorist",
    title: "Selected literature gaps",
    milestone: true,
  },
  propose_hypothesis: {
    stage: "hypothesize",
    step: "develop",
    actor: "theorist",
    title: "Proposed a hypothesis",
    milestone: true,
  },
  select_set: {
    stage: "hypothesize",
    step: "develop",
    actor: "pi",
    title: "Selected final hypothesis set",
    milestone: true,
  },
  finish: {
    stage: "hypothesize",
    step: "develop",
    actor: "pi",
    title: "Completed hypothesis drafting",
    milestone: true,
  },
  cannot_repair: {
    stage: "hypothesize",
    step: "develop",
    actor: "pi",
    title: "Reported unresolved check",
    milestone: true,
  },
  project_brief: { actor: "code", title: "Reviewed project brief" },
  dictionary_columns: { actor: "code", title: "Reviewed dataset column dictionary" },
  project_records: { actor: "code", title: "Reviewed project records" },
  read_object: { actor: "code", title: "Inspected stage records" },
  contract_status: { actor: "code", title: "Checked stage readiness" },
};

/** Tools an agent calls to read what is recorded: the agent of the step is the one reading, though code
 * serves the read with no model. */
const READ_TOOLS = new Set([
  "project_brief",
  "dictionary_columns",
  "project_records",
  "read_object",
  "contract_status",
]);

const HARNESS_WORKFLOW_EVENTS = new Set([
  "hypothesis.screen.eligibility",
  "hypothesis.screen_progress",
  "hypothesis.ask_user",
  "hypothesis.search_progress",
  "hypothesis.cards_progress",
  "hypothesis.appraise_progress",
  "hypothesis.item",
  "hypothesis.agent.tool",
  "hypothesis.agent.call",
  "hypothesis.review",
]);

function humanSlug(value: string) {
  const cleaned = value.trim().replaceAll("_", " ");
  return cleaned ? `${cleaned[0].toUpperCase()}${cleaned.slice(1)}` : "";
}

function sourceLabel(id: string) {
  return SOURCE_LABELS[id] ?? humanSlug(id);
}

function clipText(value: string, max = 160) {
  const single = value.replace(/\s+/g, " ").trim();
  return single.length > max ? `${single.slice(0, max - 1).trimEnd()}…` : single;
}

function parseToolArgs(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    // Backend truncates `agent.tool` args around 200 chars; extract key string/array fields cleanly.
    const extracted: Record<string, unknown> = {};
    for (const key of ["statement", "question", "reason", "exposure", "outcome", "name", "summary", "brief", "text"]) {
      const match = new RegExp(`"${key}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)`).exec(raw);
      if (match?.[1])
        extracted[key] = match[1]
          .replace(/\\"/g, '"')
          .replace(/\\n/g, " ")
          .replace(/\.{3}$/, "…");
    }
    for (const key of ["ids", "hypothesis_ids", "names"]) {
      const match = new RegExp(`"${key}"\\s*:\\s*\\[([^\\]]*)`).exec(raw);
      if (match?.[1]) {
        const values = [...match[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
        if (values.length) extracted[key] = values;
      }
    }
    return Object.keys(extracted).length ? extracted : null;
  }
}

function toolDetail(tool: string, args: Record<string, unknown> | null): string | undefined {
  if (!args) return undefined;
  if (tool === "write_protocol" && typeof args.question === "string" && args.question.trim())
    return clipText(args.question, 150);
  if (tool === "write_brief") {
    const body = [args.summary, args.brief, args.text, args.overview].find(
      (value): value is string => typeof value === "string" && value.trim().length > 0,
    );
    if (body) return clipText(body, 600);
  }
  if (tool === "review_round" && typeof args.reason === "string" && args.reason.trim())
    return clipText(args.reason, 160);
  if (tool === "record_gap_choice") {
    const ids = Array.isArray(args.ids) ? args.ids.map(String).filter(Boolean) : [];
    const reason = typeof args.reason === "string" ? clipText(args.reason, 400) : "";
    if (ids.length && reason) return `${ids.join(", ")} — ${reason}`;
    if (ids.length) return `Selected ${ids.join(", ")}`;
    return reason || undefined;
  }
  if (tool === "propose_hypothesis" && typeof args.statement === "string" && args.statement.trim())
    return clipText(args.statement, 170);
  if (tool === "select_set") {
    const ids = Array.isArray(args.ids)
      ? args.ids.map(String)
      : Array.isArray(args.hypothesis_ids)
        ? args.hypothesis_ids.map(String)
        : [];
    const reason = typeof args.reason === "string" ? clipText(args.reason, 130) : "";
    if (ids.length && reason) return `${ids.join(", ")} — ${reason}`;
    if (ids.length) return `Selected ${ids.join(", ")}`;
    return reason || undefined;
  }
  if (tool === "read_object") {
    const names = [
      ...(typeof args.name === "string" && args.name ? [args.name] : []),
      ...(Array.isArray(args.names) ? args.names.filter((item): item is string => typeof item === "string") : []),
    ];
    if (names.length)
      return `Read ${names
        .slice(0, 4)
        .map((name) => name.replaceAll("_", " "))
        .join(", ")}`;
  }
  return undefined;
}

/** A finding as the engine sends it, in the run studio's shape. */
function toFinding(raw: Record<string, unknown>): ReviewFinding {
  const anchor = (raw.anchor ?? {}) as { locator?: string };
  return {
    finding_id: String(raw.finding_id),
    locator: anchor.locator ?? "",
    severity: (raw.severity ?? "minor") as ReviewFinding["severity"],
    kind: (raw.kind ?? "fix") as ReviewFinding["kind"],
    category: String(raw.category ?? ""),
    issue: String(raw.issue ?? ""),
    ...(raw.suggestion ? { suggestion: String(raw.suggestion) } : {}),
    ...(raw.author === "researcher" || raw.author === "reviewer" ? { author: raw.author } : {}),
  };
}

/** What the run says about itself before its events: the topic, its fields and how often it stops. */
export interface PipelineRunInfo {
  topic: string;
  domains: string[];
  mode: ReviewMode;
}

/** One content item as it was shown: the scenes' event and who said it. */
interface Shown {
  kind: string;
  payload: Record<string, unknown>;
  actor?: AgentRole;
}

/**
 * Turns a pipeline run's envelopes, in `seq` order, into run studio events. It keeps what it has seen (the screen and
 * step the run is on, the content of each scope for the summaries and redraws, the open gate), so one adapter follows
 * one run from its first event.
 */
export class PipelineAdapter {
  private started = false;
  private screen: Screen | null = null;
  /** Index of the furthest step reached on this screen; steps only move forward. */
  private reached = -1;
  private step: string | null = null;
  private stageRun: string | null = null;
  private gate: {
    id: string;
    kind: GateKind;
    engineKind: "question" | "artifact_review" | "stage_outcome" | null;
  } | null = null;
  private decision: Record<string, unknown> | null = null;
  private failed = false;
  private completed = false;
  /** Who settles the charter: you (Light), or the PI on its own (Auto). */
  private charterBy: "you" | "pi" = "pi";
  /** The set the stage published: without the hypotheses dropped at the last stop, with any idea kept there. */
  private published: string[] | null = null;
  private publishedArtifactId: string | null = null;
  /** What the PI advised, by consultation kind (`charter`, `stage_outcome`). */
  private advice: Record<string, PiAdvice> = {};
  /** The round of hypotheses: each set sent back for revision starts the next one. */
  private round = 1;
  /** Comments sent back at the last hypotheses gate; the next round answers them. */
  private sent: ReviewFinding[] | null = null;
  /** Comments each round was sent back with, by round. */
  private sentBack: Record<number, { count: number; by: "you" | "reviewer" }> = {};
  /** How each round of hypotheses began: the first set, your revision, or the reviewer's. */
  private roundKinds: RoundKind[] = ["first"];
  /** The independent review just failed the set: the engine revises it before you see it. */
  private failedReview = false;
  /** This round's review: the findings in the Platform's shape, and the set they are about. */
  private review: { raw: Record<string, unknown>[]; artifactId?: string } = { raw: [] };
  /** Findings of each review round so far, to number the next one as the engine does. */
  private reviewed: Record<number, number> = {};
  /** What each content scope holds now, by item key: what the summaries count and a redraw shows again. */
  private shown = new Map<string, Map<string, Shown>>();
  /** Every card written in any reading pass: a new pass withdraws what the screen showed, not the cards. */
  private cardsEver = new Set<string>();
  /** The live narration line of the current step, if any. */
  private message: { id: string; step: string | null; actor?: AgentRole } | null = null;
  /** The card a progress event announced; the line names it once the card arrives. */
  private cardAt: { index: number; total: number } | null = null;
  private lastEnvelope = -1;
  private seq = 0;
  private out: RunEvent[] = [];
  private at: PipelineEnvelope | null = null;
  /** New Logos Hypothesis stages do not emit the old Scope or Map scopes. */
  private currentWorkflow = false;
  private hasScope = false;
  private hasMap = false;
  private pendingQuestion: {
    question?: string;
    why?: string;
    recommended?: unknown;
    options: Record<string, unknown>[];
  } | null = null;
  /** Latest checklist items from the Logos harness, replayed when their screen opens. */
  private harnessChecks = new Map<string, { stage: RunStage; item: HarnessCheckItem }>();
  /** Screens that have emitted `stage.started`, so late updates can patch them in place. */
  private enteredScreens = new Set<string>();
  private lastSearchProgress: SearchProgress | null = null;
  private searchRounds = new Map<number, SearchProgress>();
  private lastScreenProgress: { done: number; total: number } | null = null;
  private lastReadProgress: { extracted: number; appraised: number } = { extracted: 0, appraised: 0 };
  private synthesizeMilestones = new Set<string>();
  private acceptedProposals = 0;

  constructor(private readonly run: PipelineRunInfo) {}

  /**
   * A run can end with no event saying so, such as one abandoned before its first stage opened. Given how the run
   * ended, returns the events that close it; none when its events already did, or when none were shown.
   */
  end(status: "completed" | "failed" | "stopped", reason?: string | null): RunEvent[] {
    this.out = [];
    if (!this.started) return this.out;
    if (status !== "completed") this.fail(reason ?? "The run ended before it finished.", status === "stopped");
    else if (!this.completed) {
      this.completed = true;
      this.gate = null;
      this.emit("run.completed", {});
    }
    return this.out;
  }

  /** Where an answer to this gate goes, or null when the gate is not open. */
  route(gateId: string): GateRoute | null {
    if (this.gate?.kind === "charter" && this.gate.id === gateId) return { to: "charter", consultationId: gateId };
    if (!this.gate || this.gate.id !== gateId || !this.stageRun) return null;
    if (this.gate.kind === "accept" || this.gate.engineKind === "stage_outcome")
      return {
        to: "accept",
        stageRunId: this.stageRun,
        hypothesisIds: this.final(),
        ...(this.gate.engineKind === "stage_outcome" && this.publishedArtifactId
          ? { artifactId: this.publishedArtifactId }
          : {}),
      };
    if (!this.gate.engineKind) return null;
    if (this.gate.engineKind === "question") return { to: "gate", stageRunId: this.stageRun, kind: "question" };
    return {
      to: "gate",
      stageRunId: this.stageRun,
      kind: "artifact_review",
      ...(this.review.artifactId ? { artifactId: this.review.artifactId } : {}),
      findings: [...this.review.raw],
    };
  }

  /** The screens of the run: one per round of hypotheses. */
  private screens(): Screen[] {
    const available = SCREENS.filter(
      (screen) =>
        !this.currentWorkflow ||
        ((screen.stage !== "scope" || this.hasScope) && (screen.stage !== "map" || this.hasMap)),
    );
    const screens = this.currentWorkflow
      ? available.map((screen) => {
          if (screen.stage === "search")
            return {
              ...screen,
              title: "Search the literature",
              reads: this.hasScope ? screen.reads : ["Reviewed Data Card"],
              purpose: `The Librarian turns your question into a search plan: the words to search and the rules a paper must meet. ${this.run.mode === "light" ? "Once you approve it, code" : "Code then"} sends every search string to the scholarly databases and merges papers found twice.`,
            };
          if (screen.stage === "screen")
            return {
              ...screen,
              reads: this.hasScope ? screen.reads : ["Search protocol", "Candidate list"],
              purpose:
                "Each paper found is checked against the plan's rules from its title and abstract. The ones that study your question are kept, each with the reason.",
              steps: ["eligibility"],
            };
          if (screen.stage === "read")
            return {
              ...screen,
              purpose:
                "Each kept paper is read and turned into a card: the problem, the method, the data and what it found, with the quotes behind them.",
              steps: ["read"],
            };
          if (screen.stage === "synthesize")
            return {
              ...screen,
              reads: this.hasScope ? screen.reads : ["Knowledge cards", "Reviewed Data Card"],
              purpose:
                "The cards are laid side by side for each question your data can answer, to see where studies agree, disagree or say nothing. Those gaps are ranked.",
              steps: ["rank", ...(this.run.mode === "light" ? ["gap_choice"] : [])],
            };
          if (screen.stage === "hypothesize")
            return {
              ...screen,
              purpose: `The Theorist turns the gaps into testable hypotheses: the claim, why it is new, why it should hold and the result that would prove it wrong.${this.run.mode === "light" ? " You choose which go on." : ""}`,
              steps: [
                "develop",
                ...(this.run.mode === "light" ? ["hypothesis_choice"] : []),
                "independent_review",
                ...(this.run.mode === "light" ? ["stage_review", "stage_outcome"] : []),
              ],
            };
          return screen;
        })
      : available;
    return screens.flatMap((screen) => {
      if (screen.stage !== "hypothesize") return [screen];
      return Array.from({ length: this.round }, (_, i) => ({
        ...screen,
        key: `r${i + 1}-hypothesize`,
        // Rounds are only told apart once there is more than one.
        ...(this.round > 1 ? { round: i + 1, round_kind: this.roundKinds[i] ?? "revise" } : {}),
      }));
    });
  }

  /** The key of the screen of this kind the run is on now: the hypotheses have one per round. */
  private keyOf(stage: string) {
    return stage === "hypothesize" ? `r${this.round}-hypothesize` : stage;
  }

  /** The hypotheses came back to be revised: the next round gets its own screen. */
  private revise() {
    const sent = this.sent ?? [];
    this.sent = null;
    this.nextRound("revise", sent, "you");
  }

  /**
   * The reviewer failed the set and the engine writes it again: the set it rejected stays on its own screen, with the
   * findings that sent it back, and the rewrite starts the next round.
   */
  private reviseForReviewer() {
    this.failedReview = false;
    const blocking = this.review.raw.filter((f) => f.severity === "blocking").map(toFinding);
    this.sentBack[this.round] = { count: blocking.length, by: "reviewer" };
    this.nextRound("review", blocking, "reviewer");
    this.say(
      `The reviewer found ${plural(blocking.length, "blocking issue")}. The perspectives write the set again to answer ${blocking.length === 1 ? "it" : "them"}.`,
      "reviewer",
    );
  }

  private nextRound(kind: RoundKind, sent: ReviewFinding[], by: "you" | "reviewer") {
    // The round was closed when the run moved to the map; it is summed up again now that it was sent back.
    const previous = this.keyOf("hypothesize");
    if (this.screen?.key !== previous)
      this.emit("stage.completed", { summary: this.summary(previous) }, undefined, previous);
    this.round += 1;
    this.published = null;
    this.roundKinds[this.round - 1] = kind;
    this.emit("run.plan", { stages: this.screens().map(planned) });
    // The round before is completed with its own content, then the next one starts empty.
    this.enter(`r${this.round}-hypothesize`);
    this.review = { raw: [], ...(this.review.artifactId ? { artifactId: this.review.artifactId } : {}) };
    this.emit("review.sent", { findings: sent, by }, "reviewer");
  }

  convert(envelope: PipelineEnvelope): RunEvent[] {
    this.out = [];
    // A stream that reconnects may send an envelope again.
    if (envelope.seq <= this.lastEnvelope) return this.out;
    this.lastEnvelope = envelope.seq;
    this.at = envelope;
    const hypothesisStage = !envelope.stage_key || envelope.stage_key === "hypothesis";
    if (hypothesisStage && envelope.stage_run_id) this.stageRun = envelope.stage_run_id;
    if (!this.started) {
      this.started = true;
      this.emit("run.started", { mode: this.run.mode, topic: this.run.topic, domains: this.run.domains });
      this.emit("run.plan", { stages: this.screens().map(planned) });
    }
    if (envelope.stage_key === "hypothesis" && HARNESS_WORKFLOW_EVENTS.has(envelope.type)) this.enableCurrentWorkflow();
    if (this.sent && (envelope.phase === "revising" || envelope.step_key === "critique")) this.revise();
    const base = hypothesisStage && envelope.step_key ? SCREEN_OF[envelope.step_key] : undefined;
    if (base && envelope.type !== "decision.recorded") this.goTo(this.keyOf(base));
    if (
      this.currentWorkflow &&
      hypothesisStage &&
      envelope.type === "run.step_changed" &&
      base &&
      this.screen?.stage === base &&
      this.reached === -1 &&
      !this.step
    ) {
      const firstStep = this.screen.steps[0];
      if (firstStep && !STEPS[firstStep].gate) this.openStep(firstStep);
    }
    if (hypothesisStage && envelope.type === "run.step_changed" && envelope.step_key === "review") {
      this.goTo(this.keyOf("hypothesize"));
      this.openStep(this.currentWorkflow ? "stage_review" : "review");
    }

    const { type, payload } = envelope;
    if (hypothesisStage && type.startsWith("hypothesis.")) this.activity(type.slice("hypothesis.".length), payload);
    else this.lifecycle(type, payload, envelope.phase, envelope.stage_key, envelope.step_key);
    return this.out;
  }

  private enableCurrentWorkflow() {
    if (this.currentWorkflow) return;
    this.currentWorkflow = true;
    const screens = this.screens();
    this.emit("run.plan", { stages: screens.map(planned) });
    if (this.screen && this.reached === -1) {
      const updated = screens.find((screen) => screen.key === this.screen?.key);
      if (updated) {
        this.screen = updated;
        this.emit("stage.started", { plan: stagePlan(updated) });
      }
    }
  }

  private emit(type: RunEvent["type"], payload: unknown, actor?: AgentRole, stageKey?: string) {
    const at = this.at as PipelineEnvelope;
    this.seq += 1;
    const key = stageKey ?? this.screen?.key;
    this.out.push({
      seq: this.seq,
      run_id: at.run_id,
      ts: at.ts,
      type,
      ...(key && type !== "run.started" && type !== "run.plan" ? { stage_key: key } : {}),
      ...(actor ? { actor } : {}),
      payload,
    } as RunEvent);
  }

  /**
   * Moves to a screen when the run reaches it; a screen the run has passed is never entered again from here, except
   * when its work starts over (`again`). `forwardOnly` is for a sign that names a screen without doing its work (an
   * agent's tool call): it may move the run on, never back, since going back withdraws what the screen showed.
   */
  private goTo(key: string, forwardOnly = false) {
    if (key === this.screen?.key) return;
    const order = this.screens().map((s) => s.key);
    const back = this.screen && order.indexOf(key) < order.indexOf(this.screen.key);
    if (back && (forwardOnly || !this.again(key))) return;
    this.enter(key);
  }

  /** The run goes back to a screen only when that work starts over: a new search after the shortlist. */
  private again(key: string) {
    return key === "search" && this.screen?.key === "screen";
  }

  private enter(key: string) {
    const allScreens = this.screens();
    const nextIndex = allScreens.findIndex((s) => s.key === key);
    const next = nextIndex >= 0 ? allScreens[nextIndex] : undefined;
    if (!next) return;
    if (this.screen) {
      this.closeStep();
      this.emit("stage.completed", { summary: this.summary(this.screen.key) });
    }
    // In the Logos harness workflow, if the engine advances past intermediate screens (e.g. Read / Synthesize)
    // without emitting a dedicated step transition for them, initialize and close them so their tabs remain
    // clickable and late harness checks/activities for those screens are preserved.
    if (this.currentWorkflow) {
      for (const skipped of allScreens.slice(0, nextIndex)) {
        if (this.enteredScreens.has(skipped.key)) continue;
        this.enteredScreens.add(skipped.key);
        this.emit("stage.started", { plan: stagePlan(skipped) }, undefined, skipped.key);
        for (const entry of this.harnessChecks.values()) {
          if (entry.stage === skipped.stage) this.emit("harness.check", { item: entry.item }, undefined, skipped.key);
        }
        this.emit("stage.completed", { summary: this.summary(skipped.key) }, undefined, skipped.key);
      }
    }
    // What its scopes showed before belongs to the earlier pass; the engine sends the new pass.
    for (const scope of [...this.shown.keys()]) if (SCOPE_SCREEN[scope] === next.stage) this.shown.delete(scope);
    this.screen = next;
    this.reached = -1;
    this.enteredScreens.add(next.key);
    this.emit("stage.started", { plan: stagePlan(next) });
    for (const entry of this.harnessChecks.values()) {
      if (entry.stage === next.stage) this.emit("harness.check", { item: entry.item }, undefined, next.key);
    }
    if (next.stage === "hypothesize" && this.early.length) {
      const held = this.early;
      this.early = [];
      for (const [kind, payload] of held) this.content(kind, payload);
    }
  }

  /**
   * Hypotheses the engine drafted from the question while the literature was still being searched, screened or read.
   * They wait for the hypotheses screen: the run is still where its work is, and the steps between are not done.
   */
  private early: [string, Record<string, unknown>][] = [];

  /**
   * The harness has one step, so a tool call or a piece of content is what moves the run. A hypothesis an agent drafts
   * before the papers are read does not: the run stays where the literature work is.
   */
  private beforeItsTime(stage: string) {
    return (
      stage === "hypothesize" &&
      this.currentWorkflow &&
      ["scope", "search", "screen", "read"].includes(this.screen?.stage ?? "")
    );
  }

  /** Starts a step of this screen, unless the run is already past it. */
  private openStep(id: string) {
    if (!this.screen) return;
    const index = this.screen.steps.indexOf(id);
    if (index <= this.reached) return;
    this.closeStep();
    // A step the run passed without content of its own (papers rejected while the scores came in) is done too; a stop
    // that did not open (none opens in auto mode) is not.
    for (const passed of this.screen.steps.slice(this.reached + 1, index))
      if (!STEPS[passed].gate) {
        this.emit("step.started", { step_id: passed }, STEPS[passed].actor);
        this.emit("step.completed", { step_id: passed });
      }
    this.reached = index;
    this.step = id;
    this.emit("step.started", { step_id: id }, STEPS[id].actor);
  }

  private closeStep() {
    if (!this.step) return;
    const step = this.step;
    const note = this.note(step);
    const live = this.message?.step === step ? this.message : null;
    if (live)
      this.emit("agent.message", { message_id: live.id, ...(note ? { text: note } : {}), done: true }, live.actor);
    else if (note)
      this.emit("agent.message", { message_id: this.messageId(step), text: note, done: true }, STEPS[step].actor);
    this.message = null;
    this.emit("step.completed", { step_id: step });
    this.step = null;
  }

  private messageId(step: string | null) {
    return `${this.stageRun ?? "stage"}.${this.screen?.key ?? "run"}.${step ?? "stage"}`;
  }

  /** The live line of the current step: each new line replaces the one before. */
  private say(text: string, actor?: AgentRole) {
    if (!this.screen) return;
    const step = this.step;
    const id = this.messageId(step);
    const speaker = actor ?? (step ? STEPS[step].actor : undefined);
    this.message = { id, step, actor: speaker };
    this.emit("agent.message", { message_id: id, text, done: false }, speaker);
  }

  /** Records a completed milestone line in the activity feed without clobbering the live line id. */
  private recordFeed(text: string, actor?: AgentRole) {
    if (!this.screen) return;
    const speaker = actor ?? (this.step ? STEPS[this.step].actor : undefined);
    const id = `${this.stageRun ?? "stage"}.feed.${this.at?.seq ?? this.seq}`;
    this.emit("agent.message", { message_id: id, text, done: true }, speaker);
  }

  private activity(kind: string, payload: Record<string, unknown>) {
    if (kind === "ask_user" || kind === "hypothesis.ask_user") this.askUser(payload);
    else if (kind === "search_progress") this.searchProgress(payload);
    else if (kind === "screen_progress") this.screenProgress(payload);
    else if (kind === "cards_progress") this.cardsProgress(payload);
    else if (kind === "appraise_progress") this.appraiseProgress(payload);
    else if (kind === "item") this.harnessItem(payload);
    else if (kind === "agent.tool") this.agentTool(payload);
    else if (kind === "agent.call") this.agentCall(payload);
    else if (kind === "agent.turn") this.agentTurn(payload);
    else if (kind === "review") this.harnessReview(payload);
    else if (CONTENT.has(kind)) this.content(kind, payload);
    else if (kind === RESET) this.reset(String(payload.scope ?? ""));
    else if (kind === "progress") this.progress(payload);
    else if (kind === "review.finding") this.finding(payload);
    else if (kind === "decision") this.claimCheck(payload);
  }

  /** The reviewer asks whether the papers a hypothesis cites back it, one hypothesis at a time. */
  private claimCheck(payload: Record<string, unknown>) {
    const name = String(payload.name ?? "");
    if (!name.startsWith("claim_support:") || this.step !== "review" || this.screen?.stage !== "hypothesize") return;
    const n = Array.isArray(payload.questions) ? payload.questions.length : 0;
    const papers = n === 1 ? "the paper" : n ? `the ${n} papers` : "the papers";
    this.say(`Checking whether ${papers} ${name.slice("claim_support:".length)} cites back it.`, "reviewer");
  }

  private content(kind: string, payload: Record<string, unknown>) {
    const scope = String(payload.scope ?? "");
    if (this.currentWorkflow && (scope === "stage-01" || scope === "stage-02")) this.enableScope();
    if (this.currentWorkflow && (scope === "stage-09" || kind.startsWith("map.") || kind === "canvas.piece"))
      this.enableMap();
    const stage = SCOPE_SCREEN[scope];
    if (stage && this.beforeItsTime(stage)) {
      this.early.push([kind, payload]);
      return;
    }
    if (stage) this.goTo(this.keyOf(stage));
    const target = stage ? this.keyOf(stage) : this.screen?.key;
    const actor = this.actorOf(kind, payload);
    const items = this.shown.get(scope) ?? new Map<string, Shown>();
    items.set(String(payload.key ?? payload.id ?? items.size), { kind, payload, actor });
    this.shown.set(scope, items);
    if (kind === "card.extracted" && payload.key) this.cardsEver.add(String(payload.key));
    if (target !== this.screen?.key) {
      // Content of a screen the run has moved past (a label added later): it updates that screen in place.
      this.emit(kind as RunEvent["type"], payload, actor, target);
      return;
    }
    const step = this.stepOf(kind, payload);
    if (step) this.openStep(step);
    if (kind === "search.sources")
      this.sources = ((payload.sources ?? []) as { name?: string }[]).map((s) => String(s.name));
    // The pause between requests is optional in the payload; the search scene shows it.
    const body = kind === "search.sources" ? { delay_ms: 0, ...payload } : payload;
    this.emit(kind as RunEvent["type"], body, actor);
    if (kind === "card.extracted" && this.cardAt) {
      const card = payload.card as { title?: string; citation?: string } | undefined;
      const title = [card?.title, card?.citation].find(Boolean) ?? "";
      const short = title.length > 70 ? `${title.slice(0, 67).trimEnd()}…` : title;
      this.say(`Card ${this.cardAt.index} of ${this.cardAt.total}: ${short}`);
      this.cardAt = null;
    }
  }

  private sources: string[] = [];

  /** Who says a content item: a debate turn is its perspective's; anything else, its step's agent. */
  private actorOf(kind: string, payload: Record<string, unknown>): AgentRole | undefined {
    if (kind === "debate.turn") {
      const actor = (payload.turn as { actor?: string } | undefined)?.actor;
      if (actor && ROLES.has(actor)) return actor as AgentRole;
    }
    const step = this.stepOf(kind, payload);
    return step ? STEPS[step].actor : undefined;
  }

  /**
   * The engine does the work of a scope again (a retried step, a resumed run): what that scope showed is withdrawn.
   * The screen showing it is drawn again from what its other scopes still hold; the engine then sends the new items.
   */
  private reset(scope: string) {
    if (scope === "stage-08" && this.failedReview) {
      this.reviseForReviewer();
      return;
    }
    // Nothing of it is shown (a round that has just started): there is nothing to withdraw.
    if (!this.shown.delete(scope)) return;
    const stage = SCOPE_SCREEN[scope];
    if (!stage) return;
    if (stage === "hypothesize") {
      this.review = { raw: [], ...(this.review.artifactId ? { artifactId: this.review.artifactId } : {}) };
      delete this.reviewed[this.round];
    }
    if (!this.screen || this.screen.key !== this.keyOf(stage)) return; // drawn afresh when the run gets there
    this.message = null;
    this.step = null;
    this.reached = -1;
    this.emit("stage.started", { plan: stagePlan(this.screen) });
    for (const [other, items] of this.shown) {
      if (SCOPE_SCREEN[other] !== stage) continue;
      for (const item of items.values()) {
        const step = this.stepOf(item.kind, item.payload);
        if (step) this.openStep(step);
        this.emit(item.kind as RunEvent["type"], item.payload, item.actor);
      }
    }
  }

  private progress(payload: Record<string, unknown>) {
    const kind = String(payload.kind ?? "");
    if (kind === "started") {
      // A set being rewritten announces its own round once the old one is withdrawn.
      const started = STARTED[Number(payload.stage)];
      if (!started || (Number(payload.stage) === 8 && (this.failedReview || this.sent))) return;
      // A stage that starts on a screen ahead (the map, while novelty is still on the hypotheses screen) moves the
      // run there first, so its first step and its narration land together.
      const currentSteps: Record<number, string> = { 5: "eligibility", 6: "read", 7: "rank", 8: "develop" };
      const currentStep = this.currentWorkflow ? (currentSteps[Number(payload.stage)] ?? started.step) : started.step;
      const owner = this.screens().find((s) => s.steps.includes(currentStep));
      if (owner) this.goTo(this.keyOf(owner.stage));
      this.openStep(currentStep);
      const currentNarration: Record<number, string> = {
        5: "Checking candidate eligibility against the screening protocol.",
        6: "Reviewing the literature and evidence available to this stage.",
        7: "Identifying candidate gaps and ranking their priority.",
        8: "Developing hypotheses from the selected literature gaps.",
      };
      this.say(this.currentWorkflow ? (currentNarration[Number(payload.stage)] ?? started.text) : started.text);
      return;
    }
    const step = PROGRESS_STEP[kind];
    if (step) this.openStep(step);
    if (kind === "card") {
      this.cardAt = { index: Number(payload.index ?? 0), total: Number(payload.total ?? 0) };
      return;
    }
    if (kind === "screen_plan" && payload.to_screen != null)
      this.emit("screen.planned", {
        to_screen: Number(payload.to_screen),
        set_aside: ((payload.prefiltered ?? []) as unknown[]).length,
      });
    const text =
      this.currentWorkflow && (kind === "screen_plan" || kind === "screen_batch")
        ? "Applying the eligibility protocol to the candidate set."
        : narration(kind, payload, this.sources);
    if (!text) return;
    const role = payload.role ? PERSPECTIVE[String(payload.role)] : undefined;
    this.say(text, role);
  }

  /** A finding of the engine's independent review. */
  private finding(payload: Record<string, unknown>) {
    const round = Number(payload.round ?? 1);
    this.reviewed[round] = (this.reviewed[round] ?? 0) + 1;
    const raw = reviewFinding(payload, this.reviewed[round], this.review.artifactId);
    this.review.raw.push(raw);
    const target = this.keyOf("hypothesize");
    if (target === this.screen?.key) this.openStep(this.currentWorkflow ? "independent_review" : "review");
    this.emit("review.finding", { finding: toFinding(raw) }, "reviewer", target);
  }

  private stepOf(kind: string, payload: Record<string, unknown>) {
    if (kind === "map.node") return MAP_STEP[String((payload.node as { type?: string } | undefined)?.type)];
    if (kind === "map.edge") return MAP_STEP[String((payload.edge as { relation?: string } | undefined)?.relation)];
    if (this.currentWorkflow) {
      if (["screen.criteria", "screen.eligibility", "screen.kept", "screen.rejected"].includes(kind))
        return "eligibility";
      if (kind === "card.extracted") return "read";
      if (
        ["synthesis.cluster", "synthesis.overview", "synthesis.tension", "synthesis.gap", "synthesis.ranked"].includes(
          kind,
        )
      )
        return "rank";
      if (kind === "hypothesis.drafted" || kind === "hypothesis.selected") return "develop";
    }
    return OPENS[kind];
  }

  private askUser(payload: Record<string, unknown>) {
    this.pendingQuestion = {
      ...(typeof payload.question === "string" ? { question: payload.question } : {}),
      ...(typeof payload.why === "string" ? { why: payload.why } : {}),
      ...(payload.recommended !== undefined ? { recommended: payload.recommended } : {}),
      options: Array.isArray(payload.options)
        ? payload.options.filter((option): option is Record<string, unknown> =>
            Boolean(option && typeof option === "object"),
          )
        : [],
    };
  }

  private searchProgress(payload: Record<string, unknown>) {
    this.goTo("search");
    if (this.screen?.key === "search") this.openStep("collect");
    const round = Number(payload.round ?? 1);
    const queries = Number(payload.queries ?? 0);
    const sources = Array.isArray(payload.sources) ? payload.sources.map(String) : [];
    const summary =
      this.at?.summary?.trim() ||
      `Searching the literature, round ${round}: ${plural(queries, "query", "queries")} sent to ${sources.map(sourceLabel).join(", ") || "the configured sources"}.`;
    const progress: SearchProgress = { round, queries, sources, summary };
    const isNewRound = !this.searchRounds.has(round);
    this.lastSearchProgress = progress;
    this.searchRounds.set(round, progress);
    if (this.enteredScreens.has("search")) this.emit("search.progress", progress, "code", "search");
    this.say(summary, "code");
    if (isNewRound) this.recordFeed(summary, "code");
  }

  private screenProgress(payload: Record<string, unknown>) {
    if (this.currentWorkflow) {
      this.goTo("screen");
      if (this.screen?.key === "screen") this.openStep("eligibility");
    }
    const done = Number(payload.done ?? 0);
    const total = Number(payload.total ?? 0);
    const lookingUp = Number(payload.looking_up ?? 0);
    const running = Number(payload.running ?? 0);
    const notScreened = Number(payload.not_screened ?? 0);
    const summary =
      this.at?.summary?.trim() ||
      (lookingUp > 0 && done === 0
        ? `Looking up abstracts for ${plural(lookingUp, "paper")} before screening.`
        : `Screening ${plural(total, "candidate")}: ${done} done${running ? `, ${running} running` : ""}.`);
    this.lastScreenProgress = { done, total };
    if (this.enteredScreens.has("screen")) {
      this.emit(
        "screen.progress",
        {
          done,
          looking_up: lookingUp,
          not_screened: notScreened,
          running,
          state: String(payload.state ?? ""),
          total,
          summary,
        },
        "code",
        "screen",
      );
    }
    this.say(summary, "code");
  }

  private cardsProgress(payload: Record<string, unknown>) {
    this.goTo("read");
    if (this.screen?.key === "read") this.openStep("read");
    const kind = payload.step === "support" ? "support" : "extract";
    const done = Number(payload.done ?? 0);
    const total = Number(payload.total ?? 0);
    const recordId = typeof payload.record_id === "string" ? payload.record_id : undefined;
    const summary =
      this.at?.summary?.trim() ||
      (kind === "support"
        ? `Checking paper evidence support: ${done} of ${total} done.`
        : `Reading each paper closely: ${done} of ${total} done.`);
    if (kind === "extract") this.lastReadProgress.extracted = Math.max(this.lastReadProgress.extracted, done);
    if (this.enteredScreens.has("read")) {
      this.emit(
        "read.progress",
        { kind, done, total, ...(recordId ? { record_id: recordId } : {}), summary },
        "code",
        "read",
      );
    }
    this.say(summary, "code");
  }

  private appraiseProgress(payload: Record<string, unknown>) {
    this.goTo("read");
    if (this.screen?.key === "read") this.openStep("read");
    const done = Number(payload.done ?? 0);
    const total = Number(payload.total ?? 0);
    const failed = Number(payload.failed ?? 0);
    const pending = Number(payload.pending ?? 0);
    const summary = this.at?.summary?.trim() || `Judging how strong the evidence is: ${done} of ${total} papers.`;
    this.lastReadProgress.appraised = Math.max(this.lastReadProgress.appraised, done);
    if (this.enteredScreens.has("read")) {
      this.emit("read.progress", { kind: "appraise", done, total, failed, pending, summary }, "code", "read");
    }
    this.say(summary, "code");
  }

  private harnessItem(payload: Record<string, unknown>) {
    const key = String(payload.key ?? "");
    const meta = HARNESS_ITEMS[key];
    if (!meta) return;
    const rawState = String(payload.state ?? "red");
    const state: HarnessCheckItem["state"] = rawState === "green" || rawState === "not_applicable" ? rawState : "red";
    const reason = typeof payload.reason === "string" && payload.reason.trim() ? payload.reason.trim() : undefined;
    const previous = this.harnessChecks.get(key)?.item;
    const item: HarnessCheckItem = { key, label: meta.label, state, ...(reason ? { reason } : {}) };
    this.harnessChecks.set(key, { stage: meta.stage, item });
    const targetKey = this.keyOf(meta.stage);
    if (this.enteredScreens.has(targetKey)) this.emit("harness.check", { item }, meta.actor, targetKey);
    if (previous && previous.state !== "green" && state === "green") {
      this.recordFeed(`${meta.label} check passed.`, meta.actor);
    }
  }

  private agentCall(payload: Record<string, unknown>) {
    if (!this.screen) this.goTo(this.screens()[0]?.key ?? "search");
    if (this.screen?.key === "search" && this.reached === -1) this.openStep("strategy");
    const call = String(payload.call ?? "");
    const lower = call.toLowerCase();
    const isCodeCall =
      lower.startsWith("_prelude") || lower.startsWith("prelude") || lower.includes("exploration_scan");
    const actor: AgentRole = isCodeCall ? "code" : "theorist";
    const label =
      call === "draft_claim" ? "Drafted initial claim from your research question" : humanSlug(call || "agent step");
    const ms = typeof payload.ms === "number" ? payload.ms : undefined;
    const item: HarnessActivity = {
      id: `call-${this.at?.seq ?? this.seq}`,
      actor,
      title: label,
      status: "done",
      ...(ms !== undefined ? { durationMs: ms } : {}),
    };
    if (this.screen) {
      this.emit("harness.activity", { item }, actor, this.screen.key);
      this.say(`${label}.`, actor);
      this.recordFeed(`${label}.`, actor);
    }
  }

  private agentTool(payload: Record<string, unknown>) {
    const tool = String(payload.tool ?? "");
    if (!tool) return;
    const found = HARNESS_TOOLS[tool] ?? { actor: "librarian" as AgentRole, title: humanSlug(tool) };
    const meta = READ_TOOLS.has(tool) ? { ...found, actor: this.stepActor() } : found;
    const args = parseToolArgs(payload.args);
    const ok = payload.ok !== false;
    const turn = typeof payload.turn === "number" ? payload.turn : undefined;
    const durationMs = typeof payload.ms === "number" ? payload.ms : undefined;

    if (meta.stage && !this.beforeItsTime(meta.stage)) {
      const destination = this.keyOf(meta.stage);
      // the call is reported when it ends; a new search sends its own queries, which open the search again
      this.goTo(destination, true);
      if (meta.step && this.screen?.key === destination) this.openStep(meta.step);
    } else if (!this.screen) {
      const initialKey = this.screens()[0]?.key ?? "search";
      this.goTo(initialKey);
      if (initialKey === "search" && this.reached === -1) this.openStep("strategy");
    }

    const detail = toolDetail(tool, args);
    const targetKey =
      meta.stage && this.enteredScreens.has(this.keyOf(meta.stage))
        ? this.keyOf(meta.stage)
        : (this.screen?.key ?? "search");
    const item: HarnessActivity = {
      id: `tool-${this.at?.seq ?? this.seq}`,
      ...(turn !== undefined ? { turn } : {}),
      actor: meta.actor,
      title: meta.title,
      ...(detail ? { detail } : {}),
      status: ok ? "done" : "refused",
      ...(durationMs !== undefined ? { durationMs } : {}),
    };
    if (this.enteredScreens.has(targetKey)) this.emit("harness.activity", { item }, meta.actor, targetKey);

    if (tool === "build_map" && ok) this.synthesizeMilestones.add("map");
    if (tool === "record_gap_choice" && ok) this.synthesizeMilestones.add("gaps");

    if (tool === "propose_hypothesis" && args && typeof args.statement === "string" && args.statement.trim()) {
      const proposal: LiveProposal = {
        id: `proposal-${this.at?.seq ?? this.seq}`,
        ...(turn !== undefined ? { turn } : {}),
        statement: args.statement.trim(),
        ...(typeof args.exposure === "string" ? { exposure: args.exposure.replaceAll("_", " ") } : {}),
        ...(typeof args.outcome === "string" ? { outcome: args.outcome.replaceAll("_", " ") } : {}),
        status: ok ? "accepted" : "refused",
        ...(!ok ? { detail: "A quality check refused this draft; revising." } : {}),
      };
      if (ok) this.acceptedProposals += 1;
      const hypKey = this.keyOf("hypothesize");
      if (this.enteredScreens.has(hypKey)) this.emit("harness.proposal", { proposal }, "theorist", hypKey);
    }

    const line = ok
      ? detail
        ? `${meta.title}: ${detail}`
        : `${meta.title}.`
      : `${meta.title} was refused by a check; the assistant is revising it.`;
    this.say(line, meta.actor);
    if (meta.milestone) this.recordFeed(line, meta.actor);
  }

  /** The agent of the step the run is in. */
  private stepActor(): AgentRole {
    return this.step ? STEPS[this.step].actor : "librarian";
  }

  private agentTurn(payload: Record<string, unknown>) {
    if (!this.screen) return;
    const turn = Number(payload.turn ?? 0);
    if (!turn) return;
    const tools = Array.isArray(payload.tools) ? payload.tools.filter((t): t is string => typeof t === "string") : [];
    const lastTool = tools.at(-1);
    const meta = lastTool && !READ_TOOLS.has(lastTool) ? HARNESS_TOOLS[lastTool] : undefined;
    const actor = meta?.actor ?? this.stepActor();
    const summary = this.at?.summary?.trim() || `Turn ${turn} finished; reviewing results and choosing the next step.`;
    this.say(summary, actor);
  }

  private harnessReview(payload: Record<string, unknown>) {
    this.goTo(this.keyOf("hypothesize"));
    if (this.screen?.stage === "hypothesize") this.openStep("independent_review");
    const passed = payload.passed;
    const summary =
      this.at?.summary?.trim() ||
      (passed === true
        ? "Independent review passed the hypothesis set."
        : passed === false
          ? "Independent review reported issues to fix before release."
          : "Independent review checked the drafted hypotheses.");
    const item: HarnessActivity = {
      id: `review-${this.at?.seq ?? this.seq}`,
      actor: "reviewer",
      title: "Independent review",
      detail: summary,
      status: passed === false ? "refused" : "done",
    };
    const hypKey = this.keyOf("hypothesize");
    if (this.enteredScreens.has(hypKey)) this.emit("harness.activity", { item }, "reviewer", hypKey);
    this.say(summary, "reviewer");
    this.recordFeed(summary, "reviewer");
  }

  private enableScope() {
    if (this.hasScope) return;
    this.hasScope = true;
    this.emit("run.plan", { stages: this.screens().map(planned) });
  }

  private enableMap() {
    if (this.hasMap) return;
    this.hasMap = true;
    this.emit("run.plan", { stages: this.screens().map(planned) });
  }

  /** The payloads of one content kind that the run shows now, across its scopes. */
  /** The newest PRISMA flow of the screening, when the stage streamed one with every count. */
  private prismaFlow() {
    const flow = this.items<Record<string, unknown>>("screen.flow").at(-1);
    const keys = ["identified", "duplicates_removed", "screened", "included", "excluded"] as const;
    if (!flow || !keys.every((key) => typeof flow[key] === "number")) return null;
    return flow as Record<(typeof keys)[number], number>;
  }

  private items<T = Record<string, unknown>>(kind: string): T[] {
    const out: T[] = [];
    for (const items of this.shown.values())
      for (const item of items.values()) if (item.kind === kind) out.push(item.payload as T);
    return out;
  }

  private lifecycle(
    type: string,
    payload: Record<string, unknown>,
    phase?: string | null,
    stageKey?: string | null,
    stepKey?: string | null,
  ) {
    const hypothesisStage = !stageKey || stageKey === "hypothesis";
    const stageEvents = new Set([
      "review.completed",
      "run.gate_opened",
      "run.step_changed",
      "run.published",
      "decision.recorded",
      "run.gate_closed",
      "artifact.delivered",
      "stage.status_changed",
      "stage.healing",
      "stage.heal_exhausted",
      "stage.stalled",
    ]);
    if (!hypothesisStage && stageEvents.has(type)) return;

    if (type.startsWith("pi.") || type === "attention.required") {
      if (type === "pi.decision" && payload.kind) this.advise(String(payload.kind), payload);
      if (payload.kind === "charter" || type.startsWith("pi.charter_")) this.charter(type, payload);
      else if (
        type === "pi.consultation_requested" &&
        payload.kind === "stage_outcome" &&
        stageKey === "hypothesis" &&
        payload.authority === "researcher"
      )
        this.openStageOutcomeGate(payload);
      return;
    }
    switch (type) {
      case "review.completed":
        // Only a failed review that the engine answers itself is followed by a rewrite of the set.
        this.failedReview = payload.passed === false && !payload.error;
        break;
      case "run.gate_opened":
      case "run.step_changed":
        if (type === "run.step_changed" && this.screen?.stage === "hypothesize") break;
        this.failedReview = false;
        // the choice of the set is asked on the hypotheses screen, with the hypotheses held there until now
        if (type === "run.gate_opened" && payload.action === "hypothesis.select_set" && this.currentWorkflow)
          this.goTo(this.keyOf("hypothesize"));
        if (type === "run.gate_opened") this.openGate(payload, stageKey, stepKey);
        break;
      case "run.phase_changed":
        if (hypothesisStage && phase === "reviewing" && this.screen?.stage === "hypothesize") {
          this.openStep(this.currentWorkflow ? "independent_review" : "review");
          const n = this.items("hypothesis.selected").length;
          this.say(
            this.currentWorkflow
              ? "The independent reviewer is checking the Hypothesis stage output."
              : `Reading ${n ? `the ${plural(n, "hypothesis", "hypotheses")}` : "the set"} against the papers they cite: the conditions, the statistics, and whether each paper backs the claim.`,
            "reviewer",
          );
        }
        if (phase === "paused") this.emit("run.status", { status: "paused" });
        else if (payload.from === "paused") this.emit("run.status", { status: "running" });
        break;
      case "run.published": {
        const ids = (payload.selection as { valid_ids?: unknown } | undefined)?.valid_ids;
        if (Array.isArray(ids)) this.published = ids.map(String);
        break;
      }
      case "artifact.delivered":
        if (payload.schema === "hypothesis.hypotheses/v2" && typeof payload.artifact_id === "string")
          this.publishedArtifactId = payload.artifact_id;
        break;
      case "decision.recorded":
        this.decision = payload;
        break;
      case "run.gate_closed":
        this.closeGate(String(payload.gate_id ?? ""), String(payload.action ?? ""));
        break;
      case "stage.status_changed":
        this.stageStatus(String(payload.status ?? ""), payload.reason, stageKey);
        break;
      case "run.failed":
        this.fail(String(payload.message || "The engine could not finish this run."));
        break;
      case "run.cancelled":
        this.fail("The run was cancelled.", true);
        break;
      // The Platform starts a stage that failed on its own again, after a wait.
      case "stage.healing":
        this.recover();
        this.say(String(payload.reason || "The stage failed. Trying again by itself."));
        break;
      case "stage.heal_exhausted": {
        const tries = Number(payload.attempts ?? 0);
        this.say(`Tried again ${tries === 1 ? "once" : `${tries} times`} without success. The stage needs you now.`);
        break;
      }
      case "stage.stalled":
        this.emit("run.stalled", { minutes: Number(payload.minutes_since_last_event ?? 0) });
        break;
    }
  }

  /**
   * The PI's charter, before Scope: the PI drafts it, then you endorse or rewrite it (Light), or it stands as the PI
   * wrote it (Auto). A PI that fails leaves it to you: ask again or write it yourself.
   */
  private charter(type: string, payload: Record<string, unknown>) {
    const id = String(payload.consultation_id ?? "");
    switch (type) {
      case "pi.consultation_requested":
        this.charterBy = payload.authority === "researcher" ? "you" : "pi";
        // Asked again after a failure: the stop that offered the retry is answered.
        if (this.gate?.kind === "charter") this.resolveCharter("Asked the PI to draft the plan again.", "retry");
        this.goTo("scope");
        this.openStep("charter");
        this.say("Drafting the plan: the question, what is in and out of scope, and how the run will be judged.", "pi");
        break;
      case "pi.decision":
        if (this.at?.summary) this.say(this.at.summary, "pi");
        break;
      case "pi.recommendation":
        if (this.charterBy === "you") this.openCharter(id, false);
        break;
      case "attention.required":
        if (payload.reason === "pi_failed") this.openCharter(id, true);
        break;
      case "pi.charter_settled": {
        const yours = payload.author === "researcher";
        if (this.gate?.kind === "charter")
          this.resolveCharter(
            yours ? "Wrote the plan yourself." : "Endorsed the PI's plan.",
            yours ? "edit" : "endorse",
          );
        else this.say(yours ? "The plan you wrote stands." : "The PI endorsed its own plan.", "pi");
        this.closeStep();
        break;
      }
      case "pi.charter_skipped":
        this.say("The PI could not write the plan, so the run goes on without one.", "pi");
        this.closeStep();
        break;
    }
  }

  /** The PI's advice: kept for the stop it is about, and shown on that stop when it is already open. */
  private advise(kind: string, payload: Record<string, unknown>) {
    const text = this.at?.summary?.trim();
    if (!text) return;
    this.advice[kind] = {
      consultationId: String(payload.consultation_id ?? ""),
      action: String(payload.action ?? ""),
      ...(typeof payload.confidence === "number" ? { confidence: payload.confidence } : {}),
      text,
    };
    if (kind === "stage_outcome" && this.gate?.engineKind === "stage_outcome")
      this.emit("gate.opened", { gate: this.stageOutcomeGate(this.gate.id) }, "pi");
    else if (kind === "stage_outcome" && this.gate?.kind === "accept")
      this.emit("gate.opened", { gate: this.acceptGate(this.gate.id) }, "pi");
  }

  private openCharter(id: string, failed: boolean) {
    this.goTo("scope");
    this.openStep("charter");
    this.gate = { id, kind: "charter", engineKind: null };
    this.emit("run.status", { status: "awaiting_review" });
    this.emit("gate.opened", { gate: this.charterGate(id, failed) }, "pi");
  }

  private resolveCharter(summary: string, option: string) {
    if (!this.gate) return;
    this.emit("gate.resolved", { gate_id: this.gate.id, answer: { option_id: option }, summary }, "pi");
    this.gate = null;
    this.emit("run.status", { status: "running" });
  }

  private charterGate(id: string, failed: boolean): Gate {
    return {
      id,
      kind: "charter",
      title: failed ? "The PI could not draft the plan" : "Endorse the PI's plan",
      why: failed
        ? "Nothing starts without a plan. Ask the PI again, or write it yourself."
        : "Every later stage, the reviewer and the final accept are judged against this plan, so it is fixed before any result exists.",
      summary: [],
      ...(!failed && this.advice.charter ? { advice: this.advice.charter } : {}),
      options: failed
        ? [
            {
              id: "retry",
              label: "Ask the PI again",
              description: "The PI drafts the plan from your topic once more.",
              leads_to: "You review the new draft",
              confirm_label: "Ask again",
              recommended: true,
            },
            {
              id: "write",
              label: "Write the plan yourself",
              description: "Fill in the question, the scope and the criteria.",
              leads_to: "Scope starts from your plan",
              confirm_label: "Save and start",
            },
          ]
        : [
            {
              id: "endorse",
              label: "Endorse the plan",
              description: "Start the run with the plan as the PI wrote it.",
              leads_to: "Scope starts",
              confirm_label: "Endorse",
              recommended: true,
            },
            {
              id: "edit",
              label: "Edit the plan",
              description: "Change the question, the scope or the criteria first. Your version replaces the PI's.",
              leads_to: "Scope starts from your version",
              confirm_label: "Save and start",
            },
          ],
      ...this.stop("charter"),
    };
  }

  private openGate(payload: Record<string, unknown>, stageKey?: string | null, stepKey?: string | null) {
    const engineKind = payload.kind === "artifact_review" ? "artifact_review" : "question";
    const id = String(payload.gate_id ?? "");
    const valid = (payload.selection as { valid_ids?: string[] } | undefined)?.valid_ids;
    const kind: GateKind =
      engineKind === "artifact_review"
        ? "hypotheses"
        : this.currentWorkflow && stageKey === "hypothesis" && !Array.isArray(valid)
          ? "decision"
          : "screen";
    const reviewed = (payload.artifact_ids as string[] | undefined)?.[0];
    if (kind === "hypotheses" && reviewed) {
      this.review.artifactId = reviewed;
      this.review.raw = this.review.raw.map((f) => ({
        ...f,
        anchor: { ...(f.anchor as object), artifact_id: reviewed },
      }));
    }
    if (kind === "decision") {
      const screens = this.screens();
      const stepScreen = stepKey === "review" ? "hypothesize" : stepKey ? SCREEN_OF[stepKey] : undefined;
      const availableStepScreen =
        stepScreen && screens.some((screen) => screen.stage === stepScreen) ? stepScreen : undefined;
      const currentStage =
        this.screen && screens.some((screen) => screen.stage === this.screen?.stage) ? this.screen.stage : undefined;
      const targetStage = availableStepScreen ?? currentStage ?? screens[0]?.stage ?? "search";
      this.goTo(this.keyOf(targetStage));
      if (this.currentWorkflow) {
        if (stepKey === "review") this.openStep("stage_review");
        else if (targetStage === "synthesize" && this.run.mode === "light") this.openStep("gap_choice");
        else if (targetStage === "hypothesize" && this.run.mode === "light") this.openStep("hypothesis_choice");
      } else if (stepKey === "review") this.openStep("review");
    } else {
      if (kind === "hypotheses") this.goTo("map");
      this.openStep(kind === "screen" ? "screen_gate" : "hypotheses_gate");
    }
    this.gate = { id, kind, engineKind };
    this.decision = null;
    this.emit("run.status", { status: "awaiting_review" });
    const gate =
      kind === "screen"
        ? this.screenGate(id, valid)
        : kind === "hypotheses"
          ? this.hypothesesGate(id)
          : this.questionGate(id, payload);
    this.emit("gate.opened", { gate }, "pi");
  }

  private questionGate(id: string, payload: Record<string, unknown>): Gate {
    const pending = this.pendingQuestion;
    const priorOptions = new Map(
      (pending?.options ?? []).map((option) => [String(option.id ?? option.option_id ?? ""), option]),
    );
    const rawOptions = Array.isArray(payload.options) ? payload.options : (pending?.options ?? []);
    const defaultOption = String(payload.default_option_id ?? pending?.recommended ?? "");
    const options = rawOptions
      .filter((option): option is Record<string, unknown> => Boolean(option && typeof option === "object"))
      .map((option) => {
        const id = String(option.id ?? option.option_id ?? "");
        const previous = priorOptions.get(id);
        const label = String(option.label ?? previous?.label ?? id);
        const description = String(option.description ?? previous?.description ?? "");
        return {
          id,
          label,
          description,
          // the stage names what an option leads to; a line that says the same for every option is left out
          leads_to: String(option.leads_to ?? ""),
          confirm_label: String(option.confirm_label ?? label),
          // a sealed ask defaults to typing an answer, which recommends nothing
          ...((option.recommended ?? (previous?.recommended || (id === defaultOption && id !== "other")))
            ? { recommended: true }
            : {}),
          ...(option.disabled ? { disabled: true } : {}),
        };
      })
      .filter((option) => option.id && option.label);
    const prompt = String(payload.prompt ?? pending?.question ?? "").trim();
    const header = payload.header;
    const rawHeader =
      typeof header === "string"
        ? header.trim()
        : header && typeof header === "object" && typeof (header as Record<string, unknown>).title === "string"
          ? String((header as Record<string, unknown>).title).trim()
          : "";
    const deriveShortTitle = (source: string) => {
      const normalized = source.replace(/\s+/g, " ").trim();
      if (!normalized) return "";
      const firstLine = source.split(/\r?\n/)[0]?.trim() ?? normalized;
      const firstSentence = firstLine.match(/^.+?[.?!](?=\s|$)/)?.[0]?.trim() ?? firstLine;
      const candidate = firstSentence.length <= 120 ? firstSentence : normalized;
      if (candidate.length <= 120) return candidate;
      return `${candidate.slice(0, 117).replace(/\s+\S*$/, "")}…`;
    };
    const check = researcherCheck(payload.data);
    // a check's topic label is one word; its first sentence says what to check
    const headerTitle =
      payload.action === "hypothesis.select_set"
        ? "Choose the hypotheses for experiment design"
        : rawHeader && !check
          ? deriveShortTitle(rawHeader)
          : deriveShortTitle(prompt);
    const why = String(
      payload.why ?? pending?.why ?? "The Hypothesis stage requested this decision before it can continue.",
    );
    return {
      id,
      kind: "decision",
      title: headerTitle || "Hypothesis stage decision",
      why,
      summary: prompt && prompt !== headerTitle ? [prompt] : [],
      options,
      stop_index: 0,
      stop_total: 0,
      ...(check ? { check } : {}),
      ...(typeof payload.action === "string" && payload.action ? { action: payload.action } : {}),
    };
  }

  private openStageOutcomeGate(payload: Record<string, unknown>) {
    // A run without a workflow already opened its accept stop when the stage completed; the PI's
    // consultation about that outcome is the same stop, and its advice is added to it.
    if (!this.stageRun || this.gate?.kind === "accept") return;
    const id = String(payload.consultation_id ?? `stage-outcome-${this.stageRun}`);
    this.goTo(this.keyOf("hypothesize"));
    this.openStep("stage_outcome");
    this.gate = { id, kind: "decision", engineKind: "stage_outcome" };
    this.decision = null;
    this.emit("run.status", { status: "awaiting_review" });
    this.emit("gate.opened", { gate: this.stageOutcomeGate(id) }, "pi");
  }

  private stageOutcomeGate(id: string): Gate {
    const ids = this.final();
    return {
      id,
      kind: "decision",
      title: "Accept the Hypothesis stage",
      why:
        ids.length || this.publishedArtifactId
          ? "The Hypothesis stage is ready for handoff. Accepting passes its published hypothesis set to the next stage."
          : "The Hypothesis stage is ready, but the run has not provided hypothesis IDs or a readable hypothesis artifact for handoff.",
      summary: ids.length
        ? [`${plural(ids.length, "hypothesis", "hypotheses")} published for review`]
        : this.publishedArtifactId
          ? ["The published Hypothesis artifact is available for handoff."]
          : ["The stage has not provided hypothesis IDs or a published Hypothesis artifact."],
      options: [
        {
          id: "accept",
          label: "Accept the hypotheses",
          description: "Accept the published Hypothesis stage and continue the run.",
          leads_to: "The next stage can begin",
          confirm_label: "Accept stage",
          recommended: true,
          ...(!ids.length && !this.publishedArtifactId ? { disabled: true } : {}),
        },
      ],
      ...this.stop("accept"),
      ...(this.advice.stage_outcome ? { advice: this.advice.stage_outcome } : {}),
    };
  }

  private closeGate(gateId: string, action: string) {
    const gate = this.gate;
    if (!gate || gate.id !== gateId) return;
    const decision = this.decision ?? {};
    const params = (decision.params ?? {}) as { dropped?: string[]; kept?: string[] };
    const option = String(decision.option_id ?? (action === "comment" ? "comment" : "approve"));
    const dropped = params.dropped ?? [];
    if (option === "comment") {
      // What was sent back: the next round answers it.
      this.sent = ((decision.findings ?? []) as Record<string, unknown>[]).map(toFinding);
      this.sentBack[this.round] = { count: this.sent.length, by: "you" };
    }
    const answer: GateAnswer = {
      option_id: gate.engineKind === "stage_outcome" ? "accept" : option,
      ...(dropped.length ? { dropped } : {}),
      ...(params.kept?.length ? { kept: params.kept } : {}),
      ...(decision.text ? { note: String(decision.text) } : {}),
    };
    const summary =
      gate.engineKind === "stage_outcome"
        ? this.acceptedSummary()
        : gate.kind === "decision"
          ? this.questionSummary(option)
          : this.answered(gate.kind, option, dropped, this.sent?.length ?? 0, params.kept?.length ?? 0);
    this.emit("gate.resolved", { gate_id: gateId, answer, summary }, "pi");
    this.closeStep();
    this.gate = null;
    this.decision = null;
    if (gate.engineKind === "question") this.pendingQuestion = null;
    this.emit("run.status", { status: "running" });
  }

  private questionSummary(option: string) {
    const label = this.pendingQuestion?.options.find(
      (item) => String(item.id ?? item.option_id ?? "") === option,
    )?.label;
    const question = this.pendingQuestion?.question;
    if (!label) return question ? `Recorded a decision for “${question}”.` : "Recorded a stage decision.";
    return question ? `Selected “${String(label)}” for “${question}”.` : `Selected “${String(label)}”.`;
  }

  private acceptedSummary() {
    const all = this.final();
    const selection = (this.decision?.selection ?? {}) as { hypothesis_ids?: unknown };
    const taken = Array.isArray(selection.hypothesis_ids) ? selection.hypothesis_ids.map(String) : all;
    return `Accepted ${taken.length === all.length ? `all ${all.length}` : `${taken.length} of ${all.length}`} hypotheses${taken.length ? `: ${taken.join(", ")}` : ""}.`;
  }

  private stageStatus(status: string, reason?: unknown, stageKey?: string | null) {
    if (stageKey && stageKey !== "hypothesis") return;
    if (!this.currentWorkflow) {
      if (status === "RUNNING" || status === "PENDING") this.recover();
      if (status === "COMPLETED") {
        this.goTo("map");
        this.openStep("accept");
        this.gate = { id: `accept-${this.stageRun ?? "stage"}`, kind: "accept", engineKind: null };
        this.emit("run.status", { status: "awaiting_review" });
        this.emit("gate.opened", { gate: this.acceptGate(this.gate.id) }, "pi");
      } else if (status === "ACCEPTED") {
        const selection = ((this.decision?.selection ?? {}) as { hypothesis_ids?: string[] }).hypothesis_ids;
        const set = this.final();
        const taken = selection ?? set;
        const dropped = set.filter((id) => !taken.includes(id));
        if (this.gate?.kind === "accept") {
          const answer: GateAnswer = {
            option_id: "accept",
            ...(dropped.length ? { dropped } : {}),
            ...(this.decision?.note ? { note: String(this.decision.note) } : {}),
          };
          const summary = `Accepted ${taken.length === set.length ? `all ${set.length}` : `${taken.length} of ${set.length}`} hypotheses: ${taken.join(", ")}.`;
          this.emit("gate.resolved", { gate_id: this.gate.id, answer, summary }, "pi");
        }
        this.gate = null;
        this.decision = null;
        this.closeStep();
        if (this.screen) this.emit("stage.completed", { summary: this.summary(this.screen.key) });
        this.completed = true;
        this.emit("run.completed", {});
      } else if (status === "FAILED") this.fail("The stage stopped before it finished.");
      else if (status === "STOPPED")
        this.fail(
          reason === "project_budget_exceeded"
            ? "The run stopped because the project reached its monthly model budget. A Project Manager can raise the limit in Settings → Spending."
            : "The run was stopped.",
          reason !== "project_budget_exceeded",
        );
      return;
    }

    if (status === "RUNNING" || status === "PENDING") this.recover();
    if (status !== "ACCEPTED") return;
    this.goTo(this.keyOf("hypothesize"));
    if (this.gate?.engineKind === "stage_outcome") {
      this.emit(
        "gate.resolved",
        {
          gate_id: this.gate.id,
          answer: { option_id: "accept" },
          summary: this.acceptedSummary(),
        },
        "pi",
      );
      this.gate = null;
      this.decision = null;
      this.emit("run.status", { status: "running" });
    }
    this.closeStep();
    if (this.screen) this.emit("stage.completed", { summary: this.summary(this.screen.key) });
  }

  private fail(reason: string, stopped = false) {
    if (this.failed) return;
    this.failed = true;
    this.gate = null;
    this.emit("run.status", { status: "failed", reason, ...(stopped ? { stopped } : {}) });
  }

  /** A stage that failed or was stopped starts again (a rerun, by hand or by itself): the run goes on. */
  private recover() {
    if (!this.failed) return;
    this.failed = false;
    this.emit("run.status", { status: "running" });
  }

  /** The hypotheses written in this round, by id, with their short statement. */
  private drafts() {
    const drafts = new Map<string, string>();
    for (const { hypothesis: h } of this.items<{ hypothesis: { id: string; short?: string; statement?: string } }>(
      "hypothesis.drafted",
    ))
      drafts.set(h.id, [h.short, h.statement].find(Boolean) ?? h.id);
    return drafts;
  }

  /** The hypotheses in the set, in the order they were picked. */
  private set() {
    const selected = this.items<{ hypothesis_id: string }>("hypothesis.selected").map((p) => p.hypothesis_id);
    return selected.length ? selected : [...this.drafts().keys()];
  }

  /** The set to accept: as the stage published it, or as it was picked when no publication was read. */
  private final() {
    return this.published ?? this.set();
  }

  private kept() {
    return this.items<{ paper: { id: string } }>("screen.kept").map((p) => p.paper.id);
  }

  private excluded() {
    const out: Record<string, number> = {};
    for (const { paper } of this.items<{ paper: { decision?: string } }>("screen.rejected")) {
      const decision = paper.decision ?? "rejected";
      out[decision] = (out[decision] ?? 0) + 1;
    }
    return out;
  }

  private findings() {
    const out: Record<string, number> = {};
    for (const f of this.review.raw) out[String(f.severity)] = (out[String(f.severity)] ?? 0) + 1;
    return out;
  }

  private stop(kind: GateKind) {
    return { stop_index: STOPS.indexOf(kind) + 1, stop_total: STOPS.length };
  }

  private screenGate(id: string, valid?: string[]): Gate {
    const kept = valid?.length ? valid : this.kept();
    const excluded = this.excluded();
    const collected = this.items<{ unique: number }>("literature.collected")[0];
    const candidates = this.items<{ candidates?: number }>("screen.criteria")[0]?.candidates;
    const below = excluded.below_cutoff ?? 0;
    const unscored = (excluded.unscored ?? 0) + (excluded.prefiltered ?? 0);
    return {
      id,
      kind: "screen",
      title: "Approve the shortlist",
      why: "You check the reading list, because every gap and hypothesis is built on it.",
      summary: [
        `${kept.length} of ${collected?.unique ?? candidates ?? "?"} papers kept, each with a reason`,
        ...(below ? [`${below} more cleared both bars but ranked below the best-scored papers kept`] : []),
        `${excluded.rejected ?? 0} papers rejected, ${unscored} excluded unscored`,
      ],
      options: [
        {
          id: "approve",
          label: `Read all ${kept.length}`,
          description: "Approve the shortlist as screened.",
          leads_to: "Each paper becomes a knowledge card",
          confirm_label: "Approve the shortlist",
          recommended: true,
        },
        {
          id: "drop",
          label: "Remove some first",
          description: "Click papers in the shortlist to leave them out.",
          leads_to: "Removed papers are not read or cited",
          confirm_label: "Choose what to remove",
        },
        {
          id: "reject",
          label: "Search again",
          description: "Reject the shortlist and redo the search strategy.",
          leads_to: "The search, screen and later steps run again with your note as feedback",
          confirm_label: "Reject and search again",
        },
      ],
      ...this.stop("screen"),
      droppable: [...kept],
    };
  }

  private hypothesesGate(id: string): Gate {
    const set = this.set();
    const drafts = this.drafts();
    const f = this.findings();
    const total = (f.blocking ?? 0) + (f.major ?? 0) + (f.minor ?? 0);
    const parts = (["blocking", "major", "minor"] as const).filter((s) => f[s]).map((s) => `${f[s]} ${s}`);
    const yours = this.roundKinds.includes("revise");
    const reviewer = this.roundKinds.filter((k) => k === "review").length;
    return {
      id,
      kind: "hypotheses",
      title: yours || reviewer ? `Approve the revised hypotheses` : "Approve the hypotheses",
      why: yours
        ? "The hypotheses were rewritten to answer your comments, and the reviewer has read them again. Approve them, or send them back once more."
        : reviewer
          ? `The independent reviewer sent the set back ${reviewer === 1 ? "once" : `${reviewer} times`} before you saw it; this is the rewrite, with the reviewer's last findings. Approve it, or send it back with the findings you pick.`
          : "An independent reviewer has read the set and the argument map is drawn. Approve it, or send it back to be revised with the findings you pick.",
      summary: [
        `${plural(set.length, "hypothesis", "hypotheses")} in the set, each built from debate candidates that survived the challenges`,
        total
          ? `The reviewer reported ${plural(total, "finding")} (${parts.join(", ")}), shown on each hypothesis`
          : "The reviewer found nothing to change",
        "You choose which hypotheses go forward at the end of the run",
      ],
      options: [
        {
          id: "approve",
          label: "Approve the set",
          description: "Keep the hypotheses as written and the findings on record.",
          leads_to: "The hypotheses are published with their evidence and argument map",
          confirm_label: "Approve the hypotheses",
          recommended: true,
        },
        {
          id: "drop",
          label: "Remove some first",
          description: "Drop hypotheses you don't want, or keep an idea the debate set aside.",
          leads_to: "The set is published with your changes",
          confirm_label: "Choose what to change",
        },
        {
          id: "revise",
          label: "Send back for revision",
          description: "Pick the findings to fix and add your own comments.",
          leads_to: "The hypotheses are rewritten to answer them and reviewed again",
          confirm_label: "Send back",
        },
      ],
      ...this.stop("hypotheses"),
      droppable: [...set],
      keepable: this.items<{ idea_id: string }>("idea.set_aside").map((p) => p.idea_id),
      review: {
        findings: this.review.raw.map(toFinding),
        hypotheses: set.map((h) => ({ id: h, label: drafts.get(h) ?? h })),
      },
    };
  }

  private acceptGate(id: string): Gate {
    const set = this.final();
    const drafts = this.drafts();
    return {
      id,
      kind: "accept",
      title: "Accept the hypotheses",
      why: "The hypotheses and their map are published. Accepting closes the run with the ones you pick.",
      summary: [
        `${plural(set.length, "hypothesis", "hypotheses")} published with the argument map and research canvas`,
        "Uncheck any you do not want to take forward",
      ],
      options: [
        {
          id: "accept",
          label: "Accept the picked hypotheses",
          description: "They become this run's result.",
          leads_to: "The run is complete",
          confirm_label: "Accept",
          recommended: true,
        },
      ],
      ...this.stop("accept"),
      ...(this.advice.stage_outcome ? { advice: this.advice.stage_outcome } : {}),
      selection: set.map((h) => ({ id: h, label: drafts.get(h) ?? h })),
    };
  }

  /** The one-line record of an answer, as a Popper run words it. */
  private answered(kind: GateKind, option: string, dropped: string[], comments: number, kept = 0) {
    if (option === "reject")
      return kind === "screen" ? "Asked for a new search." : "Asked for a new set of hypotheses.";
    if (option === "comment") return `Sent the hypotheses back for revision with ${plural(comments, "comment")}.`;
    const noun = kind === "screen" ? "shortlist" : "hypotheses";
    const without = dropped.length
      ? ` without ${plural(dropped.length, kind === "screen" ? "paper" : "hypothesis", kind === "screen" ? "papers" : "hypotheses")}`
      : "";
    const keeping = kept ? ` and kept ${plural(kept, "set-aside idea")}` : "";
    return `Approved the ${noun}${without}${keeping}.`;
  }

  /** What a step produced, said when it closes (it goes to the activity feed), or null. */
  private note(step: string): string | null {
    const count = (kind: string) => this.items(kind).length;
    switch (step) {
      case "goal": {
        const title = this.items<{ field: string; value: string }>("scope.goal").find((g) => g.field === "title");
        return title ? `Research goal set: “${title.value}”.` : count("scope.goal") ? "Research goal set." : null;
      }
      case "decompose":
        return count("problem.subquestion")
          ? `${plural(count("problem.subquestion"), "sub-question")}, ranked by priority.`
          : null;
      case "evaluate": {
        const score = this.items<{ overall: number }>("topic.evaluated")[0];
        return score ? `Topic scored ${score.overall} of 10 before any search.` : null;
      }
      case "strategy":
        return count("search.query")
          ? `${plural(count("search.strategy"), "strategy", "strategies")}, ${plural(count("search.query"), "query", "queries")}.`
          : null;
      case "collect": {
        const c = this.items<{ raw: number; unique: number; duplicates: number }>("literature.collected")[0];
        return c ? `${c.raw} hits, ${c.unique} unique papers, ${c.duplicates} duplicates merged.` : null;
      }
      case "eligibility":
      case "score": {
        if (this.currentWorkflow) {
          const decisions = this.items<{ included: boolean }>("screen.eligibility");
          if (decisions.length)
            return `${plural(decisions.length, "candidate")} screened: ${decisions.filter((paper) => paper.included).length} included, ${decisions.filter((paper) => !paper.included).length} excluded.`;
          if (this.lastScreenProgress)
            return `${this.lastScreenProgress.done} of ${this.lastScreenProgress.total} candidates screened.`;
          return null;
        }
        const scored = this.items<{ points: unknown[] }>("screen.scored").reduce((a, p) => a + p.points.length, 0);
        return scored ? `${plural(scored, "paper")} scored for relevance and quality.` : null;
      }
      case "shortlist":
        return count("screen.kept") ? `${plural(count("screen.kept"), "paper")} kept, each with a reason.` : null;
      case "read":
      case "extract":
        if (this.currentWorkflow && !count("card.extracted")) {
          const parts = [
            ...(this.lastReadProgress.extracted ? [`${plural(this.lastReadProgress.extracted, "paper")} read`] : []),
            ...(this.lastReadProgress.appraised
              ? [`${plural(this.lastReadProgress.appraised, "paper")} appraised`]
              : []),
          ];
          return parts.length ? `${parts.join(", ")}.` : null;
        }
        return count("card.extracted")
          ? `${plural(Math.max(count("card.extracted"), this.cardsEver.size), "knowledge card")} written.`
          : null;
      case "cluster":
        return count("synthesis.cluster") ? `${plural(count("synthesis.cluster"), "school")} of thought.` : null;
      case "tension":
        return count("synthesis.tension") ? `${plural(count("synthesis.tension"), "tension")} between them.` : null;
      case "gaps":
        if (this.currentWorkflow && !count("synthesis.gap")) {
          const ranking = this.items<{ ranking?: unknown[] }>("synthesis.ranked").flatMap((item) => item.ranking ?? []);
          return ranking.length ? `${plural(ranking.length, "gap")} ranked by priority.` : null;
        }
        return count("synthesis.gap") ? `${plural(count("synthesis.gap"), "gap")}, each traced to its cards.` : null;
      case "rank": {
        const ranking = this.items<{ ranking?: unknown[] }>("synthesis.ranked").flatMap((item) => item.ranking ?? []);
        return ranking.length ? `${plural(ranking.length, "gap")} ranked by priority.` : null;
      }
      case "debate":
        return count("debate.turn") ? `${plural(count("debate.turn"), "turn")} in the debate.` : null;
      case "write":
        return count("hypothesis.drafted")
          ? `${plural(count("hypothesis.drafted"), "hypothesis", "hypotheses")} written, each with a way to be wrong.`
          : null;
      case "review": {
        const total = this.review.raw.length;
        return total ? `The reviewer reported ${plural(total, "finding")}.` : "The reviewer found nothing to change.";
      }
      case "check":
        return count("hypothesis.checked")
          ? `${plural(count("hypothesis.checked"), "prediction")} checked against the literature.`
          : null;
      case "canvas": {
        const pieces = this.items<{ piece: { status?: string } }>("canvas.piece");
        const filled = pieces.filter((p) => p.piece.status === "filled").length;
        return pieces.length ? `${filled} of ${pieces.length} canvas pieces filled.` : null;
      }
      default:
        return null;
    }
  }

  private summary(key: string) {
    const count = (kind: string) => this.items(kind).length;
    switch (key) {
      case "scope": {
        const overall = this.items<{ overall: number }>("topic.evaluated")[0]?.overall;
        return [
          "Goal set",
          `${plural(count("problem.subquestion"), "sub-question")}, ranked`,
          ...(overall !== undefined && Number.isFinite(overall) ? [`topic scored ${overall} of 10`] : []),
        ].join(" • ");
      }
      case "search": {
        // the PRISMA flow counts every search round; the first collection counts the first round only
        const flow = this.prismaFlow();
        if (flow)
          return `${flow.identified} hits • ${flow.identified - flow.duplicates_removed} unique papers • ${flow.duplicates_removed} duplicates merged`;
        const c = this.items<{ raw: number; unique: number; duplicates: number }>("literature.collected")[0];
        if (c) return `${c.raw} hits • ${c.unique} unique papers • ${c.duplicates} duplicates merged`;
        if (this.searchRounds.size > 1) {
          const all = [...this.searchRounds.values()];
          const totalQueries = all.reduce((sum, item) => sum + item.queries, 0);
          const uniqueSources = new Set(all.flatMap((item) => item.sources)).size;
          return `${plural(all.length, "round")} • ${plural(totalQueries, "query", "queries")} sent across ${plural(uniqueSources, "source")}`;
        }
        if (this.lastSearchProgress) {
          const p = this.lastSearchProgress;
          return `${plural(p.queries, "query", "queries")} sent across ${plural(p.sources.length, "source")} (round ${p.round})`;
        }
        return "Search finished";
      }
      case "screen": {
        const flow = this.prismaFlow();
        if (flow) return `${flow.screened} candidates • ${flow.included} included • ${flow.excluded} excluded`;
        if (this.currentWorkflow) {
          const decisions = this.items<{ included: boolean }>("screen.eligibility");
          if (decisions.length)
            return `${decisions.length} candidates • ${decisions.filter((paper) => paper.included).length} included • ${decisions.filter((paper) => !paper.included).length} excluded`;
          if (this.lastScreenProgress)
            return `${this.lastScreenProgress.done} of ${this.lastScreenProgress.total} candidates screened`;
          return "Screening finished";
        }
        const kept = this.kept().length;
        const excluded = Object.values(this.excluded()).reduce((a, b) => a + b, 0);
        const candidates = this.items<{ candidates?: number }>("screen.criteria")[0]?.candidates ?? kept + excluded;
        return `${candidates} candidates • ${kept} kept • ${candidates - kept} excluded`;
      }
      case "read":
        if (this.currentWorkflow && !count("card.extracted")) {
          const parts = [
            ...(this.lastReadProgress.extracted ? [`${plural(this.lastReadProgress.extracted, "paper")} read`] : []),
            ...(this.lastReadProgress.appraised
              ? [`${plural(this.lastReadProgress.appraised, "paper")} appraised`]
              : []),
          ];
          return parts.length ? parts.join(" • ") : "Literature reading finished";
        }
        return plural(Math.max(count("card.extracted"), this.cardsEver.size), "knowledge card");
      case "synthesize":
        if (this.currentWorkflow) {
          const ranking = this.items<{ ranking?: unknown[] }>("synthesis.ranked").flatMap((item) => item.ranking ?? []);
          if (ranking.length) return `${plural(ranking.length, "gap")} ranked by priority`;
          const parts = [
            ...(this.synthesizeMilestones.has("map") ? ["Evidence map built"] : []),
            ...(this.synthesizeMilestones.has("gaps") ? ["gaps selected"] : []),
          ];
          return parts.length ? parts.join(" • ") : "Synthesis finished";
        }
        return `${plural(count("synthesis.cluster"), "group")} • ${plural(count("synthesis.tension"), "tension")} • ${plural(count("synthesis.gap"), "gap")}`;
      case "map": {
        const pieces = this.items<{ piece: { status?: string } }>("canvas.piece");
        const filled = pieces.filter((p) => p.piece.status === "filled").length;
        return `${plural(count("map.node"), "entity", "entities")} • ${plural(count("map.edge"), "relation")} • ${filled} of ${pieces.length} canvas pieces filled; findings wait for the experiment`;
      }
      default: {
        // A round of hypotheses, `r2-hypothesize`: summed up with its own content, before the next round starts.
        const round = /^r(\d+)-hypothesize$/.exec(key)?.[1];
        if (!round) return "";
        if (this.currentWorkflow) {
          const published = this.published?.length ?? 0;
          return published
            ? `${plural(published, "hypothesis", "hypotheses")} published`
            : this.publishedArtifactId
              ? "Hypothesis artifact published"
              : this.acceptedProposals
                ? `${plural(this.acceptedProposals, "hypothesis", "hypotheses")} drafted`
                : "Hypothesis stage finished";
        }
        const set = plural(this.set().length, "hypothesis", "hypotheses");
        const back = this.sentBack[Number(round)];
        if (!back) return `${set} to test, each with a way to be wrong`;
        return back.by === "reviewer"
          ? `${set} sent back by the reviewer with ${plural(back.count, "blocking finding")}`
          : `${set} sent back for revision with ${plural(back.count, "comment")}`;
      }
    }
  }
}
