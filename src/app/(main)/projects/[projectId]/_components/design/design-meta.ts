import type { Design, DesignStep, StudyRecordItem } from "@/lib/api/services/fetch-design";

/* A design is shown the way a run is: stages, each made of steps, each step with who works in it, what it reads and
   what it writes. The nine steps of the standard (S1–S9) sit in four stages; the last adds the approval and the plan
   it hands on. */

export type DesignView = DesignStep | "draft" | "improve" | "check" | "review" | "approve" | "plan";

/** Who acts in a design. Platform code and the sandbox are code; the assistant and the critic are models. */
export type Actor = "you" | "platform" | "sandbox" | "assistant" | "critic" | "pm";

export const ACTORS: Record<
  Actor,
  { name: string; initials: string; soft: string; text: string; solid: string; role: string }
> = {
  you: {
    name: "You",
    initials: "You",
    soft: "bg-amber-500/15 ring-amber-500/30",
    text: "text-amber-800 dark:text-amber-300",
    solid: "bg-amber-500",
    role: "Researcher. Makes every decision the standard leaves open.",
  },
  platform: {
    name: "Platform code",
    initials: "P",
    soft: "bg-muted ring-foreground/15",
    text: "text-foreground/80",
    solid: "bg-foreground/70",
    role: "Code of the platform: fills the plan from the standard, reads the data, scores. No model.",
  },
  sandbox: {
    name: "Sandbox",
    initials: "Sb",
    soft: "bg-teal-500/12 ring-teal-500/30",
    text: "text-teal-700 dark:text-teal-300",
    solid: "bg-teal-600",
    role: "Runs the run function in a container with the network off, on the twin data only.",
  },
  assistant: {
    name: "Assistant",
    initials: "As",
    soft: "bg-blue-500/12 ring-blue-500/30",
    text: "text-blue-700 dark:text-blue-300",
    solid: "bg-blue-600",
    role: "A model. Reads the design through its tools, never a row of data. Proposes; you decide.",
  },
  critic: {
    name: "Critic",
    initials: "Cr",
    soft: "bg-rose-500/12 ring-rose-500/30",
    text: "text-rose-700 dark:text-rose-300",
    solid: "bg-rose-600",
    role: "Another model. Reads the plan alone, not the assistant's reasoning or your chat.",
  },
  pm: {
    name: "Project Manager",
    initials: "PM",
    soft: "bg-emerald-500/12 ring-emerald-500/30",
    text: "text-emerald-700 dark:text-emerald-300",
    solid: "bg-emerald-600",
    role: "Approves and locks the plan, or returns it with a reason.",
  },
};

/** One piece of work in a step: who does it, a short label for the diagram, the full sentence, and the key the agent
    cursor points at while it runs. `onRequest`: done only when you ask (the assistant). */
export type WorkLine = { actor: Actor; label: string; text: string; key: string; onRequest?: boolean };

export type StepMeta = {
  key: DesignView;
  number: string;
  label: string;
  /** One sentence: what the step is for. */
  purpose: string;
  reads: string;
  writes: string;
  cast: Actor[];
  /** How the step runs: who does what, in order. */
  work: WorkLine[];
  /** The one who has to act for the step to move on. */
  waitsFor: Actor;
};

export type StageMeta = { key: string; number: string; label: string; steps: StepMeta[] };

const w = (actor: Actor, key: string, label: string, text: string, onRequest = false): WorkLine => ({
  actor,
  key,
  label,
  text,
  onRequest,
});

/* The design shown the way the run's experiment design is: stages of work, not methods. Code drafts the plan from
   the hypothesis and the data, the agents improve it with you, the platform checks it, an independent model reviews
   it, and the Project Manager locks it. The nine steps of the standard (ed-1.2) are the content of the plan board. */
