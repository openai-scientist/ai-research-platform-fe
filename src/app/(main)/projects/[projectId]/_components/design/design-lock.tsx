"use client";

import type { ReactNode } from "react";

import { cn } from "cn";
import { Check, CircleDashed, Flag, Lock, Send, ShieldCheck } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { Button } from "@/components/ui/button";
import { useApiQuery } from "@/hooks/use-api";
import type { Design, HandedExperiment, Protocol, StudyRecordItem } from "@/lib/api/services/fetch-design";
import { fetchDesign } from "@/lib/api/services/fetch-design";

import { critiqueCounts, hypothesisBadge, words } from "./design-labels";
import type { HandOn } from "./design-steps";

/* Stage 5 as the researcher watches it: the plan submitted, checked, decided by the Project Manager, locked and
   handed on; what Execution receives is shown as Execution will read it. Stage 6 opens on how the plan covers what
   a statistical analysis plan must hold. */

type State = "done" | "now" | "waiting";

function Mark({ state }: { state: State }) {
  if (state === "done")
    return (
      <span className="grid size-7 place-items-center rounded-full bg-foreground text-background">
        <Check className="size-3.5" strokeWidth={3} aria-hidden />
      </span>
    );
  if (state === "now")
    return (
      <span className="grid size-7 place-items-center rounded-full bg-amber-500 text-white">
        <Flag className="size-3.5" aria-hidden />
      </span>
    );
  return (
    <span className="grid size-7 place-items-center rounded-full bg-muted text-muted-foreground">
      <CircleDashed className="size-3.5" aria-hidden />
    </span>
  );
}

/** The time of a record with the space before it, or nothing while the record is not read yet. */
function clock(at?: string) {
  return at ? ` ${new Date(at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}` : "";
}

/** How Execution will read one program, in words. */
function programWords(x: HandedExperiment): { what: string; group: string; method: string } {
  const t = x.transforms?.[0];
  let group = x.exposure?.join(", ") || "";
  if (t?.kind === "at_least") group = `${t.variables[0]} at least ${t.cut} (1) against below it (0)`;
  if (t?.kind === "binarize")
    group = `${t.variables[0]} in ${t.levels?.join(", ")} (1) against ${t.against?.length ? t.against.join(", ") : "the rest"} (0)`;
  const method =
    x.metric === "standardized_risk_difference"
      ? "Logistic regression, read as the standardized risk difference"
      : words(x.family ?? x.method ?? "–");
  const what = `${x.outcome?.join(", ") || "–"}${x.event_level ? ` = ${x.event_level}` : ""}`;
  return { what, group, method };
}

