import type { AgentRole } from "@/lib/run-stream/contract";
import {
  type DatasetActivity,
  type DatasetState,
  number,
  record,
  records,
  type ScreenKey,
} from "@/lib/run-stream/dataset-model";

import { AGENTS } from "../run-meta";
import type { DatasetArtifacts } from "./use-artifacts";

export type StepExecutionKind = "code" | "agent" | "reviewer";

export const SCREENS = [
  {
    key: "intake",
    label: "Dataset intake",
    title: "Inspect dataset & screen for risks",
    kind: "code",
    primaryRole: "code",
    cast: ["code"],
  },
  {
    key: "roles",
    label: "Debate & roles",
    title: "Resolve checks & map question to columns",
    kind: "agent",
    primaryRole: "methodologist",
    cast: ["skeptic", "steward", "methodologist"],
  },
  {
    key: "review",
    label: "Data card & review",
    title: "Build & review the data card",
    kind: "reviewer",
    primaryRole: "reviewer",
    cast: ["steward", "reviewer", "pi"],
  },
] as const satisfies readonly {
  key: ScreenKey;
  label: string;
  title: string;
  kind: StepExecutionKind;
  primaryRole: AgentRole;
  cast: readonly AgentRole[];
}[];

export type Screen = (typeof SCREENS)[number];
export const SCREEN_FLOW: Record<ScreenKey, readonly [string, string]> = {
  intake: ["Research question & CSV", "Profiled table & screening findings"],
  roles: ["Open checks & dictionary", "Resolutions & question-to-column map"],
  review: ["Resolutions & question map", "Reviewed Data Card"],
};

export function isCodeScreen(screen: ScreenKey): boolean {
  return SCREENS.find((entry) => entry.key === screen)?.kind === "code";
}

export function screenPrimaryRole(screen: ScreenKey): AgentRole {
  return SCREENS.find((entry) => entry.key === screen)?.primaryRole ?? "steward";
}

export function screenCast(screen: ScreenKey): readonly AgentRole[] {
  return SCREENS.find((entry) => entry.key === screen)?.cast ?? ["steward"];
}

export const SCREEN_PURPOSE: Record<ScreenKey, string> = {
  intake:
    "The platform's code, with no AI, profiles the CSV, marks missing cells, seals the row split, and screens the table for statistical risks.",
  roles:
    "Agents debate open quality checks and cleaning decisions on the left while mapping question roles to dataset columns on the right.",
  review:
    "Steward populates the Data Card fields, column dictionary, and caveats, then Reviewer audits each section before handoff.",
};
export type VoiceKey = AgentRole | "agent" | "you" | "model" | "unknown";
export const STAGES = ["Dataset", "Hypothesis", "Experiment design", "Execution", "Writing"] as const;
export const VOICES: Record<VoiceKey, string> = {
  ...(Object.fromEntries(Object.entries(AGENTS).map(([role, meta]) => [role, meta.name])) as Record<AgentRole, string>),
  agent: "Agent",
  model: "Model",
  unknown: "Platform",
  you: "You",
};

export interface DatasetActor {
  name: string;
  initials: string;
  role?: AgentRole;
}

const agentRole = (value?: string): AgentRole | undefined => {
  if (!value) return undefined;
  const normalized = value.trim().toLowerCase().replaceAll(" ", "_").replaceAll("-", "_");
  return (Object.keys(AGENTS) as AgentRole[]).find(
    (role) => role === normalized || AGENTS[role].name.toLowerCase().replaceAll(" ", "_") === normalized,
  );
};

const MEANING_PARTS = new Set([
  "meaning",
  "table_model",
  "profile_quality",
  "dictionary",
  "question_map",
  "research_leads",
]);

export function datasetActor(event: DatasetActivity): DatasetActor {
  const rawActor = event.actor?.trim().toLowerCase();
  const rawAgent = event.agent?.trim().toLowerCase();
  const role = agentRole(rawActor) ?? agentRole(rawAgent);
  if (role) return { role, name: AGENTS[role].name, initials: AGENTS[role].initials };
  if (rawActor === "user" || rawActor === "researcher") return { name: "You", initials: "Y" };
  if (rawActor === "code" || rawAgent === "code") {
    return { role: "code", name: AGENTS.code.name, initials: AGENTS.code.initials };
  }
  if (
    event.type === "dataset.review" ||
    event.type === "review.completed" ||
    rawAgent?.includes("audit") ||
    rawAgent?.includes("review")
  ) {
    return { role: "reviewer", name: AGENTS.reviewer.name, initials: AGENTS.reviewer.initials };
  }
  // The stage names a work agent "repair-<part>": the part it works on, not a repair of values. The parts
  // about what the columns mean belong to the Methodologist; the checks and the cleaning to the Steward.
  const part = rawAgent?.startsWith("repair-") ? rawAgent.slice("repair-".length) : undefined;
  if (part && MEANING_PARTS.has(part)) {
    return { role: "methodologist", name: AGENTS.methodologist.name, initials: AGENTS.methodologist.initials };
  }
  if (rawAgent?.includes("repair") || rawAgent?.includes("clean")) {
    return { role: "steward", name: AGENTS.steward.name, initials: AGENTS.steward.initials };
  }
  if (
    rawActor === "agent" ||
    rawActor === "model" ||
    rawActor === "dataset" ||
    event.type.startsWith("dataset.") ||
    event.type === "artifact.delivered" ||
    event.type === "run.published"
  ) {
    const inferred = screenPrimaryRole(event.screen);
    return { role: inferred, name: AGENTS[inferred].name, initials: AGENTS[inferred].initials };
  }
  const name = event.agent?.replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()) ?? "Platform";
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
  return {
    name,
    initials: initials || "P",
  };
}

