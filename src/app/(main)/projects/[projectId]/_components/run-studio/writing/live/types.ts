/* ===== The files a writing run publishes, as the engine writes them (snake_case, read as sent) =====
   Each step of the run writes its own files; the screen of that step reads them. Statements, ledger values and
   sources are named by id everywhere else, and their words are read from the registry and the ledger. */

export type Tone = "ok" | "warn" | "bad";

/* ---------- S00 · intake ---------- */
export interface IntakeCheck {
  check_id: string;
  part: string;
  status: Tone;
  text: string;
  evidence: string;
}
export interface IntakeIssue {
  id: string;
  kind: string;
  why: string;
  needs?: string;
  owner?: string;
  route?: string;
  severity?: string;
}
export interface IntakeChecksFile {
  checks: IntakeCheck[];
}
export interface IntakeIssuesFile {
  issues: IntakeIssue[];
}

/* ---------- S01 · the standard data report ---------- */
export interface ReportField {
  field_id: string;
  label: string;
  level: "must" | "should" | "may";
  asked_by: string[];
  becomes: string;
  status: "ok" | "partial" | "warn" | "bad" | "na";
  value: string;
  na: string | null;
}
export interface ReportRule {
  code: string;
  field: string;
  status: Tone;
  text: string;
}
export interface DataReportFile {
  fields: ReportField[];
  plan_vs_runs: {
    deviations: { deviation_id: string; planned: string; ran: string }[];
    first_run_at: string;
    locked_at: string;
  };
  profile: Record<string, string | number | boolean>;
  profile_reasons: Record<string, string>;
  rules: ReportRule[];
}
export interface ClaimCeilingFile {
  blocked: boolean;
  ceiling: { causes: string; confirmatory: boolean; significant: string; strength: string };
}
export interface ChainRun {
  run_id: string;
  seed: number;
  trace: string;
  treatment: string;
}
export interface ChainLink {
  hypothesis_id: string;
  analyses: string[];
  comparisons: string[];
  runs: ChainRun[];
  linked: boolean;
  status: string;
  verdict: string;
}
export interface LinkChainFile {
  chain: ChainLink[];
}

/* ---------- S02 · evidence ledger ---------- */
export interface LedgerValue {
  key: string;
  label: string;
  printed: string;
  record: string;
}
export interface Reference {
  key: string;
  doi: string;
  title: string;
  /** How the paper names it in brackets ("Martins et al., 2023"); missing in runs before it was written. */
  cited_as?: string;
  /** Its entry of the reference list, as the printed paper writes it; missing in runs before it was written. */
  reference?: string;
  url: string;
  via: string;
  status: string;
  quotable: boolean;
  reason: string;
}
export interface Span {
  span_id: string;
  source: string;
  text: string;
}
export interface Recomputed {
  record: string;
  what: string;
  package: number;
  recomputed: number;
  match: boolean;
}
export interface EvidenceLedgerFile {
  ledger: LedgerValue[];
  missing: { id: string; kind: string; why: string }[];
  recomputed: Recomputed[];
  references: Reference[];
  spans: Span[];
}

/* ---------- S03 · statements on the fourth axis ---------- */
export interface Obligation {
  kind: string;
  [k: string]: unknown;
}
export interface Statement {
  statement_id: string;
  type: string;
  status: string;
  origin: string;
  text: string;
  approved_text: string;
  approved_by: string | null;
  negation: string;
  hypothesis_id: string | null;
  analysis_ids: string[];
  keys: string[];
  sources: string[];
  links_from: string[];
  obligations: Obligation[];
  blocked_reason: string | null;
  label?: string | null;
}
export interface StatementRegistryFile {
  statements: Statement[];
}
export interface LifecycleLinksFile {
  links: { from: string; to: string }[];
}

/* ---------- S04 · the debate ---------- */
export interface DebateClaim {
  claim_id: string;
  scheme: string;
  scheme_name: string;
}
export interface Exchange {
  exchange_id: string;
  claim_id: string;
  critic: string;
  cq_id: string;
  question: string;
  challenge: string;
  challenge_grounds: string[];
  reply: string;
  reply_grounds: string[];
  /** who answered last: the proponent, the judge, or the record itself */
  by: string;
  outcome: string;
  qualifier: string;
  ruling: string;
  rounds: number;
}
export interface DebateRecordFile {
  claims: DebateClaim[];
  exchanges: Exchange[];
}
export interface RulingsFile {
  claims: { claim_id: string; outcomes: Record<string, number>; stands: boolean }[];
}

