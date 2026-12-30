"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { ArrowRight, Check, CircleAlert, Pencil, RotateCw } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { ThinkingOrb } from "thinking-orbs";

import { SelectField } from "@/components/select-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import type { Decisions, Design, Protocol, StudyRecordItem } from "@/lib/api/services/fetch-design";

import { PART_SECTION, type SectionKey } from "./decision-sections";
import type { DecisionsStep, Draft } from "./design-decisions";
import { InputCard } from "./design-journey";
import { plainCodes, words } from "./design-labels";
import { FamilyCard, FigurePlanList, ReadingsTable } from "./design-reading";
import {
  AnalysisScene,
  ColumnsScene,
  DiagnosisScene,
  EstimandScene,
  RobustnessScene,
  RowsScene,
  RuleScene,
} from "./design-scenes";
import {
  EstimatorCard,
  EValueFigure,
  LovePlot,
  MissingFigure,
  SizeGauge,
  SubgroupList,
  TablePlanList,
} from "./design-science";

/* A stage as the researcher watches it: the parts of the plan arrive one by one as code builds them (the study
   record streams each part), each with its figure; a part that needs the researcher stops with the decision it
   waits for, and the answer builds the plan again from there. */

type Standard = Parameters<typeof DecisionsStep>[0]["standard"];

export type BuildStep = {
  step: string;
  title: string;
  line: string;
  status: "done" | "needs_you";
  problems: { code: string; field: string; message: string; blocking: boolean }[];
  gate: { field: string; kind: string; message: string } | null;
  seq: number;
  at: string;
};

export type Build = { id: string; at: string; steps: BuildStep[]; done: boolean; trigger: string };

/** The line of a part as the plan is now. The assistant changes the plan without building it again, so the line of
    the last build may tell of an amount or a margin the plan no longer has. */
export function lineNow(step: Pick<BuildStep, "step" | "line">, protocol: Protocol | null): string {
  if (!protocol) return step.line;
  const { diagnosis: g, analysis, matrix } = protocol;
  if (step.step === "estimand") return protocol.estimand?.summary ?? step.line;
  if (step.step === "rule" && analysis.rule.sesoi != null) return `Meaningful beyond ${analysis.rule.sesoi}`;
  if (step.step === "analysis" && matrix.length === 1 && matrix[0].model.startsWith("registered:"))
    return `One estimate: ${words(analysis.primary_metric).toLowerCase()}`;
  if (step.step === "power" && g && g.method !== "pending") {
    if (g.power_at_sesoi != null) return `Power ${Math.round(g.power_at_sesoi * 100)}% at the margin`;
    if (g.detectable != null) return `Detects ${g.detectable.toPrecision(3)}`;
  }
  return step.line;
}

/** The builds of a design's plan, oldest first, each with its parts in the order code built them. */
export function buildsOf(records: StudyRecordItem[], designId: string): Build[] {
  const builds = new Map<string, Build>();
  for (const r of records) {
    if (r.object_id !== designId) continue;
    const id = String(r.payload.build_id ?? "");
    if (r.kind === "design.build_started") {
      builds.set(id, { id, at: r.created_at, steps: [], done: false, trigger: String(r.payload.trigger ?? "") });
    } else if (r.kind === "design.build_step") {
      const b = builds.get(id);
      if (b) b.steps.push({ ...(r.payload as unknown as BuildStep), seq: r.seq, at: r.created_at });
    } else if (r.kind === "design.built") {
      const b = builds.get(id);
      if (b) b.done = true;
    }
  }
  return [...builds.values()];
}

const SPRING = { type: "spring", stiffness: 260, damping: 30 } as const;

/** Reveal the parts of a fresh build one by one; a build read from history shows at once. */
function usePaced(build: Build | undefined, still: boolean | null) {
  const [shown, setShown] = useState(() =>
    build && !still && build.trigger === "made" && Date.now() - new Date(build.at).getTime() < 20_000
      ? 0
      : (build?.steps.length ?? 0),
  );
  const last = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!build) return;
    // only the first build of a new design is revealed part by part; a build again shows at once and marks
    // what changed, so the page never empties under the researcher
    const fresh = Date.now() - new Date(build.at).getTime() < 20_000 && build.trigger === "made";
    if (build.id === last.current || still || !fresh) {
      last.current = build.id;
      setShown(build.steps.length);
      return;
    }
    last.current = build.id;
    setShown(0);
    let n = 0;
    const timer = window.setInterval(() => {
      n += 1;
      setShown(n);
      if (n >= build.steps.length) window.clearInterval(timer);
    }, 260);
    return () => window.clearInterval(timer);
  }, [build, still]);
  return Math.min(shown, build?.steps.length ?? 0);
}