export function eventVoice(event: DatasetActivity): VoiceKey {
  const actor = datasetActor(event);
  if (actor.role) return actor.role;
  if (actor.name === "You") return "you";
  if (actor.name === "Model") return "model";
  if (actor.name === "Agent") return "agent";
  return "unknown";
}

export function publishedScreens({ card, snapshot, story, findings }: DatasetArtifacts): ReadonlySet<ScreenKey> {
  const has = (value: unknown) => Object.keys(record(value)).length > 0;
  const figures = records(story.figures);
  const figure = (kind: string) => figures.some((entry) => entry.kind === kind);
  const variables = records(card.variables);
  const hasMissingShare = variables.some(({ summary }) => {
    const valid = number(record(summary).n_valid);
    const missing = number(record(summary).n_missing);
    return valid !== undefined && missing !== undefined && valid + missing > 0;
  });
  const screens = new Set<ScreenKey>();
  if (
    has(card.source) ||
    records(snapshot.sources).length ||
    variables.length ||
    has(record(snapshot.table_profile).columns) ||
    has(card.split) ||
    has(snapshot.split) ||
    figure("row_flow") ||
    figure("missing_map") ||
    hasMissingShare ||
    has(card) ||
    records(snapshot.dictionary).length ||
    figure("label_provenance") ||
    records(snapshot.data_checks).length ||
    records(record(snapshot.ida_summary).checks).length ||
    records(snapshot.findings).length
  ) {
    screens.add("intake");
  }
  if (has(snapshot.cleaning_recipe) || records(snapshot.question_map).length || records(snapshot.pair_fitness).length) {
    screens.add("roles");
  }
  if (records(findings.findings).length || has(snapshot.fitness_verdict)) screens.add("review");
  return screens;
}

/** The points of the published review (`review.findings/v1`) still open at hand-off, and how many of them block.
 * The review's round events count only what the reviewers found; the published review also holds the
 * researcher's requests the stage did not do, so it is the count a reader is told. Undefined before it is
 * published. */
export function publishedPoints(findings: readonly Record<string, unknown>[] | undefined) {
  if (!findings?.length) return undefined;
  const open = findings.filter((finding) => finding.open !== false);
  return { open: open.length, blocking: open.filter((finding) => finding.severity === "blocking").length };
}

/** Review points left open at hand-off: from the published review when it is loaded, else the review ended with no
 * point that blocks the hand-off, yet the stage reports points nobody resolved (they go on as recorded limits).
 * Undefined otherwise. */
export function reviewOpenPoints(
  state: DatasetState,
  findings?: readonly Record<string, unknown>[],
): number | undefined {
  const published = publishedPoints(findings);
  if (published) return published.open || state.review?.passed === false ? published.open : undefined;
  const review = state.review;
  return review?.passed === false && review.blocking === 0 ? (review.findings ?? 0) : undefined;
}

export function screenStatus(
  state: DatasetState,
  screen: ScreenKey,
  evidence: ReadonlySet<ScreenKey>,
  unavailable: boolean,
) {
  if (state.gate?.screen === screen || (screen === "review" && state.status === "COMPLETED")) return "Needs you";
  const items = Object.values(state.items).filter((item) => item.screen === screen);
  const ended = ["COMPLETED", "ACCEPTED", "STOPPED", "FAILED", "SUPERSEDED", "GAP"].includes(state.status ?? "");
  if (!ended && items.some((item) => item.state === "needs_you")) return "Needs you";
  // Populating the card or recording fitness is not completion of the independent review and handoff.
  if (screen === "review" && !ended && state.current === "review") return "Working";

  const screenIndex = SCREENS.findIndex((entry) => entry.key === screen);
  const currentIndex = SCREENS.findIndex((entry) => entry.key === state.current);
  const aheadOfCurrent = !ended && currentIndex >= 0 && screenIndex > currentIndex;
  if (aheadOfCurrent) {
    return state.progress[screen]?.running ? "Working" : "Awaiting result";
  }

  const hasUnresolvedItems = !ended && items.some((item) => item.state === "red");
  if (hasUnresolvedItems && (screenIndex >= currentIndex || state.progress[screen]?.running || !evidence.has(screen))) {
    return "Working";
  }

  // Passed items close a screen only once the run has moved past it: the agents of the current screen keep
  // working after its items turn green.
  const itemsPassed =
    (ended || currentIndex > screenIndex) &&
    items.some((item) => item.state === "green") &&
    items.every(({ state: itemState }) => itemState === "green" || itemState === "not_applicable");
  if (state.completedScreens[screen] || (ended && (items.length > 0 || state.startedScreens[screen])) || itemsPassed)
    return "Recorded";
  if (state.current === screen && state.startedScreens[screen] && !ended) return "Working";
  if (evidence.has(screen)) return "Evidence available";
  if (unavailable) return "Evidence unavailable";
  if (state.startedScreens[screen]) return "Started";
  return ended ? "No published evidence" : "Awaiting result";
}