/* ---------- S05 · Toulmin cards ---------- */
export interface ToulminCard {
  claim_id: string;
  claim: string;
  data: string[];
  warrant: string;
  warrant_source: string | null;
  backing: string[];
  qualifier: string;
  main_qualifier: string;
  rebuttals: string[];
  reconstructed: boolean;
  from_exchanges: string[];
}
export interface ToulminCardsFile {
  cards: ToulminCard[];
}

/* ---------- S06 · the AIF graph ---------- */
export interface GraphNode {
  node_id: string;
  kind: "I" | "RA" | "CA" | "PA";
  scheme: string | null;
  text: string;
  extensions: {
    asw?: { keys?: string[]; propType?: string; sources?: string[]; status?: string; reconstructed?: boolean };
  };
}
export interface ArgumentGraphFile {
  context: string[];
  nodes: GraphNode[];
  edges: { source: string; target: string }[];
  removed: { node_id: string; reason: string }[];
}
export interface GraphEvidenceMapFile {
  nodes: { node_id: string; keys: string[]; record: string | null; sources: string[] }[];
}

/* ---------- S07 · ASPIC+ labels and the frozen graph ---------- */
export interface Ceiling {
  causes: string;
  confirmatory: boolean;
  significant: string;
  strength: string;
}
export interface EvaluationLabel {
  statement_id: string;
  type: string;
  status: string;
  label: "IN" | "OUT" | "UNDEC" | string;
  strength: string;
  qualifier: string;
  carried: string;
  approved_text: string;
  negation: string;
  reconstructed_warrant: boolean;
}
export interface EvaluationLabelsFile {
  ceiling: Ceiling;
  labels: EvaluationLabel[];
  not_written: { statement_id: string; why: string }[];
}
export interface FrozenGraphFile {
  sha256: string;
  ceiling: Ceiling;
  cards: ToulminCard[];
  statements: Statement[];
  strength: Record<string, string>;
}

/* ---------- S08 · journal merge ---------- */
export interface ContractSection {
  section_id: string;
  heading: string;
  guidance: string;
  moves: string[];
  required: boolean;
  single_paragraph: boolean;
  slots: { name: string; takes?: string[]; source?: string }[];
  tense: string;
  words: number[];
  most: Record<string, unknown>;
}
export interface JournalWritingContractFile {
  journal: string;
  profile: string;
  article_type: string;
  argument_map: Record<string, string>;
  conflicts: unknown[];
  habits: Record<string, unknown>;
  placement: Record<string, string[]>;
  rules: {
    abstract: { form: string; words: number[] };
    citation_style: string;
    sections: ContractSection[];
    words: number[];
  };
  sentence_rules: string[];
}
export interface PlacementMapFile {
  placement: Record<string, string>;
}

/* ---------- S00A · the writing frame, and S08 · its join with the argument ---------- */
export type FrameChoiceKey = "structure" | "heading_case" | "interval_label" | "numbers";
export interface FrameChoice {
  key: FrameChoiceKey;
  label: string;
  value: string;
  values: string[];
  labels: Record<string, string>;
  why: string;
  source: string;
}
export interface FrameSection {
  section_id: string;
  heading: string;
  required: boolean;
  words: number[];
  guidance: string;
  moves: string[];
  tense: string;
  slots: { name: string; moves: string[]; takes: string[]; source: string }[];
}
export interface WritingFrameFile {
  profile: { profile_id: string; name: string; generic: boolean; note: string };
  rules: { item: string; value: string; why: string; source: string }[];
  sections: FrameSection[];
  style: { sentence_rules: string[]; argument_map: Record<string, string> };
  choices: FrameChoice[];
  values: Record<FrameChoiceKey, string>;
  chosen: Partial<Record<FrameChoiceKey, string>>;
  /** The contract the profile makes, as the join merges it with the claims. */
  contract: JournalWritingContractFile;
}
export type JoinRule = "every-statement-has-a-section" | "every-move-has-content" | "comparison-has-sources";
export interface JoinFinding {
  rule: JoinRule;
  kind: "H" | "M";
  passed: boolean;
  note: string;
  /** Where a failed check is fixed: the writing frame, the argument, or the hypothesis stage (its literature). */
  fix_at: "frame" | "argument" | "hypothesis";
  locator: string;
}
export interface JoinReportFile {
  findings: JoinFinding[];
  coverage: { passed: number; failed_hard: number; to_look_at: number };
  chosen: Partial<Record<FrameChoiceKey, string>>;
  values: Record<FrameChoiceKey, string>;
}