/* ---- the decisions a part waits for ------------------------------------------------------------------------- */

const MECHANISMS = [
  {
    value: "mcar",
    label: "Completely at random",
    hint: "Nothing about the row explains it (a page lost, a sensor down).",
  },
  {
    value: "mar",
    label: "At random, given other columns",
    hint: "Other columns explain it (older clients skip the question).",
  },
  {
    value: "mnar",
    label: "Because of the missing value itself",
    hint: "The value explains it (low earners hide their income).",
  },
] as const;

export function MechanismForm({ draft, set }: { draft: Draft; set(patch: Partial<Decisions>): void }) {
  const d = draft.decisions;
  return (
    <div className="flex flex-col gap-3">
      <RadioGroup
        aria-label="Why values are missing"
        value={d.missing_mechanism ?? ""}
        onValueChange={(value) => set({ missing_mechanism: value as Decisions["missing_mechanism"] })}
        className="md:grid-cols-3"
      >
        {MECHANISMS.map((m) => (
          <label
            key={m.value}
            htmlFor={`missing-${m.value}`}
            className={cn(
              "flex cursor-pointer flex-col gap-1 rounded-xl p-3 ring-1 transition-colors",
              d.missing_mechanism === m.value
                ? "bg-foreground/[0.04] ring-foreground/50"
                : "ring-foreground/10 hover:bg-muted/50",
            )}
          >
            <span className="flex items-center gap-2 font-medium text-sm">
              <RadioGroupItem id={`missing-${m.value}`} value={m.value} />
              {m.label}
            </span>
            <span className="text-muted-foreground text-xs leading-relaxed">{m.hint}</span>
          </label>
        ))}
      </RadioGroup>
      <Textarea
        value={d.missing_reason ?? ""}
        onChange={(e) => set({ missing_reason: e.target.value })}
        placeholder="What makes you think so? (how the data were collected, who skipped what)"
        className="min-h-16"
        maxLength={1200}
      />
    </div>
  );
}

export function SubgroupForm({
  design,
  draft,
  set,
}: {
  design: Design;
  draft: Draft;
  set(patch: Partial<Decisions>): void;
}) {
  const list = draft.decisions.subgroups ?? [];
  // a subgroup has no id of its own: each row keeps one while the researcher types
  const [ids, setIds] = useState<string[]>(() => list.map(() => crypto.randomUUID()));
  const usable = design.data.columns.filter(
    (c) => c.name !== design.data.outcome && !c.forbidden && !c.measured_after_outcome && !c.timing_open,
  );
  const update = (i: number, patch: Partial<(typeof list)[number]>) =>
    set({ subgroups: list.map((g, j) => (j === i ? { ...g, ...patch } : g)) });
  return (
    <div className="flex flex-col gap-3">
      {list.map((g, i) => (
        <div
          key={ids[i] ?? g.column}
          className="grid gap-2 rounded-xl bg-muted/40 p-3 md:grid-cols-[12rem_minmax(0,1fr)]"
        >
          <SelectField
            aria-label="Subgroup column"
            value={g.column}
            options={usable.map((c) => ({ value: c.name, label: c.name }))}
            onChange={(column) => update(i, { column })}
          />
          <Input
            aria-label="Why the effect may differ"
            value={g.reason}
            onChange={(e) => update(i, { reason: e.target.value })}
            placeholder="Why the effect may differ in it"
          />
          <Input
            aria-label="Which way"
            className="md:col-start-2"
            value={g.direction ?? ""}
            onChange={(e) => update(i, { direction: e.target.value })}
            placeholder="Which way (e.g. larger for older clients)"
          />
          <Button
            size="sm"
            variant="ghost"
            className="w-fit md:col-start-2"
            onClick={() => {
              setIds((x) => x.filter((_, j) => j !== i));
              set({ subgroups: list.filter((_, j) => j !== i) });
            }}
          >
            Remove
          </Button>
        </div>
      ))}
      {list.length < 3 && usable.length > 0 && (
        <Button
          size="sm"
          variant="outline"
          className="w-fit"
          onClick={() => {
            setIds((x) => [...x, crypto.randomUUID()]);
            set({ subgroups: [...list, { column: usable[0].name, reason: "", direction: "" }] });
          }}
        >
          Add a subgroup
        </Button>
      )}
    </div>
  );
}

