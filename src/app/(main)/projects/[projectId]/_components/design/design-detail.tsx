"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

import Link from "next/link";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Flag,
  ListTree,
  Lock,
  PanelRight,
  RefreshCw,
  Save,
  SlidersHorizontal,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  useDesignChange,
  useDesignQuery,
  useDesignStandardQuery,
  useProjectWorkspacesQuery,
} from "@/hooks/use-design-query";
import { useWorkspaceStream } from "@/hooks/use-workspace-stream";
import { designKeys } from "@/lib/api/query-keys";
import { type AskScreen, type Decisions, type Design, fetchDesign } from "@/lib/api/services/fetch-design";

import { RunStarter } from "../run-starter";
import { PulseDot } from "../run-studio/run-bits";
import type { WorkspaceProps } from "../workspace-ui";
import { DesignAside, designRecords, workingActors } from "./design-aside";
import { AskContext, type Focus, questionFor } from "./design-ask";
import type { Asked } from "./design-assistant";
import { PlanBoard } from "./design-board";
import { CritiqueStep } from "./design-critique";
import { AgentCursors, aimsOf } from "./design-cursor";
import { cleaned, DecisionsStep, type Draft, draftOf, InputsStep } from "./design-decisions";
import { DryRunStep } from "./design-dry-run";
import { CHECKLIST_LEGEND, ChecklistMap, Figure } from "./design-figures";
import { QUESTION_TYPES, STATUS } from "./design-labels";
import { LockStream, SapCoverage } from "./design-lock";
import { type DesignView, firstOpen, locked, STEPS, type StepState, stageOf, stepMeta, stepState } from "./design-meta";
import { PlanPaper } from "./design-paper";
import { CheckHead, DraftHead, ImproveHead, improveEntries, ReviewHead, Timeline } from "./design-phases";
import { ValidationStep } from "./design-plan";
import { FamilyCard, FamilySwitch } from "./design-reading";
import { DiagnosisScene, RobustnessScene } from "./design-scenes";
import { DesignSidebar } from "./design-sidebar";
import { BuildDiff, BuildStream, DryRunStream, MechanismForm, SubgroupForm, WaitingDecision } from "./design-stream";
import { TeachButton, WhyButton } from "./design-teach";
import { criticTurns, fixTurns, lastStart, reviewTurns, Transcript } from "./design-transcript";

const WHY_FIELD: Partial<Record<DesignView, string>> = {
  draft: "estimand",
  improve: "analysis.rule",
  check: "diagnosis",
};

/** One group of decisions of the plan, under the part of the board it changes. */
function EditCard({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl bg-card p-4 ring-1 ring-foreground/10 sm:p-5">
      <div>
        <h3 className="font-semibold text-sm">{title}</h3>
        {note && <p className="text-muted-foreground text-xs">{note}</p>}
      </div>
      {children}
    </section>
  );
}

/** The part of a step the researcher changes, under the step's output. */
function StepEditor({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-xl bg-muted/30 p-4 sm:p-5">
      <h3 className="font-semibold text-sm">{title}</h3>
      {children}
    </section>
  );
}

export function DesignDetail({ project, canWrite, canManage, designId }: WorkspaceProps & { designId: string }) {
  const workspaces = useProjectWorkspacesQuery(project.id);
  const workspaceId = workspaces.data?.find((w) => w.kind === "design")?.id;
  const query = useDesignQuery(project.id, workspaceId, designId);
  const standard = useDesignStandardQuery(project.id, workspaceId);
  if (!workspaceId || !query.data)
    return (
      <div className="fixed inset-0 z-50 flex flex-col gap-4 bg-background p-6" aria-busy="true">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-80 w-full" />
      </div>
    );
  return (
    <DesignWorkspace
      key={query.data.id}
      projectId={project.id}
      workspaceId={workspaceId}
      design={query.data}
      standard={standard.data}
      canWrite={canWrite}
      canManage={canManage}
    />
  );
}

