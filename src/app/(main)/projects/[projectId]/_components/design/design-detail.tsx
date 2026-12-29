"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowLeft, ArrowRight, Check, Flag, Info, Lock, RefreshCw, Save, SearchX } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { createPortal } from "react-dom";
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
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  useAssignmentsQuery,
  useDesignChange,
  useDesignQuery,
  useDesignRunsQuery,
  useDesignStandardQuery,
  useProjectDesignsQuery,
  useProjectWorkspacesQuery,
} from "@/hooks/use-design-query";
import { useMembersQuery } from "@/hooks/use-members-query";
import { useWorkspaceStream } from "@/hooks/use-workspace-stream";
import { designKeys } from "@/lib/api/query-keys";
import {
  type AskScreen,
  type Decisions,
  type Design,
  fetchDesign,
  MODEL_TIMEOUT_MS,
} from "@/lib/api/services/fetch-design";
import type { StageRun } from "@/lib/api/services/stage-runs";
import { readOnlyReason, runLabel } from "@/lib/design-runs";
import { useAddressRunId } from "@/lib/projects/address-scope";
import { projectRefOf } from "@/lib/projects/project-ref";
import { designUrl, NO_RUN, stageUrl } from "@/lib/projects/project-url";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectAuth } from "@/lib/redux/slices/auth-slice";
import { ApiError } from "@/types/api";
import { ProjectRole } from "@/types/enums";

import { DataStudioSkeleton } from "../../workspaces/_components/data-studio/data-studio";
import { useProjectLinks } from "../../workspaces/_components/data-studio/use-handoffs";
import { DecisionGateFrame } from "../../workspaces/_components/decision-gate-frame";
import { StudioAside, StudioLayout, StudioStepHeader } from "../../workspaces/_components/studio-layout";
import { allRead, handedRecords, requestOf } from "../execution/hand-on-model";
import { HAND_ON_ID, HandOnPanel, useRunOutputs } from "../execution/hand-on-panel";
import { PulseDot } from "../run-studio/run-bits";
import type { WorkspaceProps } from "../workspace-ui";
import { type SectionKey, sectionOf } from "./decision-sections";
import { DecisionsDialog } from "./decisions-dialog";
import { mayChangeDesign, questionKeyOf, takeOverLine, waitsForLine } from "./design-access";
import { APPROVE_TITLE_ID, DesignApproveBody } from "./design-approve-gate";
import { DesignAside, designRecords, workingActors } from "./design-aside";
import { AskContext, type Focus, questionFor } from "./design-ask";
import type { Asked } from "./design-assistant";
import { PlanBoard } from "./design-board";
import { CriticCard, CritiqueStep } from "./design-critique";
import { AgentCursors, aimsOf } from "./design-cursor";
import { cleaned, DecisionsStep, type Draft, draftOf, InputsStep } from "./design-decisions";
import { DryRunStep } from "./design-dry-run";
import { CHECKLIST_LEGEND, ChecklistMap, Figure } from "./design-figures";
import { DesignBackLink, DesignBar, DesignPanel, PanelBridge, type PanelControls } from "./design-frame";
import { DesignGateBody, GATE_TITLE_ID, useDesignGate } from "./design-gate";
import { groupsMissingColumn } from "./design-groups";
import { LockStream, SapCoverage } from "./design-lock";
import { type DesignView, firstOpen, locked, STEPS, type StepState, stageOf, stepMeta } from "./design-meta";
import { PlanPaper } from "./design-paper";
import { CheckHead, DraftHead, ImproveHead, improveEntries, ReviewHead, Timeline } from "./design-phases";
import { AssistantProposals, openProposals } from "./design-proposals";
import { FamilyCard } from "./design-reading";
import { savedDespiteLoss } from "./design-recover";
import { DiagnosisScene } from "./design-scenes";
import { DesignSidebar } from "./design-sidebar";
import { isPlanWorded, readyToSign } from "./design-sign";
import { DesignSignBody, SIGN_TITLE_ID } from "./design-sign-gate";
import {
  changedSinceRead,
  criticState,
  decisionWaits,
  designSteps,
  handOnNow,
  handOnState,
  stepTurn,
  type Turn,
  untouchedReturn,
  type Viewer,
} from "./design-steps";
import { BuildDiff, BuildStream, buildsOf, DryRunStream, WaitingDecision } from "./design-stream";
import { TeachButton, WhyButton } from "./design-teach";
import { criticTurns, fixTurns, lastStart, reviewTurns, Transcript } from "./design-transcript";
import { questionRestored } from "./restore-question";
import { useMyApprovals } from "./use-my-approvals";
import { WaitingOnMember } from "./waiting-on-member";

const WHY_FIELD: Partial<Record<DesignView, string>> = {
  draft: "estimand",
  improve: "analysis.rule",
  check: "diagnosis",
};

