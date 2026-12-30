"use client";
"use no memo";

import "@xyflow/react/dist/style.css";

import { type ReactNode, useMemo } from "react";

import {
  type Edge,
  Handle,
  MarkerType,
  type Node,
  type NodeProps,
  type NodeTypes,
  Position,
  ReactFlow,
  ReactFlowProvider,
} from "@xyflow/react";
import { cn } from "cn";
import { ArrowRight, Lock, ShieldCheck } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, XAxis, YAxis } from "recharts";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type {
  Decisions,
  Design,
  Diagnosis,
  Estimand,
  Fork,
  InputGap,
  Margin,
  Protocol,
  Standard,
  VariableRow,
} from "@/lib/api/services/fetch-design";

import { tooWeak } from "../execution/plan-words";
import { SplitBoard } from "./design-boards";
import { openedBefore } from "./design-brief";
import {
  AvailabilityFigure,
  EstimandFigure,
  Figure,
  IfThenFigure,
  MatrixHeat,
  RowFlowFigure,
  RuleFigure,
  SpecMatrix,
} from "./design-figures";
import { gapStep, plainCodes, words } from "./design-labels";

/* One scene per step. Each opens on the output its step hands on, drawn the way that output is best read: a sentence
   for the estimand, a causal map or a timeline for the columns, a funnel for the rows, the matrix and its fallbacks
   for the analysis, a number line for the rule, a power curve for the diagnosis, switches for robustness. */

const spring = { type: "spring", stiffness: 240, damping: 28 } as const;

