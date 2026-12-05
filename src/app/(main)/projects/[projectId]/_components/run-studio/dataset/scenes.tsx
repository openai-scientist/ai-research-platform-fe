import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { useReducedMotion } from "motion/react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { AgentRole } from "@/lib/run-stream/contract";
import {
  type DatasetActivity,
  type DatasetDecision,
  type DatasetState,
  record,
  records,
  type ScreenKey,
  string,
  strings,
  words,
} from "@/lib/run-stream/dataset-model";

import { parseGatePrompt, splitBulletLead } from "../gate-prompt";
import { AgentCursor } from "../run-bits";
import { AGENTS } from "../run-meta";
import { Bone, PendingLines } from "../scenes/scene-ui";
import { DatasetIntake } from "./intake-scene";
import { InvestigationAndRolesScene } from "./investigation-roles-scene";
import { ReviewScene } from "./review-scene";
import { Facts, Signal } from "./scene-ui";
import { datasetActor, isCodeScreen, SCREEN_FLOW, screenPrimaryRole } from "./screens";
import type { DatasetArtifacts } from "./use-artifacts";
import type { DatasetTablePreview } from "./use-dataset-preview";

const present = (value: unknown) => Object.keys(record(value)).length > 0;

function isEnded(state: DatasetState) {
  return ["COMPLETED", "ACCEPTED", "FAILED", "STOPPED", "SUPERSEDED", "GAP"].includes(state.status ?? "");
}

type ScanTask = "profile" | "screening";
type ScanState = "running" | "completed" | "unavailable";

type DatasetScan = {
  event: DatasetActivity;
  task: ScanTask;
  state: ScanState;
  columns: string[];
  findings: { checkId?: string; columns: string[] }[];
};

function datasetScan(event: DatasetActivity | undefined): DatasetScan | undefined {
  if (event?.type !== "dataset.scan" || !event.source) return undefined;
  const payload = record(event.source.payload);
  const task = string(payload.task);
  const state = string(payload.state);
  if ((task !== "profile" && task !== "screening") || !["running", "completed", "unavailable"].includes(state ?? "")) {
    return undefined;
  }
  return {
    event,
    task,
    state: state as ScanState,
    columns: strings(payload.columns),
    findings: records(payload.findings).map((finding) => ({
      checkId: string(finding.check_id),
      columns: strings(finding.columns),
    })),
  };
}

function nextStepState(
  state: DatasetState,
  screen: ScreenKey,
  { recorded, active, waiting, ended }: { recorded: boolean; active: boolean; waiting: boolean; ended: boolean },
) {
  if (waiting) return "Waiting for the existing gate response.";
  const paused = state.phase?.toLowerCase() === "paused" || state.status?.toLowerCase() === "paused";
  const pausedAt = state.current && state.current !== screen ? words(state.current) : undefined;
  if (recorded) {
    return `Step recorded without a detailed output artifact${paused ? `; the run is paused${pausedAt ? ` at ${pausedAt}` : ""}` : ""}.`;
  }
  if (ended) return "This attempt ended before the step produced a result.";
  if (paused) return `The run is paused${pausedAt ? ` at ${pausedAt}` : ""}.`;
  if (active) return "The step is active; its output is still pending.";
  return "Awaiting a result for this step.";
}

function RecordedOutcome({ next }: { next: string }) {
  return <p className="text-xs text-muted-foreground">{next}</p>;
}

export function EvidenceDialog({
  title,
  description,
  actionLabel = "Open details",
  children,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  children: ReactNode;
}) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="link" size="xs" className="h-auto p-0 text-left">
          {actionLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[85vh] max-w-4xl flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
        <DialogHeader className="border-b px-4 py-3 pr-12">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">{description}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">{children}</div>
      </DialogContent>
    </Dialog>
  );
}

type DecisionHistoryEntry = {
  id: string;
  sequence: number;
  title: string;
  choice: string;
  status: string;
  tone: "normal" | "good" | "warn" | "bad" | "info";
  prompt?: string;
  field?: string;
  selected: string[];
  rationale?: string;
  note?: string;
  impact: string[];
};

