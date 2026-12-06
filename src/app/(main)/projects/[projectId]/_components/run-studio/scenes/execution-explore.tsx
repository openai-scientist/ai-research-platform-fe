"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { ArrowRight } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { Button } from "@/components/ui/button";

import { useReveal } from "../workspace-context";
import type { ExecutionModel, ExecutionRecord, ExecutionTreeNode } from "./execution-model";
import {
  ForestPlot,
  type ForestRow,
  formatNumber,
  HypothesisTag,
  StepTakeaway,
  type TakeawayStat,
  type TakeawayTone,
} from "./execution-visuals";
import { PendingLines, Placeholder, TypeText } from "./scene-ui";
import { FlatSection, KeyValueList, RunningBar, SoftPill } from "./stage-live-ui";

/* ---------- what a try is ---------- */

type TryKind = "planned" | "check" | "own" | "other";

/** What a sensitivity check changes, in a reader's words; the plan names the checks by these keys. */
const CHECK_WORDS: Record<string, string> = {
  no_adjustment: "Without adjustment",
  trim_exposure: "Extremes trimmed",
  wide_adjustment: "Wider adjustment",
};

function tryKind(node: ExecutionTreeNode): TryKind {
  if (node.computedBy === "code") return "own";
  if (node.kind === "robustness" || node.program?.includes("-fork-")) return "check";
  if (node.program?.endsWith("-main") || /planned analysis/i.test(node.title)) return "planned";
  return "other";
}

function checkKey(node: ExecutionTreeNode) {
  const fromProgram = node.program?.split("-fork-")[1];
  if (fromProgram) return fromProgram;
  const fromLine = /sensitivity check ([a-z_ ]+)/i.exec(node.line)?.[1].trim().replaceAll(" ", "_");
  return fromLine ?? null;
}