function Rise({ index = 0, className, children }: { index?: number; className?: string; children: ReactNode }) {
  const still = useReducedMotion();
  return (
    <motion.div
      initial={still ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...spring, delay: still ? 0 : index * 0.06 }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

function Pending({ children }: { children: ReactNode }) {
  return <p className="rounded-xl bg-muted/50 px-5 py-8 text-center text-muted-foreground text-sm">{children}</p>;
}

/* ---- step 1: the estimand, read as one sentence ------------------------------------------------------------- */

export function EstimandScene({
  design,
  protocol,
  standard,
}: {
  design: Design;
  protocol: Protocol;
  standard?: Standard;
}) {
  const e = protocol.estimand;
  if (!e) return <Pending>This plan was written under ed-1.1, which has no estimand step.</Pending>;
  const gloss = standard?.claims?.[e.claim];
  const claim = design.decisions?.exposure
    ? gloss?.replace(/whether two groups differ/i, "whether the outcome changes with the amount")
    : gloss;
  return (
    <div className="flex flex-col gap-6">
      <Figure
        n={1}
        title="The estimand, in the five attributes of ICH E9(R1)."
        caption={
          <>
            In {lower(e.population)}
            {e.contrast !== "None" ? `, comparing ${plainCodes(lower(e.contrast))}` : ""}, the study reports{" "}
            {plainCodes(lower(e.summary))}. Claim: <b className="font-medium text-foreground">{e.claim}</b>
            {claim ? ` (${lower(claim)})` : ""}; level: {e.level}.
          </>
        }
        legend={[
          { label: "Population", swatch: "bg-violet-500/60" },
          { label: "Compared", swatch: "bg-sky-500/60" },
          { label: "Outcome", swatch: "bg-amber-500/70" },
          { label: "Summary", swatch: "bg-emerald-500/60" },
          { label: "Event changing the outcome", swatch: "bg-rose-500/50" },
        ]}
      >
        <EstimandFigure protocol={protocol} />
      </Figure>
      {Boolean(e.prediction ?? e.falsification) && (
        <Rise index={1} className="grid gap-3 md:grid-cols-2">
          <section className="flex flex-col gap-1 rounded-2xl bg-emerald-500/8 p-4">
            <span className="text-emerald-900 text-xs dark:text-emerald-200">
              It predicts{e.direction ? ` · ${words(e.direction)}` : ""}
            </span>
            <span className="text-[15px] leading-snug">{e.prediction ?? "Not stated"}</span>
          </section>
          <section className="flex flex-col gap-1 rounded-2xl bg-rose-500/8 p-4">
            <span className="text-rose-900 text-xs dark:text-rose-200">It is refuted by</span>
            <span className="text-[15px] leading-snug">{e.falsification ?? "Not stated"}</span>
          </section>
        </Rise>
      )}
      <InputGaps gaps={design.question.input_gaps ?? []} />
    </div>
  );
}

/** What the design input lacks, by the step that reads it: the stage that owes it knows why it is asked. */
function InputGaps({ gaps }: { gaps: InputGap[] }) {
  if (!gaps.length) return null;
  return (
    <Rise index={3} className="flex flex-col gap-2">
      <h3 className="font-medium text-sm">What the design input lacks</h3>
      <ul className="flex flex-col divide-y rounded-xl bg-amber-500/8">
        {gaps.map((g) => (
          <li key={g.field} className="grid gap-x-4 gap-y-0.5 px-4 py-2.5 text-sm sm:grid-cols-[6rem_minmax(0,1fr)]">
            <span className="text-amber-900 text-xs leading-5 dark:text-amber-200">{gapStep(g.step)}</span>
            <span>
              {g.message}
              <span className="block text-muted-foreground text-xs">{g.method}</span>
            </span>
          </li>
        ))}
      </ul>
    </Rise>
  );
}

function lower(text: string): string {
  const t = text.replace(/\.$/, "");
  return t.length > 1 && t[1] === t[1].toLowerCase() ? t[0].toLowerCase() + t.slice(1) : t;
}

/* ---- step 2: the columns, as a causal map (comparison of groups) or a timeline (prediction) ------------------- */

type CauseData = { title: string; caption: string; kind: string } & Record<string, unknown>;

const CAUSE_TONE: Record<string, string> = {
  group: "bg-sky-500/12 ring-sky-500/40 text-sky-900 dark:text-sky-100",
  outcome: "bg-amber-500/15 ring-amber-500/50 text-amber-950 dark:text-amber-100",
  confounder: "bg-emerald-500/12 ring-emerald-500/40",
  mediator: "bg-muted ring-foreground/20 text-muted-foreground",
  collider: "bg-rose-500/10 ring-rose-500/35",
  unclear: "bg-muted ring-foreground/15 text-muted-foreground border-dashed",
};

const port = { opacity: 0, width: 1, height: 1, minWidth: 0, minHeight: 0, border: 0 };

function CauseNode({ data }: NodeProps<Node<CauseData>>) {
  return (
    <div className={cn("w-[150px] rounded-xl px-3 py-2 text-center ring-1", CAUSE_TONE[data.kind])}>
      {(["Top", "Bottom", "Left", "Right"] as const).map((side) => (
        <span key={side}>
          <Handle id={side} type="target" position={Position[side]} style={port} isConnectable={false} />
          <Handle id={`${side}-out`} type="source" position={Position[side]} style={port} isConnectable={false} />
        </span>
      ))}
      <div className="truncate font-medium font-mono text-xs">{data.title}</div>
      <div className="mt-0.5 text-[10px] opacity-80">{data.caption}</div>
    </div>
  );
}

const CAUSE_NODES: NodeTypes = { cause: CauseNode };

function causalGraph(rows: VariableRow[], side: string): { nodes: Node<CauseData>[]; edges: Edge[] } {
  const group = rows.filter((r) => r.use === "group");
  const outcome = rows.find((r) => r.use === "outcome");
  const confounders = rows.filter((r) => r.role === "confounder");
  const mediators = rows.filter((r) => r.role === "mediator");
  const colliders = rows.filter((r) => r.role === "collider");
  const unclear = rows.filter((r) => r.role === "unclear");
  const nodes: Node<CauseData>[] = [];
  const edges: Edge[] = [];
  const at = (list: VariableRow[], y: number, kind: string, caption: string) =>
    list.forEach((r, i) => {
      const width = list.length * 180;
      nodes.push({
        id: r.column,
        type: "cause",
        position: { x: 330 - width / 2 + i * 180 + 15, y },
        data: { title: r.column, caption, kind },
        draggable: false,
      });
    });
  const exposure = group[0]?.column ?? "exposure";
  nodes.push({
    id: exposure,
    type: "cause",
    position: { x: 30, y: 150 },
    data: { title: group.map((g) => g.column).join(", ") || "exposure", caption: side, kind: "group" },
    draggable: false,
  });
  const out = outcome?.column ?? "outcome";
  nodes.push({
    id: out,
    type: "cause",
    position: { x: 630, y: 150 },
    data: { title: out, caption: "outcome", kind: "outcome" },
    draggable: false,
  });
  at(confounders, 10, "confounder", "adjusted for");
  at(mediators, 150, "mediator", "on the path: left out");
  at(colliders, 290, "collider", "caused by both: left out");
  const arrow = { type: MarkerType.ArrowClosed, width: 14, height: 14 };
  const edge = (from: string, to: string, fromSide: string, toSide: string, tone: string, dashed = false): Edge => ({
    id: `${from}-${to}`,
    source: from,
    target: to,
    sourceHandle: `${fromSide}-out`,
    targetHandle: toSide,
    markerEnd: { ...arrow, color: tone },
    style: { stroke: tone, strokeWidth: 1.5, strokeDasharray: dashed ? "4 4" : undefined },
  });
  const main = "var(--color-amber-500)";
  if (mediators.length === 0) edges.push(edge(exposure, out, "Right", "Left", main));
  for (const c of confounders) {
    edges.push(edge(c.column, exposure, "Bottom", "Top", "var(--color-emerald-600)"));
    edges.push(edge(c.column, out, "Bottom", "Top", "var(--color-emerald-600)"));
  }
  for (const m of mediators) {
    edges.push(edge(exposure, m.column, "Right", "Left", main));
    edges.push(edge(m.column, out, "Right", "Left", main));
  }
  for (const c of colliders) {
    edges.push(edge(exposure, c.column, "Bottom", "Top", "var(--color-rose-500)", true));
    edges.push(edge(out, c.column, "Bottom", "Top", "var(--color-rose-500)", true));
  }
  unclear.forEach((r, i) => {
    nodes.push({
      id: r.column,
      type: "cause",
      position: { x: 30 + i * 170, y: 400 },
      data: { title: r.column, caption: "unclear: in a robustness check", kind: "unclear" },
      draggable: false,
    });
  });
  return { nodes, edges };
}

type Diagram = { nodes: { name: string; measured: boolean }[]; edges: [string, string][] };

/** The hypothesis's own diagram, laid out in layers from causes to effects: each node one step right of its
    latest cause. A node's colour is the plan's use of the column; a cause not in the data is dashed. */
function diagramGraph(
  diagram: Diagram,
  rows: VariableRow[],
  side: string,
): { nodes: Node<CauseData>[]; edges: Edge[] } {
  const byName = new Map(rows.map((r) => [r.column, r]));
  const depth = new Map<string, number>();
  const parents = (n: string) => diagram.edges.filter(([, t]) => t === n).map(([f]) => f);
  const level = (n: string, seen: Set<string>): number => {
    if (depth.has(n)) return depth.get(n) ?? 0;
    if (seen.has(n)) return 0;
    seen.add(n);
    const d = Math.max(-1, ...parents(n).map((p) => level(p, seen))) + 1;
    depth.set(n, d);
    return d;
  };
  for (const n of diagram.nodes) level(n.name, new Set());
  const columns = new Map<number, string[]>();
  for (const n of diagram.nodes) {
    const d = depth.get(n.name) ?? 0;
    columns.set(d, [...(columns.get(d) ?? []), n.name]);
  }
  const kindOf = (name: string, measured: boolean): [string, string] => {
    const r = byName.get(name);
    if (!measured) return ["unclear", "not in the data"];
    if (!r) return ["unclear", "not in the plan"];
    if (r.use === "group") return ["group", side];
    if (r.use === "outcome") return ["outcome", "outcome"];
    if (r.use === "adjust") return ["confounder", "adjusted for"];
    if (r.role === "mediator") return ["mediator", "on the path: left out"];
    if (r.role === "collider") return ["collider", "caused by both: left out"];
    return ["mediator", USE_LABEL[r.use].toLowerCase()];
  };
  const nodes: Node<CauseData>[] = diagram.nodes.map((n) => {
    const d = depth.get(n.name) ?? 0;
    const layer = columns.get(d) ?? [];
    const [kind, caption] = kindOf(n.name, n.measured);
    return {
      id: n.name,
      type: "cause",
      position: { x: d * 230, y: layer.indexOf(n.name) * 130 - ((layer.length - 1) * 130) / 2 },
      data: { title: n.name, caption, kind },
      draggable: false,
    };
  });
  const place = new Map(nodes.map((n) => [n.id, n.position]));
  const edges: Edge[] = diagram.edges.map(([from, to]) => {
    const onPath = byName.get(from)?.use === "group" || byName.get(to)?.use === "outcome";
    const tone = onPath ? "var(--color-amber-500)" : "var(--color-foreground)";
    const skips = (depth.get(to) ?? 0) - (depth.get(from) ?? 0) > 1;
    const above = (place.get(from)?.y ?? 0) <= 0;
    let handles = { sourceHandle: "Right-out", targetHandle: "Left" };
    if (skips)
      handles = above
        ? { sourceHandle: "Top-out", targetHandle: "Top" }
        : { sourceHandle: "Bottom-out", targetHandle: "Bottom" };
    return {
      id: `${from}-${to}`,
      source: from,
      target: to,
      type: skips ? "smoothstep" : "default",
      ...handles,
      markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: tone },
      style: { stroke: tone, strokeOpacity: onPath ? 1 : 0.45, strokeWidth: 1.5 },
    };
  });
  return { nodes, edges };
}

function CausalMap({ rows, diagram, side }: { rows: VariableRow[]; diagram?: Diagram | null; side: string }) {
  const { nodes, edges } = useMemo(
    () => (diagram ? diagramGraph(diagram, rows, side) : causalGraph(rows, side)),
    [rows, diagram, side],
  );
  let tall = rows.some((r) => r.role === "unclear") ? 480 : 400;
  if (diagram) tall = 380;
  return (
    <div
      className="overflow-hidden rounded-xl bg-muted/30"
      style={{ height: tall }}
      role="img"
      aria-label="Causal map of the columns"
    >
      <ReactFlowProvider>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={CAUSE_NODES}
          fitView
          fitViewOptions={{ padding: 0.12 }}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          panOnDrag={false}
          zoomOnScroll={false}
          zoomOnPinch={false}
          zoomOnDoubleClick={false}
          preventScrolling={false}
          proOptions={{ hideAttribution: true }}
        />
      </ReactFlowProvider>
    </div>
  );
}

const USE_LABEL: Record<VariableRow["use"], string> = {
  outcome: "Outcome",
  group: "Defines the sides",
  feature: "Input",
  adjust: "Adjusted for",
  split_key: "Keeps the split fair",
  excluded: "Left out",
  unused: "Not used",
};
/** The prediction's timeline: what is known before the moment the prediction is made, and what comes after. */
function dagCaption(check: NonNullable<Protocol["dag_check"]>): string {
  if (!check.valid) return `The adjustment set does not hold: ${check.problems[0]}`;
  const set = check.adjustment.join(", ") || "nothing";
  return `Adjusting for ${set} blocks every backdoor path from ${check.exposure} to ${check.outcome}.`;
}

export function ColumnsScene({ design, protocol }: { design: Design; protocol: Protocol }) {
  const rows = protocol.variables;
  if (!rows?.length) return <Pending>This plan was written under ed-1.1, which has no column step.</Pending>;
  const groups = protocol.question_type === "compare_groups";
  // more against less of one number, not two groups
  const amount = Boolean(design.decisions?.exposure);
  const diagram = design.question.hypothesis?.diagram as Diagram | null | undefined;
  const check = protocol.dag_check;
  const decided = rows.filter((r) => ["group", "adjust", "excluded", "split_key"].includes(r.use));
  const features = rows.filter((r) => r.use === "feature").length;
  return (
    <div className="flex flex-col gap-6">
      {groups ? (
        <Figure
          n={2}
          title={
            diagram
              ? "The causal diagram of the hypothesis, read by the plan."
              : "The roles the plan gives the columns."
          }
          caption={
            check
              ? dagCaption(check)
              : "Arrows run from cause to effect. Confounders are adjusted for; columns on the path or caused by both are left out."
          }
          legend={[
            { label: amount ? "The amount compared" : "The two sides", swatch: "bg-sky-500/60" },
            { label: "Outcome", swatch: "bg-amber-500/70" },
            { label: "Adjusted for", swatch: "bg-emerald-500/60" },
            { label: "Left out", swatch: "bg-muted-foreground/40" },
            { label: "Not in the data", swatch: "bg-transparent ring-1 ring-dashed ring-foreground/40" },
          ]}
        >
          <CausalMap rows={rows} diagram={diagram} side={amount ? "the amount" : "the two sides"} />
        </Figure>
      ) : (
        <Figure
          n={2}
          title="When each variable is known, against the moment of prediction."
          caption={`${features} inputs are known before the prediction is made; struck-through columns are left out so that the outcome cannot leak in: they are known only after it, have no known time, or only name the case.`}
          legend={[
            { label: "Used as an input", swatch: "bg-emerald-500/40" },
            { label: "Left out", swatch: "bg-rose-500/40" },
          ]}
        >
          <AvailabilityFigure rows={rows} />
        </Figure>
      )}
      {check && check.warnings.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-2xl bg-amber-500/8 px-4 py-3 text-sm">
          {check.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
      {decided.length > 0 && (
        <Rise index={1} className="flex flex-col gap-2">
          <h3 className="font-medium text-sm">Why each column is placed where it is</h3>
          <ul className="grid gap-2 md:grid-cols-2">
            {decided.map((r) => (
              <li key={r.column} className="flex flex-col gap-0.5 rounded-2xl bg-muted/40 px-4 py-3">
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium font-mono text-[13px]">{r.column}</span>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2 py-0.5 text-[11px]",
                      r.use === "excluded" ? "bg-rose-500/12 text-rose-800 dark:text-rose-200" : "bg-background",
                    )}
                  >
                    {r.use === "group" && amount ? "The amount compared" : USE_LABEL[r.use]}
                    {r.role && r.use !== "adjust" ? ` · ${r.role}` : ""}
                  </span>
                </span>
                <span className="text-muted-foreground text-xs leading-snug">
                  {protocol.validation.group_by.includes(r.column) && r.use === "excluded"
                    ? "It names whose row this is. It keeps the rows of one case together when they are split, and is never an input."
                    : r.use === "group" && amount
                      ? "The outcome is compared between more and less of it."
                      : r.ground}
                </span>
              </li>
            ))}
          </ul>
        </Rise>
      )}
    </div>
  );
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const PART: Record<string, string> = {
  sealed_part: "Rows kept aside, read once after the lock",
  blind_all_rows: "Every row, blind until the lock",
  exploration_rows: "Exploration rows only",
  all_rows: "Every row",
};

export function RowsScene({ design, protocol }: { design: Design; protocol: Protocol }) {
  const s = protocol.strategy;
  if (!s) return <Pending>This plan was written under ed-1.1, which has no data strategy step.</Pending>;
  const looks = [...new Set(s.looks)];
  return (
    <div className="flex flex-col gap-6">
      <Figure
        n="3a"
        title="The flow of rows, from the data version to the analysis."
        caption={`Answered on ${PART[s.part]}. ${
          openedBefore(design)
            ? "The rows kept aside were opened before, so they give no new confirmation."
            : "The rows kept aside are not read before the plan is locked."
        }`}
      >
        <RowFlowFigure design={design} protocol={protocol} />
      </Figure>
      {["repeated_kfold", "group_kfold", "rolling_origin", "rolling_origin_grouped"].includes(
        protocol.validation.scheme,
      ) && (
        <Figure
          n="3b"
          title={`${s.split}.`}
          caption="Each row is one split: the model learns on blue and is scored on amber; nothing learned crosses into the amber block."
        >
          <div className="p-3">
            <SplitBoard protocol={protocol} />
          </div>
        </Figure>
      )}
      <Rise index={1} className="grid gap-3 md:grid-cols-3">
        <Fact2 label="Looks at the outcome recorded" tone={looks.length ? "amber" : "muted"}>
          {looks.length ? `${looks.length}: ${looks[0]}${looks.length > 1 ? " …" : ""}` : "None recorded"}
        </Fact2>
        <Fact2 label="What you knew from elsewhere" tone={s.declared ? "muted" : "rose"}>
          {s.declared ? s.known_before : "Not declared yet: a confirmation needs it"}
        </Fact2>
        <Fact2 label="Limits the data carries" tone={s.limitations.length ? "amber" : "muted"}>
          {s.limitations.length
            ? s.limitations.map((l) => capital(plainCodes(l.text))).join("; ")
            : "None on the columns used"}
        </Fact2>
      </Rise>
    </div>
  );
}

function Fact2({ label, tone, children }: { label: string; tone: "muted" | "amber" | "rose"; children: ReactNode }) {
  return (
    <section
      className={cn(
        "flex flex-col gap-1 rounded-2xl p-4",
        tone === "amber" && "bg-amber-500/8",
        tone === "rose" && "bg-rose-500/8",
        tone === "muted" && "bg-muted/40",
      )}
    >
      <span className="text-muted-foreground text-xs">{label}</span>
      <span className="line-clamp-4 text-sm leading-snug">{children}</span>
    </section>
  );
}

/* ---- step 4: the analysis, and what happens when it cannot run ---------------------------------------------- */

export function AnalysisScene({ protocol }: { protocol: Protocol }) {
  const a = protocol.analysis;
  const runs = protocol.matrix.length;
  return (
    <div className="flex flex-col gap-6">
      {protocol.matrix.every((c) => c.role === "estimate") ? (
        <Rise className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Method", words(protocol.matrix[0]?.model.replace(/^registered:|^estimate:/, "") ?? "")],
            ["Interval", words(a.test)],
            ["Comparisons", String(a.comparisons)],
            ["Correction", words(a.multiplicity)],
          ].map(([k, v]) => (
            <section key={k} className="flex flex-col gap-1 rounded-2xl bg-muted/40 p-4">
              <span className="text-muted-foreground text-xs">{k}</span>
              <span className="font-semibold text-lg leading-snug">{v}</span>
            </section>
          ))}
        </Rise>
      ) : (
        <Figure
          n="4a"
          title="The design matrix: every configuration and the steps it runs inside the folds."
          caption={`${runs} configurations, listed before any result. Test: ${words(a.test).toLowerCase()}; ${a.comparisons} comparison${a.comparisons === 1 ? "" : "s"}, ${words(a.multiplicity).toLowerCase()}. Also reported: ${a.secondary_metrics.map((m) => words(m)).join(", ") || "nothing else"}.`}
          legend={[
            { label: "Step runs (baseline)", swatch: "bg-foreground/70" },
            { label: "Step runs (compared)", swatch: "bg-sky-500/75" },
            { label: "Step skipped", swatch: "bg-muted" },
          ]}
        >
          <MatrixHeat protocol={protocol} />
        </Figure>
      )}
      {protocol.if_then?.length ? (
        <Figure
          n="4b"
          title="What code does when an analysis cannot run as planned."
          caption="Fixed now, before any result, so a failure is never handled after seeing what it does to the conclusion."
        >
          <IfThenFigure rules={protocol.if_then} />
        </Figure>
      ) : null}
    </div>
  );
}

