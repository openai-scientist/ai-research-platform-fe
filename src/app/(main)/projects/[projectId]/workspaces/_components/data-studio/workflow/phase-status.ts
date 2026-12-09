import type { DataProgressResponse, ProgressPhaseItem } from "@/lib/api/services/dsw";

import type {
  DerivedPhaseState,
  WorkflowPhaseKey,
  WorkflowPhaseMeta,
  WorkflowPhaseNumber,
  WorkflowPhaseStatusKind,
} from "./types";

export const WORKFLOW_PHASES: readonly WorkflowPhaseMeta[] = [
  {
    number: 1,
    key: "intake",
    title: "Intake",
    shortTitle: "Intake",
    purpose: "Take the dataset in as-is, inspect its hashes and check suite, and decide how to seal confirmation rows.",
    reads: "Project dataset version",
    writes: "Tier 1 table & seal decision",
  },
  {
    number: 2,
    key: "understand",
    title: "Understand",
    shortTitle: "Understand",
    purpose:
      "Confirm column roles and meanings, record unit of observation and data generation context, and attach source documents.",
    reads: "Tier 1 schema & documents",
    writes: "Column dictionary & data context",
  },
  {
    number: 3,
    key: "survey",
    title: "Survey",
    shortTitle: "Survey",
    purpose:
      "Inspect deterministic column profiles, table structure, and feature relationships before touching the outcome.",
    reads: "Tier 1 table & confirmed roles",
    writes: "Library findings & structure profile",
    comingNextIntro: "Deterministic whole-table survey across columns, missingness, and inter-feature structure.",
    comingNextItems: [
      "Per-column distributions, missingness, cardinality, and numeric anomalies without reading raw rows",
      "Structural findings: duplicate rows, row-order drift, repeated units, and collinearity",
      "Library check summary cards with three-level explanations (short, paragraph, technical)",
    ],
  },
  {
    number: 4,
    key: "diagnose",
    title: "Diagnose",
    shortTitle: "Diagnose",
    purpose:
      "Review library and agent findings, classify each as error, signal, or unknown, and inspect the coverage card.",
    reads: "Check findings & documents",
    writes: "Finding classifications & coverage card",
    comingNextIntro: "Triage every finding from the check suite and review what error classes were checked or skipped.",
    comingNextItems: [
      "Finding cards filtered by source (library, agent, rejected) with restoration history",
      "Classify each finding as error, signal, or unknown with a recorded reason",
      "Coverage card mapping every error class to checks run, not-applicable reasons, and skills",
    ],
  },
  {
    number: 5,
    key: "treat",
    title: "Treat",
    shortTitle: "Treat",
    purpose:
      "Propose cleaning steps, preview impact and row-locality tests, approve or reject steps, and track clean versions.",
    reads: "Diagnosed findings & revision",
    writes: "Approved recipe & Tier 2 versions",
    comingNextIntro: "Build an append-only cleaning recipe with impact previews and row-locality guardrails.",
    comingNextItems: [
      "Working Revision step list with propose, preview (202 job), approve, reject, and undo actions",
      "Automatic row-locality detection handing learned steps to in-fold constraints",
      "Clean version history and recipe hashes without overwriting earlier revisions",
    ],
  },
  {
    number: 6,
    key: "explore",
    title: "Explore / EDA",
    shortTitle: "Explore / EDA",
    purpose:
      "Walk the 7-layer visual EDA story and unlock outcome relations only after stating a prediction behind the seal gate.",
    reads: "Exploration rows & seal gate",
    writes: "7-layer story, features & patterns",
    comingNextIntro: "Seven-layer deterministic Vega-Lite EDA engine paired with prediction-gated outcome exploration.",
    comingNextItems: [
      "Generate and browse the 7-layer picture story (structure, columns, quality, relations, multivariate, time/groups)",
      "State a pre-look prediction to unlock the outcome relation chart against the permutation noise bar",
      "Review engineered features and discovered patterns with look counts and multiple-testing status",
    ],
  },
  {
    number: 7,
    key: "verify",
    title: "Verify",
    shortTitle: "Verify",
    purpose:
      "Verify all five clean-data conditions in a fresh rebuild, compare versions, and resolve independent critique disagreements.",
    reads: "Clean version & recipe",
    writes: "Verification label & critique decisions",
    comingNextIntro: "Independent verification, clean-process rebuild, version diffing, and blind critic review.",
    comingNextItems: [
      "Run the 5-condition verification job with clean-process hash rebuild and quality label",
      "Four-question version and revision comparison (what differs, impact, why, who approved)",
      "Independent critic review panel with disagreement resolution decisions",
    ],
  },
  {
    number: 8,
    key: "handoff",
    title: "Handoff",
    shortTitle: "Handoff",
    purpose:
      "Answer leakage timing questions, build Layer 3 purpose views, check readiness, and publish the versioned handoff pack.",
    reads: "Verified version & timing answers",
    writes: "Published version & handoff pack",
    comingNextIntro: "Machine-readable constraints, purpose views, publication checks, and reproducible exports.",
    comingNextItems: [
      "Answer per-column timing questions (known before outcome) to generate binding forbidden-predictor constraints",
      "Create Layer 3 purpose views and inspect readiness levels (exploration, analysis, confirmation)",
      "Publish a frozen dataset version, preview integrity gates, and download the notebook or review pack",
    ],
  },
] as const;