/* ---- one part of the plan, with its figure ------------------------------------------------------------------ */

function figureFor(
  key: string,
  design: Design,
  protocol: Protocol,
  standard: Standard,
  extra: { projectId: string; workspaceId: string; editable: boolean },
): ReactNode {
  const groups: [string, string] = [
    protocol.decisions.groups?.a_label ?? "Side A",
    protocol.decisions.groups?.b_label ?? "Side B",
  ];
  switch (key) {
    case "inputs":
      return <InputCard design={design} />;
    case "estimand":
      return <EstimandScene design={design} protocol={protocol} standard={standard} />;
    case "variables":
      return <ColumnsScene design={design} protocol={protocol} />;
    case "missing":
      return protocol.missing ? <MissingFigure plan={protocol.missing} n="2b" /> : null;
    case "balance":
      return protocol.balance ? <LovePlot balance={protocol.balance} n="2c" labels={groups} /> : null;
    case "rows":
      return <RowsScene design={design} protocol={protocol} />;
    case "analysis":
      return (
        <div className="flex flex-col gap-5">
          {protocol.estimator && <EstimatorCard estimator={protocol.estimator} />}
          <AnalysisScene protocol={protocol} />
        </div>
      );
    case "rule":
      return (
        <div className="flex flex-col gap-5">
          <RuleScene protocol={protocol} />
          <ReadingsTable protocol={protocol} />
          {design.family && (
            <FamilyCard
              projectId={extra.projectId}
              workspaceId={extra.workspaceId}
              design={design}
              editable={extra.editable}
            />
          )}
        </div>
      );
    case "power":
      return (
        <div className="flex flex-col gap-5">
          <DiagnosisScene protocol={protocol} />
          {protocol.sample_size && <SizeGauge size={protocol.sample_size} n="R" />}
        </div>
      );
    case "robustness":
      return (
        <div className="flex flex-col gap-5">
          <RobustnessScene
            protocol={protocol}
            decisions={protocol.decisions}
            editable={false}
            onChange={() => undefined}
          />
          {protocol.e_value && <EValueFigure plan={protocol.e_value} sesoi={protocol.analysis.rule.sesoi} n="E" />}
          {protocol.subgroups && <SubgroupList plan={protocol.subgroups} />}
        </div>
      );
    case "report":
      return (
        <div className="flex flex-col gap-5">
          <FigurePlanList figures={protocol.figures ?? []} />
          <TablePlanList tables={protocol.tables ?? []} />
        </div>
      );
    default:
      return null;
  }
}