const STATUS_TONE: Record<Design["status"], { chip: string; dot: string }> = {
  draft: { chip: "bg-muted text-foreground/80", dot: "bg-foreground/50" },
  proposed: { chip: "bg-amber-500/15 text-amber-900 dark:text-amber-200", dot: "bg-amber-500" },
  approved: { chip: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300", dot: "bg-emerald-500" },
  rejected: { chip: "bg-rose-500/12 text-rose-800 dark:text-rose-300", dot: "bg-rose-500" },
  committed: { chip: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300", dot: "bg-emerald-500" },
  superseded: { chip: "bg-muted text-muted-foreground", dot: "bg-muted-foreground" },
};

const STATE_PILL: Record<StepState, { label: string; tone: string }> = {
  done: { label: "Done", tone: "bg-emerald-500/12 text-emerald-800 dark:text-emerald-300" },
  running: { label: "Working", tone: "bg-sky-500/12 text-sky-800 dark:text-sky-300" },
  open: { label: "Open", tone: "bg-muted text-foreground/80" },
  gate: { label: "Waiting for the Project Manager", tone: "bg-amber-500/15 text-amber-900 dark:text-amber-200" },
  waiting: { label: "Not reached", tone: "bg-muted text-muted-foreground" },
};

const ORDER = STEPS.map((x) => x.key);

/** The head of a step: its number large, its name, the one thing it is for, its state; the guide behind a button;
    and under it the eleven steps as a rail with this one lit. */
function StepHeader({
  design,
  view,
  why,
  teach,
}: {
  design: Design;
  view: DesignView;
  why?: ReactNode;
  teach?: ReactNode;
}) {
  const still = useReducedMotion();
  const meta = stepMeta(view);
  const state = stepState(design, view);
  const needsYou = state === "open" && meta.waitsFor === "you";
  const pill = needsYou ? { label: "Your turn", tone: STATE_PILL.gate.tone } : STATE_PILL[state];
  const at = ORDER.indexOf(view);
  return (
    <header className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start gap-x-5 gap-y-3">
        <span className="font-semibold text-5xl text-foreground/15 tabular-nums leading-none tracking-tighter sm:text-6xl">
          {meta.number.padStart(2, "0")}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-muted-foreground text-xs">{stageOf(view).label}</p>
          <h2 className="font-semibold text-2xl tracking-tight">{meta.label}</h2>
          <p className="mt-1 max-w-[62ch] text-muted-foreground">{meta.purpose}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className={cn("inline-flex h-7 items-center gap-1.5 rounded-full px-3 font-medium text-xs", pill.tone)}>
            {state === "done" && <Check className="size-3" aria-hidden />}
            {state === "running" && <PulseDot className="bg-sky-500" />}
            {pill.label}
          </span>
          {why}
          {teach}
        </div>
      </div>
      <div className="flex gap-1" aria-hidden>
        {ORDER.map((key, i) => (
          <span key={key} className="relative h-1 flex-1 overflow-hidden rounded-full bg-muted">
            {stepState(design, key) === "done" && <span className="absolute inset-0 bg-foreground/35" />}
            {i === at && (
              <motion.span
                layoutId="design-step-rail"
                className="absolute inset-0 bg-foreground"
                transition={still ? { duration: 0 } : { type: "spring", stiffness: 380, damping: 34 }}
              />
            )}
          </span>
        ))}
      </div>
    </header>
  );
}

/** The way to the step before and the one after, at the foot of each step. */
function StepNav({ design, view, onView }: { design: Design; view: DesignView; onView(view: DesignView): void }) {
  const at = ORDER.indexOf(view);
  const before = at > 0 ? stepMeta(ORDER[at - 1]) : null;
  const after = at < ORDER.length - 1 && !locked(design, ORDER[at + 1]) ? stepMeta(ORDER[at + 1]) : null;
  return (
    <nav aria-label="Step before and after" className="mt-4 grid grid-cols-2 gap-3">
      {before ? (
        <button type="button" onClick={() => onView(before.key)} className={STEP_LINK}>
          <span className="flex items-center gap-1 text-muted-foreground text-xs">
            <ArrowLeft className="size-3.5" aria-hidden /> Step {before.number}
          </span>
          <span className="truncate font-medium">{before.label}</span>
        </button>
      ) : (
        <span />
      )}
      {after && (
        <button type="button" onClick={() => onView(after.key)} className={cn(STEP_LINK, "items-end text-right")}>
          <span className="flex items-center gap-1 text-muted-foreground text-xs">
            Step {after.number} <ArrowRight className="size-3.5" aria-hidden />
          </span>
          <span className="truncate font-medium">{after.label}</span>
        </button>
      )}
    </nav>
  );
}

const STEP_LINK =
  "flex min-w-0 flex-col gap-0.5 rounded-2xl bg-muted/50 px-4 py-3 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring";

function Notice({
  tone = "muted",
  icon,
  children,
  action,
}: {
  tone?: "muted" | "amber" | "rose";
  icon: ReactNode;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm",
        tone === "amber" && "bg-amber-500/10",
        tone === "rose" && "bg-rose-500/10",
        tone === "muted" && "bg-muted/60",
      )}
    >
      <span className="text-muted-foreground">{icon}</span>
      <span className="min-w-0 flex-1">{children}</span>
      {action}
    </div>
  );
}

const IMPROVE_TABS = { plan: "The plan", happened: "What happened" } as const;

/** A step slides in from the side it lies on: forward from the right, back from the left. */
const SLIDE = {
  enter: (d: number) => ({ opacity: 0, x: 56 * d }),
  center: { opacity: 1, x: 0 },
  exit: (d: number) => ({ opacity: 0, x: -40 * d }),
};