/** The part of a step the researcher changes, under the step's output. */
function StepEditor({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-xl bg-muted/30 p-4 sm:p-5">
      <h3 className="font-semibold text-sm">{title}</h3>
      {children}
    </section>
  );
}

type DetailProps = WorkspaceProps & { designId: string };

export function DesignDetail(props: DetailProps) {
  const workspaces = useProjectWorkspacesQuery(props.project.id);
  const workspaceId = workspaces.data?.find((w) => w.kind === "design")?.id;
  const runId = useAddressRunId();
  if (workspaces.isPending) return <DataStudioSkeleton />;
  if (!workspaceId) return <NotFound projectId={props.project.id} />;
  if (!runId) return <FindRun {...props} workspaceId={workspaceId} />;
  return <OpenDesign {...props} workspaceId={workspaceId} runId={runId} />;
}

function NotFound({ projectId }: { projectId: string }) {
  return (
    <section aria-label="Design not found" className="fixed inset-0 z-50 flex min-h-0 flex-col bg-background">
      <header className="flex min-h-11 shrink-0 items-center border-b px-2 md:px-3.5">
        <DesignBackLink projectId={projectId} />
      </header>
      <div className="flex min-h-0 flex-1 overflow-y-auto p-4">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <SearchX />
            </EmptyMedia>
            <EmptyTitle>Design not found</EmptyTitle>
            <EmptyDescription>It may have been removed, or the link is out of date.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild variant="outline">
              <Link href={stageUrl(projectRefOf(projectId), "design")}>Back to Design</Link>
            </Button>
          </EmptyContent>
        </Empty>
      </div>
    </section>
  );
}

/** An address without a run (a notification, an old link): find the design and go to the address with its run. */
function FindRun({ project, designId, workspaceId }: DetailProps & { workspaceId: string }) {
  const router = useRouter();
  const { designs, isPending, isFetching } = useProjectDesignsQuery(project.id, workspaceId);
  const found = designs.find((d) => d.id === designId);
  const to = found ? designUrl(project, designId, found.run?.id) : null;
  useEffect(() => {
    if (to) router.replace(to);
  }, [router, to]);
  // a list kept from before may not hold a design just made: wait for the fresh read
  if (to || isPending || isFetching) return <DataStudioSkeleton />;
  return <NotFound projectId={project.id} />;
}

function OpenDesign({
  project,
  canWrite,
  canManage,
  designId,
  workspaceId,
  runId,
}: DetailProps & { workspaceId: string; runId: string }) {
  const history = useDesignRunsQuery(project.id, workspaceId);
  const query = useDesignQuery(project.id, workspaceId, designId);
  const standard = useDesignStandardQuery(project.id, workspaceId);
  if (!query.data) return query.isError ? <NotFound projectId={project.id} /> : <DataStudioSkeleton />;
  // whether it may be changed depends on the runs: nothing is offered before they are known
  if (history.isPending) return <DataStudioSkeleton />;
  const reason = readOnlyReason(runId, history.runs);
  const run = history.runs.find((r) => r.id === runId);
  let notice: string | null = null;
  let assistantClosed: string | null = null;
  if (reason === "finished" && run) {
    notice = `${runLabel(run)} is finished, so this design can only be read.`;
    assistantClosed = "This run is finished, so the assistant takes no new questions.";
  } else if (runId === NO_RUN) {
    notice = reason
      ? "This design was made outside any run, so it can only be read while a run is open. The assistant needs a run."
      : "This design was made outside any run. The assistant needs a run, so it is not available here.";
    assistantClosed = "The assistant works inside a run. This design was made outside one.";
  }
  return (
    <DesignWorkspace
      key={query.data.id}
      projectId={project.id}
      workspaceId={workspaceId}
      design={query.data}
      standard={standard.data}
      run={run}
      outside={runId === NO_RUN}
      closed={Boolean(reason)}
      canWrite={canWrite && !reason}
      mayWrite={canWrite}
      canManage={canManage && !reason}
      notice={notice}
      assistantClosed={assistantClosed}
    />
  );
}

const STATE_PILL: Record<StepState, { label: string; tone: string }> = {
  done: { label: "Done", tone: "bg-emerald-500/12 text-emerald-800 dark:text-emerald-300" },
  running: { label: "Working", tone: "bg-sky-500/12 text-sky-800 dark:text-sky-300" },
  open: { label: "Open", tone: "bg-muted text-foreground/80" },
  gate: { label: "Waiting for the Project Manager", tone: "bg-amber-500/15 text-amber-900 dark:text-amber-200" },
  waiting: { label: "Not reached", tone: "bg-muted text-muted-foreground" },
};

const TURN_PILL: Record<Turn, { label: string; tone: string }> = {
  done: STATE_PILL.done,
  working: STATE_PILL.running,
  yours: { label: "Your turn", tone: STATE_PILL.gate.tone },
  pm: STATE_PILL.gate,
  open: STATE_PILL.open,
  waiting: STATE_PILL.waiting,
};