/* ---------- S09 · story and outline ---------- */
export interface Acknowledgment {
  exchange_id: string;
  kind: string;
  level: number;
  objection: string;
  answer: string;
  grounds: string[];
  outcome: string;
  place: string;
  target: string;
  text: string;
}
export interface StoryPlanFile {
  message: string;
  message_statements: string[];
  significance: string;
  key_terms: string[];
  claim_candidates: { claim: string; because: string; although: string }[];
  claim_kind: Record<string, string>;
  problem: {
    context: string[];
    condition: string | null;
    consequence: { kind: string; source: string; span: string } | null;
    response: string | null;
  };
  ocar: { opening: string[]; challenge: string[]; action: string[]; resolution: string[] };
  /** Absent from runs planned before the profile named it. */
  structure?: "OCAR" | "telegraphed OCAR" | "LDR";
  three_step: { topic: string; question: string; significance: string; applied_link: string; kind: string } | null;
  reasons: { statement_id: string; supports: string; evidence: string[]; paragraphs: string[] }[];
  acknowledgments: Acknowledgment[];
  warrants: { claim_id: string; paragraph: string; reconstructed: boolean; text: string; why: string }[];
  reader: {
    who: string;
    field: string;
    knows_problem: string;
    expects: string;
    must_convince_it_matters: boolean;
    contradicts_beliefs: string | null;
    standard_objections: string[];
  };
  further_research: string[];
  omissions: { item: string; reason: string }[];
  warnings: string[];
}
export interface BlueprintSection {
  section_id: string;
  purpose: string;
  moves: string[];
  statements: string[];
  exhibits: string[];
}
export interface ManuscriptBlueprintFile {
  working_title: string;
  contributions: string[];
  storyline: string[];
  sections: BlueprintSection[];
}
export interface SynthesisPlanFile {
  comparisons: {
    card_id: string;
    hypothesis_id: string;
    relation: string;
    direction: string;
    warrant: string;
    attributes: { atom_id: string; attribute: string; same: boolean }[];
  }[];
}
/** A prior study of the literature cards the run was given (the hypothesis run's evidence file). */
export interface EvidenceCard {
  card_id: string;
  title: string;
  year: number | null;
  venue: string | null;
}

/* ---------- S10 · the manuscript tree: sections, paragraphs, sentences ---------- */
export interface TreeSentence {
  uid: string;
  function: string;
  statements: string[];
  keys: string[];
  cites: string[];
  terms: { term: string; placement: string }[];
  origin: string;
  detached: string[];
}
export interface TreeParagraph {
  uid: string;
  paragraph_id: string;
  pattern: string;
  shape: string;
  point: string | null;
  slot: string | null;
  job: string;
  moves: string[];
  argument_role?: string | null;
  ocar?: string | null;
  link_in?: string | null;
  data: string[];
  needs: string[];
  obligations?: string[];
  /** The term the paragraph is about, the one it opens on (from the paragraph before), and the group it names. */
  key_term?: string | null;
  group_term?: string | null;
  risk: number;
  state: string;
  sentences: TreeSentence[];
}
export interface TreeSlot {
  slot: string;
  moves: string[];
  statements: string[];
  first: boolean;
  together: boolean;
}
export interface TreeSection {
  uid: string;
  template: string;
  written_by: string;
  anchors: string[];
  slots: TreeSlot[];
  paragraphs: TreeParagraph[];
}
export interface ManuscriptTreeFile {
  version: number;
  erp_snapshot: string;
  argument_plan_version?: number;
  story_version?: number;
  policies: { kind: string; name: string; scope: string; source: string; version?: number }[];
  sections: TreeSection[];
}