export const STAGES: StageMeta[] = [
  {
    key: "make",
    number: "01",
    label: "Make the plan",
    steps: [
      {
        key: "draft",
        number: "1",
        label: "Code builds the plan",
        purpose:
          "Code builds the plan part by part from the hypothesis and the data; where it needs you, it stops and asks.",
        reads: "Hypothesis & data",
        writes: "The plan",
        cast: ["platform", "you"],
        waitsFor: "you",
        work: [
          w("platform", "estimand", "Fill the plan", "Fills the estimand, columns, rows, analysis, rule and checks"),
          w("platform", "counts", "Count & diagnose", "Counts the rows and computes the power it can"),
        ],
      },
      {
        key: "improve",
        number: "2",
        label: "Improve it with the agents",
        purpose:
          "The agents read the plan: a methodologist proposes, a skeptic on another model challenges; a proposal you use builds the plan again.",
        reads: "First plan",
        writes: "Improved plan",
        cast: ["assistant", "critic", "you"],
        waitsFor: "you",
        work: [
          w("assistant", "assistant", "Propose", "The methodologist proposes changes to the plan"),
          w("critic", "critic", "Challenge", "The skeptic challenges them"),
          w("you", "decide", "Decide", "You use a proposal or not, and save"),
        ],
      },
    ],
  },
  {
    key: "check",
    number: "02",
    label: "Check it",
    steps: [
      {
        key: "check",
        number: "3",
        label: "Run it on a twin",
        purpose: "The whole plan runs in the sandbox on a twin of the data, and its power is read from it.",
        reads: "Improved plan",
        writes: "Dry run & power",
        cast: ["platform", "sandbox", "assistant"],
        waitsFor: "you",
        work: [
          w("platform", "data", "Build the twin", "Exploration rows, outcome shuffled; rows kept aside untouched"),
          w("sandbox", "sandbox", "Open the sandbox", "Runs build() for every configuration, network off"),
          w("sandbox", "harness", "Fit on train folds", "The harness fits each pipeline on training folds only"),
          w("platform", "scorer", "Score & check leakage", "Scores in a separate process; leakage checklist"),
        ],
      },
      {
        key: "review",
        number: "4",
        label: "Independent review",
        purpose: "Another model reads the plan alone; you fix what must be fixed and sign your statement.",
        reads: "Checked plan",
        writes: "Review & statement",
        cast: ["platform", "critic", "you"],
        waitsFor: "you",
        work: [
          w("platform", "checklist", "Run the checklist", "REFORMS, the analysis plan items and the leakage list"),
          w("critic", "critic", "Read the plan", "Reads only the plan and notes what is weak"),
          w("you", "answer", "Answer & submit", "Fix what is required, write your statement, submit"),
        ],
      },
    ],
  },
  {
    key: "lock",
    number: "03",
    label: "Hand off",
    steps: [
      {
        key: "approve",
        number: "5",
        label: "Lock & hand off",
        purpose: "The Project Manager approves and locks the plan; Execution runs exactly this version.",
        reads: "Reviewed plan",
        writes: "Locked plan",
        cast: ["pm", "platform"],
        waitsFor: "pm",
        work: [
          w("pm", "approve", "Approve or return", "Approves the plan, or returns it with a reason"),
          w("platform", "lock", "Lock", "Execution runs exactly this version"),
        ],
      },
      {
        key: "plan",
        number: "6",
        label: "Analysis plan",
        purpose:
          "The full plan as your Project Manager and later readers see it; the PDF is compiled from these pages.",
        reads: "Locked plan",
        writes: "Readable document",
        cast: ["platform"],
        waitsFor: "platform",
        work: [w("platform", "print", "Print the sections", "Every section from the plan, its dry run and review")],
      },
    ],
  },
];

export const STEPS: StepMeta[] = STAGES.flatMap((s) => s.steps);

export function stepMeta(view: DesignView): StepMeta {
  return STEPS.find((s) => s.key === view) ?? STEPS[0];
}

export function stageOf(view: DesignView): StageMeta {
  return STAGES.find((s) => s.steps.some((x) => x.key === view)) ?? STAGES[0];
}

export type StepState = "done" | "open" | "waiting" | "running" | "gate";

/** The steps of the standard, as the server names them, that code builds the plan from. */
const PLAN_STEPS = ["estimand", "variables", "rows", "analysis", "rule", "power", "robustness"];