const ORDER = STEPS.map((x) => x.key);

/** The head of a step, as the studios draw it, with the guide behind a button. */
function StepHeader({
  design,
  view,
  why,
  teach,
  viewer,
}: {
  design: Design;
  view: DesignView;
  viewer: Viewer;
  why?: ReactNode;
  teach?: ReactNode;
}) {
  const meta = stepMeta(view);
  const turn = stepTurn(design, view, viewer);
  const pill = TURN_PILL[turn];
  const steps = designSteps(design, viewer);
  // a step left out on the way is not counted
  const counted = steps.slice(0, ORDER.indexOf(view) + 1).filter((s) => s.status !== "not_applicable").length;
  return (
    <StudioStepHeader
      number={String(counted || 1)}
      stage={stageOf(view).label}
      title={meta.label}
      purpose={meta.purpose}
      active={view}
      segments={steps
        .filter((s) => s.status !== "not_applicable" || s.key === view)
        .map((s) => ({
          key: s.key,
          done: s.status === "done",
          pending: s.status === "needs_you",
        }))}
      actions={
        <>
          <span className={cn("inline-flex h-7 items-center gap-1.5 rounded-full px-3 font-medium text-xs", pill.tone)}>
            {turn === "done" && <Check className="size-3" aria-hidden />}
            {turn === "working" && <PulseDot className="bg-sky-500" />}
            {pill.label}
          </span>
          {why}
          {teach}
        </>
      }
    />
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
            <ArrowLeft className="size-3.5" aria-hidden /> Previous step
          </span>
          <span className="truncate font-medium">{before.label}</span>
        </button>
      ) : (
        <span />
      )}
      {after && (
        <button type="button" onClick={() => onView(after.key)} className={cn(STEP_LINK, "items-end text-right")}>
          <span className="flex items-center gap-1 text-muted-foreground text-xs">
            Next step <ArrowRight className="size-3.5" aria-hidden />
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
  run,
  outside,
  closed,
  canWrite,
  mayWrite,
  canManage,
  notice,
  assistantClosed,
}: {
  projectId: string;
  workspaceId: string;
  design: Design;
  standard: Parameters<typeof DecisionsStep>[0]["standard"];
  run: StageRun | undefined;
  outside: boolean;
  closed: boolean;
  canWrite: boolean;
  /** May write in the project, also where this design can only be read. */
  mayWrite: boolean;
  canManage: boolean;
  /** Why the design is limited by its run, in one sentence. */
  notice: string | null;
  /** Why the assistant cannot be asked here. */
  assistantClosed: string | null;
}) {
  const queryClient = useQueryClient();
  const still = useReducedMotion();
  const [view, setViewNow] = useState<DesignView>(() => firstOpen(design));
  const [direction, setDirection] = useState(1);
  // whether the step to open on is settled: read from the record, or chosen by the person
  const placed = useRef(false);
  const go = (next: DesignView) => {
    if (locked(design, next)) return;
    placed.current = true;
    setDirection(ORDER.indexOf(next) >= ORDER.indexOf(view) ? 1 : -1);
    setViewNow(next);
  };
  const setView = go;
  const [draft, setDraft] = useState<Draft>(() => draftOf(design));
  const [returning, setReturning] = useState(false);
  const [approvalHidden, setApprovalHidden] = useState(false);
  const [signing, setSigning] = useState(false);
  const [improveTab, setImproveTab] = useState<"plan" | "happened">("plan");
  // the part of the plan whose decisions are being changed
  const [changingPart, setChangingPart] = useState<SectionKey | null>(null);
  const [critiqueFrom, setCritiqueFrom] = useState(0);
  // a question asked from the page (a figure, a part, a critique item) for the assistant's tab
  const [ask, setAsk] = useState<Asked | null>(null);
  const [tab, setTab] = useState("now");
  const panel = useRef<PanelControls>(null);
  const root = useRef<HTMLDivElement>(null);
  // a locked plan changes only on purpose: the change is recorded as a design deviation (EX-ED-20)
  const [changing, setChanging] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  // the creator, the member the question is assigned to, or a Project Manager; nobody else is offered a change
  const userId = useAppSelector(selectAuth).user?.id;
  const assignments = useAssignmentsQuery(projectId, workspaceId);
  const mayChange = mayChangeDesign({
    canManage,
    userId,
    createdBy: design.created_by,
    questionKey: questionKeyOf(design.question),
    assignments: assignments.data,
  });
  const assignee = assignments.data?.find((a) => a.question_key === questionKeyOf(design.question))?.assignee_user_id;
  // a Project Manager may change any design, but it waits for whoever makes it
  const others = Boolean(userId && design.created_by) && userId !== design.created_by && userId !== assignee;
  const members = useMembersQuery(
    projectId,
    { limit: 100, status: "active" },
    { enabled: canWrite && (others || mayChange === false) },
  );
  const waitsFor = [design.created_by, assignee].flatMap((id) => {
    const member = members.data?.data.find((m) => m.user_id === id);
    return member ? [member.display_name?.trim() || member.email] : [];
  });
  const managers = (members.data?.data ?? [])
    .filter((m) => m.role === ProjectRole.ProjectManager)
    .map((m) => m.display_name?.trim() || m.email);
  const editable =
    canWrite &&
    mayChange === true &&
    (["draft", "rejected"].includes(design.status) || (design.status === "committed" && changing));
  const protocol = design.protocol;
  const name = `"${design.title}"`;
  const latest = design.versions.at(-1);
  const typed = useRef("");

  /** Open stage 1 on one part of the plan (a decision it waits for). */
  const goToPart = (part: string) => {
    go("draft");
    window.setTimeout(() => document.getElementById(`part-${part}`)?.scrollIntoView({ behavior: "smooth" }), 450);
  };

  /** Ask the assistant from the page: the assistant's tab opens on the answer. */
  const askFrom = (focus: Focus, text?: string) => {
    setAsk({ id: Date.now(), text: text ?? questionFor(focus), focus });
    setTab("chat");
    panel.current?.open();
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the recorded decisions change
  useEffect(() => {
    setDraft(draftOf(design));
  }, [JSON.stringify(design.decisions)]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new step starts at its top
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [view]);

  const decide = useDesignChange(projectId, workspaceId, design.id, async (v: Draft) => {
    if (groupsMissingColumn(v.decisions.groups))
      throw new ApiError(0, "DECISIONS_INCOMPLETE", "Choose the column of both sides before saving.");
    return fetchDesign.putDecisions(projectId, workspaceId, design.id, {
      decisions: cleaned(v.decisions),
      base_seq: design.base_seq,
      accepted: v.accepted,
    });
  });
  const deviate = useDesignChange(projectId, workspaceId, design.id, (v: Design["deviations"]) =>
    fetchDesign.putDeviations(projectId, workspaceId, design.id, v, design.base_seq),
  );
  const sign = useDesignChange(
    projectId,
    workspaceId,
    design.id,
    async (v: { statement: string; fromPlan: boolean }) => {
      if (v.statement !== design.statement)
        await fetchDesign.putStatement(projectId, workspaceId, design.id, v.statement, design.base_seq, v.fromPlan);
      return fetchDesign.submit(projectId, workspaceId, design.id);
    },
  );
  /** A critic's call is saved by the backend even when its answer is lost on the way: read the design again. */
  const fromCritic = (call: () => Promise<Design>, saved: (now: Design) => boolean) =>
    savedDespiteLoss({
      call,
      saved,
      read: () =>
        queryClient.fetchQuery({
          queryKey: designKeys.detail(projectId, workspaceId, design.id),
          queryFn: () => fetchDesign.get(projectId, workspaceId, design.id),
          staleTime: 0,
        }),
      onLost: () => toast.info("Connection interrupted", { description: `Waiting for the critic on ${name}.` }),
      windowMs: MODEL_TIMEOUT_MS,
    });
  const critique = useDesignChange(projectId, workspaceId, design.id, () =>
    fromCritic(
      () => fetchDesign.critique(projectId, workspaceId, design.id),
      (now) => now.critique.runs > 0,
    ),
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
    fromCritic(
      () => fetchDesign.verifyFixes(projectId, workspaceId, design.id),
      (now) =>
        (now.protocol?.critique?.items ?? [])
          .filter((i) => i.source === "critic" && i.resolution === "fixed")
          .every((i) => now.fix_checks?.[i.id]),
    ),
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
  const stream = useWorkspaceStream(fetchDesign.streamUrl(projectId, workspaceId, run?.id), (record) => {
    if (record.object_id !== design.id || record.kind === "design.dry_run_step") return;
    if (refetch.current) window.clearTimeout(refetch.current);
    refetch.current = window.setTimeout(() => {
      void queryClient.invalidateQueries({ queryKey: designKeys.detail(projectId, workspaceId, design.id) });
    }, 250);
  });
  const mine = designRecords(stream.records, design.id);
  const approvals = useMyApprovals(projectId, workspaceId, mine);
  // the critic may be reading because of this screen, or of someone else's: the record says
  const critic = critique.isPending || verify.isPending ? ("working" as const) : criticState(mine, design.id);
  const ended = Boolean(run) && run?.status !== "running" && design.status === "committed";
  const outputs = useRunOutputs(projectId, workspaceId, run?.id ?? "", ended);
  const handed = handedRecords(stream.records);
  const links = useProjectLinks(projectId).data?.data;
  const own = handed.find((h) => h.members.some((m) => m.designId === design.id && m.version === latest?.version));
  const handOn = handOnNow(
    handOnState(
      { id: design.id, status: design.status, version: latest?.version },
      run && run.status === "running",
      handed,
      outputs.isSuccess && allRead(outputs.data.data, handed),
    ),
    design.family,
    links && own && requestOf(own, links),
  );
  const builds = buildsOf(mine, design.id);
  const gate = useDesignGate({ design, builds, editable, onStep: view === "draft" });
  // the record comes after the page: a decision that waits is asked in the first step, so the page opens there
  const built = builds.length > 0;
  const asks = gate.waiting > 0;
  useEffect(() => {
    if (!built || placed.current) return;
    placed.current = true;
    if (asks) setViewNow("draft");
  }, [built, asks]);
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
  const viewer: Viewer = {
    canEdit: editable,
    canManage,
    closed,
    critic,
    owner: others ? [...new Set(waitsFor)].join(" and ") || "its designer" : null,
    returned: untouchedReturn(design.status, mine, design.id),
    handOn: changing ? null : handOn,
    canHandOn: mayWrite && (handOn === "due" || handOn === "stopped"),
    deciding: gate.waiting > 0,
    reading: review.running,
  };
  const openHandOn = useRef<(() => void) | null>(null);
  const showHandOn = () => {
    panel.current?.closeIfCompact();
    document.getElementById(HAND_ON_ID)?.scrollIntoView({ behavior: "smooth", block: "center" });
    openHandOn.current?.();
  };
  // the last act of the review: nothing is left but the sentence that is signed with the plan
  const signable = view === "review" && editable && !gate.present && readyToSign(design);
  const restOfGate = gate.gate ? sectionOf(gate.gate.field) : null;
  /** Each part opens on what is saved, so nothing typed and left in another part is saved with it. */
  const changePart = (part: SectionKey | null) => {
    setDraft(draftOf(design));
    setChangingPart(part);
  };
  const waits = decisionWaits(design, viewer) || (gate.present && !gate.open);
  const [actionHost, setActionHost] = useState<HTMLDivElement | null>(null);
  const active = workingActors(design, mine, critic === "working");
  const aims = aimsOf(mine, {
    dryRun: design.dry_run.running,
    assistant: active.has("assistant"),
    critic: critic === "working",
  });

  const saving = decide.isPending || deviate.isPending || sign.isPending || answer.isPending;
  /** Use one proposal: it is saved over the decisions as they stand, never over what is typed and not saved. */
  const applyProposal = (field: string, value: unknown) =>
    decide.mutate(
      { decisions: { ...(design.decisions ?? draft.decisions), [field]: value } as Decisions, accepted: [field] },
      { onSuccess: () => toast.success("Proposal used, plan built again", { description: design.title }) },
    );
  const restored = editable ? questionRestored(design) : null;
  const TEACH: Partial<Record<DesignView, "estimand" | "dry_run" | "lock">> = {
    improve: "estimand",
    check: "dry_run",
    review: "lock",
  };
  const teach = TEACH[view] ? standard?.steps?.[TEACH[view]] : undefined;

  const saveButton = editable && (
    <Button
      className="self-start"
      disabled={saving}
      onClick={() =>
        decide.mutate(draft, { onSuccess: () => toast.success("Decisions saved", { description: design.title }) })
      }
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
  // the decision on a submitted plan is taken on a sheet over the page, never on the page itself
  const approvable = canManage && design.status === "proposed";
  const showApproval = () => {
    setApprovalHidden(false);
    go("approve");
  };
  const onApprove = () =>
    approve.mutate(undefined, {
      onSuccess: () => toast.success("Design approved and locked", { description: design.title }),
    });

  /** What the researcher has on screen now: sent with each question to the assistant. */
  const screen = (): AskScreen => {
    // a question asked from the page is sent once: a panel mounted again must not repeat it
    if (ask) queueMicrotask(() => setAsk(null));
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
      for (const el of box.querySelectorAll("figcaption [data-caption]")) {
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
    const waiting = approvals.map(
      (r) => `Approve or reject the assistant's change: ${String(r.payload.title ?? r.payload.tool ?? "a change")}`,
    );
    for (const step of STEPS) {
      if (stepTurn(design, step.key, viewer) === "yours") waiting.push(`Your turn: ${step.label}`);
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
        panel.current?.closeIfCompact();
      }}
      records={mine}
      live={stream.live}
      stream={stream.state}
      active={active}
      canWrite={canWrite}
      assistantClosed={assistantClosed}
      ask={ask}
      screen={screen}
      context={`Design · ${stepMeta(view).label}`}
      tab={tab}
      onTab={setTab}
      pendingNow={waits}
      viewer={viewer}
      draftRef={typed}
      proposals={
        editable && <AssistantProposals proposals={openProposals(design)} saving={saving} onUse={applyProposal} />
      }
      gate={editable ? gate.gate : null}
      gatesWaiting={gate.waiting}
      onReviewGate={() => {
        panel.current?.closeIfCompact();
        gate.review();
      }}
      onHandOn={showHandOn}
      onSign={() => {
        panel.current?.closeIfCompact();
        setView("review");
        setSigning(true);
      }}
    />
  );

  return (
    <AskContext.Provider value={!assistantClosed && (editable || canWrite) ? askFrom : null}>
      <div ref={root} className="fixed inset-0 z-50">
        <StudioLayout
          label={design.title}
          pending={waits}
          header={
            <DesignBar
              projectId={projectId}
              design={design}
              run={run}
              approving={approve.isPending}
              onApprove={approvable ? showApproval : undefined}
            />
          }
          sidebar={
            <DesignSidebar design={design} view={view} onView={setView} run={run} outside={outside} viewer={viewer} />
          }
          aside={
            <StudioAside>
              <DesignPanel>{aside}</DesignPanel>
            </StudioAside>
          }
        >
          <PanelBridge controls={panel} />
          <main className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <div
              ref={scroller}
              className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain bg-background"
            >
              <AnimatePresence mode="wait" initial={false} custom={direction}>
                <motion.div
                  key={view}
                  custom={direction}
                  variants={SLIDE}
                  initial={still ? false : "enter"}
                  animate="center"
                  exit={still ? { opacity: 0 } : "exit"}
                  transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
                  className="mx-auto flex w-full min-w-0 max-w-[1200px] flex-col gap-5 px-4 pt-3.5 pb-16 md:px-6"
                >
                  <StepHeader
                    design={design}
                    view={view}
                    viewer={viewer}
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

                  {notice && design.status !== "committed" && (
                    <Notice icon={<Info className="size-4" />}>{notice}</Notice>
                  )}
                  {canWrite && mayChange === false && members.data && (
                    <Notice icon={<Info className="size-4" />}>
                      {waitsForLine(waitsFor)}
                      <span className="mt-0.5 block text-muted-foreground">{takeOverLine(managers)}</span>
                    </Notice>
                  )}
                  {canWrite && mayChange === true && (
                    <WaitingOnMember
                      projectId={projectId}
                      workspaceId={workspaceId}
                      designId={design.id}
                      records={mine}
                    />
                  )}
                  {design.status === "rejected" && latest?.reason && (
                    <Notice
                      tone="rose"
                      icon={<Flag className="size-4" />}
                      action={
                        editable &&
                        viewer.returned &&
                        readyToSign(design) &&
                        (view === "draft" ? (
                          <Button size="sm" variant="outline" onClick={() => setView("review")}>
                            Sign it again
                          </Button>
                        ) : (
                          <Button size="sm" variant="outline" onClick={() => setView("draft")}>
                            Change the plan
                          </Button>
                        ))
                      }
                    >
                      <b className="font-medium">Returned by the Project Manager: </b>
                      {latest.reason}
                      {editable && viewer.returned && readyToSign(design) && view === "review" && (
                        <span className="mt-0.5 block text-muted-foreground">
                          Change the plan if the reason asks for it. If not, sign it again below.
                        </span>
                      )}
                    </Notice>
                  )}
                  {design.status === "committed" && (
                    <Notice
                      icon={<Lock className="size-4" />}
                      action={
                        canWrite &&
                        mayChange &&
                        !changing && (
                          <Button size="sm" variant="outline" onClick={() => setChanging(true)}>
                            Change the plan
                          </Button>
                        )
                      }
                    >
                      {changing
                        ? "You are changing a locked plan. When you submit, the change is recorded as a design deviation and approved again."
                        : handOn === "handed"
                          ? "Locked. Execution runs exactly this plan."
                          : "Locked. A later change is recorded and approved again."}
                      {!changing && notice && ` ${notice}`}
                    </Notice>
                  )}
                  {design.status === "committed" && !changing && run && (
                    <HandOnPanel
                      projectId={projectId}
                      workspaceId={workspaceId}
                      design={design}
                      run={run}
                      records={stream.records}
                      canWrite={mayWrite}
                      opener={openHandOn}
                    />
                  )}
                  {(design.stale.data || design.stale.question) && (
                    <Notice
                      tone="amber"
                      icon={<RefreshCw className="size-4" />}
                      action={
                        editable &&
                        design.stale.data &&
                        design.stale.movable !== false && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={refresh.isPending}
                            onClick={() =>
                              refresh.mutate(undefined, {
                                onSuccess: () => toast.success("Design refreshed", { description: design.title }),
                              })
                            }
                          >
                            Use the new data
                          </Button>
                        )
                      }
                    >
                      {design.stale.data
                        ? `The Data stage published a newer version since this design was made.${
                            design.stale.movable === false
                              ? " This plan stays on the version it reads, because the new one keeps other rows aside. To use the new one, start a new design run."
                              : ""
                          }`
                        : "The question has a newer version since this design was made."}
                    </Notice>
                  )}

                  {view !== "draft" && !protocol && needsDecisions}
                  {view === "draft" && (
                    <>
                      {protocol && (
                        <DraftHead design={design} protocol={protocol} records={mine} others={mayChange === false} />
                      )}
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
                          onReview={gate.review}
                          onChange={changePart}
                          onRevealed={gate.onRevealed}
                          onDecide={(decisions) =>
                            decide.mutate(
                              { decisions, accepted: [] },
                              { onSuccess: () => toast.success("Plan built again", { description: design.title }) },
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
                          <TabsTrigger value="plan">{review.running ? "Live" : "The debate"}</TabsTrigger>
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
                              The agents stopped: {review.failed}.{editable && " Ask them again."}
                            </p>
                          )}
                          {design.reviews?.plan &&
                            design.plan_hash &&
                            design.reviews.plan.plan_hash !== design.plan_hash &&
                            changedSinceRead(mine, design.id) && (
                              <p className="rounded-xl bg-sky-500/8 px-4 py-3 text-sky-900 text-sm dark:text-sky-200">
                                {review.running
                                  ? "The plan changed since the agents read it: they are reading it again."
                                  : `The plan changed since the agents read it: what follows is about an earlier version.${editable ? " Ask them again." : ""}`}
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
                                      onSuccess: () =>
                                        toast.info("The agents are reading the plan", { description: design.title }),
                                    })
                                  }
                                >
                                  {review.running ? "Agents at work…" : "Ask the agents again"}
                                </Button>
                              )
                            }
                            onUse={applyProposal}
                          />
                          {!review.running && !review.failed && design.reviews?.plan?.proposals.length === 0 && (
                            <p className="rounded-xl bg-muted/60 px-4 py-3 text-sm">
                              The agents propose no change this time.
                              {editable &&
                                " If one of their points is right, change that part in step 1; otherwise go on to the next step."}
                            </p>
                          )}
                          <BuildDiff records={mine} designId={design.id} />
                        </>
                      )}
                    </>
                  )}
                  {view === "check" && protocol && (
                    <>
                      <CheckHead protocol={protocol} running={design.dry_run.running} />
                      <WaitingDecision
                        records={mine}
                        designId={design.id}
                        onGo={goToPart}
                        onReview={editable ? gate.review : undefined}
                      />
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
                            dryRun.mutate(undefined, {
                              onSuccess: () => toast.info("Dry run started", { description: design.title }),
                            })
                          }
                        />
                      </div>
                      <DiagnosisScene protocol={protocol} running={design.dry_run.running} />
                    </>
                  )}
                  {view === "review" && protocol && <ReviewHead protocol={protocol} />}
                  {(view === "review" || view === "improve") && protocol && (
                    <WaitingDecision
                      records={mine}
                      designId={design.id}
                      onGo={goToPart}
                      onReview={editable ? gate.review : undefined}
                    />
                  )}
                  {view === "review" && protocol && (
                    <CriticCard
                      design={design}
                      records={mine}
                      editable={editable}
                      critiquing={critic === "working"}
                      critiqueFailed={critic === "failed"}
                      onCritique={() => {
                        setCritiqueFrom(mine.at(-1)?.seq ?? 0);
                        critique.mutate(undefined, {
                          onSuccess: () => toast.success("Critique done", { description: design.title }),
                        });
                      }}
                    />
                  )}
                  {/* once it has read, its points are listed below with their answers: never twice */}
                  {view === "review" &&
                    protocol &&
                    (critic === "working" || critique.isPending || verify.isPending) && (
                      <Transcript
                        title="The independent critic, as it reads the plan"
                        records={mine}
                        live={stream.live}
                        sinceSeq={
                          critique.isPending || verify.isPending ? critiqueFrom : lastStart(mine, criticTurns(design))
                        }
                        filter={criticTurns(design)}
                        empty={critique.isPending || verify.isPending ? "The critic is opening the plan…" : undefined}
                      />
                    )}
                  {view === "review" && protocol?.critique && protocol.critique.items.length > 0 && (
                    <Figure
                      n={9}
                      title="What was checked, list by list."
                      caption="Every mark is one point. A red one is still open: it is listed below with what you can do about it."
                      legend={CHECKLIST_LEGEND}
                    >
                      <ChecklistMap items={protocol.critique.items} />
                    </Figure>
                  )}
                  {view === "review" && protocol && (
                    <div data-cursor="critique">
                      <CritiqueStep
                        design={design}
                        editable={editable}
                        saving={saving}
                        critiquing={critic === "working"}
                        onAnswer={(id, resolution, reason) =>
                          answer.mutate(
                            { id, resolution, reason },
                            { onSuccess: () => toast.success("Answer recorded.") },
                          )
                        }
                        onAsk={(item) =>
                          askFrom(
                            { kind: "critique_item", label: `${item.ref}, item ${item.id}`, text: item.text },
                            `What does this critique item mean, and how should I answer it? Please draft my answer in my own words, as I would sign it. (${item.ref}): "${item.text}"`,
                          )
                        }
                        onRestore={
                          restored
                            ? () =>
                                decide.mutate(
                                  { decisions: { ...(design.decisions as Decisions), ...restored }, accepted: [] },
                                  {
                                    onSuccess: () =>
                                      toast.success("The approved question is back in the plan", {
                                        description: "The plan was built again. Run the critique on this version.",
                                      }),
                                  },
                                )
                            : undefined
                        }
                        verifying={verify.isPending}
                        onVerify={() => {
                          setCritiqueFrom(mine.at(-1)?.seq ?? 0);
                          verify.mutate(undefined, {
                            onSuccess: () =>
                              toast.success("The critic checked the fixes", { description: design.title }),
                          });
                        }}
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
                      handOn={viewer.handOn ?? null}
                      onDecide={showApproval}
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
            <div ref={setActionHost} className="shrink-0 empty:hidden" />
          </main>
          {actionHost &&
            approvable &&
            createPortal(
              <DecisionGateFrame
                host={actionHost}
                present
                open={view === "approve" && !approvalHidden}
                onOpenChange={(open) => (open ? showApproval() : setApprovalHidden(true))}
                waitingFor="Approve this plan, or return it"
                focusId={APPROVE_TITLE_ID}
              >
                <DesignApproveBody
                  design={design}
                  records={mine}
                  approving={approve.isPending || giveBack.isPending}
                  onApprove={onApprove}
                  onReturn={() => setReturning(true)}
                  onReadPlan={() => go("plan")}
                />
              </DecisionGateFrame>,
              actionHost,
            )}
          {/* one who may sign for someone else is not asked to: it opens from the panel */}
          {actionHost &&
            signable &&
            (!viewer.owner || signing) &&
            createPortal(
              <DecisionGateFrame
                host={actionHost}
                present
                open={signing}
                onOpenChange={setSigning}
                waitingFor="Sign this plan and send it"
                action="Review and submit"
                focusId={SIGN_TITLE_ID}
              >
                <DesignSignBody
                  design={design}
                  planWorded={isPlanWorded(mine, design.id)}
                  sending={sign.isPending}
                  onSign={(statement, fromPlan) =>
                    sign.mutate(
                      { statement, fromPlan },
                      {
                        onSuccess: () => {
                          setSigning(false);
                          toast.success("Design submitted for approval", { description: design.title });
                          setView("approve");
                        },
                      },
                    )
                  }
                  onChangePlan={() => {
                    setSigning(false);
                    changePart(sectionOf("sesoi"));
                  }}
                />
              </DecisionGateFrame>,
              actionHost,
            )}
          {actionHost &&
            !approvable &&
            !signable &&
            createPortal(
              <DecisionGateFrame
                host={actionHost}
                present={gate.present}
                open={gate.open}
                onOpenChange={gate.setOpen}
                waitingFor={gate.gate?.message}
                count={gate.count}
                focusId={GATE_TITLE_ID}
              >
                {gate.gate && standard && (
                  <DesignGateBody
                    key={gate.gate.field}
                    design={design}
                    standard={standard}
                    gate={gate.gate}
                    typed={gate.typed}
                    type={gate.type}
                    saving={saving}
                    onSave={(answer) =>
                      decide.mutate(answer, {
                        onSuccess: () => {
                          gate.saved();
                          toast.success("Plan built again", { description: design.title });
                        },
                      })
                    }
                    onRest={
                      protocol && restOfGate
                        ? () => {
                            gate.setOpen(false);
                            changePart(restOfGate);
                          }
                        : undefined
                    }
                  />
                )}
              </DecisionGateFrame>,
              actionHost,
            )}
        </StudioLayout>

        {protocol && editable && (
          <DecisionsDialog
            section={changingPart}
            onClose={() => changePart(null)}
            design={design}
            protocol={protocol}
            standard={standard}
            draft={draft}
            setDraft={setDraft}
            saving={saving}
            savingDeviations={deviate.isPending}
            onDeviate={(v) =>
              deviate.mutate(v, { onSuccess: () => toast.success("Changes recorded", { description: design.title }) })
            }
            onSave={() =>
              decide.mutate(draft, {
                onSuccess: () => {
                  toast.success("Plan built again", { description: design.title });
                  setChangingPart(null);
                },
              })
            }
          />
        )}
        <ReturnDialog
          open={returning}
          onOpenChange={setReturning}
          pending={giveBack.isPending}
          onReturn={(reason) =>
            giveBack.mutate(reason, {
              onSuccess: () => {
                toast.success("Design returned", { description: design.title });
                setReturning(false);
              },
            })
          }
        />
        {/* over the layout, in the same box, so the pointers are placed against it */}
        <div className="pointer-events-none absolute inset-0 z-[60]">
          <AgentCursors aims={aims} container={root} version={`${view}:${mine.at(-1)?.seq ?? 0}`} />
        </div>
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
