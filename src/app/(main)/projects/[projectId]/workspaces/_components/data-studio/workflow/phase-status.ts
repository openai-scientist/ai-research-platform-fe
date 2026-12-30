import type { DataProgressResponse, ProgressExitCondition, ProgressPhaseItem } from "@/lib/api/services/dsw";

import type {
  DerivedPhaseState,
  WorkflowPhaseKey,
  WorkflowPhaseMeta,
  WorkflowPhaseNumber,
  WorkflowPhaseStatusKind,
} from "./types";

export const TOTAL_WORKFLOW_PHASES = 9;

export const WORKFLOW_PHASES: readonly WorkflowPhaseMeta[] = [
  {
    number: 1,
    key: "choose",
    title: "Choose",
    shortTitle: "Choose",
    purpose: "Choose the dataset version this Workspace studies.",
    reads: "Project datasets, files, connections & public catalogues",
    writes: "Selected dataset version",
  },
  {
    number: 2,
    key: "intake",
    title: "Intake",
    shortTitle: "Intake",
    purpose: "Take the data in as it is and decide what to seal for confirmation.",
    reads: "Selected dataset version",
    writes: "Tier 1 table & seal decision",
  },
  {
    number: 3,
    key: "understand",
    title: "Understand",
    shortTitle: "Understand",
    purpose: "Know what each column means, where the data came from and what the outcome is.",
    reads: "Tier 1 schema & source documents",
    writes: "Column dictionary & data context",
  },
  {
    number: 4,
    key: "survey",
    title: "Survey",
    shortTitle: "Survey",
    purpose: "Run the checks over the whole table and see what they find.",
    reads: "Tier 1 table & confirmed roles",
    writes: "Check findings & structure profile",
  },
  {
    number: 5,
    key: "diagnose",
    title: "Diagnose",
    shortTitle: "Diagnose",
    purpose: "Classify every problem the checks found: an error, a signal or unknown.",
    reads: "Check findings & documents",
    writes: "Finding classifications & coverage card",
  },
  {
    number: 6,
    key: "treat",
    title: "Treat",
    shortTitle: "Treat",
    purpose: "Decide the cleaning steps, each with its reason and approval.",
    reads: "Diagnosed findings & revision",
    writes: "Approved recipe & Tier 2 versions",
  },
  {
    number: 7,
    key: "explore",
    title: "Explore",
    shortTitle: "Explore",
    purpose: "Look at the outcome only after stating what you expect to see.",
    reads: "Exploration rows & seal gate",
    writes: "EDA story, features & patterns",
  },
  {
    number: 8,
    key: "verify",
    title: "Verify",
    shortTitle: "Verify",
    purpose: "Rebuild the clean version, verify it and have it critiqued independently.",
    reads: "Clean version & recipe",
    writes: "Verification label & critique decisions",
  },
  {
    number: 9,
    key: "handoff",
    title: "Handoff",
    shortTitle: "Handoff",
    purpose: "Hand the clean version, its constraints and its limits to the next stage.",
    reads: "Verified version & timing answers",
    writes: "Published version & handoff pack",
  },
] as const;

export const PHASE_META_BY_KEY: Record<WorkflowPhaseKey, WorkflowPhaseMeta> = {
  choose: WORKFLOW_PHASES[0],
  intake: WORKFLOW_PHASES[1],
  understand: WORKFLOW_PHASES[2],
  survey: WORKFLOW_PHASES[3],
  diagnose: WORKFLOW_PHASES[4],
  treat: WORKFLOW_PHASES[5],
  explore: WORKFLOW_PHASES[6],
  verify: WORKFLOW_PHASES[7],
  handoff: WORKFLOW_PHASES[8],
};

export const PHASE_META_BY_NUMBER: Record<WorkflowPhaseNumber, WorkflowPhaseMeta> = {
  1: WORKFLOW_PHASES[0],
  2: WORKFLOW_PHASES[1],
  3: WORKFLOW_PHASES[2],
  4: WORKFLOW_PHASES[3],
  5: WORKFLOW_PHASES[4],
  6: WORKFLOW_PHASES[5],
  7: WORKFLOW_PHASES[6],
  8: WORKFLOW_PHASES[7],
  9: WORKFLOW_PHASES[8],
};

export const PHASE_NUMBER_BY_KEY: Record<WorkflowPhaseKey, WorkflowPhaseNumber> = {
  choose: 1,
  intake: 2,
  understand: 3,
  survey: 4,
  diagnose: 5,
  treat: 6,
  explore: 7,
  verify: 8,
  handoff: 9,
};

