"use client";

import { useMemo, useRef } from "react";

import { cn } from "cn";
import { Check, ChevronRight, FileText, Flag, Play } from "lucide-react";
import { motion } from "motion/react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  type DatasetActivity as DatasetActivityItem,
  type DatasetMode,
  type DatasetState,
  type ScreenKey,
  words,
} from "@/lib/run-stream/dataset-model";

import { parseGatePrompt } from "../gate-prompt";
import { AgentAvatar, WorkOrb } from "../run-bits";
import { AGENTS } from "../run-meta";
import { useReveal, useWorkspace } from "../workspace-context";
import { type DatasetActor, datasetActor, SCREEN_PURPOSE, SCREENS, screenPrimaryRole } from "./screens";

type ActivityRow = {
  item: DatasetActivityItem;
  title: string;
  body?: string;
};

function screenLabel(key: string) {
  return SCREENS.find((screen) => screen.key === key)?.label ?? "Dataset";
}

function readableSummary(item: DatasetActivityItem) {
  const summary = item.title.trim();
  const normalize = (value: string) =>
    value
      .toLowerCase()
      .replace(/[._·-]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const normalized = normalize(summary);
  const placeholders = [
    normalize(item.type),
    "a step the assistant took was recorded",
    "run gate opened",
    "run gate closed",
  ];
  const machineText =
    /[a-z0-9]+_[a-z0-9]+|^\s*(?:\{|\[)|\b(?:tool|span|attempt|token|fanout|poll|heartbeat)\b|\b\d+\s*ms\b/i.test(
      summary,
    );
  return summary && !placeholders.includes(normalized) && !machineText ? summary : undefined;
}

function readableIssue(item: DatasetActivityItem) {
  const reason = item.body?.trim();
  if (!reason) return undefined;
  if (
    /no_dataset|search_public_data|import_public_dataset|[a-z0-9]+_[a-z0-9]+|tool|span|attempt|token|fanout|poll|heartbeat|^\s*(?:\{|\[)/i.test(
      reason,
    )
  ) {
    return /no_dataset|has no dataset/i.test(reason)
      ? "Connect or import a dataset before these checks can run."
      : "Review the affected checks in the Dataset stage.";
  }
  return reason;
}

function asideActor(item: DatasetActivityItem): DatasetActor {
  const actor = datasetActor(item);
  if (actor.role || actor.name === "You" || actor.name === "Model") return actor;
  return { name: "Platform", initials: "P" };
}

function outcomeLabel(value?: string) {
  const outcome = value?.toLowerCase();
  if (outcome === "done" || outcome === "completed" || outcome === "succeeded" || outcome === "success")
    return "completed";
  if (outcome === "failed" || outcome === "failure" || outcome === "error") return "failed";
  if (outcome === "started" || outcome === "running") return "started";
  return undefined;
}

function optionLabel(value?: string) {
  if (!value) return "recorded";
  const known: Record<string, string> = {
    yes: "Yes",
    no: "No",
    approve: "Approved",
    accept: "Accepted",
    accept_stage: "Stage accepted",
    answer_gate: "Answered",
    stop: "Stopped",
    proceed: "Proceed",
    refine: "Refine",
    pivot: "Pivot",
    import: "Import",
    continue: "Continue",
  };
  return known[value.toLowerCase()] ?? value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function curatedDatasetActivity(state: DatasetState): ActivityRow[] {
  const events = state.activity;
  const rows: ActivityRow[] = [];
  const add = (item: DatasetActivityItem, title: string, body?: string) => rows.push({ item, title, body });

  const searches = new Map<string, DatasetActivityItem[]>();
  const imports = new Map<string, DatasetActivityItem[]>();
  const legacyActions = new Map<string, DatasetActivityItem[]>();
  const latestChecks = new Map<string, DatasetActivityItem>();
  const openedGates = new Map<string, DatasetActivityItem>();
  const decisions = new Map<string, DatasetActivityItem>();
  const reviews = new Map<string, DatasetActivityItem>();
  const artifacts = new Map<string, DatasetActivityItem>();
  const stageOutcomes = new Map<string, DatasetActivityItem>();
  const stageOutcomeLabels: Record<string, string> = {
    COMPLETED: "Dataset stage completed",
    ACCEPTED: "Dataset output accepted",
    STOPPED: "Dataset stage stopped",
    CANCELLED: "Dataset stage stopped",
    CANCELED: "Dataset stage stopped",
    FAILED: "Dataset stage failed",
    SUPERSEDED: "Dataset run replaced",
    REPLACED: "Dataset run replaced",
    GAP: "Dataset history has a gap",
  };

  for (const item of events) {
    const milestone = item.milestone;
    if (item.type === "dataset.public_search") {
      const key = milestone?.searchId ?? `seq:${item.seq}`;
      searches.set(key, [...(searches.get(key) ?? []), item]);
    } else if (item.type === "dataset.public_import") {
      const key = `${milestone?.searchId ?? "search"}:${milestone?.candidateId ?? `seq:${item.seq}`}`;
      imports.set(key, [...(imports.get(key) ?? []), item]);
    } else if (item.type === "dataset.action") {
      const action = milestone?.action?.toLowerCase().replace(/[.-]/g, "_") ?? "";
      const kind = /search.*public|public.*search|discover.*source/.test(action)
        ? "search"
        : /import.*public|public.*import/.test(action)
          ? "import"
          : undefined;
      if (kind) legacyActions.set(kind, [...(legacyActions.get(kind) ?? []), item]);
    } else if (item.type === "dataset.item" && milestone?.key && milestone.checkState) {
      const key = `${item.screen}:${milestone.key}`;
      const previous = latestChecks.get(key);
      if (!previous || previous.seq < item.seq) latestChecks.set(key, item);
    } else if (item.type === "run.gate_opened") {
      const key = milestone?.gateId ?? `seq:${item.seq}`;
      openedGates.set(key, item);
    } else if (item.type === "decision.recorded" && datasetActor(item).name === "You") {
      const key = milestone?.gateId ?? `seq:${item.seq}`;
      decisions.set(key, item);
    } else if (item.type === "review.completed" || item.type === "dataset.review") {
      const key = milestone?.round === undefined ? `seq:${item.seq}` : `round:${milestone.round}`;
      const previous = reviews.get(key);
      if (!previous || (item.type === "review.completed" && previous.type !== "review.completed"))
        reviews.set(key, item);
    } else if (item.type === "artifact.delivered") {
      const key = milestone?.schema ?? `seq:${item.seq}`;
      const previous = artifacts.get(key);
      if (!previous || previous.seq < item.seq) artifacts.set(key, item);
    } else if (item.type === "stage.status_changed") {
      const status = milestone?.status?.toUpperCase();
      if (!status || !stageOutcomeLabels[status]) continue;
      const previous = stageOutcomes.get(status);
      if (!previous || previous.seq < item.seq) stageOutcomes.set(status, item);
    }
  }

  const hasPublicSearch = events.some((item) => item.type === "dataset.public_search");
  const hasPublicImport = events.some((item) => item.type === "dataset.public_import");

  for (const group of searches.values()) {
    const item = group.at(-1);
    if (!item) continue;
    const outcome = outcomeLabel(item.milestone?.outcome);
    const fallback =
      outcome === "failed"
        ? "Public data search failed"
        : outcome === "started"
          ? "Public data search started"
          : outcome === "completed"
            ? "Public data search completed"
            : "Public data search recorded";
    const title = readableSummary(item) ?? fallback;
    const count = item.milestone?.candidateCount;
    const body =
      outcome === "completed" && count !== undefined
        ? `${count} ${count === 1 ? "candidate" : "candidates"} found.`
        : readableIssue(item);
    add(item, title, body);
  }

  for (const group of imports.values()) {
    const item = group.at(-1);
    if (!item) continue;
    const outcome = outcomeLabel(item.milestone?.outcome);
    const fallback =
      outcome === "failed"
        ? "Public dataset import failed"
        : item.milestone?.completed === true
          ? "Public dataset import completed"
          : outcome === "started"
            ? "Public dataset import started"
            : "Public dataset import recorded";
    add(item, readableSummary(item) ?? fallback, readableIssue(item));
  }

  for (const [kind, group] of legacyActions) {
    if ((kind === "search" && hasPublicSearch) || (kind === "import" && hasPublicImport)) continue;
    const item = group.at(-1);
    if (!item) continue;
    const outcome = outcomeLabel(item.milestone?.outcome ?? item.result);
    const noun = kind === "search" ? "Public data search" : "Public dataset import";
    const title = `${noun} ${outcome ?? "recorded"}`;
    add(item, title, readableIssue(item));
  }

  const checkGroups = new Map<string, DatasetActivityItem[]>();
  for (const item of latestChecks.values()) {
    const state = item.milestone?.checkState;
    if (!state || state === "not_applicable") continue;
    const actor = datasetActor(item);
    const key = `${item.screen}:${state}:${actor.role ?? actor.name}`;
    checkGroups.set(key, [...(checkGroups.get(key) ?? []), item]);
  }
  for (const group of checkGroups.values()) {
    const item = group.at(-1);
    const checkState = item?.milestone?.checkState;
    if (!item || !checkState) continue;
    const count = group.length;
    const subject = `${count} ${count === 1 ? "check" : "checks"} in ${screenLabel(item.screen)}`;
    const title =
      checkState === "green" ? `${subject} passed` : `${subject} ${count === 1 ? "needs" : "need"} attention`;
    const reasons = [...new Set(group.map(readableIssue).filter((reason): reason is string => Boolean(reason)))];
    const body = reasons.length === 1 ? reasons[0] : reasons.length > 1 ? `${reasons[0]} ${reasons[1]}` : undefined;
    add(item, title, body);
  }

  for (const item of openedGates.values()) {
    const gateTitle = item.milestone?.gateHeader ?? "Dataset decision";
    add(item, `Decision requested · ${gateTitle}`, "The Dataset stage is waiting for your answer.");
  }

  for (const item of decisions.values()) {
    const decision = item.milestone?.optionId ?? item.milestone?.action;
    if (decision) add(item, `Decision recorded · ${optionLabel(decision)}`);
  }

  for (const item of reviews.values()) {
    const milestone = item.milestone;
    if (milestone?.passed === undefined && milestone?.blocking === undefined && !milestone?.outcome) continue;
    const title = milestone.passed ? "Dataset review passed" : "Dataset review needs attention";
    const counts = [
      milestone.findings === undefined ? undefined : `${milestone.findings} findings`,
      milestone.blocking === undefined ? undefined : `${milestone.blocking} require attention`,
    ].filter(Boolean);
    add(item, readableSummary(item) ?? title, counts.join(" · ") || readableIssue(item));
  }

  const schemaLabels: Record<string, string> = {
    data_card: "Data card",
    profile: "Dataset profile",
    snapshot: "Dataset snapshot",
    question_map: "Question map",
    cleaning_recipe: "Cleaning plan",
    story: "Dataset summary",
  };
  for (const item of artifacts.values()) {
    const milestone = item.milestone;
    if (milestone?.primary === false) continue;
    const artifact = milestone?.schema ? schemaLabels[milestone.schema] : undefined;
    if (!artifact && milestone?.primary !== true) continue;
    const summary = readableSummary(item);
    add(item, `${artifact ?? "Dataset artifact"} published`, summary === milestone?.schema ? undefined : summary);
  }

  for (const item of events) {
    if (item.type === "run.published") add(item, readableSummary(item) ?? "Dataset output published");
    if (item.type === "run.failed") add(item, "Dataset stage failed", readableIssue(item));
  }
  for (const [status, item] of stageOutcomes) {
    if (
      (status === "COMPLETED" && events.some((event) => event.type === "run.published")) ||
      (status === "FAILED" && events.some((event) => event.type === "run.failed"))
    ) {
      continue;
    }
    add(item, stageOutcomeLabels[status], readableIssue(item));
  }

  return rows.sort((left, right) => left.item.seq - right.item.seq);
}

const ENDED_STATUSES = new Set(["COMPLETED", "ACCEPTED", "STOPPED", "FAILED", "SUPERSEDED", "GAP"]);

type TaskActor = "code" | "skeptic" | "steward" | "methodologist" | "reviewer" | "you";

type StepTaskDef = {
  id: string;
  title: string;
  artifact: string;
  actor: TaskActor;
  gate?: boolean;
  isDone: (state: DatasetState, stepDone: boolean, mode?: DatasetMode) => boolean;
  isWaiting?: (state: DatasetState, mode?: DatasetMode) => boolean;
  isActive?: (state: DatasetState) => boolean;
};

function itemPassed(state: DatasetState, keys: readonly string[]) {
  return keys.some((key) => {
    const item = state.items[key];
    return Boolean(item && (item.state === "green" || item.state === "not_applicable"));
  });
}

function itemPresent(state: DatasetState, keys: readonly string[]) {
  return keys.some((key) => Boolean(state.items[key]));
}

function activityMatches(state: DatasetState, tokens: readonly string[]) {
  return state.activity.some((entry) => {
    const haystack = [entry.action, entry.step, entry.milestone?.action, entry.milestone?.key, entry.milestone?.schema]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return tokens.some((token) => haystack.includes(token));
  });
}

/** The roles task a waiting question belongs to, read from the action that asks it. */
function rolesGateTask(state: DatasetState) {
  if (state.gate?.screen !== "roles") return undefined;
  const action = state.gate.action?.replace(/^dataset\./, "") ?? "";
  if (
    /^(confirm_codes|confirm_provenance|record_no_rule|set_source_attributes|propose_check|replace_check)/.test(action)
  )
    return "roles-resolve";
  if (/^(map_question|define_outcome|confirm_roles|confirm_timing|ask_population)/.test(action)) return "roles-map";
  return "roles-fitness";
}

const STEP_TASKS: Record<ScreenKey, readonly StepTaskDef[]> = {
  intake: [
    {
      id: "intake-profile",
      title: "Read & profile CSV columns",
      artifact: "Schema & stats",
      actor: "code",
      isDone: (state, stepDone) =>
        stepDone ||
        itemPassed(state, ["sources", "table_model", "profile_quality", "read", "survey", "profile"]) ||
        activityMatches(state, ["sources", "read", "survey", "profile"]) ||
        state.liveViews.some((view) => Boolean(view.patch.card || view.patch.snapshot)),
    },
    {
      id: "intake-missing",
      title: "Check missingness & column meanings",
      artifact: "Missing values & dictionary",
      actor: "code",
      isDone: (state, stepDone) =>
        stepDone ||
        itemPassed(state, [
          "missingness",
          "dictionary",
          "text_variants",
          "harmonisation",
          "documents",
          "source_attributes",
        ]) ||
        activityMatches(state, ["missingness", "dictionary", "text_variants", "harmonisation", "source_attributes"]),
    },
    {
      id: "intake-split",
      title: "Seal Exploration & Confirmation split",
      artifact: "Locked row split",
      actor: "code",
      isDone: (state, stepDone) =>
        stepDone ||
        itemPassed(state, ["split", "split_balance", "open_split"]) ||
        activityMatches(state, ["split", "open_split", "card_split"]),
    },
    {
      id: "intake-screen",
      title: "Screen for statistical risks",
      artifact: "Screening findings",
      actor: "code",
      isDone: (state, stepDone) =>
        stepDone ||
        itemPassed(state, ["screening", "data_checks", "anomalies", "quality"]) ||
        activityMatches(state, ["screening", "apply", "propose_check", "data_checks"]),
    },
  ],
  roles: [
    {
      id: "roles-investigate",
      title: "Flag anomalies & open checks",
      artifact: "Open checks & flags",
      actor: "skeptic",
      isDone: (state, stepDone) =>
        stepDone ||
        itemPresent(state, ["data_checks", "cleaning_recipe", "cleaning", "question_map"]) ||
        activityMatches(state, ["propose_check", "data_checks", "cleaning", "record_no_rule", "work"]),
    },
    {
      id: "roles-resolve",
      isWaiting: (state) => rolesGateTask(state) === "roles-resolve",
      title: "Resolve rules, waivers & metadata",
      artifact: "Resolutions & waivers",
      actor: "steward",
      isDone: (state, stepDone) =>
        stepDone ||
        itemPassed(state, ["cleaning_recipe", "cleaning", "data_checks"]) ||
        activityMatches(state, [
          "record_no_rule",
          "cleaning_recipe",
          "confirm_provenance",
          "confirm_codes",
          "set_source_attributes",
        ]),
    },
    {
      id: "roles-map",
      isWaiting: (state) => rolesGateTask(state) === "roles-map",
      title: "Map research question to columns",
      artifact: "Question-to-data map",
      actor: "methodologist",
      isDone: (state, stepDone) =>
        stepDone ||
        itemPassed(state, ["question_map", "roles", "research_leads"]) ||
        activityMatches(state, ["question_map", "map_question", "define_outcome", "scan_relations", "draft_map"]) ||
        Boolean(state.artifacts.question_map),
    },
    {
      id: "roles-fitness",
      title: "Assess role fitness & coverage gaps",
      artifact: "Fitness & power limits",
      actor: "methodologist",
      isWaiting: (state) => rolesGateTask(state) === "roles-fitness",
      isDone: (state, stepDone) =>
        stepDone ||
        itemPassed(state, ["fitness", "pair_fitness", "gap_readings", "method_notes"]) ||
        activityMatches(state, ["fitness", "pair_fitness", "complete"]),
    },
  ],
  review: [
    {
      id: "review-populate",
      title: "Populate Data Card fields & columns",
      artifact: "Data Card draft",
      actor: "steward",
      isDone: (state) =>
        Boolean(
          Object.values(state.artifacts).some((artifact) => artifact.primary || artifact.schema === "data_card") ||
            state.liveViews.some((view) => Boolean(view.patch.card)) ||
            state.review !== undefined ||
            state.published ||
            state.status === "COMPLETED" ||
            state.status === "ACCEPTED",
        ),
    },
    {
      id: "review-audit",
      title: "Audit Data Card sections",
      artifact: "Independent review",
      actor: "reviewer",
      isActive: (state) =>
        state.activity.some((entry) => entry.type === "dataset.review") && state.review?.passed === undefined,
      isDone: (state) =>
        Boolean(
          state.review?.passed !== undefined ||
            state.activity.some((entry) => entry.type === "review.completed") ||
            state.published ||
            state.status === "COMPLETED" ||
            state.status === "ACCEPTED",
        ),
    },
    {
      id: "review-accept",
      title: "Accept & hand off to Hypothesis",
      artifact: "Stage handoff",
      actor: "you",
      gate: true,
      isWaiting: (state, mode) => mode !== "auto" && (state.status === "COMPLETED" || state.gate?.screen === "review"),
      isDone: (state, _stepDone, mode) =>
        state.status === "ACCEPTED" || (mode === "auto" && Boolean(state.published || state.status === "COMPLETED")),
    },
  ],
};

function DatasetStepTasks({
  state,
  selectedScreen,
  mode,
}: {
  state: DatasetState;
  selectedScreen: ScreenKey;
  mode?: DatasetMode;
}) {
  const ended = ENDED_STATUSES.has(state.status ?? "");
  const isPaused = state.phase === "paused";
  const currentIndex = SCREENS.findIndex((entry) => entry.key === state.current);
  const selectedIndex = SCREENS.findIndex((entry) => entry.key === selectedScreen);
  const aheadOfCurrent = !ended && currentIndex >= 0 && selectedIndex > currentIndex;

  const stepItems = Object.values(state.items).filter((entry) => entry.screen === selectedScreen);
  // the agents of the current step keep working after its items turn green
  const stepItemsPassed =
    (ended || currentIndex > selectedIndex) &&
    stepItems.some((entry) => entry.state === "green") &&
    stepItems.every(({ state: checkState }) => checkState === "green" || checkState === "not_applicable");
  const stepDone =
    !aheadOfCurrent &&
    (selectedScreen === "review"
      ? state.status === "ACCEPTED"
      : Boolean(
          state.completedScreens[selectedScreen] ||
            (ended &&
              (stepItems.length > 0 || state.startedScreens[selectedScreen] || currentIndex >= selectedIndex)) ||
            stepItemsPassed,
        ));

  const stepRunning =
    !ended &&
    !isPaused &&
    !state.gate &&
    state.status === "RUNNING" &&
    (state.current === selectedScreen || state.progress[selectedScreen]?.running === true);

  const tasks = STEP_TASKS[selectedScreen];
  const resolved = tasks.map((task) => {
    const waiting = !aheadOfCurrent && Boolean(task.isWaiting?.(state, mode));
    const done = !aheadOfCurrent && !waiting && task.isDone(state, stepDone, mode);
    const explicitlyActive = !aheadOfCurrent && !done && !waiting && stepRunning && Boolean(task.isActive?.(state));
    return { task, waiting, done, explicitlyActive };
  });

  const hasExplicitActive = resolved.some((entry) => entry.explicitlyActive);
  const firstPendingIndex = resolved.findIndex((entry) => !entry.done && !entry.waiting);
  const doneCount = resolved.filter((entry) => entry.done).length;

  return (
    <div className="flex flex-col gap-2">
      <p className="flex justify-between font-medium text-muted-foreground text-xs">
        <span>Tasks in this step</span>
        <span>
          {doneCount} of {tasks.length}
        </span>
      </p>
      <ol className="flex flex-col">
        {resolved.map(({ task, waiting, done, explicitlyActive }, i) => {
          // the researcher's own task waits for them; it is never shown as the platform working on it
          const yours = task.actor === "you" && mode !== "auto";
          const now =
            !yours &&
            (explicitlyActive || (!hasExplicitActive && stepRunning && !aheadOfCurrent && i === firstPendingIndex));
          const gateTask = waiting || Boolean(task.gate && mode !== "auto");
          const actorLabel =
            task.actor === "code"
              ? "Computed"
              : task.actor === "you"
                ? mode === "auto"
                  ? "Platform"
                  : "You"
                : AGENTS[task.actor].name;
          const actorClass =
            task.actor === "code"
              ? "text-muted-foreground"
              : task.actor === "you"
                ? mode === "auto"
                  ? "text-muted-foreground"
                  : "text-amber-700 dark:text-amber-300"
                : AGENTS[task.actor].text;

          return (
            <li
              key={task.id}
              className={cn(
                "relative grid grid-cols-[18px_1fr] gap-2.5 rounded-lg px-1 pb-3 last:pb-0",
                i < resolved.length - 1 &&
                  cn(
                    "before:absolute before:top-[22px] before:bottom-1 before:left-[13px] before:w-px",
                    done ? "before:bg-foreground" : "before:bg-border",
                  ),
              )}
            >
              <span
                className={cn(
                  "mt-0.5 grid size-[18px] place-items-center rounded-full border bg-card transition-colors",
                  done && "border-foreground bg-foreground text-background",
                  now && "border-2 border-sky-500",
                  gateTask && !done && !now && !waiting && "border-amber-500 text-amber-700",
                  waiting && "border-amber-500 bg-amber-500 text-white",
                )}
              >
                {done && <Check className="size-2.5" strokeWidth={3.5} />}
                {!done && gateTask && (!now || waiting) && <Flag className="size-2.5" />}
                {now && (
                  <motion.span
                    className="size-1.5 rounded-full bg-sky-500"
                    animate={{ scale: [1, 0.6, 1] }}
                    transition={{ duration: 1.2, repeat: Number.POSITIVE_INFINITY }}
                  />
                )}
              </span>
              <div className="min-w-0">
                <b
                  className={cn(
                    "block font-medium text-[13px] leading-snug",
                    !done && !now && !waiting && "font-normal text-muted-foreground",
                  )}
                >
                  {task.title}
                </b>
                <small
                  className={cn(
                    "mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11.5px]",
                    waiting ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground",
                  )}
                >
                  {waiting ? (
                    <span>You decide · Dataset waits</span>
                  ) : (
                    <>
                      <span
                        className={cn("font-medium", done || now ? actorClass : "text-muted-foreground")}
                        title={task.actor === "code" ? "Run by the platform's code, no AI" : undefined}
                      >
                        {actorLabel}
                      </span>
                      {now && <span className="text-sky-700 dark:text-sky-400">· working</span>}
                      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                        <FileText className="size-3" />
                        {task.artifact}
                      </span>
                    </>
                  )}
                </small>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function DatasetNextStop({ state, mode }: { state: DatasetState; mode?: DatasetMode }) {
  if (state.status === "ACCEPTED" || state.status === "FAILED" || state.status === "STOPPED") return null;
  if (state.gate || state.status === "COMPLETED") {
    const title = state.gate
      ? (state.gate.header ?? (parseGatePrompt(state.gate.prompt).preview || "Answer the dataset question"))
      : "Accept the reviewed data card";
    return (
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2.5 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-xs">
        <span className="grid size-7 place-items-center rounded-lg bg-amber-500/20 text-amber-800 dark:text-amber-300">
          <Flag className="size-3.5" />
        </span>
        <span className="min-w-0">
          <b className="block font-semibold text-[13px]">Waiting for you now</b>
          <span className="line-clamp-2 text-muted-foreground">{title}. Nothing runs until you answer.</span>
        </span>
      </div>
    );
  }
  const currentIndex = SCREENS.findIndex((item) => item.key === state.current);
  const stepsAway = currentIndex >= 0 ? Math.max(0, SCREENS.length - 1 - currentIndex) : null;
  const stopsForUser = mode !== "auto";
  return (
    <div className="grid grid-cols-[auto_1fr] gap-2.5 rounded-xl border border-dashed p-3 text-xs">
      <span
        className={cn(
          "grid size-7 place-items-center rounded-lg",
          stopsForUser ? "bg-amber-500/15 text-amber-800 dark:text-amber-300" : "bg-muted text-muted-foreground",
        )}
      >
        {stopsForUser ? <Flag className="size-3.5" /> : <Play className="size-3.5" />}
      </span>
      <span>
        <b className="block font-semibold text-[13px]">
          {stopsForUser ? "Next stop for you: accept the data card" : "Dataset won't stop for you"}
        </b>
        <span className="text-muted-foreground">
          {stopsForUser
            ? `${stepsAway !== null ? (stepsAway <= 1 ? "Right after this step" : `In ${stepsAway} steps, in this stage`) : "At the end of this stage"}. Until then the agents work on their own; you can leave and come back.`
            : "Auto mode: the Platform advances automatically. Each milestone is logged in Activity."}
        </span>
      </span>
    </div>
  );
}

function DatasetChecksSummary({ state }: { state: DatasetState }) {
  const items = Object.values(state.items);
  if (!items.length) return null;
  const passed = items.filter((item) => item.state === "green" || item.state === "not_applicable").length;
  return (
    <Collapsible className="rounded-xl bg-card ring-1 ring-foreground/10">
      <CollapsibleTrigger className="group flex w-full items-center gap-2 px-3 py-2.5 text-left font-medium text-xs outline-none">
        <ChevronRight className="size-3.5 text-muted-foreground transition-transform group-data-[state=open]:rotate-90" />
        Stage checklist
        <span className="ml-auto font-mono text-[11px] text-muted-foreground">
          {passed} of {items.length} passed
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="flex flex-col gap-1.5 px-3 pb-3 text-xs">
          {items.map((item) => (
            <li
              key={item.key}
              className={cn(
                "grid grid-cols-[14px_1fr] gap-2 rounded px-1 transition-colors duration-500",
                item.state === "needs_you" && "bg-amber-500/12",
              )}
            >
              <span
                className={cn(
                  "mt-1 size-2 rounded-full border-[1.5px]",
                  (item.state === "green" || item.state === "not_applicable") && "border-emerald-500 bg-emerald-500",
                  item.state === "needs_you" && "border-amber-500 bg-amber-500",
                  item.state === "red" && "border-rose-500 bg-rose-500",
                )}
              />
              <span className="capitalize">{words(item.key)}</span>
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function DatasetNowCard({
  state,
  screenKey,
  stepStatus,
  paused,
  mode,
}: {
  state: DatasetState;
  screenKey?: ScreenKey;
  stepStatus?: string;
  paused?: boolean;
  mode?: DatasetMode;
  onSelectScreen?: (screen: ScreenKey) => void;
}) {
  const selectedScreen = screenKey ?? state.current;
  const index = SCREENS.findIndex((screen) => screen.key === selectedScreen);
  const screen = SCREENS[index];
  const actorEvent =
    state.progress[selectedScreen] ?? state.activity.findLast((item) => item.screen === selectedScreen);
  const fallbackRole = screen ? screenPrimaryRole(screen.key) : "steward";
  const fallbackActor: DatasetActor = {
    role: fallbackRole,
    name: AGENTS[fallbackRole].name,
    initials: AGENTS[fallbackRole].initials,
  };
  const isCodeStep = screen?.kind === "code";
  const eventActor = actorEvent ? datasetActor(actorEvent) : undefined;
  const resolvedEventActor = eventActor && (eventActor.role || eventActor.name === "You") ? eventActor : undefined;
  const waitingForAcceptance = selectedScreen === "review" && state.status === "COMPLETED" && mode !== "auto";
  const actor: DatasetActor = isCodeStep
    ? { role: "code", name: "Computed", initials: "{}" }
    : waitingForAcceptance
      ? { name: "You", initials: "You" }
      : (resolvedEventActor ?? fallbackActor);
  const waiting =
    state.gate?.screen === selectedScreen || (selectedScreen === "review" && state.status === "COMPLETED");
  const isPaused = Boolean(paused) || state.phase === "paused" || stepStatus === "Paused";
  const active =
    state.status === "RUNNING" &&
    state.phase !== "failed" &&
    state.current === selectedScreen &&
    !state.gate &&
    !isPaused;
  const moving = active || waiting;
  const title = screen?.title ?? "Dataset activity";
  const currentTask =
    actorEvent?.type === "dataset.progress" || actorEvent?.type === "dataset.live.view"
      ? readableSummary(actorEvent)
      : undefined;
  const gatePreview = state.gate ? parseGatePrompt(state.gate.prompt).preview : "";
  const detail = waiting
    ? state.gate
      ? gatePreview || `Your answer will resume ${screen?.label ?? "this Dataset step"}.`
      : "Review the data card and accept it to continue to Hypothesis."
    : isPaused
      ? "Paused. The Dataset stage will continue when resumed."
      : active && currentTask
        ? currentTask
        : screen
          ? SCREEN_PURPOSE[screen.key]
          : "Dataset step details are not available yet.";

  return (
    <>
      <div className="flex flex-col gap-2 rounded-xl bg-card p-3.5 shadow-xs ring-1 ring-foreground/10">
        <div className="flex justify-between gap-2 text-muted-foreground text-xs">
          <b className="font-medium text-foreground">Dataset · {screen?.label ?? "Step"}</b>
          <span>{index >= 0 ? `Step ${index + 1} of ${SCREENS.length}` : ""}</span>
        </div>
        <div className={cn("grid items-start gap-x-3", moving && "grid-cols-[auto_minmax(0,1fr)]")}>
          {moving && <WorkOrb step={screen?.key} waiting={waiting} size={32} className="mt-0.5" />}
          <div className="min-w-0">
            <h3 className="font-semibold text-[15px] tracking-tight">{title}</h3>
            <p className={cn("mt-1 min-h-5 text-muted-foreground text-sm leading-relaxed", waiting && "line-clamp-3")}>
              {detail}
            </p>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground">
              {isCodeStep ? (
                <span className="rounded bg-muted px-1.5 py-px font-mono text-[10.5px] text-muted-foreground">
                  Computed · no AI
                </span>
              ) : (
                <>
                  <span
                    className={cn(
                      "size-1.5 rounded-full",
                      actor?.role
                        ? AGENTS[actor.role].solid
                        : actor?.name === "You"
                          ? "bg-amber-500"
                          : "bg-foreground/70",
                    )}
                  />
                  <span
                    className={cn(
                      "font-medium",
                      actor?.role
                        ? AGENTS[actor.role].text
                        : actor?.name === "You"
                          ? "text-amber-800 dark:text-amber-300"
                          : "text-foreground",
                    )}
                  >
                    {actor?.name ?? "Platform"}
                  </span>
                </>
              )}
            </p>
          </div>
        </div>
      </div>
      <DatasetStepTasks state={state} selectedScreen={selectedScreen} mode={mode} />
      <DatasetNextStop state={state} mode={mode} />
      <DatasetChecksSummary state={state} />
    </>
  );
}

export function DatasetActivity({ state }: { state: DatasetState }) {
  const end = useRef<HTMLDivElement>(null);
  const { session } = useWorkspace();
  const rows = useMemo(() => curatedDatasetActivity(state), [state]);
  useReveal(end, rows.at(-1)?.item.seq, Boolean(session.followed));

  if (!rows.length)
    return <p className="text-muted-foreground text-xs">No researcher-facing milestones have been recorded yet.</p>;

  return (
    <ol className="flex flex-col gap-3">
      {rows.map(({ item, title, body }) => {
        const actor = asideActor(item);
        const you = actor.name === "You";
        return (
          <motion.li
            key={`${item.seq}-${item.type}`}
            initial={session.followed ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            className="grid grid-cols-[auto_1fr] gap-2.5 text-xs"
          >
            {actor.role && actor.role !== "code" ? (
              <AgentAvatar agent={actor.role} size="sm" />
            ) : actor.role === "code" ? (
              <span className="grid size-5 place-items-center rounded-md bg-muted font-mono text-[9px] text-muted-foreground">
                {"{}"}
              </span>
            ) : you ? (
              <span className="grid size-5 place-items-center rounded-full bg-amber-500/20 font-semibold text-[8.5px] text-amber-800 dark:text-amber-300">
                You
              </span>
            ) : (
              <span className="grid size-5 place-items-center rounded-full bg-muted font-mono text-[8.5px] text-muted-foreground">
                {actor.initials}
              </span>
            )}
            <div>
              <b
                className={cn(
                  "font-semibold",
                  actor.role ? AGENTS[actor.role].text : you && "text-amber-800 dark:text-amber-300",
                )}
              >
                {actor.name}
              </b>
              <span className="ml-1.5 font-mono text-[10.5px] text-muted-foreground">
                #{String(item.seq).padStart(4, "0")}
              </span>
              <p className="mt-px leading-relaxed">{title}</p>
              {body && <p className="mt-0.5 text-muted-foreground">{body}</p>}
            </div>
          </motion.li>
        );
      })}
      <div ref={end} />
    </ol>
  );
}