function StepCard({
  index,
  step,
  children,
  gate,
  changed,
  onChange,
}: {
  index: number;
  step: BuildStep;
  children: ReactNode;
  gate: ReactNode;
  changed?: string | null;
  /** Absent when nothing of this part can be changed, or not by this person. */
  onChange?: () => void;
}) {
  const still = useReducedMotion();
  const needs = step.status === "needs_you";
  return (
    <motion.article
      id={`part-${step.step}`}
      initial={still ? false : { opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={SPRING}
      className={cn(
        "flex scroll-mt-4 flex-col gap-4 rounded-2xl bg-card p-4 ring-1 sm:p-5",
        needs ? "ring-amber-500/50" : "ring-foreground/10",
      )}
    >
      <header className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <span
          className={cn(
            "grid size-7 shrink-0 place-items-center rounded-full font-semibold text-xs tabular-nums",
            needs ? "bg-amber-500 text-white" : "bg-foreground text-background",
          )}
        >
          {needs ? "!" : <Check className="size-3.5" strokeWidth={3} aria-hidden />}
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <h3 className="font-semibold text-base tracking-tight">
            <span className="mr-1.5 text-muted-foreground tabular-nums">{index}.</span>
            {step.title}
          </h3>
          <p className="text-muted-foreground text-sm">{plainCodes(step.line)}</p>
        </div>
        {changed && (
          <span
            className="rounded-full bg-sky-500/12 px-2 py-0.5 text-sky-800 text-xs dark:text-sky-200"
            title={`Was: ${changed}`}
          >
            Changed
          </span>
        )}
        {step.problems.filter((p) => !p.blocking && !step.gate).length > 0 && (
          <span className="rounded-full bg-sky-500/12 px-2 py-0.5 text-sky-800 text-xs dark:text-sky-200">
            {step.problems.length} note{step.problems.length === 1 ? "" : "s"}
          </span>
        )}
        {onChange && (
          <Button
            size="sm"
            variant="ghost"
            className="-my-0.5 text-muted-foreground"
            aria-label={`Change: ${step.title}`}
            onClick={onChange}
          >
            <Pencil data-icon="inline-start" />
            Change
          </Button>
        )}
      </header>
      {gate}
      {step.problems.length > 0 && !step.gate && (
        <ul className="flex flex-col gap-1 text-sm">
          {step.problems.map((p) => (
            <li key={`${p.code}-${p.field}`} className="text-sky-900 dark:text-sky-200">
              {p.message}
            </li>
          ))}
        </ul>
      )}
      {children}
    </motion.article>
  );
}

/** Stage 1: the plan built part by part, each part with its figure, stopping where it needs the researcher. */
export function BuildStream({
  projectId,
  workspaceId,
  design,
  protocol,
  standard,
  records,
  editable,
  onDecide,
  deciding,
  onReview,
  onChange,
  onRevealed,
}: {
  projectId: string;
  workspaceId: string;
  design: Design;
  protocol: Protocol;
  standard: Standard;
  records: StudyRecordItem[];
  editable: boolean;
  onDecide(decisions: Decisions): void;
  deciding: boolean;
  /** Open the gate of a decision. */
  onReview(field: string): void;
  /** Change what a part of the plan already holds. */
  onChange(section: SectionKey): void;
  /** A complete build is on screen in full. */
  onRevealed(): void;
}) {
  const still = useReducedMotion();
  const builds = useMemo(() => buildsOf(records, design.id), [records, design.id]);
  const build = builds.at(-1);
  const shown = usePaced(build, still);
  const whole = Boolean(build?.done) && shown >= (build?.steps.length ?? 0);
  useEffect(() => {
    if (whole) onRevealed();
  }, [whole, onRevealed]);
  if (!build) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-muted/40 px-5 py-4 text-sm">
        <span className="text-muted-foreground">This plan has not been built part by part yet.</span>
        {editable && design.decisions && (
          <Button
            size="sm"
            className="ml-auto"
            disabled={deciding}
            onClick={() => onDecide(design.decisions as Decisions)}
          >
            {deciding ? "Building…" : "Build the plan"}
          </Button>
        )}
      </div>
    );
  }
  const steps = build.steps.slice(0, shown);
  const next = build.steps[shown];
  const before = builds.length > 1 ? new Map(builds[builds.length - 2].steps.map((x) => [x.step, x.line])) : null;
  return (
    <div className="flex flex-col gap-4">
      {steps.map((st, i) => {
        const section = PART_SECTION[st.step];
        return (
          <StepCard
            key={`${build.id}-${st.step}`}
            index={i + 1}
            step={{ ...st, line: lineNow(st, protocol) }}
            changed={before?.has(st.step) && before.get(st.step) !== st.line ? before.get(st.step) : null}
            onChange={editable && section && !st.gate ? () => onChange(section) : undefined}
            gate={
              st.gate && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-amber-500/[0.07] px-4 py-3 ring-1 ring-amber-500/40">
                  <CircleAlert className="size-4 shrink-0 text-amber-600" aria-hidden />
                  <span className="min-w-0 flex-1 basis-48 text-sm">{st.gate.message}</span>
                  {editable && (
                    <Button size="sm" onClick={() => st.gate && onReview(st.gate.field)}>
                      Review decision
                    </Button>
                  )}
                </div>
              )
            }
          >
            {figureFor(st.step, design, protocol, standard, { projectId, workspaceId, editable })}
          </StepCard>
        );
      })}
      {next && (
        <div className="flex items-center gap-3 rounded-2xl bg-muted/40 px-5 py-4 text-sm">
          <ThinkingOrb state="shaping" size={20} aria-label="Code is building" />
          <span className="text-muted-foreground">
            Building {shown + 1} of {build.steps.length}: {next.title}
          </span>
        </div>
      )}
      {editable && shown >= build.steps.length && (
        <Button variant="outline" className="w-fit" onClick={() => onReview("subgroups")}>
          {design.decisions?.subgroups?.length ? "Change the subgroups" : "Declare a subgroup before any result"}
        </Button>
      )}
    </div>
  );
}