function capital(text: string) {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

/** The short name of a try: what the plan calls it, or what the engineer said it estimates. */
export function tryLabel(node: ExecutionTreeNode) {
  const kind = tryKind(node);
  if (kind === "planned") return "Planned analysis";
  if (kind === "check") {
    const key = checkKey(node);
    return (key && CHECK_WORDS[key]) ?? capital((key ?? node.title).replaceAll("_", " "));
  }
  return capital(node.title);
}

type Interval = { estimate: number; low: number; high: number };

function interval(node: ExecutionTreeNode): Interval | null {
  const estimate = node.estimate ?? {};
  const [value, low, high] = [estimate.value, estimate.ci_low, estimate.ci_high];
  return typeof value === "number" && typeof low === "number" && typeof high === "number"
    ? { estimate: value, low, high }
    : null;
}

function rowsUsed(node: ExecutionTreeNode) {
  const used = node.estimate?.n_used;
  return typeof used === "number" ? used : null;
}

/** Where an interval sits against no effect: wholly below, wholly above, or across it. */
function side(found: Interval) {
  if (found.high < 0) return "below";
  if (found.low > 0) return "above";
  return "across";
}

const SIDE_WORDS = { below: "Below zero", above: "Above zero", across: "Crosses zero" } as const;

function pText(value: number) {
  return value < 0.001 ? value.toExponential(2) : formatNumber(value);
}

/** What a try held fixed: the columns it names, "Nothing" when it named none, "Not recorded" when it never ran a model. */
function adjustedText(node: ExecutionTreeNode) {
  if (node.adjustedFor === null) return "Not recorded";
  return node.adjustedFor.length ? node.adjustedFor.join(", ") : "Nothing";
}

function intervalText(found: Interval) {
  return `${formatNumber(found.estimate)} [${formatNumber(found.low)}, ${formatNumber(found.high)}]`;
}

/** A try as the forest plot reads it: its estimate and interval, nothing judged. */
function asRecord(node: ExecutionTreeNode, hypothesisId: string): ExecutionRecord {
  const found = interval(node);
  return {
    recordId: node.id,
    analysisId: node.id,
    hypothesisIds: [hypothesisId],
    role: tryKind(node),
    state: found ? null : "not_computed",
    stateReason: found ? null : node.failure,
    estimate: found?.estimate ?? null,
    low: found?.low ?? null,
    high: found?.high ?? null,
    metric: node.measure,
    verdict: "",
    reason: "",
    grade: "",
    flags: [],
    diagnosticChecks: [],
    secondPath: null,
    secondPathReason: null,
    deviations: [],
    gradeReasons: [],
    rows: rowsUsed(node),
    pAdjusted: node.pAdjusted,
    sesoi: null,
    assessment: null,
  };
}

function planRule(model: ExecutionModel, hypothesisId: string) {
  const hypotheses = Array.isArray(model.plan?.hypotheses) ? model.plan.hypotheses : [];
  const row = hypotheses.find(
    (item): item is Record<string, unknown> =>
      Boolean(item) && typeof item === "object" && (item as Record<string, unknown>).id === hypothesisId,
  );
  const rule = row?.decision_rule;
  if (!rule || typeof rule !== "object") return { sesoi: null, direction: null };
  const { sesoi, direction } = rule as Record<string, unknown>;
  return {
    sesoi: typeof sesoi === "number" && sesoi > 0 ? sesoi : null,
    direction: typeof direction === "string" ? direction : null,
  };
}

type HypothesisTries = {
  id: string;
  statement: string;
  planned: ExecutionTreeNode | null;
  checks: ExecutionTreeNode[];
  own: ExecutionTreeNode[];
};

function groupTries(model: ExecutionModel): HypothesisTries[] {
  const ids = [
    ...model.hypotheses.map((hypothesis) => hypothesis.id),
    ...model.treeNodes.flatMap((node) => (node.hypothesisId ? [node.hypothesisId] : [])),
  ];
  return [...new Set(ids)].flatMap((id) => {
    const tries = model.treeNodes.filter((node) => node.hypothesisId === id);
    if (!tries.length) return [];
    return [
      {
        id,
        statement: model.hypotheses.find((hypothesis) => hypothesis.id === id)?.statement ?? "",
        planned: tries.find((node) => tryKind(node) === "planned") ?? null,
        checks: tries.filter((node) => tryKind(node) === "check"),
        own: tries.filter((node) => ["own", "other"].includes(tryKind(node))),
      },
    ];
  });
}

/** Whether every check that ran kept the planned estimate's side of zero; null without a planned estimate. */
function checksHold(group: HypothesisTries) {
  const planned = group.planned ? interval(group.planned) : null;
  if (!planned) return null;
  const ran = group.checks.flatMap((node) => {
    const found = interval(node);
    return found ? [found] : [];
  });
  const moved = ran.filter((found) => side(found) !== side(planned)).length;
  return { ran: ran.length, moved, side: side(planned) };
}

/* ---------- step 1: try analyses ---------- */

function exploreTakeaway(model: ExecutionModel, groups: HypothesisTries[], working: boolean) {
  const tries = model.treeNodes;
  const ran = tries.filter((node) => interval(node)).length;
  const failed = tries.length - ran;
  const verdicts = groups.flatMap((group) => {
    const held = checksHold(group);
    return held ? [{ id: group.id, ...held }] : [];
  });
  const moved = verdicts.filter((verdict) => verdict.moved > 0);
  const rows = Math.max(0, ...tries.map((node) => rowsUsed(node) ?? 0));
  const stats: TakeawayStat[] = [
    { label: "Tries", value: tries.length },
    { label: "Ran", value: ran },
    ...(failed ? [{ label: "Did not run", value: failed }] : []),
    ...(rows ? [{ label: "Rows per try", value: `≤ ${rows.toLocaleString("en-US")}`, hint: "exploration rows" }] : []),
  ];
  let tone: TakeawayTone;
  let title: string;
  if (!tries.length) {
    tone = working ? "live" : "neutral";
    title = working ? "The first analysis is running on the exploration rows…" : "No analysis was tried yet";
  } else if (working) {
    tone = "live";
    title = `Trying analyses on the exploration rows: ${tries.length} so far`;
  } else if (!verdicts.length) {
    tone = "neutral";
    title = `${tries.length} analyses were tried on the exploration rows`;
  } else if (!moved.length) {
    tone = "ok";
    title =
      verdicts.length === 1
        ? `${verdicts[0].id}'s planned estimate kept its side of zero in every check that ran`
        : "Every planned estimate kept its side of zero in every check that ran";
  } else {
    tone = "warn";
    title = `${moved.map((verdict) => verdict.id).join(" and ")}: a check moved the estimate across zero`;
  }
  const detail = [
    "Each try is one way to estimate a hypothesis on rows used for exploring.",
    failed ? `${failed} ${failed === 1 ? "try" : "tries"} did not run.` : "",
    "Nothing here is a confirmed result.",
  ]
    .filter(Boolean)
    .join(" ");
  return { tone, title, detail, stats };
}

function OwnTries({
  nodes,
  positions,
  selectedId,
  onSelect,
}: {
  nodes: readonly ExecutionTreeNode[];
  positions: ReadonlyMap<string, number>;
  selectedId: string | null;
  onSelect(id: string): void;
}) {
  const reducedMotion = useReducedMotion();
  if (!nodes.length) return null;
  return (
    <div className="mt-4 border-border/70 border-t pt-3">
      <p className="font-medium text-foreground text-xs">The engineer's own analyses</p>
      <p className="mt-0.5 text-muted-foreground text-xs">
        Each estimates its own quantity, so it is not drawn on the scale above.
      </p>
      <ul className="mt-2 flex flex-col gap-1.5">
        {nodes.map((node) => {
          const found = interval(node);
          const where = found ? side(found) : null;
          return (
            <motion.li
              key={node.id}
              initial={reducedMotion ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25 }}
            >
              <button
                type="button"
                id={`forest-${node.id}`}
                onClick={() => onSelect(node.id)}
                aria-pressed={selectedId === node.id}
                className={cn(
                  "grid w-full min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-1 rounded-lg px-2.5 py-2 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring sm:grid-cols-[auto_minmax(0,1fr)_auto]",
                  selectedId === node.id && "bg-sky-500/12 ring-2 ring-sky-500/50 hover:bg-sky-500/15",
                )}
              >
                <span className="pt-0.5 font-mono text-[11px] text-muted-foreground">Try {positions.get(node.id)}</span>
                <span className="line-clamp-2 text-foreground text-sm">{tryLabel(node)}</span>
                <span className="col-start-2 flex items-center gap-2 font-mono text-foreground/80 text-xs tabular-nums sm:col-start-3 sm:justify-end">
                  {found ? intervalText(found) : "Not computed"}
                  {where && (
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 font-sans font-medium text-[11px]",
                        where === "across"
                          ? "bg-muted text-foreground/75"
                          : "bg-foreground/[0.07] text-foreground dark:bg-foreground/10",
                      )}
                    >
                      {SIDE_WORDS[where]}
                    </span>
                  )}
                </span>
              </button>
            </motion.li>
          );
        })}
      </ul>
    </div>
  );
}