/* ---- step 5: the rule on a number line, where the margin comes from, the forecast --------------------------- */

const BASIS: Record<string, string> = {
  literature: "From published effects",
  practical: "What a user acts on",
  resource: "What the data can detect",
  convention: "A named convention",
};

const MARGIN: Record<Margin["kind"], { label: string; tone: string }> = {
  literature_low: { label: "Published, low", tone: "bg-violet-400" },
  literature_high: { label: "Published, high", tone: "bg-violet-600" },
  suggested: { label: "Suggested by the hypothesis stage", tone: "bg-sky-500" },
  researcher: { label: "Yours", tone: "bg-amber-500" },
  detectable: { label: "Smallest this design detects", tone: "bg-foreground/70" },
};

export function RuleScene({ protocol }: { protocol: Protocol }) {
  const d = protocol.decisions;
  const margins = protocol.margins ?? [];
  return (
    <div className="flex flex-col gap-6">
      <Figure
        n={5}
        title="The decision rule: where the 95% interval of the difference falls decides the conclusion."
        caption={[protocol.analysis.rule.text, protocol.analysis.rule.family].filter(Boolean).join(" ")}
        legend={margins.map((m) => ({
          label: `${MARGIN[m.kind].label}: ${Number(m.value.toPrecision(3))}`,
          swatch: MARGIN[m.kind].tone,
        }))}
      >
        <RuleFigure protocol={protocol} />
      </Figure>
      <Rise index={1} className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,14rem)]">
        <section className="flex flex-col gap-1 rounded-2xl bg-muted/40 p-4">
          <span className="text-muted-foreground text-xs">Where the smallest difference comes from</span>
          {d.sesoi_unknown ? (
            <span className="text-sm">You answered "I don't know": the result is reported as an interval only.</span>
          ) : (
            <span className="text-sm">
              <b className="font-medium">{d.sesoi_basis ? BASIS[d.sesoi_basis] : "Not stated yet"}</b>
              {d.sesoi_source ? ` · ${d.sesoi_source}` : ""}
            </span>
          )}
        </section>
        <section className="flex flex-col gap-0.5 rounded-2xl bg-muted/40 p-4">
          <span className="text-muted-foreground text-xs">Your forecast</span>
          <span className="font-semibold text-3xl tabular-nums">
            {d.forecast != null ? `${Math.round(d.forecast * 100)}%` : "–"}
          </span>
        </section>
      </Rise>
    </div>
  );
}