function DesignWorkspace({
  projectId,
  workspaceId,
  design,
  standard,
  canWrite,
  canManage,
}: {
  projectId: string;
  workspaceId: string;
  design: Design;
  standard: Parameters<typeof DecisionsStep>[0]["standard"];
  canWrite: boolean;
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const still = useReducedMotion();
  const [view, setViewNow] = useState<DesignView>(() => firstOpen(design));
  const [direction, setDirection] = useState(1);
  const go = (next: DesignView) => {
    if (locked(design, next)) return;
    setDirection(ORDER.indexOf(next) >= ORDER.indexOf(view) ? 1 : -1);
    setViewNow(next);
  };
  const setView = go;
  const [draft, setDraft] = useState<Draft>(() => draftOf(design));
  const [returning, setReturning] = useState(false);
  const [improveTab, setImproveTab] = useState<"plan" | "happened">("plan");
  const [decisionsOpen, setDecisionsOpen] = useState(false);
  const [critiqueFrom, setCritiqueFrom] = useState(0);
  // a question asked from the page (a figure, a part, a critique item) for the assistant's tab
  const [ask, setAsk] = useState<Asked | null>(null);
  const [asideOpen, setAsideOpen] = useState(true);
  const [sheet, setSheet] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  // a locked plan changes only on purpose: the change is recorded as a design deviation (EX-ED-20)
  const [changing, setChanging] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const editable =
    canWrite && (["draft", "rejected"].includes(design.status) || (design.status === "committed" && changing));
  const protocol = design.protocol;
  const name = `"${design.title}"`;
  const latest = design.versions.at(-1);

  /** Open stage 1 on one part of the plan (a decision it waits for). */
  const goToPart = (part: string) => {
    go("draft");
    window.setTimeout(() => document.getElementById(`part-${part}`)?.scrollIntoView({ behavior: "smooth" }), 450);
  };

  /** Ask the assistant from the page: the assistant's tab opens on the answer. */
  const askFrom = (focus: Focus, text?: string) => {
    setAsk({ id: Date.now(), text: text ?? questionFor(focus), focus });
    setAsideOpen(true);
    if (window.innerWidth < 1280) setSheet(true);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the recorded decisions change
  useEffect(() => {
    setDraft(draftOf(design));
  }, [JSON.stringify(design.decisions)]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new step starts at its top
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [view]);

  const decide = useDesignChange(projectId, workspaceId, design.id, (v: Draft) =>
    fetchDesign.putDecisions(projectId, workspaceId, design.id, {
      decisions: cleaned(v.decisions),
      base_seq: design.base_seq,
      accepted: v.accepted,
    }),
  );
  const deviate = useDesignChange(projectId, workspaceId, design.id, (v: Design["deviations"]) =>
    fetchDesign.putDeviations(projectId, workspaceId, design.id, v, design.base_seq),
  );
  const state = useDesignChange(projectId, workspaceId, design.id, (text: string) =>
    fetchDesign.putStatement(projectId, workspaceId, design.id, text, design.base_seq),
  );
  const critique = useDesignChange(projectId, workspaceId, design.id, () =>
    fetchDesign.critique(projectId, workspaceId, design.id),
  );
  const answer = useDesignChange(
    projectId,
    workspaceId,
    design.id,
    (v: { id: string; resolution: "fixed" | "limit"; reason: string | null }) =>
      fetchDesign.answer(projectId, workspaceId, design.id, v.id, {
        resolution: v.resolution,
        reason: v.reason,
        base_seq: design.base_seq,
      }),
  );
  const askAgents = useDesignChange(projectId, workspaceId, design.id, (step: string) =>
    fetchDesign.reviewStep(projectId, workspaceId, design.id, step),
  );
  const verify = useDesignChange(projectId, workspaceId, design.id, () =>
    fetchDesign.verifyFixes(projectId, workspaceId, design.id),
  );
  const submit = useDesignChange(projectId, workspaceId, design.id, () =>
    fetchDesign.submit(projectId, workspaceId, design.id),
  );
  const approve = useDesignChange(projectId, workspaceId, design.id, () =>
    fetchDesign.approve(projectId, workspaceId, design.id),
  );
  const giveBack = useDesignChange(projectId, workspaceId, design.id, (reason: string) =>
    fetchDesign.giveBack(projectId, workspaceId, design.id, reason),
  );
  const refresh = useDesignChange(projectId, workspaceId, design.id, () =>
    fetchDesign.refresh(projectId, workspaceId, design.id),
  );
  const dryRun = useDesignChange(projectId, workspaceId, design.id, async () => {
    await fetchDesign.dryRun(projectId, workspaceId, design.id);
    return fetchDesign.get(projectId, workspaceId, design.id);
  });

  // the stream: every record of the Workspace as it commits; a record of this design reads it again
  const refetch = useRef<number | null>(null);
  const stream = useWorkspaceStream(fetchDesign.streamUrl(projectId, workspaceId), (record) => {
    if (record.object_id !== design.id || record.kind === "design.dry_run_step") return;
    if (refetch.current) window.clearTimeout(refetch.current);
    refetch.current = window.setTimeout(() => {
      void queryClient.invalidateQueries({ queryKey: designKeys.detail(projectId, workspaceId, design.id) });
    }, 250);
  });
  const mine = designRecords(stream.records, design.id);
  const active = workingActors(design, mine, critique.isPending);
  // the agents' latest review of the plan: started, running, or stopped with a reason
  const review = (() => {
    const own = mine.filter((r) => r.object_id === design.id);
    const started = own.filter((r) => r.kind === "design.review_started").at(-1);
    const ended = own.filter((r) => r.kind === "design.step_review" || r.kind === "design.review_failed").at(-1);
    const running = Boolean(started && (!ended || ended.seq < started.seq));
    const failed =
      ended?.kind === "design.review_failed" && started && ended.seq > started.seq
        ? String(ended.payload.message)
        : null;
    return { started: started?.seq ?? 0, running, failed };
  })();
  const aims = aimsOf(mine, {
    dryRun: design.dry_run.running,
    assistant: active.has("assistant"),
    critic: critique.isPending,
  });

  const saving = decide.isPending || deviate.isPending || state.isPending || answer.isPending;
  const TEACH: Partial<Record<DesignView, "S1" | "S8" | "S9">> = { improve: "S1", check: "S8", review: "S9" };
  const teach = TEACH[view] ? standard?.steps?.[TEACH[view]] : undefined;
  const tone = STATUS_TONE[design.status];

  const saveButton = editable && (
    <Button
      className="self-start"
      disabled={saving}
      onClick={() => decide.mutate(draft, { onSuccess: () => toast.success(`Decisions saved for ${name}.`) })}
    >
      <Save data-icon="inline-start" />
      Save decisions
    </Button>
  );
  const needsDecisions = !protocol && (
    <p className="rounded-xl bg-muted/50 p-6 text-center text-muted-foreground text-sm">
      Save your decisions in step 1 first: the standard fills this step from them.
    </p>
  );
  const onApprove = () =>
    approve.mutate(undefined, { onSuccess: () => toast.success(`Design ${name} approved and locked.`) });

  /** Every decision of the plan in one place, out of the way of the stages: saving builds the plan again. */
  const decisionsPanel = protocol && (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4">
        <EditCard title="What is compared, in whom" note="The population, the outcome, the metric, the level">
          <InputsStep design={design} draft={draft} setDraft={setDraft} editable={editable} facts={false} />
          <DecisionsStep
            design={design}
            standard={standard}
            draft={draft}
            setDraft={setDraft}
            editable={editable}
            part="S1"
          />
        </EditCard>
        <div className="flex flex-col gap-4">
          <EditCard
            title="When the answer is yes"
            note="The smallest difference that matters, where it comes from, your forecast"
          >
            <DecisionsStep
              design={design}
              standard={standard}
              draft={draft}
              setDraft={setDraft}
              editable={editable}
              part="S5"
            />
          </EditCard>
          <EditCard title="Which columns" note="Answer two questions per column; the platform places it">
            <DecisionsStep
              design={design}
              standard={standard}
              draft={draft}
              setDraft={setDraft}
              editable={editable}
              part="S2"
            />
            {["compare_methods", "ablation"].includes(design.question.question_type) && (
              <DecisionsStep
                design={design}
                standard={standard}
                draft={draft}
                setDraft={setDraft}
                editable={editable}
                part="S4"
              />
            )}
          </EditCard>
          <EditCard title="What you knew before" note="A confirmation on existing data needs it">
            <DecisionsStep
              design={design}
              standard={standard}
              draft={draft}
              setDraft={setDraft}
              editable={editable}
              part="S3"
            />
          </EditCard>
        </div>
      </div>
      <EditCard title="How the result is checked again" note="Leave a check out only with a reason">
        <RobustnessScene
          protocol={protocol}
          decisions={draft.decisions}
          editable={editable}
          onChange={(forksOff) => setDraft((x) => ({ ...x, decisions: { ...x.decisions, forks_off: forksOff } }))}
        />
      </EditCard>
      <EditCard title="Defaults of the standard" note="Change one only with a reason: it is recorded as a deviation">
        <ValidationStep
          protocol={protocol}
          editable={editable}
          saving={deviate.isPending}
          onDeviate={(v) => deviate.mutate(v, { onSuccess: () => toast.success(`Changes recorded for ${name}.`) })}
        />
      </EditCard>
      <EditCard title="Missing data" note="Why values are missing, in your words">
        <MechanismForm
          draft={draft}
          set={(patch) => setDraft((x) => ({ ...x, decisions: { ...x.decisions, ...patch } }))}
        />
      </EditCard>
      <EditCard title="Subgroups" note="Declared before any result, at most three">
        <SubgroupForm
          design={design}
          draft={draft}
          set={(patch) => setDraft((x) => ({ ...x, decisions: { ...x.decisions, ...patch } }))}
        />
      </EditCard>
    </div>
  );

  /** What the researcher has on screen now: sent with each question to the assistant. */
  const screen = (): AskScreen => {
    const box = scroller.current;
    const seen: string[] = [];
    const shown: string[] = [];
    if (box) {
      const frame = box.getBoundingClientRect();
      const visible = (el: Element) => {
        const r = el.getBoundingClientRect();
        return r.height > 0 && r.bottom > frame.top && r.top < frame.bottom;
      };
      for (const el of box.querySelectorAll("h2, h3")) {
        const text = el.textContent?.trim();
        if (text && visible(el) && !seen.includes(text)) seen.push(text.slice(0, 120));
      }
      for (const el of box.querySelectorAll("figcaption .font-serif")) {
        const text = el.textContent?.trim();
        if (text && visible(el)) shown.push(text.slice(0, 160));
      }
    }
    const saved = (design.decisions ?? {}) as unknown as Record<string, unknown>;
    const now = draft.decisions as unknown as Record<string, unknown>;
    const brief = (v: unknown) => {
      if (v == null || v === "") return "";
      if (Array.isArray(v)) return v.length > 3 ? `${v.length} items` : JSON.stringify(v).slice(0, 120);
      return typeof v === "object" ? JSON.stringify(v).slice(0, 120) : String(v);
    };
    const unsaved = [...new Set([...Object.keys(saved), ...Object.keys(now)])]
      .filter((k) => JSON.stringify(saved[k] ?? null) !== JSON.stringify(now[k] ?? null))
      .slice(0, 20)
      .map((field) => ({ field, saved: brief(saved[field]), draft: brief(now[field]) }));
    const decided = new Set(
      mine.filter((r) => r.kind === "approval.decided").map((r) => String(r.payload.call_id ?? "")),
    );
    const waiting = mine
      .filter((r) => r.kind === "approval.requested" && !decided.has(String(r.payload.call_id ?? "")))
      .map(
        (r) => `Approve or reject the assistant's change: ${String(r.payload.title ?? r.payload.tool ?? "a change")}`,
      );
    for (const step of STEPS) {
      const st = stepState(design, step.key);
      if (st === "gate" || (st === "open" && step.waitsFor === "you")) waiting.push(`Your turn: ${step.label}`);
    }
    const meta = stepMeta(view);
    return {
      stage: view,
      stage_label: meta.label,
      step: meta.number,
      tab: view === "improve" ? IMPROVE_TABS[improveTab] : null,
      in_view: seen.slice(0, 12),
      shown: shown.slice(0, 16),
      unsaved: editable ? unsaved : [],
      waiting: waiting.slice(0, 8),
      editable,
    };
  };

  const aside = (
    <DesignAside
      projectId={projectId}
      workspaceId={workspaceId}
      design={design}
      view={view}
      onView={(v) => {
        setView(v);
        setSheet(false);
      }}
      records={mine}
      live={stream.live}
      stream={stream.state}
      active={active}
      canWrite={canWrite}
      ask={ask}
      screen={screen}
    />
  );

  return (
    <AskContext.Provider value={editable || canWrite ? askFrom : null}>
      <div ref={root} className="fixed inset-0 z-50 flex min-h-0 flex-col overflow-hidden bg-background">
        <AgentCursors aims={aims} container={root} version={`${view}:${mine.at(-1)?.seq ?? 0}`} />
        <header className="flex h-14 shrink-0 items-center gap-3 border-b px-3 md:px-5">
          <Link
            href={`/projects/${projectId}/design`}
            className="flex shrink-0 items-center gap-1.5 text-sm hover:text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden />
            <span className="max-sm:sr-only">Design</span>
          </Link>
          <span aria-hidden className="h-5 w-px bg-border max-sm:hidden" />
          <h1 className="min-w-0 truncate font-semibold text-sm max-sm:max-w-[9rem] sm:shrink-0">{design.title}</h1>
          <span className="max-sm:hidden">
            <FamilySwitch projectId={projectId} design={design} />
          </span>
          <p className="min-w-0 flex-1 truncate text-muted-foreground text-sm max-md:hidden">
            <span className="text-foreground/80">{QUESTION_TYPES[design.question.question_type].label}:</span>{" "}
            {design.question.text}
          </p>
          <span className="ml-auto flex shrink-0 items-center gap-2">
            <RunStarter
              projectId={projectId}
              starterId={design.created_by}
              verb="Created"
              className="max-w-40 text-muted-foreground text-xs max-xl:hidden"
            />
            {editable && protocol && (
              <Button size="sm" variant="outline" onClick={() => setDecisionsOpen(true)}>
                <SlidersHorizontal data-icon="inline-start" />
                <span className="max-sm:sr-only">Change decisions</span>
              </Button>
            )}
            <span
              className={cn("inline-flex h-6 items-center gap-2 rounded-full px-2.5 font-medium text-xs", tone.chip)}
            >
              {design.status === "committed" ? (
                <Lock className="size-3" aria-hidden />
              ) : (
                <PulseDot className={tone.dot} pulse={design.dry_run.running || design.status === "proposed"} />
              )}
              {STATUS[design.status].label}
            </span>
            <span className="font-mono text-muted-foreground text-xs max-sm:hidden">v{latest?.version}</span>
            <span className="text-muted-foreground text-xs max-lg:hidden">Standard {protocol?.standard ?? "–"}</span>
            {canManage && design.status === "proposed" && (
              <Button size="sm" disabled={approve.isPending} onClick={onApprove} className="max-sm:hidden">
                <Lock data-icon="inline-start" />
                Approve and lock
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              className="lg:hidden"
              onClick={() => setStepsOpen(true)}
              aria-label="Steps of the design"
            >
              <ListTree />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="max-xl:hidden"
              onClick={() => setAsideOpen((v) => !v)}
              aria-label="Show or hide the side panel"
            >
              <PanelRight />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="xl:hidden"
              onClick={() => setSheet(true)}
              aria-label="Agents and activity"
            >
              <PanelRight />
            </Button>
          </span>
        </header>

        <div
          className={cn(
            "grid min-h-0 flex-1",
            asideOpen
              ? "lg:grid-cols-[15.5rem_minmax(0,1fr)] xl:grid-cols-[15.5rem_minmax(0,1fr)_352px]"
              : "lg:grid-cols-[15.5rem_minmax(0,1fr)]",
          )}
        >
          <aside className="min-h-0 border-r bg-sidebar max-lg:hidden">
            <DesignSidebar design={design} view={view} onView={setView} />
          </aside>
          <div ref={scroller} className="min-h-0 min-w-0 overflow-y-auto overscroll-contain">
            <AnimatePresence mode="wait" initial={false} custom={direction}>
              <motion.div
                key={view}
                custom={direction}
                variants={SLIDE}
                initial={still ? false : "enter"}
                animate="center"
                exit={still ? { opacity: 0 } : "exit"}
                transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
                className="mx-auto flex w-full min-w-0 max-w-[1200px] flex-col gap-5 px-4 pt-5 pb-24 md:px-8"
              >
                <StepHeader
                  design={design}
                  view={view}
                  teach={<TeachButton teach={teach} />}
                  why={
                    WHY_FIELD[view] &&
                    protocol && (
                      <WhyButton
                        projectId={projectId}
                        workspaceId={workspaceId}
                        designId={design.id}
                        field={WHY_FIELD[view]}
                      />
                    )
                  }
                />

                {design.status === "rejected" && latest?.reason && (
                  <Notice tone="rose" icon={<Flag className="size-4" />}>
                    <b className="font-medium">Returned by the Project Manager: </b>
                    {latest.reason}
                  </Notice>
                )}
                {design.status === "committed" && (
                  <Notice
                    icon={<Lock className="size-4" />}
                    action={
                      canWrite &&
                      !changing && (
                        <Button size="sm" variant="outline" onClick={() => setChanging(true)}>
                          Change the plan
                        </Button>
                      )
                    }
                  >
                    {changing
                      ? "You are changing a locked plan. When you submit, the change is recorded as a design deviation and approved again."
                      : "Locked. Execution runs exactly this plan."}
                  </Notice>
                )}
                {(design.stale.data || design.stale.question) && (
                  <Notice
                    tone="amber"
                    icon={<RefreshCw className="size-4" />}
                    action={
                      editable &&
                      design.stale.data && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={refresh.isPending}
                          onClick={() =>
                            refresh.mutate(undefined, { onSuccess: () => toast.success(`Design ${name} refreshed.`) })
                          }
                        >
                          Use the new data
                        </Button>
                      )
                    }
                  >
                    {design.stale.data
                      ? "The Data stage published a newer version since this design was made."
                      : "The question has a newer version since this design was made."}
                  </Notice>
                )}

                {view !== "draft" && !protocol && needsDecisions}
                {view === "draft" && (
                  <>
                    {protocol && <DraftHead design={design} protocol={protocol} records={mine} />}
                    {protocol ? (
                      <BuildStream
                        projectId={projectId}
                        workspaceId={workspaceId}
                        design={design}
                        protocol={protocol}
                        standard={standard}
                        records={mine}
                        editable={editable}
                        deciding={saving}
                        onDecide={(decisions) =>
                          decide.mutate(
                            { decisions, accepted: [] },
                            { onSuccess: () => toast.success(`Plan of ${name} built again.`) },
                          )
                        }
                      />
                    ) : (
                      <StepEditor title={editable ? "Start the plan" : "How it was set"}>
                        <InputsStep
                          design={design}
                          draft={draft}
                          setDraft={setDraft}
                          editable={editable}
                          facts={false}
                        />
                        <DecisionsStep
                          design={design}
                          standard={standard}
                          draft={draft}
                          setDraft={setDraft}
                          editable={editable}
                          part="S1"
                        />
                        {saveButton}
                      </StepEditor>
                    )}
                  </>
                )}
                {view === "improve" && protocol && (
                  <>
                    <ImproveHead design={design} records={mine} />
                    <Tabs value={improveTab} onValueChange={(v) => setImproveTab(v as "plan" | "happened")}>
                      <TabsList>
                        <TabsTrigger value="plan">Live</TabsTrigger>
                        <TabsTrigger value="happened">What happened</TabsTrigger>
                      </TabsList>
                    </Tabs>
                    {improveTab === "happened" ? (
                      <section
                        aria-label="What happened"
                        className="rounded-2xl bg-card px-5 py-3 ring-1 ring-foreground/10"
                      >
                        <Timeline entries={improveEntries(mine, design.id)} />
                      </section>
                    ) : (
                      <>
                        {review.failed && !review.running && (
                          <p className="rounded-xl bg-rose-500/8 px-4 py-3 text-rose-900 text-sm dark:text-rose-200">
                            The agents stopped: {review.failed}. Ask them again.
                          </p>
                        )}
                        {design.reviews?.plan &&
                          design.plan_hash &&
                          design.reviews.plan.plan_hash !== design.plan_hash && (
                            <p className="rounded-xl bg-sky-500/8 px-4 py-3 text-sky-900 text-sm dark:text-sky-200">
                              {review.running
                                ? "The plan changed since the agents read it: they are reading it again."
                                : "The plan changed since the agents read it: what follows is about an earlier version. Ask them again."}
                            </p>
                          )}
                        <Transcript
                          title="The agents' debate on the plan"
                          records={mine}
                          live={stream.live}
                          sinceSeq={review.started ? review.started : lastStart(mine, reviewTurns(design))}
                          filter={reviewTurns(design)}
                          review={design.reviews?.plan}
                          editable={editable}
                          empty={
                            review.running
                              ? "The methodologist is opening the plan…"
                              : "The agents have not read this plan yet."
                          }
                          side={
                            editable && (
                              <Button
                                size="sm"
                                className="bg-blue-600 text-white hover:bg-blue-700"
                                disabled={askAgents.isPending || review.running}
                                onClick={() =>
                                  askAgents.mutate("plan", {
                                    onSuccess: () => toast.info(`The agents are reading the plan of ${name}.`),
                                  })
                                }
                              >
                                {review.running ? "Agents at work…" : "Ask the agents again"}
                              </Button>
                            )
                          }
                          onUse={(field, value) =>
                            decide.mutate(
                              {
                                decisions: { ...(design.decisions ?? draft.decisions), [field]: value } as Decisions,
                                accepted: [field],
                              },
                              { onSuccess: () => toast.success(`Proposal used: the plan of ${name} is built again.`) },
                            )
                          }
                        />
                        <BuildDiff records={mine} designId={design.id} />
                      </>
                    )}
                  </>
                )}
                {view === "check" && protocol && (
                  <>
                    <CheckHead protocol={protocol} />
                    <WaitingDecision records={mine} designId={design.id} onGo={goToPart} />
                    <DryRunStream records={mine} designId={design.id} />
                    <Transcript
                      title="The assistant fixing the dry run"
                      records={mine}
                      live={stream.live}
                      sinceSeq={lastStart(mine, fixTurns(design))}
                      filter={fixTurns(design)}
                    />
                    <div data-cursor="dry-run">
                      <DryRunStep
                        projectId={projectId}
                        workspaceId={workspaceId}
                        records={mine}
                        design={design}
                        editable={editable}
                        starting={dryRun.isPending}
                        onStart={() =>
                          dryRun.mutate(undefined, { onSuccess: () => toast.info(`Dry run of ${name} started.`) })
                        }
                      />
                    </div>
                    <DiagnosisScene protocol={protocol} />
                  </>
                )}
                {view === "review" && protocol && <ReviewHead protocol={protocol} />}
                {(view === "review" || view === "improve") && protocol && (
                  <WaitingDecision records={mine} designId={design.id} onGo={goToPart} />
                )}
                {view === "review" && protocol && (
                  <Transcript
                    title="The independent critic, as it reads the plan"
                    records={mine}
                    live={stream.live}
                    sinceSeq={
                      critique.isPending || verify.isPending ? critiqueFrom : lastStart(mine, criticTurns(design))
                    }
                    filter={criticTurns(design)}
                    empty={
                      critique.isPending || verify.isPending
                        ? "The critic is opening the plan…"
                        : "The critic has not read this version yet: run the review below."
                    }
                  />
                )}
                {view === "review" && protocol?.critique && protocol.critique.items.length > 0 && (
                  <Figure
                    n={9}
                    title="The review, item by item: REFORMS, the analysis plan items, the leakage checklist and the critic."
                    caption="Every square is one item. Each one that does not pass is fixed at its step, or accepted as a limit with a reason."
                    legend={CHECKLIST_LEGEND}
                  >
                    <ChecklistMap items={protocol.critique.items} />
                  </Figure>
                )}
                {view === "review" && protocol && (
                  <div data-cursor="critique">
                    <CritiqueStep
                      design={design}
                      records={mine}
                      editable={editable}
                      saving={saving}
                      critiquing={critique.isPending}
                      submitting={submit.isPending}
                      onCritique={() => {
                        setCritiqueFrom(mine.at(-1)?.seq ?? 0);
                        critique.mutate(undefined, { onSuccess: () => toast.success(`Critique of ${name} done.`) });
                      }}
                      onAnswer={(id, resolution, reason) =>
                        answer.mutate(
                          { id, resolution, reason },
                          { onSuccess: () => toast.success("Answer recorded.") },
                        )
                      }
                      onStatement={(text) =>
                        state.mutate(text, { onSuccess: () => toast.success(`Statement saved for ${name}.`) })
                      }
                      onAsk={(item) =>
                        askFrom(
                          { kind: "critique_item", label: `${item.ref}, item ${item.id}`, text: item.text },
                          `What does this critique item mean, and how should I answer it? Please draft my answer. (${item.ref}, item ${item.id}): "${item.text}"`,
                        )
                      }
                      verifying={verify.isPending}
                      onVerify={() => {
                        setCritiqueFrom(mine.at(-1)?.seq ?? 0);
                        verify.mutate(undefined, {
                          onSuccess: () => toast.success(`The critic checked the fixes of ${name}.`),
                        });
                      }}
                      onSubmit={() =>
                        submit.mutate(undefined, {
                          onSuccess: () => {
                            toast.success(`Design ${name} submitted for approval.`);
                            setView("approve");
                          },
                        })
                      }
                    />
                  </div>
                )}
                {view === "approve" && (
                  <LockStream
                    projectId={projectId}
                    workspaceId={workspaceId}
                    design={design}
                    records={mine}
                    canManage={canManage}
                    approving={approve.isPending}
                    onApprove={onApprove}
                    onReturn={() => setReturning(true)}
                    onReview={() => setView("review")}
                  />
                )}
                {view === "approve" && design.family && (
                  <FamilyCard projectId={projectId} workspaceId={workspaceId} design={design} editable={false} />
                )}
                {view === "approve" && protocol && <PlanBoard design={design} protocol={protocol} />}
                {view === "plan" &&
                  (protocol ? (
                    <>
                      <SapCoverage protocol={protocol} />
                      <PlanPaper projectId={projectId} workspaceId={workspaceId} design={design} />
                    </>
                  ) : (
                    needsDecisions
                  ))}
                <StepNav design={design} view={view} onView={go} />
              </motion.div>
            </AnimatePresence>
          </div>
          {asideOpen && <aside className="min-h-0 border-l bg-sidebar max-xl:hidden">{aside}</aside>}
        </div>

        <Sheet open={decisionsOpen} onOpenChange={setDecisionsOpen}>
          <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-2xl">
            <SheetHeader className="border-b px-5 py-4">
              <SheetTitle>Change decisions</SheetTitle>
              <p className="text-muted-foreground text-sm">
                Saving builds the plan again; the stages show what changed.
              </p>
            </SheetHeader>
            <div className="flex flex-col gap-4 p-5">{decisionsPanel}</div>
            {editable && (
              <div className="sticky bottom-0 flex justify-end border-t bg-background/95 px-5 py-3 backdrop-blur">
                <Button
                  disabled={saving}
                  onClick={() =>
                    decide.mutate(draft, {
                      onSuccess: () => {
                        toast.success(`Decisions saved for ${name}: the plan is built again.`);
                        setDecisionsOpen(false);
                        setView("draft");
                      },
                    })
                  }
                >
                  <Save data-icon="inline-start" />
                  Save and build again
                </Button>
              </div>
            )}
          </SheetContent>
        </Sheet>
        <Sheet open={stepsOpen} onOpenChange={setStepsOpen}>
          <SheetContent side="left" className="w-72 p-0">
            <SheetHeader className="sr-only">
              <SheetTitle>Steps of the design</SheetTitle>
            </SheetHeader>
            <DesignSidebar
              design={design}
              view={view}
              onView={(v) => {
                setView(v);
                setStepsOpen(false);
              }}
            />
          </SheetContent>
        </Sheet>

        <Sheet open={sheet} onOpenChange={setSheet}>
          <SheetContent side="bottom" className="h-[80vh] p-0">
            <SheetHeader className="sr-only">
              <SheetTitle>Agents and activity</SheetTitle>
            </SheetHeader>
            {aside}
          </SheetContent>
        </Sheet>

        <ReturnDialog
          open={returning}
          onOpenChange={setReturning}
          pending={giveBack.isPending}
          onReturn={(reason) =>
            giveBack.mutate(reason, {
              onSuccess: () => {
                toast.success(`Design ${name} returned.`);
                setReturning(false);
              },
            })
          }
        />
      </div>
    </AskContext.Provider>
  );
}

function ReturnDialog({
  open,
  onOpenChange,
  pending,
  onReturn,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pending: boolean;
  onReturn: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Return the design</DialogTitle>
          <DialogDescription>Say what to change. The designer works on from the returned version.</DialogDescription>
        </DialogHeader>
        <Textarea
          aria-label="Reason"
          rows={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. State the calibration check too."
        />
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button
            disabled={pending}
            onClick={() =>
              reason.trim().length < 10
                ? toast.error("Give a reason of at least 10 characters.")
                : onReturn(reason.trim())
            }
          >
            Return
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