/* ---------- checkpoints: the options a stop offers, and the rules each was scored on ---------- */
export interface ScoreRow {
  rule: string;
  kind: "H" | "M" | string;
  book_ref: string;
  passed: boolean;
  locator: string;
  note: string;
  measure: number | null;
  threshold: number | null;
}
export interface Scorecard {
  checkpoint: string;
  h_failed: number;
  m_score: number;
  rows: ScoreRow[];
}
export interface CheckpointOption {
  option_id: string;
  label: string;
  strategy: string;
  kept: number;
  dropped: number;
  changed: string[];
  scorecard: Scorecard;
}
export interface OptionsFile {
  options: CheckpointOption[];
  /** The ways built but not offered: a hard rule of each fails. */
  withheld?: CheckpointOption[];
  recommended?: string;
  taken?: string;
  by?: string;
}
export interface GateStateFile {
  [checkpoint: string]: {
    status: string;
    by: string;
    at: string;
    option?: string;
    h_failed: number;
    m_score: number;
    version: number;
    checksum: string;
  };
}

/** Every file a writing-outline run publishes, by file name. */
/** The paper tree as each section's plan comes back, before the paragraphs check scores it; re-sent per section. */
export interface ManuscriptTreeDraftFile {
  sections: ManuscriptTreeFile["sections"];
  /** The sections planned so far, in outline order. */
  planned: string[];
  /** The Discussion options, once planned, by the option ids of the paragraphs check. */
  options: Record<string, { label: string; sections: ManuscriptTreeFile["sections"] }>;
  checked: boolean;
}
/** The debate as each critic, reply and ruling comes back: everything said so far, in the final file's shape. An
 * exchange not ruled on yet has `outcome` and `by` null and an empty reply/ruling until they come. */
export type DebateRecordDraftFile = DebateRecordFile & {
  /** The last call folded in: "record", "critic-<critic>", "reply-<n>" or "judge-<n>". */
  through: string;
  round: number;
  done: boolean;
};
/** The story as planned, then each other story the Planner tried, before the story check scores them. */
export type StoryPlanDraftFile = StoryPlanFile & {
  options: Record<string, StoryPlanFile & { label: string }>;
  through: string;
  done: boolean;
};
/* ---------- the first draft: each section as written, then the paper ---------- */
/** One sentence of a written paragraph: its words (with the ledger's `{{key}}` marks), its role and its statements. */
export interface WrittenSentence {
  text: string;
  role: string;
  /** Who wrote it first: the section writer, code, the authors (a slot left to them) or you. */
  origin: "model" | "code" | "author" | "user";
  /** What the verifier found: entailed, speculative, failed, pending (not checked yet), code. */
  check: string;
  statements: string[];
  /** Once you changed it in a saved version: when, and what it said first. */
  edited?: { at: string; from_text: string; from_origin: string };
}
export interface WrittenParagraph {
  paragraph_id: string;
  sentences: WrittenSentence[];
}
export interface WrittenSectionFile {
  section_id: string;
  heading: string;
  paragraphs: WrittenParagraph[];
}
/** Each writing of a section as it is written: the first as planned, then each other way it was written. */
export interface SectionDraftFile {
  section_id: string;
  heading: string;
  /** Written again from the researcher's note. */
  note: boolean;
  /** How many writings the stage makes. */
  planned: number;
  versions: { option_id: string; label: string; strategy: string; paragraphs: WrittenParagraph[] }[];
}
/** Each title and abstract as it is written. */
export interface FrontDraftFile {
  note: boolean;
  planned: number;
  versions: {
    option_id: string;
    label: string;
    strategy: string;
    title: string;
    abstract: string;
    keywords: string[];
  }[];
}
/** What the section's writers are told before they write it. */
export interface SectionBrief {
  section_id: string;
  purpose: string;
  moves: { move: string; pattern: string; paragraph: string }[];
  tense: string;
  key_terms: string[];
  earlier: string[];
}
export interface PaperFile {
  title: string;
  abstract: string;
  keywords: string[];
  sections: WrittenSectionFile[];
  back_matter?: WrittenSectionFile[];
}
export interface ProvenanceFile {
  sentences: { locator: string; origin: string; statements?: string[]; keys?: string[]; cites?: string[] }[];
}

/** The tables and figures a reader of the draft sees, as code builds them from the record. */
export interface ExhibitsFile {
  tables: { key: string; caption: string; header: string[]; rows: string[][]; align: string }[];
  /** Each figure's image is a PNG, base64-encoded. */
  figures: { key: string; caption: string; png: string }[];
}