function HandedOn({ projectId, workspaceId, design }: { projectId: string; workspaceId: string; design: Design }) {
  const query = useApiQuery(
    ["design-handoff", projectId, workspaceId, design.id, design.versions.at(-1)?.version ?? 0],
    () => fetchDesign.handoff(projectId, workspaceId, design.id),
    { enabled: design.status === "committed" },
  );
  const found = query.data;
  if (!found) return <p className="text-muted-foreground text-sm">Reading what was handed off…</p>;
  // a comparison of models has no two groups
  const grouped = found.experiment_index.experiments.some((x) => programWords(x).group);
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[620px] text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground text-xs">
              <th className="py-1.5 pr-3 font-normal">Hypothesis</th>
              <th className="py-1.5 pr-3 font-normal">Outcome</th>
              {grouped && <th className="py-1.5 pr-3 font-normal">The two groups</th>}
              <th className="py-1.5 pr-3 font-normal">Method</th>
              <th className="py-1.5 font-normal">Decided at</th>
            </tr>
          </thead>
          <tbody>
            {found.experiment_index.experiments.map((x) => {
              const w = programWords(x);
              return (
                <tr key={x.experiment_id} className="border-b align-top last:border-0">
                  <td className="py-2 pr-3 font-medium">
                    {x.hypothesis_ids
                      .map((id) => hypothesisBadge(id, design.family?.members) ?? "This design's")
                      .join(", ")}
                  </td>
                  <td className="py-2 pr-3">{w.what}</td>
                  {grouped && <td className="py-2 pr-3">{w.group || "–"}</td>}
                  <td className="py-2 pr-3">
                    {w.method}
                    {x.covariates?.length ? (
                      <span className="block text-muted-foreground text-xs">
                        adjusted for {x.covariates.join(", ")}
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2 tabular-nums">
                    {x.alpha == null ? "–" : `${Math.round((1 - x.alpha) * 100)}% certainty`}
                    {x.sesoi != null && (
                      <span className="block text-muted-foreground text-xs">smallest difference {x.sesoi}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="flex items-center gap-1.5 text-emerald-800 text-xs dark:text-emerald-200">
        <ShieldCheck className="size-3.5" aria-hidden />
        Checked before it left: Execution can read every part of this plan.
      </p>
    </div>
  );
}

/** Stage 5: from submission to what Execution receives. */
export function LockStream({
  projectId,
  workspaceId,
  design,
  records,
  canManage,
  handOn,
  onDecide,
  onReview,
}: {
  projectId: string;
  workspaceId: string;
  design: Design;
  records: StudyRecordItem[];
  canManage: boolean;
  handOn: HandOn;
  /** Opens the sheet on which the Project Manager decides. */
  onDecide(): void;
  onReview(): void;
}) {
  const still = useReducedMotion();
  const mine = records.filter((r) => r.object_id === design.id);
  const proposed = mine.filter((r) => r.kind === "object.proposed").at(-1);
  const committed = mine.filter((r) => r.kind === "object.committed").at(-1);
  const returned = mine.filter((r) => r.kind === "object.rejected").at(-1);
  const status = design.status;
  const submitted = status === "proposed" || status === "approved" || status === "committed";
  const locked = status === "committed";
  let decideLine = "Waits for the submission.";
  let decideState: State = "waiting";
  if (locked) {
    decideLine = design.versions.some((v) => v.self_approved)
      ? "Approved by its own designer: the project has no other Project Manager. The plan and the handoff say so."
      : "Approved by a Project Manager other than its designer.";
    decideState = "done";
  } else if (status === "proposed") {
    decideLine = "The Project Manager reads the plan as pages and approves it, or returns it with a reason.";
    decideState = "now";
  } else if (returned && status === "rejected") {
    decideLine = `Returned${clock(returned.created_at)}: ${String(returned.payload.reason ?? "")}`;
  }
  const points = critiqueCounts(design.protocol?.critique?.items ?? []);
  const unanswered = points.optional - points.optionalAnswered;
  const answeredLine = unanswered
    ? `every required critique point answered and the statement signed. ${unanswered} optional ${unanswered === 1 ? "point was" : "points were"} left unanswered.`
    : "every critique point answered and the statement signed.";
  let handLine = "Handed off once the plan is locked.";
  let handState: State = "waiting";
  if (locked && handOn === "held") {
    handLine = "Not handed off yet: it goes together with the other designs of this question, once each is locked.";
    handState = "now";
  } else if (locked && handOn === "asked") {
    handLine = "Handed off. Execution can run it once the Project Manager approves the request.";
    handState = "now";
  } else if (locked && handOn === "stopped") {
    handLine =
      "Execution does not have this plan: its request was withdrawn, turned down or never sent. The Execution card above opens it.";
    handState = "now";
  } else if (locked && handOn === "due") {
    handLine = "Not handed off yet: Execution cannot run this plan until it is. This is how it will read it.";
    handState = "now";
  } else if (locked && handOn === "missed") {
    handLine = "The run was finished without handing this plan on, so Execution cannot run it.";
  } else if (locked && handOn === "reading") {
    handLine = "Reading whether this plan was handed off…";
  } else if (locked) {
    handLine = "One program per hypothesis, as Execution will read it.";
    handState = "done";
  }
  const steps: { key: string; icon: ReactNode; title: string; line: string; state: State; body?: ReactNode }[] = [
    {
      key: "submit",
      icon: <Send className="size-3.5" aria-hidden />,
      title: "The researcher submits the plan",
      line: submitted
        ? `Submitted${clock(proposed?.created_at)}, with ${answeredLine}`
        : "Submit from the review once every required point is answered and the statement is written.",
      state: submitted ? "done" : "now",
      body:
        !submitted && design.submit_blockers.length > 0 ? (
          <ul className="flex flex-col gap-1 text-sm">
            {design.submit_blockers.slice(0, 6).map((b) => (
              <li key={`${b.code}-${b.field}`} className="flex gap-2">
                <Flag className="mt-0.5 size-3.5 shrink-0 text-amber-700" aria-hidden />
                {b.message}
              </li>
            ))}
            <li className="flex justify-end">
              <Button size="sm" variant="outline" className="mt-1" onClick={onReview}>
                Go to the review
              </Button>
            </li>
          </ul>
        ) : undefined,
    },
    {
      key: "decide",
      icon: <Flag className="size-3.5" aria-hidden />,
      title: "The Project Manager decides",
      line: decideLine,
      state: decideState,
      body:
        status === "proposed" && canManage ? (
          <Button size="sm" className="self-end" onClick={onDecide}>
            Review decision
          </Button>
        ) : undefined,
    },
    {
      key: "lock",
      icon: <Lock className="size-3.5" aria-hidden />,
      title: "The plan is locked",
      line: locked
        ? `Locked${clock(committed?.created_at)}. Execution runs exactly this version; a change is a recorded deviation, approved again.`
        : "Locked at the approval, with nothing to change after it.",
      state: locked ? "done" : "waiting",
    },
    {
      key: "handoff",
      icon: <ShieldCheck className="size-3.5" aria-hidden />,
      title: "Execution receives the plan",
      line: handLine,
      state: handState,
      body: locked ? <HandedOn projectId={projectId} workspaceId={workspaceId} design={design} /> : undefined,
    },
  ];
  return (
    <ol className="flex flex-col">
      {steps.map((s, i) => (
        <motion.li
          key={s.key}
          initial={still ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ type: "spring", stiffness: 260, damping: 30, delay: still ? 0 : i * 0.08 }}
          className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-3"
        >
          <span className="flex flex-col items-center">
            <Mark state={s.state} />
            {i < steps.length - 1 && (
              <span
                className={cn("my-1 w-0.5 flex-1 rounded-full", s.state === "done" ? "bg-foreground" : "bg-border")}
              />
            )}
          </span>
          <div className="flex min-w-0 flex-col gap-2 pb-6">
            <span className="flex items-center gap-2 font-semibold text-sm">{s.title}</span>
            <p className="text-muted-foreground text-sm">{s.line}</p>
            {s.body}
          </div>
        </motion.li>
      ))}
    </ol>
  );
}

/* ---- stage 6: how the plan covers a statistical analysis plan ----------------------------------------------- */

type Cover = { part: string; state: "in" | "open" | "na"; where: string };

function estimatorState(p: Protocol, needed: boolean): Cover["state"] {
  if (p.estimator) return "in";
  return needed ? "open" : "na";
}

function coverage(p: Protocol): Cover[] {
  const groups = p.question_type === "compare_groups";
  const predictive = ["predict", "compare_methods", "ablation", "forecast"].includes(p.question_type);
  const open = (x: boolean) => (x ? "in" : "open") as Cover["state"];
  return [
    { part: "Estimand (ICH E9(R1))", state: open(Boolean(p.estimand)), where: "Step 1" },
    { part: "Roles of the columns, causal diagram", state: open((p.variables?.length ?? 0) > 0), where: "Step 2" },
    { part: "Rows, split, what was known", state: open(Boolean(p.strategy)), where: "Step 3" },
    { part: "Missing data", state: open(Boolean(p.missing && p.missing.primary !== "pending")), where: "Missing data" },
    {
      part: "Balance of the groups",
      state: groups && p.adjust_for.length > 0 ? open(Boolean(p.balance && p.balance.verdict !== "pending")) : "na",
      where: "Balance",
    },
    { part: "How the estimate is computed", state: estimatorState(p, groups || predictive), where: "Estimator" },
    { part: "Decision rule and smallest difference", state: open(p.analysis.rule.sesoi != null), where: "Step 5" },
    { part: "How each result will be read", state: open((p.readings?.length ?? 0) > 0), where: "Readings" },
    {
      part: "Power, rows the models need",
      state: open(Boolean(p.diagnosis && p.diagnosis.method !== "pending")),
      where: "Step 6",
    },
    { part: "Unmeasured confounding (E-value)", state: groups ? open(Boolean(p.e_value)) : "na", where: "Robustness" },
    { part: "Other analyses and rivals", state: open((p.forks?.length ?? 0) > 0), where: "Step 7" },
    { part: "Subgroups declared beforehand", state: p.subgroups?.subgroups.length ? "in" : "na", where: "Subgroups" },
    { part: "Multiple hypotheses", state: p.family ? "in" : "na", where: "Family" },
    { part: "What happens when an analysis fails", state: open((p.if_then?.length ?? 0) > 0), where: "If-then" },
    {
      part: "Figures and tables of the report",
      state: open((p.figures?.length ?? 0) > 0 && (p.tables?.length ?? 0) > 0),
      where: "Report",
    },
    { part: "Dry run in the sandbox", state: open(p.dry_run?.status === "passed"), where: "Step 8" },
    { part: "Independent review", state: open(Boolean(p.critique?.items.length)), where: "Step 9" },
  ];
}

const COVER_WORD: Record<Cover["state"], string> = { in: "In the plan", open: "Still open", na: "Not needed" };

const COVER_TONE: Record<Cover["state"], string> = {
  in: "bg-emerald-500/15 text-emerald-900 ring-emerald-500/30 dark:text-emerald-200",
  open: "bg-amber-500/15 text-amber-900 ring-amber-500/30 dark:text-amber-200",
  na: "bg-muted text-muted-foreground ring-foreground/10",
};

export function SapCoverage({ protocol }: { protocol: Protocol }) {
  const rows = coverage(protocol);
  const inPlan = rows.filter((r) => r.state === "in").length;
  const needed = rows.filter((r) => r.state !== "na").length;
  return (
    <section
      aria-label="What the plan covers"
      className="flex flex-col gap-3 rounded-2xl bg-card p-5 ring-1 ring-foreground/10"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="font-semibold text-sm">
          What the plan covers: {inPlan} of {needed} parts a statistical analysis plan must hold
        </h3>
        <span className="text-muted-foreground text-xs">Gamble et al. 2017; STROBE; TRIPOD+AI</span>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map((r) => (
          <li
            key={r.part}
            className={cn(
              "flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm ring-1",
              COVER_TONE[r.state],
            )}
          >
            <span className="min-w-0">{r.part}</span>
            <span className="shrink-0 text-xs">{COVER_WORD[r.state]}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
