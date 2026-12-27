"use client";

import { Play } from "lucide-react";
import { Bar, BarChart, Cell, XAxis, YAxis } from "recharts";

import { Button } from "@/components/ui/button";
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Spinner } from "@/components/ui/spinner";
import type { Design, DryRun, Protocol, StudyRecordItem } from "@/lib/api/services/fetch-design";

import { AskButton } from "./design-ask";
import { Approvals } from "./design-assistant";
import { LeakChips } from "./design-boards";
import { modelWords } from "./design-labels";

function clock(at: string) {
  return new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

/** After a failed dry run: the assistant fixing it (its change waits for you here), or a button to ask it. A plan
    changed after its last dry run says so. */
function FixLine({
  projectId,
  workspaceId,
  design,
  records,
  editable,
}: {
  projectId: string;
  workspaceId: string;
  design: Design;
  records: StudyRecordItem[];
  editable: boolean;
}) {
  const dry = design.protocol?.dry_run ?? null;
  const ended = records.filter((r) => r.kind === "design.dry_run" && r.object_id === design.id);
  const last = ended.at(-1);
  if (!dry && last && !design.dry_run.running) {
    const status = String((last.payload.dry_run as { status?: string } | undefined)?.status ?? "ended");
    return (
      <p className="rounded-xl bg-amber-500/10 px-4 py-3 text-amber-900 text-sm dark:text-amber-200">
        The plan changed after the last dry run ({status} at {clock(last.created_at)}): run it again on this version.
      </p>
    );
  }
  if (!dry || dry.status === "passed" || !last || design.dry_run.running) return null;
  const fix = records.find(
    (r) =>
      r.kind === "turn.started" &&
      r.seq > last.seq &&
      typeof r.payload.text === "string" &&
      r.payload.text.includes("[dry run failed]"),
  );
  const left = design.dry_run.budget - design.dry_run.attempts;
  if (!fix && last.actor.kind === "agent") {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-blue-500/8 px-4 py-3 text-sm">
        <span className="text-blue-900 dark:text-blue-200">
          The assistant ran this dry run after its fix; what it found is in the assistant's tab.
        </span>
        {editable && left > 0 && (
          <AskButton
            focus={{ kind: "dry_run", label: "The failed dry run", text: dry.note }}
            text="The dry run after your fix still failed. Look again: is the cause in the code or in the plan? Fix it or tell me what to change."
            label="Ask it to look again"
          />
        )}
      </div>
    );
  }
  if (!fix) {
    if (!editable || left <= 0) return null;
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-muted/60 px-4 py-3 text-sm">
        <span>The assistant can read the failure and fix the run function; each change waits for you.</span>
        <AskButton focus={{ kind: "dry_run", label: "The failed dry run", text: dry.note }} label="Ask it to fix" />
      </div>
    );
  }
  const ends = records.filter(
    (r) => r.kind === "turn.finished" && String(r.payload.turn_id) === String(fix.payload.turn_id),
  );
  const end = ends.at(-1);
  let line = "The assistant is reading the failure and fixing the run function.";
  if (end?.payload.status === "waiting_approval")
    line = editable
      ? "The assistant wrote a fix. Approve it and it runs the dry run again; reject it and nothing changes."
      : "The assistant wrote a fix, which waits for approval.";
  else if (end) line = "The assistant looked at the failure: its answer is in the assistant's tab.";
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-blue-500/8 px-4 py-3 text-sm">
      <span className="font-medium text-blue-900 dark:text-blue-200">{line}</span>
      {editable && <Approvals projectId={projectId} workspaceId={workspaceId} records={records} disabled={false} />}
    </div>
  );
}

const _STATUS_TEXT = {
  passed: "Passed: the code runs, builds what the plan says, and leaks nothing.",
  failed: "Did not run through.",
  mismatch: "Ran, but the code does not do what the plan says.",
  leak: "Ran, but the leakage checklist failed.",
} as const;

const WRITTEN_BY = {
  platform: "written by the platform from the plan",
  user: "written by you",
  agent: "written by the assistant",
} as const;

const _BADGE = { passed: "Passed", failed: "Failed", mismatch: "Needs a fix", leak: "Needs a fix" } as const;

function buttonText(running: boolean, ran: boolean, passed: boolean): string {
  if (running) return "Running the dry run…";
  if (passed) return "Dry run passed";
  return ran ? "Run the dry run again" : "Run the dry run";
}

const TIME_CHART = {
  seconds: { label: "One split", color: "var(--color-sky-500)" },
} satisfies ChartConfig;