function HypothesisTriesCard({
  group,
  model,
  live,
  positions,
  selectedId,
  onSelect,
}: {
  group: HypothesisTries;
  model: ExecutionModel;
  live: boolean;
  positions: ReadonlyMap<string, number>;
  selectedId: string | null;
  onSelect(id: string): void;
}) {
  const { sesoi } = planRule(model, group.id);
  const held = checksHold(group);
  const forest: ForestRow[] = [...(group.planned ? [group.planned] : []), ...group.checks].map((node) => ({
    key: node.id,
    label: tryLabel(node),
    record: asRecord(node, group.id),
    main: node === group.planned,
  }));
  const planned = group.planned ? interval(group.planned) : null;
  return (
    <section
      aria-label={`Tries for ${group.id}`}
      className="min-w-0 rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10"
    >
      <header className="flex min-w-0 items-start gap-3">
        <HypothesisTag id={group.id} />
        <div className="min-w-0 flex-1">
          {group.statement && <p className="line-clamp-2 text-foreground text-sm leading-snug">{group.statement}</p>}
          {held && (
            <p className="mt-1 text-muted-foreground text-xs">
              {held.ran === 0
                ? "No sensitivity check ran."
                : held.moved === 0
                  ? `All ${held.ran} checks that ran stay ${held.side === "across" ? "across" : held.side} zero, as the planned estimate does.`
                  : `${held.moved} of ${held.ran} checks land on another side of zero than the planned estimate.`}
            </p>
          )}
        </div>
        {planned && (
          <div className="shrink-0 text-right">
            <p className="font-semibold text-2xl text-foreground tabular-nums leading-none">
              {formatNumber(planned.estimate)}
            </p>
            <p className="mt-1 font-mono text-[11px] text-muted-foreground tabular-nums">
              {formatNumber(planned.low)} to {formatNumber(planned.high)}
            </p>
          </div>
        )}
      </header>
      {forest.length > 0 && (
        <div className="mt-4">
          <ForestPlot
            rows={forest}
            sesoi={sesoi}
            metric={group.planned?.measure ?? null}
            live={live}
            selectedKey={selectedId}
            onSelect={onSelect}
          />
        </div>
      )}
      <OwnTries nodes={group.own} positions={positions} selectedId={selectedId} onSelect={onSelect} />
    </section>
  );
}