export const PHASE_META_BY_NUMBER: Record<WorkflowPhaseNumber, WorkflowPhaseMeta> = {
  1: WORKFLOW_PHASES[0],
  2: WORKFLOW_PHASES[1],
  3: WORKFLOW_PHASES[2],
  4: WORKFLOW_PHASES[3],
  5: WORKFLOW_PHASES[4],
  6: WORKFLOW_PHASES[5],
  7: WORKFLOW_PHASES[6],
  8: WORKFLOW_PHASES[7],
};

export const PHASE_NUMBER_BY_KEY: Record<WorkflowPhaseKey, WorkflowPhaseNumber> = {
  intake: 1,
  understand: 2,
  survey: 3,
  diagnose: 4,
  treat: 5,
  explore: 6,
  verify: 7,
  handoff: 8,
};

function findPhaseItem(
  progress: DataProgressResponse | null | undefined,
  key: WorkflowPhaseKey,
): ProgressPhaseItem | null {
  return progress?.phases?.find((item) => item.key === key) ?? null;
}

function isSealed(progress: DataProgressResponse | null | undefined): boolean {
  const intake = findPhaseItem(progress, "intake");
  if (!intake) return false;
  if (intake.sealed === true) return true;
  return intake.exit.some((c) => c.key === "seal_decided" && c.met);
}

