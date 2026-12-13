import { useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import type { AgentMode } from "@/lib/api/services/dsw";

import { AgentAvatar, StatusPill } from "../../../_components/run-studio/run-bits";
import { runHref } from "./dossier-list";
import type { RunItem } from "./dossier-model";
import { draftPlan, reviews, setupFor, startedAt } from "./run-adapter";
import { runDecisions, useRunSteps } from "./use-run-decisions";

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card size="sm" className="min-w-0">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-3 wrap-anywhere text-sm">{children}</CardContent>
    </Card>
  );
}

export function NeedsYou({ runs }: { runs: readonly RunItem[] }) {
  const pending = runs.filter((r) => r.state === "waiting");
  return (
    <div className="flex flex-col gap-2">
      {pending.length
        ? pending.map((r) => (
            <Link
              key={r.run.id}
              href={runHref(r) + (r.legacy ? "&" : "?") + "decision=1"}
              className="rounded-lg bg-amber-500/10 p-2 text-xs hover:underline"
            >
              {r.tag} · {r.open[0] || r.phaseText}
            </Link>
          ))
        : "No pending decisions."}
    </div>
  );
}

export function RunHome({
  projectId,
  runs,
  inputs,
  canWrite,
  busy,
  start,
}: {
  projectId: string;
  runs: RunItem[];
  inputs: string[];
  canWrite: boolean;
  busy: boolean;
  start: (goal: string, mode: AgentMode) => void;
}) {
  const [goal, setGoal] = useState("");
  const [mode, setMode] = useState<AgentMode>("guided");
  const [draft, setDraft] = useState(false);
  const router = useRouter();
  const plan = draftPlan(mode);
  const setup = setupFor(runs);
  const current = runs.find((r) => r.state === "waiting" || r.state === "active");
  const { steps } = useRunSteps(projectId, runs.slice(0, 5), true);
  const activity = runs
    .slice(0, 5)
    .flatMap((r) =>
      runDecisions(r, steps(r.run.id))
        .reverse()
        .map((a) => ({ ...a, r })),
    )
    .slice(0, 6);
  const chips = (
    <div className="flex flex-wrap gap-1.5">
      {(inputs.length ? inputs : ["Choose data at start"]).map((i) => (
        <Badge key={i} variant="secondary" className="max-w-full">
          <span className="truncate">{i}</span>
        </Badge>
      ))}
      {setup.locks.map((l) => (
        <Badge key={l} variant="outline" className="h-auto whitespace-normal">
          Locked · {l}
        </Badge>
      ))}
    </div>
  );
  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="flex min-w-0 flex-col gap-4">
        {canWrite && (
          <Panel title="Start a new run">
            <Textarea
              aria-label="Run goal"
              placeholder="What would you like to learn or prepare?"
              value={goal}
              disabled={busy}
              onChange={(e) => {
                setGoal(e.target.value);
                setDraft(false);
              }}
            />
            <div className="flex flex-wrap justify-between gap-2">
              <NativeSelect
                aria-label="Review mode"
                value={mode}
                disabled={busy}
                onChange={(e) => setMode(e.target.value as AgentMode)}
              >
                {Object.entries(reviews).map(([value, label]) => (
                  <NativeSelectOption key={value} value={value}>
                    Review · {label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <Button size="sm" disabled={busy || !goal.trim()} onClick={() => setDraft(true)}>
                Draft plan
              </Button>
            </div>
            {draft && (
              <div className="flex flex-col gap-3 rounded-lg border bg-muted/20 p-3">
                <strong>{goal}</strong>
                {chips}
                <ol>
                  {plan.steps.map((p) => (
                    <li key={p.key} className="flex items-center gap-2 py-1 text-xs">
                      <span className="font-mono text-muted-foreground">0{p.number}</span>
                      {p.title}
                      {p.stop && <Badge variant="secondary">Review</Badge>}
                    </li>
                  ))}
                </ol>
                <span className="text-muted-foreground text-xs">
                  Sample estimate · {plan.estimate} · Review stops may vary with data.
                </span>
                <details>
                  <summary className="cursor-pointer text-xs">API contract</summary>
                  <pre className="overflow-auto whitespace-pre-wrap text-xs">
                    {JSON.stringify({ session: { mode }, turn: { text: goal.trim() } }, null, 2)}
                  </pre>
                </details>
                <Button disabled={busy} className="self-start" onClick={() => start(goal.trim(), mode)}>
                  Start run
                </Button>
              </div>
            )}
          </Panel>
        )}
        <Panel title="Run history">
          {runs.length ? (
            <div className="overflow-x-auto">
              <table className="w-full whitespace-nowrap text-left text-xs">
                <thead className="text-muted-foreground">
                  <tr>
                    {["Run", "What it did", "Status", "Output", "Started"].map((h) => (
                      <th key={h} className="px-2 pb-2 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {runs.map((r) => {
                    const date = startedAt(r.run.id);
                    return (
                      <tr
                        key={r.run.id}
                        className="cursor-pointer border-t hover:bg-muted/50 [&>td]:p-2"
                        onClick={() => router.push(runHref(r))}
                      >
                        <td>
                          <Link className="font-mono" href={runHref(r)} onClick={(e) => e.stopPropagation()}>
                            {r.tag}
                          </Link>
                        </td>
                        <td>
                          <div className="max-w-56 truncate font-medium" title={r.run.name}>
                            {r.run.name}
                          </div>
                          <span className="text-muted-foreground">
                            {r.state === "done"
                              ? "Done"
                              : r.phase
                                ? r.phase.title + " · " + r.phase.phase + "/9"
                                : r.loading
                                  ? "Loading…"
                                  : "—"}
                          </span>
                        </td>
                        <td>
                          {r.state === "unknown" ? (
                            "—"
                          ) : (
                            <StatusPill
                              status={r.state === "active" ? "running" : r.state === "done" ? "completed" : "waiting"}
                            />
                          )}
                        </td>
                        <td className="max-w-24 truncate" title={r.progress?.clean_version ?? undefined}>
                          {r.progress?.clean_version || "—"}
                        </td>
                        <td>{date ? new Date(date).toLocaleString() : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            "No runs yet."
          )}
        </Panel>
      </div>
      <aside className="flex min-w-0 flex-col gap-4">
        <Panel title="Needs you">
          <NeedsYou runs={runs} />
        </Panel>
        <Panel title="Right now">
          {current ? (
            <Link href={runHref(current)} className="flex items-center gap-2 hover:underline">
              <AgentAvatar agent="steward" />
              {current.tag} · {current.phaseText} · {current.state === "waiting" ? "Waiting for you" : "In progress"}
            </Link>
          ) : (
            "No active run."
          )}
        </Panel>
        <Panel title="Setup">
          {chips}Purpose · {setup.purpose || "Not set"}
          {!setup.locks.length && (
            <span className="text-muted-foreground text-xs">No locked constraints recorded.</span>
          )}
        </Panel>
        <Panel title="Recent agent activity">
          {activity.length
            ? activity.map((a) => (
                <Link key={a.r.run.id + a.key} className="text-xs hover:underline" href={runHref(a.r)}>
                  {a.r.tag} · {a.what}
                </Link>
              ))
            : "No activity recorded."}
        </Panel>
      </aside>
    </div>
  );
}
