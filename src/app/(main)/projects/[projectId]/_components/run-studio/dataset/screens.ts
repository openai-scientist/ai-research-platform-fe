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

export const SCREENS = [
  {
    key: "sources",
    label: "Sources",
    title: "Read the goal and sources",
    primaryRole: "steward",
    cast: ["steward", "strategist"],
  },
  {
    key: "profile",
    label: "Column profile",
    title: "Profile the columns",
    primaryRole: "steward",
    cast: ["steward", "code"],
  },
  {
    key: "split",
    label: "Row split",
    title: "Partition the rows",
    lane: "A",
    primaryRole: "methodologist",
    cast: ["methodologist", "code"],
  },
  {
    key: "blanks",
    label: "Blank patterns",
    title: "Find where values are missing",
    lane: "B",
    primaryRole: "steward",
    cast: ["steward", "code"],
  },
  {
    key: "card",
    label: "Data card",
    title: "Write the data card",
    lane: "B",
    primaryRole: "steward",
    cast: ["steward", "reporter"],
  },
  {
    key: "labels",
    label: "Labels & sites",
    title: "Resolve labels and sources",
    lane: "C",
    primaryRole: "steward",
    cast: ["steward", "librarian"],
  },
  {
    key: "screening",
    label: "Screening",
    title: "Screen the exploration rows",
    primaryRole: "skeptic",
    cast: ["skeptic", "code"],
  },
  {
    key: "repairs",
    label: "Repairs",
    title: "Resolve the open checks",
    primaryRole: "steward",
    cast: ["steward", "methodologist"],
  },
  {
    key: "roles",
    label: "Roles & tests",
    title: "Map the question to the columns",
    primaryRole: "methodologist",
    cast: ["methodologist", "theorist"],
  },
  {
    key: "review",
    label: "Review",
    title: "Review the data card",
    primaryRole: "reviewer",
    cast: ["reviewer", "pi"],
  },
] as const satisfies readonly {
  key: ScreenKey;
  label: string;
  title: string;
  lane?: "A" | "B" | "C";
  primaryRole: AgentRole;
  cast: readonly AgentRole[];
}[];

export type Screen = (typeof SCREENS)[number];
export const SCREEN_FLOW: Record<ScreenKey, readonly [string, string]> = {
  sources: ["Research question", "Source map"],
  profile: ["Imported table", "Column profile"],
  split: ["Complete rows", "Sealed row partitions"],
  blanks: ["Exploration rows", "Missingness map"],
  card: ["Column profile and source notes", "Reviewed Data Card"],
  labels: ["Dictionary and codebook", "Labels with provenance"],
  screening: ["Exploration profile", "Screening findings"],
  repairs: ["Open checks", "Recorded repair outcomes"],
  roles: ["Research question and dictionary", "Question-to-column map"],
  review: ["Data Card and coverage evidence", "Handoff to Hypothesis"],
};

export function screenPrimaryRole(screen: ScreenKey): AgentRole {
  return SCREENS.find((entry) => entry.key === screen)?.primaryRole ?? "steward";
}

export function screenCast(screen: ScreenKey): readonly AgentRole[] {
  return SCREENS.find((entry) => entry.key === screen)?.cast ?? ["steward"];
}

export const SCREEN_PURPOSE: Record<ScreenKey, string> = {
  sources: "Connect the research question to the datasets and documentation available in this run.",
  profile: "Inspect column types, coverage, and published exploration statistics.",
  split: "See which rows were allocated to exploration, confirmation, and reserve.",
  blanks: "Check which variables have missing values before interpreting the data.",
  card: "Read the published meanings, measurements, and limitations of the dataset.",
  labels: "Trace column meanings to their sources and inspect published category labels.",
  screening: "See which data quality checks ran and what they found.",
  repairs: "Follow how the agent investigated and resolved data quality issues.",
  roles: "Check which columns answer each part of the research question and where coverage is missing.",
  review: "Check whether the data can support the question and what needs attention before handoff.",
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
  if (has(card.source) || records(snapshot.sources).length) screens.add("sources");
  if (variables.length || has(record(snapshot.table_profile).columns)) screens.add("profile");
  if (has(card.split) || has(snapshot.split) || figure("row_flow")) screens.add("split");
  if (figure("missing_map") || hasMissingShare) screens.add("blanks");
  if (has(card) || records(snapshot.dictionary).length) screens.add("card");
  if (figure("label_provenance") || records(snapshot.dictionary).length) screens.add("labels");
  if (
    records(snapshot.data_checks).length ||
    records(record(snapshot.ida_summary).checks).length ||
    records(snapshot.findings).length
  )
    screens.add("screening");
  if (has(snapshot.cleaning_recipe)) screens.add("repairs");
  if (records(snapshot.question_map).length || records(snapshot.pair_fitness).length) screens.add("roles");
  if (records(findings.findings).length) screens.add("review");
  return screens;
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

  const itemsPassed =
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