export const PHASE_KEY_BY_NUMBER: Record<WorkflowPhaseNumber, WorkflowPhaseKey> = {
  1: "choose",
  2: "intake",
  3: "understand",
  4: "survey",
  5: "diagnose",
  6: "treat",
  7: "explore",
  8: "verify",
  9: "handoff",
};

export function isWorkflowPhaseKey(value: unknown): value is WorkflowPhaseKey {
  return typeof value === "string" && value in PHASE_META_BY_KEY;
}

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

function exitProgress(item: ProgressPhaseItem | null): {
  met: number;
  total: number;
  percent: number;
  exitConditions: ProgressExitCondition[];
  unmetExits: string[];
} {
  const exits = Array.isArray(item?.exit) ? item.exit : [];
  if (exits.length === 0) {
    return { met: 0, total: 0, percent: 0, exitConditions: [], unmetExits: [] };
  }
  const met = exits.filter((c) => c.met).length;
  const unmetExits = exits.filter((c) => !c.met && c.text.trim().length > 0).map((c) => c.text.trim());
  return {
    met,
    total: exits.length,
    percent: Math.round((met / exits.length) * 100),
    exitConditions: exits,
    unmetExits,
  };
}

function ordinalFromBackendPhase(item: ProgressPhaseItem | null, fallback: WorkflowPhaseNumber): WorkflowPhaseNumber {
  if (item && typeof item.phase === "number" && item.phase >= 0 && item.phase <= 8) {
    return (item.phase + 1) as WorkflowPhaseNumber;
  }
  return fallback;
}

/**
 * Pure mapper turning `GET /data/progress` into the UI status, one-line summary,
 * unmet exit conditions, "needs you" flag, and progress bar percentage for one of the 9 phases.
 */