export interface RunFiles {
  "experiment_result.json": import("../data/erp").Erp;
  "IntakeChecks.json": IntakeChecksFile;
  "IntakeIssues.json": IntakeIssuesFile;
  "DataReport.json": DataReportFile;
  "ClaimCeiling.json": ClaimCeilingFile;
  "LinkChain.json": LinkChainFile;
  "EvidenceLedger.json": EvidenceLedgerFile;
  "Exhibits.json": ExhibitsFile;
  "ReadinessReport.md": string;
  "StatementRegistry.json": StatementRegistryFile;
  "LifecycleLinks.json": LifecycleLinksFile;
  "DebateRecord.json": DebateRecordFile;
  "Rulings.json": RulingsFile;
  "ToulminCards.json": ToulminCardsFile;
  "ArgumentGraph.json": ArgumentGraphFile;
  "GraphEvidenceMap.json": GraphEvidenceMapFile;
  "EvaluationLabels.json": EvaluationLabelsFile;
  "ClaimsToLock.md": string;
  "FrozenGraph_v1.json": FrozenGraphFile;
  "WritingFrame.json": WritingFrameFile;
  "JoinReport.json": JoinReportFile;
  "JournalWritingContract.json": JournalWritingContractFile;
  "PlacementMap.json": PlacementMapFile;
  "StoryPlan.json": StoryPlanFile;
  "SynthesisPlan.json": SynthesisPlanFile;
  "ManuscriptBlueprint.json": ManuscriptBlueprintFile;
  "SectionContracts.json": { sections: (BlueprintSection & { words: number[]; obligations: unknown[] })[] };
  "ManuscriptTree.json": ManuscriptTreeFile;
  "Options_F.json": OptionsFile;
  "Options_J.json": OptionsFile;
  "Options_P2.json": OptionsFile;
  "Options_P3.json": OptionsFile;
  "Options_P4.json": OptionsFile;
  "Options_P5.json": OptionsFile;
  "Scorecard_F.json": Scorecard;
  "Scorecard_J.json": Scorecard;
  "Scorecard_P1.json": Scorecard;
  "Scorecard_P2.json": Scorecard;
  "Scorecard_P3.json": Scorecard;
  "Scorecard_P4.json": Scorecard;
  "Scorecard_P5.json": Scorecard;
  "GateState.json": GateStateFile;
  "ManuscriptTreeDraft.json": ManuscriptTreeDraftFile;
  "DebateRecordDraft.json": DebateRecordDraftFile;
  "StoryPlanDraft.json": StoryPlanDraftFile;
  "evidence.json": { cards: EvidenceCard[] };
  "Section.json": WrittenSectionFile;
  "SectionDraft.json": SectionDraftFile;
  "Options_S-results.json": OptionsFile;
  "Options_S-discussion.json": OptionsFile;
  "Options_S-limitations.json": OptionsFile;
  "Options_S-introduction.json": OptionsFile;
  "Options_S-related_work.json": OptionsFile;
  "Options_S-conclusion.json": OptionsFile;
  "Options_S-front.json": OptionsFile;
  "Scorecard_S-results.json": Scorecard;
  "Scorecard_S-discussion.json": Scorecard;
  "Scorecard_S-limitations.json": Scorecard;
  "Scorecard_S-introduction.json": Scorecard;
  "Scorecard_S-related_work.json": Scorecard;
  "Scorecard_S-conclusion.json": Scorecard;
  "Scorecard_S-front.json": Scorecard;
  "FrontDraft.json": FrontDraftFile;
  "Draft_1.md": string;
  "paper.md": string;
  "paper.json": PaperFile;
  "SentenceProvenance.json": ProvenanceFile;
  "BankTrace.json": BankTraceFile;
  "GraphDelta.json": GraphDeltaFile;
  "VerifiedDraft.md": string;
  "JournalFitReport.json": JournalFitFile;
  "AdaptedDraft.md": string;
  "DeskLetter.json": DeskLetterFile;
  "DeskLetter.md": string;
  "ReviewerReports.json": ReviewerReportsFile;
  "Scorecard.json": ReviewScorecardFile;
  "IssueBacklog.json": IssueBacklogFile;
  "ChangeLog.json": ChangeLogFile;
  "ResponseLetter.md": string;
  "Draft_2.md": string;
  "verification.json": VerificationFile;
  "VerificationSheet.json": { rows: VerificationRow[] };
  "VerifierReport.json": VerifierReportFile;
  "OpenIssues.md": string;
  "DisclosureDraft.md": string;
  "ApprovalLedger.json": ApprovalLedgerFile;
}