/* ---- step 6: the diagnosis as a power curve ---------------------------------------------------------------- */

const POWER_CHART = {
  power: { label: "Interval excludes zero", color: "var(--color-sky-600)" },
  meaningful: { label: "Meaningful", color: "var(--color-emerald-600)" },
  equivalent: { label: "Practically equivalent", color: "var(--color-violet-500)" },
} satisfies ChartConfig;

const POWER_SWATCH: Record<string, string> = {
  power: "bg-sky-600",
  meaningful: "bg-emerald-600",
  equivalent: "bg-violet-500",
};

function pct(value: number | null | undefined): string {
  return value == null ? "–" : `${Math.round(value * 100)}%`;
}

function countsText(inputs: Record<string, unknown>): string {
  const { n_a: a, n_b: b, sd, pooled_share: share } = inputs;
  if (typeof a !== "number" || typeof b !== "number") return "";
  let spread = "";
  if (typeof sd === "number") spread = `, outcome SD ${sd.toPrecision(3)}`;
  else if (typeof share === "number") spread = `, ${pct(share)} with the outcome overall`;
  return ` Computed from ${a} and ${b} rows in the two groups${spread}.`;
}

export function DiagnosisScene({
  protocol,
  running = false,
  onDryRun,
}: {
  protocol: Protocol;
  /** The dry run that tells it is under way. */
  running?: boolean;
  onDryRun?: () => void;
}) {
  const g = protocol.diagnosis;
  if (!g) return <Pending>This plan was written under ed-1.1, which has no diagnosis step.</Pending>;
  if (g.method === "not_applicable") return <Pending>{g.note}</Pending>;
  if (g.method === "pending")
    return (
      <div className="flex flex-col items-start gap-3 rounded-xl bg-muted/40 p-5 text-sm">
        <span className="font-medium">Can the test see the difference?</span>
        <p className="max-w-[64ch] text-muted-foreground">
          {running
            ? "The dry run is under way. What it tells about the chance to see the difference shows here."
            : "Not known yet. The dry run works it out where it can, from how much the folds differ."}
        </p>
        {onDryRun && (
          <Button size="sm" variant="outline" onClick={onDryRun}>
            Go to the dry run
            <ArrowRight data-icon="inline-end" />
          </Button>
        )}
      </div>
    );
  // nothing was estimated: three dashes and an empty chart would say less than the reason
  if (!g.curve.length && g.detectable == null && g.power_at_sesoi == null)
    return (
      <div className="flex flex-col gap-1.5 rounded-xl bg-muted/40 p-5 text-sm">
        <span className="font-medium">The chance to find the effect is not known before the run</span>
        <p className="max-w-[72ch] text-muted-foreground">
          {g.note.replace(/^Power is not estimated: (\w)/, (_, first: string) => first.toUpperCase())}
        </p>
      </div>
    );
  const sesoi = protocol.analysis.rule.sesoi;
  const band = g.band ?? [];
  const data = g.curve.map((p, i) => ({
    margin: Number(p.margin.toPrecision(3)),
    power: p.power,
    meaningful: p.meaningful,
    equivalent: p.equivalent,
    ...(band[i] ? { low: band[i].power, range: [band[i].power, p.power] as [number, number] } : {}),
  }));
  let verdict = sesoi == null ? "No smallest difference to judge by. " : "";
  if (g.adequate != null || (sesoi != null && g.power_at_sesoi != null))
    verdict = tooWeak(g) ? "Low power. " : "Enough power. ";
  const lowAt = g.power_at_sesoi_low;
  const counts = countsText(g.inputs);
  const powerText =
    lowAt != null && lowAt !== g.power_at_sesoi ? `${pct(lowAt)}–${pct(g.power_at_sesoi)}` : pct(g.power_at_sesoi);
  return (
    <div className="flex flex-col gap-6">
      <Rise className="grid gap-4 sm:grid-cols-3">
        <Stat label="Smallest effect found 80% of the time" value={g.detectable?.toPrecision(3) ?? "–"} />
        {sesoi != null ? (
          <>
            <Stat
              label={`Power at your margin (${sesoi})${band.length ? ", as a band" : ""}`}
              value={powerText}
              tone={tooWeak(g) ? "text-amber-700 dark:text-amber-300" : undefined}
            />
            <Stat label="Chance of 'equivalent' if there is no difference" value={pct(g.equivalence_at_zero)} />
          </>
        ) : (
          <p className="self-center text-muted-foreground text-sm sm:col-span-2">
            No smallest difference that matters yet: set one in step 5 to read the power at it and the chance of calling
            the two practically equivalent.
          </p>
        )}
      </Rise>
      <Figure
        n={6}
        title="Operating characteristics: the chance of each conclusion, by the true difference."
        caption={`${verdict}${g.note}${counts} Alpha ${g.alpha}${g.se == null ? "" : `; standard error ${g.se.toPrecision(3)}`}.${band.length ? " The shaded band runs from the twin's spread (solid) to a spread 1.5 times larger (dashed)." : ""}`}
        legend={Object.entries(POWER_CHART)
          .filter(([k]) => k === "power" || sesoi != null)
          .map(([k, v]) => ({ label: v.label, swatch: POWER_SWATCH[k] }))}
      >
        <div className="p-3 sm:p-4">
          <ChartContainer config={POWER_CHART} className="h-64 w-full">
            <ComposedChart data={data} margin={{ left: 0, right: 16, top: 12, bottom: 4 }}>
              <CartesianGrid vertical={false} strokeDasharray="3 3" />
              <XAxis dataKey="margin" tickLine={false} axisLine={false} fontSize={11} />
              <YAxis
                domain={[0, 1]}
                ticks={[0, 0.25, 0.5, 0.8, 1]}
                tickFormatter={(v: number) => `${Math.round(v * 100)}%`}
                tickLine={false}
                axisLine={false}
                width={40}
                fontSize={11}
              />
              <ChartTooltip content={<ChartTooltipContent />} />
              <ReferenceLine y={0.8} stroke="var(--color-foreground)" strokeOpacity={0.35} strokeDasharray="4 4" />
              {sesoi != null && (
                <ReferenceLine
                  x={Number(sesoi.toPrecision(3))}
                  stroke="var(--color-amber-500)"
                  label={{ value: "your margin", position: "insideTopRight", fontSize: 11 }}
                />
              )}
              {band.length > 0 && (
                <Area
                  dataKey="range"
                  type="monotone"
                  stroke="none"
                  fill="var(--color-power)"
                  fillOpacity={0.14}
                  isAnimationActive={false}
                />
              )}
              {band.length > 0 && (
                <Line
                  dataKey="low"
                  type="monotone"
                  stroke="var(--color-power)"
                  strokeWidth={1.5}
                  strokeDasharray="3 3"
                  dot={false}
                />
              )}
              <Line dataKey="power" type="monotone" stroke="var(--color-power)" strokeWidth={2} dot={false} />
              {sesoi != null && (
                <>
                  <Line
                    dataKey="meaningful"
                    type="monotone"
                    stroke="var(--color-meaningful)"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    dataKey="equivalent"
                    type="monotone"
                    stroke="var(--color-equivalent)"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    dot={false}
                  />
                </>
              )}
            </ComposedChart>
          </ChartContainer>
        </div>
      </Figure>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className={cn("font-heading text-4xl tabular-nums tracking-tight", tone)}>{value}</span>
      <span className="text-muted-foreground text-xs leading-snug">{label}</span>
    </div>
  );
}