function decisionStatus(status: DatasetDecision["status"]): Pick<DecisionHistoryEntry, "status" | "tone"> {
  if (status === "answered") return { status: "Researcher answered", tone: "good" };
  if (status === "default") return { status: "Default applied", tone: "info" };
  return { status: "Awaiting response", tone: "warn" };
}

function trackedDecisionEntry(decision: DatasetDecision): DecisionHistoryEntry {
  const source = decision.source;
  const gate = record(source?.gate?.payload);
  const answer = record(source?.answer?.payload);
  const closure = record(source?.closure?.payload);
  const assumption = record(source?.assumption?.payload);
  const gateSelection = record(gate.selection);
  const answerSelection = record(answer.selection ?? record(closure.answer).selection);
  const params = record(answer.params ?? record(closure.answer).params);
  const optionId = decision.optionId ?? string(answer.option_id) ?? string(record(closure.answer).option_id);
  const option = records(gate.options).find((candidate) => string(candidate.option_id ?? candidate.id) === optionId);
  const action = string(answer.action) ?? string(closure.action);
  const selectedParams = Object.entries(params).filter(([, value]) => strings(value).length > 0);
  const selectedFromParams = selectedParams[0];
  const field =
    string(answer.field) ??
    string(record(answerSelection).key) ??
    string(gateSelection.key) ??
    selectedFromParams?.[0] ??
    string(assumption.field);
  const selected = selectedFromParams
    ? strings(selectedFromParams[1])
    : strings(record(answerSelection).values ?? record(answerSelection).selected);
  const fallbackChoice =
    decision.option && !["answer", "approve", "comment"].includes(decision.option.toLowerCase())
      ? decision.option
      : undefined;
  const choice =
    string(option?.label) ??
    fallbackChoice ??
    (optionId ? words(optionId) : action === "approve" ? "Approved" : "Response recorded");
  const status = decisionStatus(decision.status);
  return {
    id: `decision-${decision.id}`,
    sequence: source?.closure?.seq ?? source?.answer?.seq ?? source?.assumption?.seq ?? source?.gate?.seq ?? 0,
    title: decision.title,
    choice,
    ...status,
    prompt: string(gate.prompt),
    field,
    selected,
    rationale: string(answer.reason ?? assumption.reason ?? source?.inbox?.reason),
    note: string(answer.note ?? answer.text ?? record(closure.answer).note ?? assumption.note),
    impact: decision.blockedKeys?.length ? decision.blockedKeys.map(words) : [],
  };
}

function activityDecisionEntry(event: DatasetActivity): DecisionHistoryEntry {
  const payload = record(event.source?.payload);
  const selection = record(payload.selection);
  const params = record(payload.params);
  const action = string(payload.action);
  const question = string(payload.question);
  const defaultChoice = string(payload.default);
  const optionId = string(payload.option_id);
  const note = string(payload.note);
  const rationale = string(payload.reason);
  const result = string(event.result);
  const selectedParams = Object.entries(params).find(([, value]) => strings(value).length > 0);
  const field = string(payload.field) ?? string(selection.key) ?? selectedParams?.[0];
  const selected = selectedParams
    ? strings(selectedParams[1])
    : strings(selection.values ?? selection.selected ?? selection.hypothesis_ids);
  const normalized = result?.trim().toLowerCase();
  const tone = defaultChoice
    ? "info"
    : normalized === "accepted" || normalized === "passed" || normalized === "succeeded"
      ? "good"
      : normalized === "failed" || normalized === "rejected" || normalized === "error"
        ? "bad"
        : normalized === "open" || normalized === "pending"
          ? "warn"
          : "normal";
  return {
    id: `activity-${event.seq}`,
    sequence: event.source?.seq ?? event.seq,
    title: question ?? (action === "accept" ? "Stage handoff" : event.title),
    choice:
      defaultChoice ??
      (optionId
        ? words(optionId)
        : action
          ? words(action).replace(/^./, (first) => first.toUpperCase())
          : (event.body ?? result ?? "Recorded decision")),
    status: defaultChoice ? "Default applied" : result ? words(result) : "Recorded",
    tone,
    field,
    selected,
    rationale,
    note,
    impact: [],
  };
}