/** Where a stage stands, read from the server's steps of the standard. */
export function stepState(design: Design, view: DesignView): StepState {
  const of = (keys: string[]) => design.steps.filter((s) => keys.includes(s.step));
  if (view === "approve") {
    if (design.status === "committed" || design.status === "approved") return "done";
    if (design.status === "proposed") return "gate";
    return "waiting";
  }
  if (view === "plan") {
    if (design.status === "committed") return "done";
    return design.protocol ? "open" : "waiting";
  }
  // the decisions the plan waits for are asked where code builds it (stage 1)
  if (view === "draft") {
    if (!design.protocol) return "open";
    return of(PLAN_STEPS).some((s) => s.state === "open") ? "open" : "done";
  }
  if (!design.protocol) return "waiting";
  // the agents read the plan; their proposals wait for the researcher
  if (view === "improve") {
    const read = design.reviews?.plan;
    if (!read) return "open";
    // the step tells that the plan changed since they read it; that takes no step back
    return "done";
  }
  // a locked plan was checked and reviewed before it was locked, whatever the open steps say of a new version
  if (design.status === "committed") {
    if (view === "check" && design.protocol.dry_run?.status === "passed") return "done";
    if (view === "review" && (design.critique?.runs ?? 0) > 0) return "done";
  }
  if (view === "check") return of(["dry_run"])[0]?.state ?? "waiting";
  // submitting it is the last act of the review; the lock that follows waits for the Project Manager
  if (view === "review")
    return design.status === "proposed" || design.status === "approved"
      ? "done"
      : (of(["lock"])[0]?.state ?? "waiting");
  return design.steps.find((s) => s.step === view)?.state ?? "waiting";
}

const ORDER: DesignView[] = ["draft", "improve", "check", "review", "approve", "plan"];

/** Lock the stages a design has not reached yet. Off until the owner settles the screens (2026-12-10). */
export const LOCK_AHEAD: boolean = false;

/** Whether a stage is ahead of the first one that is not done, and so locked when LOCK_AHEAD is on. */
export function locked(design: Design, view: DesignView): boolean {
  if (!LOCK_AHEAD) return false;
  const frontier = ORDER.findIndex((v) => stepState(design, v) !== "done");
  return frontier >= 0 && ORDER.indexOf(view) > frontier;
}

/** The stage a design opens on: the first one that needs work. */
export function firstOpen(design: Design): DesignView {
  if (design.status === "committed" || design.status === "proposed") return "approve";
  // the analysis plan can be read from the start, so it is never the next thing to do
  return ORDER.find((v) => v !== "plan" && stepState(design, v) !== "done") ?? "approve";
}

/** When something was recorded: the time alone today, with the day before that. */
export function recordedAt(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const time = at.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  if (at.toDateString() === now.toDateString()) return time;
  return `${at.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${time}`;
}

export function actorOf(record: StudyRecordItem): Actor {
  const role = String(record.payload.role ?? record.actor.label ?? "");
  if (record.kind === "design.dry_run_step") {
    const step = String(record.payload.step ?? "");
    return step === "sandbox" || step === "harness" ? "sandbox" : "platform";
  }
  if (record.kind === "object.approved" || record.kind === "object.rejected" || record.kind === "object.committed")
    return "pm";
  if (record.actor.kind === "platform" || record.kind === "design.dry_run" || record.kind === "design.dry_run_started")
    return "platform";
  if (role.startsWith("critic") || record.kind === "design.critique") return "critic";
  if (record.actor.kind === "agent" || role.startsWith("assistant")) return "assistant";
  return "you";
}

/** The step a record belongs to, so the activity can follow the step on screen. */
export function viewOf(record: StudyRecordItem): DesignView | null {
  const k = record.kind;
  if (k.startsWith("design.dry_run") || k === "design.run_function" || k === "design.aggregates") return "check";
  if (k.startsWith("design.critique") || k === "design.statement" || k === "design.answer_drafted") return "review";
  if (k === "design.deviation" || k === "design.decided" || k === "design.suggested" || k === "design.step_review")
    return "improve";
  if (k === "object.proposed" || k === "object.approved" || k === "object.rejected" || k === "object.committed")
    return "approve";
  return null;
}