function tryRows(node: ExecutionTreeNode) {
  const found = interval(node);
  const used = rowsUsed(node);
  const rows: { label: string; value: string; mono?: boolean }[] = [];
  if (found) {
    rows.push({ label: "Estimate", value: formatNumber(found.estimate), mono: true });
    rows.push({
      label: "95% interval",
      value: `${formatNumber(found.low)} to ${formatNumber(found.high)}`,
      mono: true,
    });
  }
  if (used !== null) rows.push({ label: "Rows used", value: used.toLocaleString("en-US"), mono: true });
  if (node.pAdjusted !== null && Number.isFinite(node.pAdjusted))
    rows.push({ label: "Adjusted p (BH)", value: pText(node.pAdjusted), mono: true });
  if (node.measure) rows.push({ label: "Measure", value: capital(node.measure.replaceAll("_", " ")) });
  rows.push({ label: "Adjusted for", value: adjustedText(node) });
  if (node.computedBy)
    rows.push({
      label: "Computed by",
      value: node.computedBy === "code" ? "The engineer's own code" : "A planned analysis family",
    });
  return rows;
}

/** What kind of try it is, beside its label. */
const KIND_WORDS: Record<TryKind, string> = {
  planned: "Main test",
  check: "Sensitivity check",
  own: "Own analysis",
  other: "Analysis",
};

function TryDetail({
  node,
  position,
  pinned,
  live,
  onFollow,
}: {
  node: ExecutionTreeNode;
  position: number;
  pinned: boolean;
  live: boolean;
  onFollow(): void;
}) {
  const reducedMotion = useReducedMotion();
  const found = interval(node);
  return (
    <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-5 items-center rounded-md bg-primary px-1.5 font-mono font-semibold text-[11px] text-primary-foreground">
            Try {position}
          </span>
          {node.hypothesisId && <HypothesisTag id={node.hypothesisId} />}
          <span className="text-muted-foreground text-xs">{KIND_WORDS[tryKind(node)]}</span>
        </div>
        {pinned && live ? (
          <Button type="button" variant="ghost" size="xs" onClick={onFollow}>
            Follow live
          </Button>
        ) : live ? (
          <SoftPill tone="live" pulse>
            Following
          </SoftPill>
        ) : null}
      </div>
      <p className="mt-3 font-medium text-foreground text-sm leading-relaxed">
        <TypeText key={node.id} text={tryLabel(node)} live={live && !reducedMotion} speed={120} />
      </p>
      {found ? (
        <div className="mt-3 flex items-baseline gap-2">
          <span className="font-semibold text-3xl text-foreground tabular-nums leading-none">
            {formatNumber(found.estimate)}
          </span>
          <span className="text-muted-foreground text-xs">{SIDE_WORDS[side(found)].toLowerCase()}</span>
        </div>
      ) : (
        <p className="mt-3 rounded-lg bg-muted px-3 py-2 text-foreground/80 text-sm">
          {node.failure ? `Not computed: ${node.failure}.` : "This try has no released estimate."}
        </p>
      )}
      <KeyValueList className="mt-3" rows={tryRows(node)} />
      {node.code && (
        <div className="mt-3">
          <p className="text-muted-foreground text-xs">What the engineer's code returns</p>
          <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-muted px-3 py-2 font-mono text-[11px] text-foreground leading-relaxed">
            {node.code}
          </pre>
        </div>
      )}
    </div>
  );
}