/* ---- step 7: robustness checks as switches, and the rivals ------------------------------------------------- */

const SOURCE: Record<Fork["source"], string> = {
  standard: "Standard",
  limitation: "Data limit",
  rival: "Rival",
  data_stage: "Data stage",
};

export function RobustnessScene({
  protocol,
  decisions,
  editable,
  onChange,
}: {
  protocol: Protocol;
  decisions: Decisions;
  editable: boolean;
  onChange(forksOff: { id: string; reason: string }[]): void;
}) {
  const forks = protocol.forks ?? [];
  const off = decisions.forks_off ?? [];
  const reasonOf = (id: string) => off.find((x) => x.id === id)?.reason;
  const set = (id: string, keep: boolean) =>
    onChange(keep ? off.filter((x) => x.id !== id) : [...off.filter((x) => x.id !== id), { id, reason: "" }]);
  const kept = forks.filter((f) => reasonOf(f.id) === undefined).length;
  return (
    <div className="flex flex-col gap-6">
      <Figure
        n={7}
        title="The specification matrix: the main analysis and each reasonable alternative run beside it."
        caption={`${kept} of ${forks.length} alternatives are kept. Each changes one choice of the main analysis; a conclusion that holds across them does not depend on that choice.`}
      >
        <SpecMatrix forks={forks} />
      </Figure>
      <Rise index={1}>
        <ul className="flex flex-col divide-y rounded-xl bg-card ring-1 ring-foreground/10">
          {forks.map((f) => {
            const reason = reasonOf(f.id);
            const on = reason === undefined;
            return (
              <li key={f.id} className="flex flex-col gap-2 px-4 py-3">
                <div className="flex items-start gap-3">
                  <Switch
                    checked={on}
                    disabled={!editable}
                    onCheckedChange={(v) => set(f.id, v)}
                    aria-label={`Run ${f.name}`}
                    className="mt-0.5"
                  />
                  <div className={cn("min-w-0 flex-1", !on && "opacity-60")}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-sm">{f.name[0].toUpperCase() + f.name.slice(1)}</span>
                      <Badge variant="outline">{SOURCE[f.source]}</Badge>
                    </div>
                    <p className="text-sm">{f.change}</p>
                    <p className="text-muted-foreground text-xs">{f.why}</p>
                  </div>
                </div>
                {!on && (
                  <Input
                    aria-label={`Why ${f.name} is left out`}
                    placeholder="Why it is left out (at least 10 characters)"
                    value={reason ?? ""}
                    disabled={!editable}
                    onChange={(e) => onChange(off.map((x) => (x.id === f.id ? { ...x, reason: e.target.value } : x)))}
                    className="ml-12 w-auto"
                  />
                )}
              </li>
            );
          })}
        </ul>
      </Rise>
      <Rise index={2} className="flex flex-col gap-2">
        <h3 className="font-medium text-sm">Rival explanations</h3>
        {protocol.rivals?.length ? (
          <ul className="grid gap-3 md:grid-cols-2">
            {protocol.rivals.map((r) => (
              <li key={r.statement} className="flex flex-col gap-1.5 rounded-xl bg-muted/40 p-4">
                <span className="text-sm">{r.statement}</span>
                <span
                  className={cn(
                    "flex items-center gap-1.5 text-xs",
                    r.testable ? "text-emerald-700 dark:text-emerald-300" : "text-amber-800 dark:text-amber-300",
                  )}
                >
                  {r.testable ? (
                    <ShieldCheck className="size-3.5" aria-hidden />
                  ) : (
                    <Lock className="size-3.5" aria-hidden />
                  )}
                  {r.how}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground text-sm">The hypothesis stage named no rival explanation.</p>
        )}
      </Rise>
    </div>
  );
}

export type { Diagnosis, Estimand };