/* ---------- after the draft: read back, fit to the journal, reviewed, revised, checked, signed and exported ---------- */
/** One claim of the paper as the read-back matched it against the frozen graph. */
export interface DeltaClaim {
  sentence_id: string;
  claim: string;
  /** The graph node it matches, "record" (a fact of the record), or "new". */
  match: string;
  scope: "same" | "wider" | "narrower" | string;
  strength: string;
  /** The strength the graph allows, for a widened claim. */
  allowed?: string;
  caveat_present: boolean | null;
}
export interface GraphDeltaFile {
  matched: DeltaClaim[];
  record?: DeltaClaim[];
  new: DeltaClaim[];
  widened: DeltaClaim[];
  missing_caveat: DeltaClaim[];
  slips?: DeltaClaim[];
  kept_widened?: DeltaClaim[];
  rewritten?: { paragraph_id: string; problems: string[]; left: string[]; undone: string | null }[];
}
export interface FitMetrics {
  words: number;
  citations_per_1000_words: number;
  mean_paragraph_words: number;
  readability: {
    sentences: number;
    mean_words: number;
    max_words: number;
    passive_share: number;
    hedge_rate: number;
    long: string[];
    it_there: string[];
    double_negatives: string[];
    term_variants: Record<string, string[]>;
  };
  sections: { section_id: string; words: number; share: number; fits: boolean; budget: [number, number] | number[] }[];
  undefined_abbreviations: string[];
}
export interface FitPassItem {
  pass_no: number;
  policy: string;
  sentence_id: string;
  why: string;
}
export interface FitEdit {
  pass: number;
  sentence_id: string;
  reasons: string[];
  before: string;
  after: string;
  kept: boolean;
  reverted_because: string | null;
}
export interface JournalFitFile {
  profile: string;
  before: FitMetrics;
  after: FitMetrics;
  edits: FitEdit[];
  passes: Record<string, { found: FitPassItem[]; left: FitPassItem[] }>;
  reverse_outline: string[];
  cold_read: { main_point: string; paraphrase: string; missed: string[] } | null;
  exceptions: string[];
}
export interface DeskReason {
  criterion: string;
  issue: string;
  reason_type: string;
  severity: string;
  confidence?: string;
  evidence_status?: string;
  source?: string;
}
export interface DeskRound {
  round: number;
  attempt?: number;
  /** "send" to the reviewers, "return" to an earlier step, or a stop ("stopped_…") held for a person. */
  outcome: string;
  summary: string;
  target: string | null;
  checklist?: string;
  reasons: DeskReason[];
  essentials?: { item: string; missing: boolean; applicability: string; value?: string }[];
  journal?: { scope: string; scope_line: string; exceptions: string[]; profile: string };
  model?: { decision: string; summary: string } | null;
}
export interface DeskLetterFile {
  rounds: DeskRound[];
}
export interface ReviewIssue {
  category: string;
  criterion: string | null;
  locator: string;
  problem: string;
  quote: string;
  fix: string;
  severity: string;
  pass?: string;
}
export interface ReviewerReport {
  part: string;
  block: string;
  reviewer: string;
  kept?: boolean;
  issues: ReviewIssue[];
  levels: Record<string, { level: number; readings: Record<string, { level: number; reason: string }> }>;
}
export interface ReviewerReportsFile {
  round: number;
  reports: Record<string, ReviewerReport>;
  /** The editor held the paper: no reviewer read it this round. */
  not_run?: string;
}
export interface ReviewScorecardFile {
  round: number;
  recommendation: string;
  states: Record<string, number>;
  parts: {
    part: string;
    block: string;
    reviewer: string;
    score: number;
    state: string;
    levels: Record<string, number>;
  }[];
  author_items: Record<string, number>;
  checklist: Record<string, { answer: string; by: string; locator: string; note: string; item?: string }>;
  cross_section?: { levels: Record<string, number>; score: number };
  kappa?: number | null;
  adjudicated_share?: number;
  late_confirmed?: number;
  dropped?: { issue_id: string; dropped: string; locator: string; quote: string }[];
}
export interface BacklogIssue {
  comment_id: string;
  /** The review part it came from ("methodology", "results"…), or "code" for a check of code. */
  block?: string;
  issue_id?: string;
  reviewer: string;
  severity: string;
  category: string;
  decision_class?: "correctness" | "scientific" | "other" | string;
  locator: string;
  issue: string;
  problem?: string;
  quote?: string;
  fix?: string;
  suggestion?: string;
  route: string;
  settled: boolean;
  researcher_decision?: string;
  notes?: string[];
}
export interface IssueBacklogFile {
  round: number;
  issues: BacklogIssue[];
}
export interface ChangeRound {
  round: number;
  before: string;
  after: string;
  diff: {
    sentence_id: string;
    strength: [string, string] | string[];
    values_added: string[];
    values_removed: string[];
    citations_added: string[];
    citations_removed: string[];
  }[];
  issues: {
    issue_id: string;
    reviewer: string;
    severity: string;
    locator: string;
    issue: string;
    outcome: string;
    note: string;
  }[];
  requested_analyses: { issue_id: string; analysis: string }[];
}
export interface ChangeLogFile {
  rounds: ChangeRound[];
}
export interface VerificationGate {
  gate: string;
  title: string;
  status: "passed" | "partial" | "failed" | string;
  level: string;
  owner: string;
  note: string;
  fix_at: string | null;
  problems: string[];
}
export interface VerificationFile {
  passed: boolean;
  passed_means: string;
  /** "ready" only when every gate passed, nothing blocks and the researcher signed; else "draft". */
  status: string;
  counts: { sentences: number; entailed: number; code: number };
  gates: VerificationGate[];
  reasons: { gate: string; locator: string; message: string; owner: string }[];
  problems: string[];
  values: { key: string; printed: string; record: string; where: string }[];
  citations: { key: string; doi?: string | null; title: string; via: string }[];
  not_cited: { citation: string; reason: string; status: string }[];
  obligations: { obligation_id: string; kind: string; section: string; what: string; met: boolean | null }[];
  verdicts: {
    hypothesis_id: string;
    priority: string;
    statement: string;
    verdict: string;
    reason: string;
  }[];
  checklist: { item: string; ok: boolean; detail: string }[];
}
export interface VerificationRow {
  sid: string;
  section: string;
  text: string;
  check: string;
  origin: string;
  needs_human: boolean;
}
export interface VerifierReportFile {
  checks: Record<string, { check: string; text: string; why: string[] }>;
  canaries: number;
  canaries_passed: unknown[] | number;
  ablation: number;
  ablation_passed: unknown[] | number;
  problems: unknown[] | number;
  unreliable: boolean;
}
export interface ApprovalLedgerFile {
  status: string;
  mode: string;
  signature: string | null;
  models: Record<string, string>;
  erp?: { erp_id: string; version: number; status: string };
  decisions: { question: string; answer: string; by: string; step: string; stop: string; why?: string }[];
  gates: { gate: string; action: string; by: string; actor?: string; at?: string; option?: string; policy?: string }[];
}