function isExploratoryOnly(progress: DataProgressResponse | null | undefined): boolean {
  return (progress?.constraints ?? []).some((c) => c.kind === "exploratory_only");
}

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function plural(count: number, singular: string, pluralWord = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralWord}`;
}

function exitProgress(item: ProgressPhaseItem | null): { met: number; total: number; percent: number } {
  const exits = item?.exit ?? [];
  if (exits.length === 0) return { met: 0, total: 0, percent: 0 };
  const met = exits.filter((c) => c.met).length;
  return { met, total: exits.length, percent: Math.round((met / exits.length) * 100) };
}

/**
 * Pure mapper turning `GET /data/progress` into the UI status, one-line summary,
 * "needs you" flag, and progress bar percentage for one of the 8 workflow phases.
 */
export function derivePhaseStatus(
  progress: DataProgressResponse | null | undefined,
  phaseNumber: WorkflowPhaseNumber,
): DerivedPhaseState {
  const meta = PHASE_META_BY_NUMBER[phaseNumber];
  const item = findPhaseItem(progress, meta.key);
  const checked = Boolean(progress?.clean_version);
  const sealed = isSealed(progress);
  const exploratory = isExploratoryOnly(progress);
  const isCurrent = item?.current === true;
  const { met, total, percent } = exitProgress(item);

  if (!progress || !item) {
    return {
      phase: phaseNumber,
      key: meta.key,
      status: "not_started",
      summary: "Not started",
      needsYou: false,
      isCurrent: false,
      progressPercent: 0,
      metExitCount: 0,
      totalExitCount: 0,
    };
  }

  let status: WorkflowPhaseStatusKind = "not_started";
  let summary = "Not started";
  if (item.state === "done") {
    status = "done";
    summary = "Done";
  } else if (item.state === "in_progress") {
    status = "in_progress";
    summary = "In progress";
  }
  let needsYou = false;

  switch (meta.key) {
    case "intake": {
      if (!checked) {
        status = "not_started";
        summary = "Load data to begin";
      } else if (!sealed) {
        status = "needs_you";
        needsYou = true;
        summary = "Seal decision needed";
      } else {
        status = "done";
        summary = exploratory ? "Exploratory · no seal" : "Confirmation rows sealed";
      }
      break;
    }

    case "understand": {
      const cols = num(item.columns);
      const outcome = typeof item.outcome === "string" && item.outcome ? item.outcome : null;
      if (!checked || cols === 0) {
        status = "not_started";
        summary = "Awaiting loaded table";
      } else if (!outcome) {
        status = "needs_you";
        needsYou = true;
        summary = `${plural(cols, "column")} · outcome needed`;
      } else {
        status = "done";
        summary = `${plural(cols, "column")} · outcome: ${outcome}`;
      }
      break;
    }

    case "survey": {
      const findings = num(item.findings);
      if (item.state === "done") {
        status = "done";
        summary = plural(findings, "finding");
      } else if (item.state === "in_progress") {
        status = "in_progress";
        summary = findings > 0 ? plural(findings, "finding") : "Checks running";
      } else {
        status = "not_started";
        summary = "Checks not run";
      }
      break;
    }

    case "diagnose": {
      const problems = num(item.problems);
      const unclassified = num(item.unclassified);
      if (!checked || (item.state === "not_started" && problems === 0 && unclassified === 0)) {
        status = "not_started";
        summary = "Not started";
      } else if (unclassified > 0) {
        status = "needs_you";
        needsYou = true;
        summary = `${unclassified} of ${problems} unclassified`;
      } else if (item.state === "done") {
        status = "done";
        summary = problems > 0 ? `${plural(problems, "problem")} classified` : "No problems found";
      } else {
        status = "in_progress";
        summary = plural(problems, "problem");
      }
      break;
    }

    case "treat": {
      const steps = num(item.steps);
      const pending = num(item.pending);
      const cleanVersions = num(item.clean_versions);
      if (pending > 0) {
        status = "needs_you";
        needsYou = true;
        summary = `${plural(pending, "step")} awaiting review`;
      } else if (item.state === "done") {
        status = "done";
        summary = `${plural(steps, "step")} · ${plural(cleanVersions, "version")}`;
      } else if (item.state === "in_progress") {
        status = "in_progress";
        summary = steps > 0 ? plural(steps, "step") : "In progress";
      } else {
        status = "not_started";
        summary = "No steps proposed";
      }
      break;
    }

    case "explore": {
      const predictions = num(item.predictions);
      const looks = num(item.outcome_looks);
      if (checked && !sealed && looks === 0) {
        status = "blocked_by_seal";
        summary = "Blocked by seal";
      } else if (item.state === "done") {
        status = "done";
        summary = plural(looks, "outcome look");
      } else if (item.state === "in_progress" || predictions > 0) {
        status = "in_progress";
        summary = predictions > 0 ? plural(predictions, "prediction") : "In progress";
      } else {
        status = "not_started";
        summary = "Prediction required";
      }
      break;
    }

    case "verify": {
      const verifications = num(item.verifications);
      const critique = item.critique ?? progress.critique ?? null;
      if (critique === "running") {
        status = "in_progress";
        summary = "Independent critique running";
      } else if (critique === "stale") {
        status = "needs_you";
        needsYou = true;
        summary = "Critique stale · re-verify";
      } else if (item.state === "done") {
        status = "done";
        summary = critique === "not_independent" ? "Verified · no critic model" : "Verified clean";
      } else if (verifications > 0 || item.state === "in_progress") {
        status = "in_progress";
        summary = `${plural(verifications, "check")} · review needed`;
      } else {
        status = "not_started";
        summary = "Not verified yet";
      }
      break;
    }

    case "handoff": {
      const published = item.published === true;
      const open = num(item.open);
      const views = num(item.views);
      const answers = num(item.answers);
      if (published) {
        status = "done";
        summary = "Published";
      } else if (checked && open > 0) {
        status = "needs_you";
        needsYou = true;
        summary = `${plural(open, "timing question")} open`;
      } else if (item.state === "in_progress" || views > 0 || answers > 0) {
        status = "in_progress";
        summary = `${plural(views, "view")} · ${plural(answers, "answer")}`;
      } else {
        status = "not_started";
        summary = "Not ready to publish";
      }
      break;
    }
  }

  return {
    phase: phaseNumber,
    key: meta.key,
    status,
    summary,
    needsYou,
    isCurrent,
    progressPercent: status === "done" ? 100 : percent,
    metExitCount: met,
    totalExitCount: total,
  };
}

export function deriveAllPhaseStatuses(progress: DataProgressResponse | null | undefined): DerivedPhaseState[] {
  return WORKFLOW_PHASES.map((phase) => derivePhaseStatus(progress, phase.number));
}

/** Picks the initial phase when the URL does not specify `?phase=n`: backend's current phase if 1..8, else 1. */
export function defaultWorkflowPhase(progress: DataProgressResponse | null | undefined): WorkflowPhaseNumber {
  const current = progress?.phases?.find((p) => p.current);
  if (current && current.key in PHASE_NUMBER_BY_KEY) {
    return PHASE_NUMBER_BY_KEY[current.key as WorkflowPhaseKey];
  }
  return 1;
}

/** Parses `?phase=1..8` or `?phase=<key>` from URL search params. */
export function parseWorkflowPhase(raw: string | null | undefined): WorkflowPhaseNumber | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if (/^[1-8]$/.test(normalized)) {
    return Number(normalized) as WorkflowPhaseNumber;
  }
  if (normalized in PHASE_NUMBER_BY_KEY) {
    return PHASE_NUMBER_BY_KEY[normalized as WorkflowPhaseKey];
  }
  return null;
}