export function derivePhaseStatus(
  progress: DataProgressResponse | null | undefined,
  phaseKeyOrNumber: WorkflowPhaseKey | WorkflowPhaseNumber,
): DerivedPhaseState {
  const key: WorkflowPhaseKey =
    typeof phaseKeyOrNumber === "number" ? PHASE_KEY_BY_NUMBER[phaseKeyOrNumber] : phaseKeyOrNumber;
  const meta = PHASE_META_BY_KEY[key];
  const item = findPhaseItem(progress, key);
  const displayNumber = ordinalFromBackendPhase(item, meta.number);
  const checked = Boolean(progress?.clean_version);
  const sealed = isSealed(progress);
  const exploratory = isExploratoryOnly(progress);
  const isCurrent = item?.current === true;
  const { met, total, percent, exitConditions, unmetExits } = exitProgress(item);
  const goal = item?.goal?.trim() || meta.purpose;

  if (!progress || !item) {
    return {
      phase: displayNumber,
      key: meta.key,
      title: meta.title,
      goal,
      status: "not_started",
      summary: "Not started",
      needsYou: false,
      isCurrent: false,
      progressPercent: 0,
      metExitCount: 0,
      totalExitCount: 0,
      exitConditions: [],
      unmetExits: [],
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
    case "choose": {
      const chosen = item.state === "done" || Boolean(item.data_version) || checked;
      if (chosen) {
        status = "done";
        summary = "Dataset version chosen";
      } else {
        status = "needs_you";
        needsYou = true;
        summary = "Choose or search for a dataset";
      }
      break;
    }

    case "intake": {
      if (!checked && item.state === "not_started") {
        status = "not_started";
        summary = "Choose a dataset first";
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
      } else if (item.state === "done") {
        status = "done";
        summary = outcome ? `${plural(cols, "column")} · outcome: ${outcome}` : plural(cols, "column");
      } else if (outcome) {
        status = item.state === "in_progress" || isCurrent ? "in_progress" : "not_started";
        summary = `${plural(cols, "column")} · outcome: ${outcome}`;
      } else {
        status = "needs_you";
        needsYou = true;
        summary = `${plural(cols, "column")} · outcome needed`;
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
        summary = looks > 0 ? plural(looks, "outcome look") : plural(predictions, "prediction");
      } else if (item.state === "in_progress" || predictions > 0) {
        status = "needs_you";
        needsYou = true;
        summary = predictions > 0 ? plural(predictions, "prediction") : "Ready to explore";
      } else {
        status = "not_started";
        summary = "Prediction required";
      }
      break;
    }

    case "verify": {
      const verifications = num(item.verifications);
      const critique = item.critique ?? progress.critique ?? null;
      const handoffItem = findPhaseItem(progress, "handoff");
      const handoffDone = handoffItem?.published === true || handoffItem?.state === "done";
      if (critique === "running") {
        status = "in_progress";
        summary = "Independent critique running";
      } else if (critique === "stale") {
        status = "needs_you";
        needsYou = true;
        summary = "Critique stale · re-verify";
      } else if (item.state === "done" || handoffDone) {
        status = "done";
        summary = critique === "not_independent" ? "Verified · no critic model" : "Verified clean";
      } else if (verifications > 0) {
        status = "needs_you";
        needsYou = true;
        summary =
          critique === "done" ? "Verified · ready for Handoff" : `${plural(verifications, "check")} · review needed`;
      } else if (item.state === "in_progress") {
        status = "needs_you";
        needsYou = true;
        summary = "Ready to validate";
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
      if (published || item.state === "done") {
        status = "done";
        summary = "Published";
      } else if (isCurrent || item.state === "in_progress") {
        status = "needs_you";
        needsYou = true;
        summary = open > 0 ? `${plural(open, "timing question")} open` : "Ready to hand off";
      } else if (checked && open > 0) {
        status = "needs_you";
        needsYou = true;
        summary = `${plural(open, "timing question")} open`;
      } else if (views > 0 || answers > 0) {
        status = "in_progress";
        summary = `${plural(views, "view")} · ${plural(answers, "answer")}`;
      } else {
        status = "not_started";
        summary = "Not ready to publish";
      }
      break;
    }
  }
  // A returned phase can still have artifacts from an earlier pass.
  // Use the plan for status and the artifacts only for detail.
  if (progress.phases.some((phase) => phase.key === "handoff" && phase.published)) {
    status = "done";
    needsYou = false;
    summary = key === "handoff" ? "Published" : "Done";
  } else if (progress.phases.some((phase) => phase.current)) {
    if (!isCurrent) {
      status = item.state === "done" || item.state === "not_applicable" ? "done" : "not_started";
      needsYou = false;
      summary = status === "done" ? "Done" : "Not started";
    } else if (status === "done" || status === "not_started") {
      status = "in_progress";
      summary = item.ready === true ? "Ready to continue" : "In progress";
    }
  }

  return {
    phase: displayNumber,
    key: meta.key,
    title: meta.title,
    goal,
    status,
    summary,
    needsYou,
    isCurrent,
    progressPercent: status === "done" ? 100 : percent,
    metExitCount: met,
    totalExitCount: total,
    exitConditions,
    unmetExits,
  };
}

/**
 * Derives all 9 workflow phase states in the exact order reported by `GET /data/progress`
 * (falling back to the canonical 9 backend phases when `/data/progress` has not loaded yet).
 */
export function deriveAllPhaseStatuses(progress: DataProgressResponse | null | undefined): DerivedPhaseState[] {
  const orderedKeys: WorkflowPhaseKey[] = [];
  if (progress?.phases?.length) {
    for (const item of progress.phases) {
      if (isWorkflowPhaseKey(item.key) && !orderedKeys.includes(item.key)) {
        orderedKeys.push(item.key);
      }
    }
  }
  for (const meta of WORKFLOW_PHASES) {
    if (!orderedKeys.includes(meta.key)) {
      orderedKeys.push(meta.key);
    }
  }
  return orderedKeys.map((key) => derivePhaseStatus(progress, key));
}

/** Picks the initial phase from `GET /data/progress`: backend's `current` phase across all 9 keys, else `"choose"`. */
export function defaultWorkflowPhase(progress: DataProgressResponse | null | undefined): WorkflowPhaseKey {
  const current = progress?.phases?.find((p) => p.current);
  if (current && isWorkflowPhaseKey(current.key)) {
    return current.key;
  }
  return progress?.clean_version ? "intake" : "choose";
}

/** Parses `?phase=1..9` or `?phase=<key>` from URL search params. */
export function parseWorkflowPhase(raw: string | null | undefined): WorkflowPhaseKey | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if (isWorkflowPhaseKey(normalized)) {
    return normalized;
  }
  if (/^[1-9]$/.test(normalized)) {
    return PHASE_KEY_BY_NUMBER[Number(normalized) as WorkflowPhaseNumber];
  }
  return null;
}