/** One entry of the Writing Bank a sentence was written under, with its review state (logos spec 11, WB-702). */
export interface BankTraceEntry {
  id: string;
  status: string | null;
  verification: string | null;
  use?: "rule" | "suggestion";
}
export interface BankTraceClaim {
  statement: string;
  claim_type: { value: string | null; source: string | null; where: string; reason: string };
  evidence: { value: string | null; source: string | null; where: string; reason: string };
  modifiers: { modifier: string; source: string; where: string; reason: string }[];
  cell: { start: string; effective: string; net: number } | null;
  matrix: string | null;
  bank_strength: string | null;
  final_strength: string;
}
export interface BankTraceSentence {
  sentence: string;
  source: "model" | "record";
  section: string;
  release?: string;
  move?: string | null;
  step?: string | null;
  step_candidates?: string[];
  step_strength?: string | null;
  frames?: string[];
  rules?: BankTraceEntry[];
  overclaims?: BankTraceEntry[];
  claims?: BankTraceClaim[];
}
/** Each sentence's Writing Bank trace, beside the paper it traces. */
export interface BankTraceFile {
  release: string;
  content_hash: string;
  bank_commit: string;
  paper_rules: BankTraceEntry[];
  section_rules: Record<string, BankTraceEntry[]>;
  sentences: BankTraceSentence[];
  untraced: string[];
}
export type RunFileName = keyof RunFiles;