function DecisionDetail({ entry }: { entry: DecisionHistoryEntry }) {
  const structuredRows = [
    ...(entry.field ? [["Decision field", words(entry.field)] as const] : []),
    ...(entry.selected.length ? [["Recorded selection", entry.selected.map(words).join(", ")] as const] : []),
    ...(entry.rationale ? [["Recorded rationale", entry.rationale] as const] : []),
    ...(entry.note ? [["Researcher note", entry.note] as const] : []),
    ...(entry.impact.length ? [["Downstream work waiting", entry.impact.join(", ")] as const] : []),
  ];
  const parsedPrompt = entry.prompt ? parseGatePrompt(entry.prompt) : null;
  return (
    <div id={entry.id} className="min-w-0">
      {structuredRows.length > 0 && <Facts rows={structuredRows} />}
      {parsedPrompt && (parsedPrompt.paragraphs.length > 0 || parsedPrompt.bullets.length > 0) && (
        <section className={cn("flex min-w-0 flex-col gap-2", structuredRows.length > 0 && "mt-4 border-t pt-3")}>
          <h4 className="font-medium text-xs">Recorded gate context</h4>
          {parsedPrompt.paragraphs.map((paragraph, index) => (
            <p key={index} className="break-words text-muted-foreground text-sm leading-relaxed">
              {paragraph}
            </p>
          ))}
          {parsedPrompt.bullets.length > 0 && (
            <ul className="flex flex-col gap-1.5 text-muted-foreground text-xs leading-relaxed">
              {parsedPrompt.bullets.map((bullet, index) => {
                const { lead, body } = splitBulletLead(bullet);
                return (
                  <li key={index} className="grid grid-cols-[6px_minmax(0,1fr)] items-start gap-2">
                    <span aria-hidden className="mt-1.5 size-1.5 rounded-full bg-muted-foreground/50" />
                    <span className="min-w-0 break-words">
                      {lead ? (
                        <>
                          <span className="font-medium text-foreground">{lead}:</span> {body}
                        </>
                      ) : (
                        body
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
      {entry.impact.length > 0 && entry.field && entry.selected.length > 0 && (
        <ol
          aria-label="Recorded decision relationship"
          className="mt-4 flex flex-wrap items-center gap-2 border-t pt-3 text-xs"
        >
          <li className="rounded-md border bg-background px-2 py-1">
            {words(entry.field)} · {entry.selected.map(words).join(", ")}
          </li>
          <li aria-hidden className="text-muted-foreground">
            →
          </li>
          {entry.impact.map((item) => (
            <li key={item} className="rounded-md border bg-background px-2 py-1">
              Waiting on this decision · {item}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function DecisionSummary({ entry }: { entry: DecisionHistoryEntry }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="break-words leading-relaxed">{entry.choice}</span>
      {(Boolean(entry.field) || entry.selected.length > 0) && (
        <span className="break-words text-muted-foreground text-[11px]">
          {entry.field ? words(entry.field) : "Selection"}
          {entry.field && entry.selected.length > 0 ? " → " : entry.selected.length > 0 ? " · " : ""}
          {entry.selected.map(words).join(", ")}
        </span>
      )}
      {entry.impact.length > 0 && (
        <span className="break-words text-muted-foreground text-[11px]">Waiting on · {entry.impact.join(", ")}</span>
      )}
    </div>
  );
}

function DecisionHistory({ entries }: { entries: DecisionHistoryEntry[] }) {
  const expandButton = (entry: DecisionHistoryEntry) => (
    <EvidenceDialog
      title={entry.title}
      description={`${entry.status} · Recorded choice: ${entry.choice}`}
      actionLabel="Open details"
    >
      <DecisionDetail entry={entry} />
    </EvidenceDialog>
  );
  return (
    <section className="min-w-0 border-t border-border/60 pt-3">
      <header className="mb-2 flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="font-semibold text-sm">Decisions and assumptions</h3>
        <span className="text-muted-foreground text-xs">
          {entries.length} {entries.length === 1 ? "decision" : "decisions"}
        </span>
      </header>
      <div className="divide-y sm:hidden">
        {entries.map((entry) => (
          <article key={entry.id} className="flex min-w-0 flex-col gap-2 py-3">
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
              <h4 className="min-w-0 break-words font-medium text-sm">{entry.title}</h4>
              <Signal tone={entry.tone}>{entry.status}</Signal>
            </div>
            <div className="flex min-w-0 flex-col gap-1 text-sm">
              <span className="text-muted-foreground text-xs">Recorded choice</span>
              <DecisionSummary entry={entry} />
            </div>
            {expandButton(entry)}
          </article>
        ))}
      </div>
      <table className="hidden w-full table-fixed border-collapse text-left text-xs sm:table">
        <colgroup>
          <col style={{ width: "42%" }} />
          <col style={{ width: "38%" }} />
          <col style={{ width: "20%" }} />
        </colgroup>
        <thead>
          <tr className="bg-muted/60">
            {["Decision", "Recorded choice", "Status"].map((label) => (
              <th
                key={label}
                scope="col"
                className="border-b border-border/80 px-3 py-2.5 font-semibold text-[11px] text-foreground/75 uppercase tracking-wide"
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={`${entry.id}:summary`} className="border-b border-border/70 last:border-0">
              <th scope="row" className="break-words px-3 py-3 text-left align-top font-medium">
                <div className="flex min-w-0 flex-col items-start gap-2">
                  <span>{entry.title}</span>
                  {expandButton(entry)}
                </div>
              </th>
              <td className="break-words px-3 py-3 align-top leading-relaxed">
                <DecisionSummary entry={entry} />
              </td>
              <td className="break-words px-3 py-3 align-top">
                <Signal tone={entry.tone}>{entry.status}</Signal>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function resolveLiveCursorRole(events: DatasetActivity[], screen: ScreenKey): AgentRole {
  for (let i = events.length - 1; i >= 0; i--) {
    const role = datasetActor(events[i]).role;
    if (role && role !== "code") return role;
  }
  const primary = screenPrimaryRole(screen);
  return primary === "code" ? "steward" : primary;
}

function latestCursorRowKey(events: DatasetActivity[]): string | null {
  for (let i = events.length - 1; i >= Math.max(0, events.length - 8); i--) {
    const event = events[i];
    const scan = datasetScan(event);
    if (scan?.columns.length) return scan.columns.at(-1) ?? null;
    if (event.outputs?.length) return event.outputs[0] ?? null;
  }
  return null;
}

export function DatasetScene({
  screen,
  state,
  topic,
  artifacts,
  preview,
  follow,
  playScene = false,
  playbackPaused = false,
  onOpenGate,
}: {
  screen: ScreenKey;
  state: DatasetState;
  topic: string;
  artifacts: DatasetArtifacts;
  preview?: DatasetTablePreview;
  follow: boolean;
  playScene?: boolean;
  playbackPaused?: boolean;
  onNavigate?: (screen: ScreenKey) => void;
  onOpenGate?: () => void;
}) {
  const reveal = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();
  const events = useMemo(() => state.activity.filter((event) => event.screen === screen), [state.activity, screen]);
  const latest = events.at(-1);
  const waiting = state.gate?.screen === screen;
  const ended = isEnded(state);
  const paused =
    Boolean(playbackPaused) || state.phase?.toLowerCase() === "paused" || state.status?.toLowerCase() === "paused";
  const active =
    state.current === screen &&
    !ended &&
    !paused &&
    (state.status === "RUNNING" || (state.status === undefined && Boolean(state.startedScreens[screen]))) &&
    !waiting;
  const sceneActive = playScene ? true : active;
  const hasOutput = (() => {
    const figures = records(artifacts.story.figures);
    switch (screen) {
      case "intake":
        return (
          present(artifacts.card.source) ||
          records(artifacts.snapshot.sources).length > 0 ||
          records(artifacts.card.variables).length > 0 ||
          present(record(artifacts.snapshot.table_profile).columns) ||
          present(artifacts.card.split) ||
          present(artifacts.snapshot.split) ||
          present(artifacts.card) ||
          records(artifacts.snapshot.dictionary).length > 0 ||
          records(artifacts.snapshot.data_checks).length > 0 ||
          records(record(artifacts.snapshot.ida_summary).checks).length > 0 ||
          records(artifacts.snapshot.findings).length > 0 ||
          figures.length > 0
        );
      case "roles":
        return (
          records(artifacts.snapshot.question_map).length > 0 ||
          records(artifacts.snapshot.pair_fitness).length > 0 ||
          present(artifacts.snapshot.cleaning_recipe) ||
          events.some((item) => item.outputs?.length) ||
          Object.values(state.items).some((item) => item.screen === "roles")
        );
      case "review":
        return (
          present(artifacts.card) ||
          records(artifacts.snapshot.dictionary).length > 0 ||
          records(artifacts.findings.findings).length > 0 ||
          present(artifacts.snapshot.fitness_verdict) ||
          Boolean(state.review)
        );
    }
  })();
  const hasScan = screen === "intake" && events.some((event) => Boolean(datasetScan(event)));
  const stepItems = Object.values(state.items).filter((item) => item.screen === screen);
  const checksSettled =
    stepItems.length > 0 && stepItems.every((item) => item.state === "green" || item.state === "not_applicable");
  const recorded = Boolean(
    state.completedScreens[screen] ||
      checksSettled ||
      (stepItems.length > 0 && (!active || waiting)) ||
      (ended && (state.startedScreens[screen] || stepItems.length > 0)) ||
      (screen === "review" && state.review),
  );
  const next = nextStepState(state, screen, { recorded, active, waiting, ended });
  const motionReduced = Boolean(reducedMotion);
  const components = {
    intake: (
      <DatasetIntake
        state={state}
        artifacts={artifacts}
        events={events}
        preview={preview}
        active={sceneActive}
        paused={paused}
        reducedMotion={motionReduced}
        follow={follow}
      />
    ),
    roles: (
      <InvestigationAndRolesScene
        state={state}
        artifacts={artifacts}
        events={events}
        active={sceneActive}
        paused={paused}
        reducedMotion={motionReduced}
        follow={follow}
        stageId={state.stageId}
      />
    ),
    review: (
      <ReviewScene
        state={state}
        artifacts={artifacts}
        topic={topic}
        events={events}
        active={sceneActive}
        reducedMotion={motionReduced}
        follow={follow}
      />
    ),
  };
  const decisions = events.filter(({ type }) => type === "decision.recorded" || type === "dataset.assumption");
  const trackedDecisions = state.decisions.filter((decision) => decision.screen === screen);
  const trackedIds = new Set(trackedDecisions.map((decision) => decision.id));
  const trackedSequences = new Set(
    trackedDecisions.flatMap((decision) =>
      [
        decision.source?.gate?.seq,
        decision.source?.answer?.seq,
        decision.source?.closure?.seq,
        decision.source?.assumption?.seq,
      ].filter((sequence): sequence is number => sequence !== undefined),
    ),
  );
  const additionalDecisions = decisions.filter((event) => {
    const eventId = string(record(event.source?.payload).gate_id);
    return !(eventId && trackedIds.has(eventId)) && !(event.source && trackedSequences.has(event.source.seq));
  });
  const decisionRows = [
    ...trackedDecisions.map(trackedDecisionEntry),
    ...additionalDecisions.map(activityDecisionEntry),
  ].sort((left, right) => left.sequence - right.sequence);
  const [, output] = SCREEN_FLOW[screen];
  const hasInteractiveTable = screen === "intake" && Boolean(preview?.data && preview.data.columns.length > 0);
  const codeStep = isCodeScreen(screen);
  const hasOwnCursor = codeStep || hasInteractiveTable || (screen === "roles" && hasOutput) || screen === "review";
  const showScene = hasOutput || hasScan || hasInteractiveTable || screen === "intake" || screen === "review";
  const liveRole = useMemo(() => resolveLiveCursorRole(events, screen), [events, screen]);
  const candidateRowKey = useMemo(() => latestCursorRowKey(events), [events]);
  const [cursorTarget, setCursorTarget] = useState<string | null>(null);
  const [cursorRoleOverride, setCursorRoleOverride] = useState<AgentRole | null>(null);
  const [activeItemTick, setActiveItemTick] = useState(0);
  const [cursorClickKey, setCursorClickKey] = useState(0);
  const lastActiveStepRef = useRef<string | null>(null);
  const patrolIndexRef = useRef(0);
  const cursorVersion = `${screen}:${latest?.seq ?? 0}:${hasOutput ? 1 : 0}:${candidateRowKey ?? ""}:${activeItemTick}`;

  useLayoutEffect(() => {
    const host = reveal.current;
    if (!host || !active || waiting || motionReduced || hasOwnCursor) {
      setCursorTarget(null);
      setCursorRoleOverride(null);
      lastActiveStepRef.current = null;
      return;
    }

    let syncing = false;
    let activePatrolEl: HTMLElement | null = null;

    const scrollTargetIntoView = (el: HTMLElement) => {
      if (!follow) return;
      const scroller = host.closest<HTMLElement>('[aria-label="Dataset scene"]');
      if (!scroller) return;
      const elRect = el.getBoundingClientRect();
      const scrollerRect = scroller.getBoundingClientRect();
      const bottomMargin = 140;
      if (elRect.bottom > scrollerRect.bottom - bottomMargin) {
        const delta = elRect.bottom - (scrollerRect.bottom - bottomMargin);
        scroller.scrollBy({ top: delta, behavior: "smooth" });
      }
    };

    const setPatrolElement = (nextEl: HTMLElement | null) => {
      if (activePatrolEl === nextEl) return false;
      if (activePatrolEl && activePatrolEl.getAttribute("data-cursor") === "live-patrol") {
        activePatrolEl.removeAttribute("data-cursor");
      }
      activePatrolEl = nextEl;
      if (nextEl && !nextEl.hasAttribute("data-cursor")) {
        nextEl.setAttribute("data-cursor", "live-patrol");
      }
      return true;
    };

    const syncCursor = () => {
      if (syncing) return;
      syncing = true;
      try {
        const activeEl = host.querySelector<HTMLElement>('[data-cursor="active-item"]');
        if (activeEl) {
          setPatrolElement(null);
          setCursorTarget("active-item");
          const roleAttr = activeEl.dataset.cursorRole as AgentRole | undefined;
          setCursorRoleOverride(roleAttr && roleAttr in AGENTS ? roleAttr : null);
          const stepToken = activeEl.dataset.activeStep ?? activeEl.textContent?.slice(0, 24) ?? "";
          if (stepToken !== lastActiveStepRef.current) {
            lastActiveStepRef.current = stepToken;
            setActiveItemTick((n) => n + 1);
            setCursorClickKey((n) => n + 1);
            scrollTargetIntoView(activeEl);
          }
          return;
        }
        lastActiveStepRef.current = null;
        if (candidateRowKey) {
          const candidate = `row:${candidateRowKey}`;
          const rowEl = host.querySelector<HTMLElement>(`[data-cursor="${CSS.escape(candidate)}"]`);
          if (rowEl) {
            setPatrolElement(null);
            setCursorRoleOverride(null);
            setCursorTarget(candidate);
            scrollTargetIntoView(rowEl);
            return;
          }
        }
        const liveItems = [...host.querySelectorAll<HTMLElement>("[data-live-work]")];
        if (liveItems.length > 0) {
          const idx = patrolIndexRef.current % liveItems.length;
          const currentLive = liveItems[idx];
          const changed = setPatrolElement(currentLive);
          const roleAttr = currentLive.dataset.liveRole as AgentRole | undefined;
          setCursorRoleOverride(roleAttr && roleAttr in AGENTS ? roleAttr : null);
          setCursorTarget(currentLive.getAttribute("data-cursor") ?? "live-patrol");
          if (changed) setActiveItemTick((n) => n + 1);
          return;
        }
        setPatrolElement(null);
        setCursorRoleOverride(null);
        setCursorTarget(null);
      } finally {
        syncing = false;
      }
    };

    syncCursor();
    const observer = new MutationObserver(syncCursor);
    observer.observe(host, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-cursor", "data-active-step", "data-cursor-role", "data-live-work"],
    });
    const patrolTimer = window.setInterval(() => {
      if (syncing || host.querySelector('[data-cursor="active-item"]')) return;
      const liveItems = [...host.querySelectorAll<HTMLElement>("[data-live-work]")];
      if (liveItems.length === 0) return;
      syncing = true;
      try {
        patrolIndexRef.current = (patrolIndexRef.current + 1) % liveItems.length;
        const nextLive = liveItems[patrolIndexRef.current];
        setPatrolElement(nextLive);
        const roleAttr = nextLive.dataset.liveRole as AgentRole | undefined;
        setCursorRoleOverride(roleAttr && roleAttr in AGENTS ? roleAttr : null);
        setCursorTarget(nextLive.getAttribute("data-cursor") ?? "live-patrol");
        setActiveItemTick((n) => n + 1);
        setCursorClickKey((n) => n + 1);
        scrollTargetIntoView(nextLive);
      } finally {
        syncing = false;
      }
    }, 2400);
    return () => {
      observer.disconnect();
      window.clearInterval(patrolTimer);
      setPatrolElement(null);
    };
  }, [active, candidateRowKey, follow, hasOwnCursor, motionReduced, waiting]);

  return (
    <div ref={reveal} className="relative flex min-w-0 flex-col gap-4">
      <AgentCursor
        agent={active && !waiting && !motionReduced && !hasOwnCursor ? (cursorRoleOverride ?? liveRole) : null}
        container={reveal}
        target={cursorTarget}
        version={cursorVersion}
        clickKey={cursorClickKey}
      />
      {waiting &&
        state.gate &&
        (() => {
          const parsedGate = parseGatePrompt(state.gate.prompt);
          return (
            <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/8 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-amber-800 dark:text-amber-200">
                  Waiting for your response
                  {state.gate.header ? ` · ${state.gate.header}` : ""}
                </p>
                {parsedGate.preview && (
                  <p className="mt-0.5 line-clamp-2 break-words text-muted-foreground text-xs leading-relaxed">
                    {parsedGate.preview}
                  </p>
                )}
                {parsedGate.bullets.length > 0 && (
                  <p className="mt-1 text-muted-foreground text-xs">
                    {parsedGate.bullets.length} review {parsedGate.bullets.length === 1 ? "note" : "notes"} in the
                    decision panel
                  </p>
                )}
              </div>
              {onOpenGate && (
                <Button size="sm" variant="outline" className="shrink-0" onClick={onOpenGate}>
                  Review decision
                </Button>
              )}
            </div>
          );
        })()}
      <div data-cursor="scene-primary" className="flex min-w-0 flex-col gap-4">
        {showScene ? (
          components[screen]
        ) : waiting ? null : recorded || paused || ended ? (
          <div className="rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10">
            <RecordedOutcome next={next} />
          </div>
        ) : (
          <div
            role="status"
            aria-label={active ? `Working on ${output}` : `${output} pending`}
            className="flex min-w-0 flex-col gap-3 rounded-xl border border-dashed bg-card/60 p-4"
          >
            <div className="flex items-center gap-2 text-muted-foreground text-xs">
              <span
                aria-hidden
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  active ? "bg-sky-500 motion-safe:animate-pulse" : "bg-muted-foreground/40",
                )}
              />
              <span>{active ? `Building ${output.toLowerCase()}…` : `Waiting for ${output.toLowerCase()}`}</span>
            </div>
            {active ? <PendingLines lines={3} /> : <Bone active={false} className="w-2/3" />}
          </div>
        )}
      </div>
      {decisionRows.length > 0 && (
        <EvidenceDialog
          title="Decisions and assumptions"
          description="Researcher choices and recorded assumptions for this Dataset step."
          actionLabel={`Open decisions and assumptions · ${decisionRows.length}`}
        >
          <DecisionHistory entries={decisionRows} />
        </EvidenceDialog>
      )}
    </div>
  );
}