export function ExploreTries({
  model,
  live,
  working,
  linkedNodeId,
}: {
  model: ExecutionModel;
  live: boolean;
  working: boolean;
  linkedNodeId: string | null;
}) {
  const reducedMotion = useReducedMotion();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pinned, setPinned] = useState(false);
  const { treeNodes } = model;
  const groups = useMemo(() => groupTries(model), [model]);
  const positions = useMemo(() => new Map(treeNodes.map((node, index) => [node.id, index + 1])), [treeNodes]);
  const newest = treeNodes.at(-1) ?? null;

  useEffect(() => {
    if (!linkedNodeId) return;
    setSelectedId(linkedNodeId);
    setPinned(true);
    window.requestAnimationFrame(() => {
      document.getElementById(`forest-${linkedNodeId}`)?.scrollIntoView({
        block: "center",
        behavior: reducedMotion ? "auto" : "smooth",
      });
    });
  }, [linkedNodeId, reducedMotion]);

  // Unpinned, a live stage shows its newest try and a finished one its first planned analysis; deriving it keeps
  // an effect from setting state on every event.
  const resting = live ? newest : (groups.find((group) => group.planned)?.planned ?? newest);
  const selected = (pinned ? treeNodes.find((node) => node.id === selectedId) : undefined) ?? resting;
  const select = (id: string) => {
    setSelectedId(id);
    setPinned(true);
  };
  const takeaway = exploreTakeaway(model, groups, working);
  const newestRef = useRef<HTMLDivElement | null>(null);
  useReveal(newestRef, newest?.seq, live && !pinned);

  if (!treeNodes.length) {
    return (
      <div className="flex min-w-0 flex-col gap-5">
        <StepTakeaway {...takeaway} />
        {model.loading || live ? (
          <FlatSection title="Tries" subtitle="Each analysis appears here as soon as it finishes.">
            <PendingLines lines={3} />
          </FlatSection>
        ) : (
          <Placeholder>No analysis was recorded for this attempt.</Placeholder>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <StepTakeaway {...takeaway} />
      {working && newest && (
        <div
          ref={newestRef}
          className="grid min-w-0 gap-2 rounded-xl bg-sky-500/[0.07] px-4 py-3 ring-1 ring-sky-500/25"
        >
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <SoftPill tone="live" pulse>
              Latest try
            </SoftPill>
            <span className="font-mono text-muted-foreground">
              Try {positions.get(newest.id)} · {newest.hypothesisId}
            </span>
          </div>
          <p className="min-w-0 truncate text-foreground text-sm">
            <TypeText key={newest.id} text={tryLabel(newest)} live={!reducedMotion} speed={120} />
          </p>
          <RunningBar active />
        </div>
      )}
      <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(20rem,0.65fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          {groups.map((group) => (
            <HypothesisTriesCard
              key={group.id}
              group={group}
              model={model}
              live={live}
              positions={positions}
              selectedId={selected?.id ?? null}
              onSelect={select}
            />
          ))}
        </div>
        <aside aria-label="Selected try" className="min-w-0 xl:sticky xl:top-4">
          {selected && (
            <TryDetail
              node={selected}
              position={positions.get(selected.id) ?? 1}
              pinned={pinned}
              live={live}
              onFollow={() => setPinned(false)}
            />
          )}
        </aside>
      </div>
    </div>
  );
}

/* ---------- step 2: choose findings ---------- */

export function ChosenFindings({
  model,
  live,
  gateOpen,
  onOpenTry,
}: {
  model: ExecutionModel;
  live: boolean;
  gateOpen: boolean;
  onOpenTry(nodeId: string): void;
}) {
  const reducedMotion = useReducedMotion();
  const byId = new Map(model.treeNodes.map((node, index) => [node.id, { node, position: index + 1 }]));
  const chosen = model.chosenFindings.flatMap((finding) => {
    const hit = byId.get(finding.nodeId);
    return hit ? [{ finding, ...hit }] : [];
  });
  const chosenIds = new Set(model.chosenFindings.map((finding) => finding.nodeId));
  const rest = model.treeNodes.filter((node) => !chosenIds.has(node.id));
  const count = model.chosenFindings.length;
  const stats: TakeawayStat[] = [
    { label: "Tries", value: model.treeNodes.length },
    { label: "Carried forward", value: count },
    { label: "Left exploratory", value: Math.max(0, model.treeNodes.length - count) },
  ];
  const title = count
    ? `${count} ${count === 1 ? "finding was" : "findings were"} chosen to test on rows no try has touched`
    : gateOpen
      ? "Your decision: which findings go on to be tested"
      : live
        ? "The interpreter is reading the tries…"
        : "No finding was chosen";
  const detail = gateOpen
    ? "Answer in the decision panel at the bottom of the screen. A finding you carry forward is tested again on fresh rows; the rest stay exploratory."
    : "A chosen finding is still exploratory here: only a test on rows no try has touched can confirm it.";

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <StepTakeaway
        tone={count ? "ok" : gateOpen ? "warn" : live ? "live" : "neutral"}
        title={title}
        detail={detail}
        stats={stats}
      />
      {chosen.length > 0 && (
        <div className="grid min-w-0 gap-4 lg:grid-cols-2">
          {chosen.map(({ finding, node, position }, index) => {
            const found = interval(node);
            const used = rowsUsed(node);
            const { sesoi } = planRule(model, finding.hypothesisId);
            const statement = model.hypotheses.find((hypothesis) => hypothesis.id === finding.hypothesisId)?.statement;
            return (
              <motion.section
                key={finding.nodeId}
                initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: reducedMotion ? 0 : index * 0.08 }}
                aria-label={`Chosen finding for ${finding.hypothesisId}`}
                className="flex min-w-0 flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
              >
                <header className="flex min-w-0 items-start gap-3">
                  <HypothesisTag id={finding.hypothesisId} />
                  <div className="min-w-0">
                    <p className="font-medium text-foreground text-sm">{tryLabel(node)}</p>
                    {statement && <p className="mt-0.5 line-clamp-2 text-muted-foreground text-xs">{statement}</p>}
                  </div>
                </header>
                {found ? (
                  <>
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span className="font-semibold text-4xl text-foreground tabular-nums leading-none">
                        {formatNumber(found.estimate)}
                      </span>
                      <span className="text-muted-foreground text-sm">
                        {node.measure ? capital(node.measure.replaceAll("_", " ")) : "Estimate"}
                      </span>
                    </div>
                    <ForestPlot
                      rows={[
                        {
                          key: node.id,
                          label: `Try ${position}`,
                          record: asRecord(node, finding.hypothesisId),
                          main: true,
                        },
                      ]}
                      sesoi={sesoi}
                      metric={node.measure}
                      live={live}
                    />
                  </>
                ) : (
                  <p className="text-muted-foreground text-sm">This try has no released estimate.</p>
                )}
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-border/70 border-t pt-3 text-xs sm:grid-cols-3">
                  {used !== null && (
                    <div>
                      <dt className="text-muted-foreground">Rows used</dt>
                      <dd className="font-mono text-foreground tabular-nums">{used.toLocaleString("en-US")}</dd>
                    </div>
                  )}
                  {node.pAdjusted !== null && Number.isFinite(node.pAdjusted) && (
                    <div>
                      <dt className="text-muted-foreground">Adjusted p (BH)</dt>
                      <dd className="font-mono text-foreground tabular-nums">{pText(node.pAdjusted)}</dd>
                    </div>
                  )}
                  <div>
                    <dt className="text-muted-foreground">Adjusted for</dt>
                    <dd className="text-foreground">{adjustedText(node)}</dd>
                  </div>
                </dl>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="self-start"
                  onClick={() => onOpenTry(node.id)}
                >
                  Compare with the other tries
                  <ArrowRight data-icon="inline-end" aria-hidden />
                </Button>
              </motion.section>
            );
          })}
        </div>
      )}
      {rest.length > 0 && (
        <FlatSection
          title={count ? "Not carried forward" : "Tries"}
          subtitle={
            count
              ? "These tries stay exploratory: they can suggest a later study, not support a claim."
              : live || gateOpen
                ? "No try is carried forward yet."
                : "None was carried forward, so every try stays exploratory."
          }
          aside={<span>{rest.length}</span>}
        >
          <ul className="divide-y divide-border/70">
            {rest.map((node) => {
              const found = interval(node);
              return (
                <li key={node.id}>
                  <button
                    type="button"
                    onClick={() => onOpenTry(node.id)}
                    className="grid w-full min-w-0 grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 py-2 text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring sm:grid-cols-[auto_auto_minmax(0,1fr)_auto]"
                  >
                    <span className="font-mono text-[11px] text-muted-foreground">
                      Try {byId.get(node.id)?.position}
                    </span>
                    {node.hypothesisId ? <HypothesisTag id={node.hypothesisId} /> : <span />}
                    <span className="truncate text-foreground/85 text-sm">{tryLabel(node)}</span>
                    <span className="col-start-3 font-mono text-muted-foreground text-xs tabular-nums sm:col-start-4">
                      {found ? intervalText(found) : "Not computed"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </FlatSection>
      )}
    </div>
  );
}