/** How long one split of each configuration took in the sandbox: the longest bounds Execution's time. */
function ConfigTimes({ configs, matrix }: { configs: DryRun["configs"]; matrix: Protocol["matrix"] }) {
  // two configurations of one model are told apart by their number
  const named = (id: string) => {
    const model = matrix.find((c) => c.id === id)?.model;
    if (!model) return id;
    return matrix.filter((c) => c.model === model).length > 1 ? `${id} · ${modelWords(model)}` : modelWords(model);
  };
  const data = configs.map((c) => ({
    id: named(c.id),
    seconds: Math.max(0.1, Number((c.seconds / Math.max(1, c.folds)).toFixed(2))),
    ok: c.ok,
  }));
  // bars of the same shortest length would tell nothing
  if (data.every((d) => d.ok && d.seconds < 1))
    return (
      <p className="rounded-xl bg-card px-4 py-3 text-sm ring-1 ring-foreground/10">
        All {configs.length} configurations ran, each split in under a second: Execution will not take long.
      </p>
    );
  return (
    <section className="flex flex-col gap-2 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-medium text-sm">Time of one split of each configuration, in the sandbox</h3>
        <span className="text-muted-foreground text-xs">
          {configs.filter((c) => c.ok).length} of {configs.length} ran
        </span>
      </div>
      <ChartContainer config={TIME_CHART} className="w-full" style={{ height: 28 + data.length * 30 }}>
        <BarChart data={data} layout="vertical" margin={{ left: 4, right: 56, top: 0, bottom: 0 }}>
          <XAxis type="number" hide />
          <YAxis type="category" dataKey="id" width={132} axisLine={false} tickLine={false} tick={{ fontSize: 11 }} />
          <ChartTooltip content={<ChartTooltipContent hideIndicator />} />
          <Bar
            dataKey="seconds"
            radius={4}
            barSize={16}
            label={{ position: "right", fontSize: 11, formatter: (v: unknown) => `${String(v)} s` }}
          >
            {data.map((d) => (
              <Cell key={d.id} fill={d.ok ? "var(--color-sky-500)" : "var(--color-rose-500)"} />
            ))}
          </Bar>
        </BarChart>
      </ChartContainer>
      {configs
        .filter((c) => !c.ok)
        .map((c) => (
          <p key={c.id} className="text-sm">
            <span className="font-medium">{named(c.id)}</span> failed: {c.error}
            {c.line ? ` at line ${c.line}` : ""}
          </p>
        ))}
    </section>
  );
}

/** Step 8: the run function on one repeat of the folds of the development rows with the outcome shuffled. No result
    is shown; step 6 reads the noise of the folds. */
export function DryRunStep({
  projectId,
  workspaceId,
  design,
  records,
  editable,
  starting,
  onStart,
}: {
  projectId: string;
  workspaceId: string;
  design: Design;
  records: StudyRecordItem[];
  editable: boolean;
  starting: boolean;
  onStart: () => void;
}) {
  const dry = design.protocol?.dry_run ?? null;
  const running = design.dry_run.running;
  const left = design.dry_run.budget - design.dry_run.attempts;
  const _usage = dry ? Math.min(100, (dry.estimate_seconds / Math.max(dry.budget_seconds, 1)) * 100) : 0;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-end gap-3">
        <span className="min-w-0 flex-1 basis-56 text-muted-foreground text-sm">
          Run function: {WRITTEN_BY[design.run_function.by]} ·{" "}
          {left > 0
            ? `${left} of ${design.dry_run.budget} tries left on this version`
            : "no tries left on this version"}
        </span>
        {editable && (
          <Button onClick={onStart} disabled={starting || running || dry?.status === "passed" || left <= 0}>
            {running ? <Spinner data-icon="inline-start" /> : <Play data-icon="inline-start" />}
            {buttonText(running, dry !== null, dry?.status === "passed")}
          </Button>
        )}
      </div>
      <FixLine projectId={projectId} workspaceId={workspaceId} design={design} records={records} editable={editable} />
      {!dry && !running && (
        <p className="text-muted-foreground text-sm">
          The dry run reads the development rows with the outcome shuffled, so it shows no result. It checks that the
          code runs, that it builds what the plan says, and how long Execution will take.
        </p>
      )}
      {dry && (
        <>
          <p className="text-muted-foreground text-sm">{dry.note}</p>
          {dry.problems.length > 0 && (
            <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
              {dry.problems.map((p) => (
                <li key={`${p.code}-${p.field}-${p.message}`}>{p.message}</li>
              ))}
            </ul>
          )}
          {dry.over_budget && (
            <p className="text-sm">
              Over the budget: compare fewer arms, or submit with a reason for the Project Manager.
            </p>
          )}
          {dry.configs.length > 0 && <ConfigTimes configs={dry.configs} matrix={design.protocol?.matrix ?? []} />}
          {dry.leakage.length > 0 && (
            <div className="flex flex-col gap-2">
              <h3 className="font-medium text-sm">Leakage checklist on the fitted pipeline</h3>
              <LeakChips items={dry.leakage} />
            </div>
          )}
          {dry.environment.id && (
            <p className="text-muted-foreground text-xs">
              Scored by the platform's own read-only code{dry.scorer_verified ? " (checked)" : ""} · Python{" "}
              {dry.environment.python}
            </p>
          )}
        </>
      )}
    </div>
  );
}