/* ---- what a change did to the plan -------------------------------------------------------------------------- */

/** The parts whose line changed between the last two builds: what a decision or a used proposal did. */
export function BuildDiff({ records, designId }: { records: StudyRecordItem[]; designId: string }) {
  const builds = buildsOf(records, designId).filter((b) => b.done);
  if (builds.length < 2) return null;
  const [before, after] = builds.slice(-2);
  const old = new Map(before.steps.map((s) => [s.step, s]));
  const changed = after.steps.filter((s) => old.get(s.step)?.line !== s.line || old.get(s.step)?.status !== s.status);
  if (!changed.length) return null;
  return (
    <section
      aria-label="What the last change did"
      className="flex flex-col gap-2 rounded-2xl bg-card p-5 ring-1 ring-foreground/10"
    >
      <h3 className="font-semibold text-sm">What the last change did to the plan</h3>
      <ul className="flex flex-col">
        {changed.map((s) => {
          const was = old.get(s.step);
          return (
            <li
              key={s.step}
              className="grid gap-x-3 border-b py-2 text-sm last:border-0 sm:grid-cols-[12rem_minmax(0,1fr)]"
            >
              <span className="font-medium">{s.title}</span>
              <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                {was && <span className="text-muted-foreground line-through">{plainCodes(was.line)}</span>}
                <ArrowRight className="size-3.5 shrink-0 text-sky-700" aria-hidden />
                <span className="font-medium text-sky-800 dark:text-sky-300">{plainCodes(s.line)}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ---- agents at work ----------------------------------------------------------------------------------------- */

type Lane = { role: "assistant" | "critic"; label: string; calls: { id: string; title: string; done: boolean }[] };

/** The turns of the agents since ``sinceSeq``: each agent's calls as they make them. */
export function lanesOf(records: StudyRecordItem[], sinceSeq: number): Lane[] {
  const roleOf = new Map<string, "assistant" | "critic">();
  const lanes: Record<"assistant" | "critic", Lane> = {
    assistant: { role: "assistant", label: "Methodologist", calls: [] },
    critic: { role: "critic", label: "Skeptic", calls: [] },
  };
  const finished = new Set(records.filter((r) => r.kind === "tool.finished").map((r) => String(r.payload.call_id)));
  for (const r of records) {
    if (r.seq <= sinceSeq) continue;
    if (r.kind === "turn.started") {
      const text = String(r.payload.text ?? "");
      if (text.startsWith("About the design")) continue; // the researcher's own assistant
      roleOf.set(String(r.payload.turn_id), r.payload.role === "critic" ? "critic" : "assistant");
    } else if (r.kind === "tool.started") {
      const role = roleOf.get(String(r.payload.turn_id));
      if (!role) continue;
      const id = String(r.payload.call_id);
      lanes[role].calls.push({
        id,
        title: String(r.payload.title ?? r.payload.tool ?? "A call"),
        done: finished.has(id),
      });
    }
  }
  return [lanes.assistant, lanes.critic];
}

export function AgentsAtWork({
  records,
  sinceSeq,
  working,
  labels,
}: {
  records: StudyRecordItem[];
  sinceSeq: number;
  working: boolean;
  labels?: { assistant: string; critic: string };
}) {
  const lanes = lanesOf(records, sinceSeq);
  return (
    <section aria-label="Agents at work" className="grid gap-3 md:grid-cols-2">
      {lanes.map((lane) => {
        const label = labels?.[lane.role] ?? lane.label;
        return (
          <div key={lane.role} className="flex flex-col gap-2 rounded-2xl bg-card p-4 ring-1 ring-foreground/10">
            <div className="flex items-center gap-2">
              <ThinkingOrb
                state={working ? "working" : "breathing"}
                size={20}
                aria-label={`${label} ${working ? "at work" : "done"}`}
              />
              <span className="font-medium text-sm">{label}</span>
              <span className="ml-auto text-muted-foreground text-xs">
                {lane.calls.length} call{lane.calls.length === 1 ? "" : "s"}
              </span>
            </div>
            <ol className="flex flex-col gap-1">
              {lane.calls.slice(-8).map((c) => (
                <motion.li
                  key={c.id}
                  initial={{ opacity: 0, x: -6 }}
                  animate={{ opacity: 1, x: 0 }}
                  className="flex items-center gap-2 text-sm"
                >
                  {c.done ? (
                    <Check className="size-3.5 shrink-0 text-emerald-600" aria-hidden />
                  ) : (
                    <RotateCw className="size-3.5 shrink-0 animate-spin text-sky-600" aria-hidden />
                  )}
                  <span className="min-w-0 truncate">{c.title}</span>
                </motion.li>
              ))}
              {lane.calls.length === 0 && (
                <li className="text-muted-foreground text-sm">{working ? "Reading the plan…" : "No call."}</li>
              )}
            </ol>
          </div>
        );
      })}
    </section>
  );
}

/* ---- the dry run, stage by stage ---------------------------------------------------------------------------- */

const DRY_STAGES: Record<string, string> = {
  data: "Build the twin of the data",
  sandbox: "Open the sandbox",
  harness: "Fit the analysis on the training rows",
  scorer: "Score in a separate process",
  rehearsal: "Rehearse the final test",
  program: "Run the program Execution will run",
};

export function DryRunStream({ records, designId }: { records: StudyRecordItem[]; designId: string }) {
  const mine = records.filter((r) => r.object_id === designId);
  const started = mine.filter((r) => r.kind === "design.dry_run_started").at(-1);
  if (!started) return null;
  const job = String(started.payload.job_id ?? "");
  const steps = mine.filter((r) => r.kind === "design.dry_run_step" && String(r.payload.job_id) === job);
  const done = mine.find((r) => r.kind === "design.dry_run" && String(r.payload.job_id) === job);
  const t0 = new Date(started.created_at).getTime();
  return (
    <section
      aria-label="The dry run as it runs"
      className="flex flex-col gap-2 rounded-2xl bg-card p-5 ring-1 ring-foreground/10"
    >
      <h3 className="font-semibold text-sm">The dry run as it ran</h3>
      <ol className="flex flex-col">
        {steps.map((r, i) => (
          <motion.li
            key={r.seq}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="grid grid-cols-[3rem_1.25rem_minmax(0,1fr)] gap-x-2 border-b py-2 text-sm last:border-0"
          >
            <span className="text-muted-foreground text-xs tabular-nums">
              +{((new Date(r.created_at).getTime() - t0) / 1000).toFixed(1)}s
            </span>
            {i < steps.length - 1 || done ? (
              <Check className="mt-0.5 size-3.5 text-emerald-600" aria-hidden />
            ) : (
              <RotateCw className="mt-0.5 size-3.5 animate-spin text-sky-600" aria-hidden />
            )}
            <span className="min-w-0">
              <span className="font-medium">{DRY_STAGES[String(r.payload.step)] ?? String(r.payload.step)}</span>
              <span className="block text-muted-foreground text-xs">{String(r.payload.summary ?? "")}</span>
            </span>
          </motion.li>
        ))}
        {!done && steps.length === 0 && <li className="py-2 text-muted-foreground text-sm">Starting…</li>}
      </ol>
    </section>
  );
}

/** On a later stage: the plan still waits for a decision of stage 1, and where. */
export function WaitingDecision({
  records,
  designId,
  onGo,
  onReview,
}: {
  records: StudyRecordItem[];
  designId: string;
  onGo(part: string): void;
  /** Open the gate here; not given to someone who may not change the design. */
  onReview?: (field: string) => void;
}) {
  const build = buildsOf(records, designId).at(-1);
  const waiting = build?.steps.filter((s) => s.status === "needs_you") ?? [];
  if (!waiting.length) return null;
  const first = waiting[0];
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-amber-500/[0.08] px-5 py-4 text-sm ring-1 ring-amber-500/40">
      <CircleAlert className="size-4 shrink-0 text-amber-600" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="font-medium">The plan waits for your decision</span>
        {waiting.length > 1 ? ` (${waiting.length} parts)` : ""}: {first.title.toLowerCase()}.{" "}
        <span className="text-muted-foreground">{first.gate?.message}</span>
      </span>
      <Button size="sm" onClick={() => (onReview && first.gate ? onReview(first.gate.field) : onGo(first.step))}>
        {onReview ? "Review decision" : "See it"}
        <ArrowRight data-icon="inline-end" />
      </Button>
    </div>
  );
}
