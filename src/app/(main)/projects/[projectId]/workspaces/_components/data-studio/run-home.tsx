import { useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { ChevronDown } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Empty, EmptyDescription, EmptyHeader } from "@/components/ui/empty";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import type { AgentMode } from "@/lib/api/services/dsw";

import { AgentAvatar, StatusPill } from "../../../_components/run-studio/run-bits";
import { runHref } from "./dossier-list";
import type { RunItem } from "./dossier-model";
import { draftPlan, reviews, setupFor, startedAt } from "./run-adapter";
import { runDecisions, useRunSteps } from "./use-run-decisions";

function EmptyRun({ children }: { children: React.ReactNode }) {
  return (
    <Empty className="gap-1 p-2 md:p-2">
      <EmptyHeader>
        <EmptyDescription>{children}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="min-w-0 gap-4">
      <CardHeader>
        <CardTitle className="font-semibold text-base tracking-tight">{title}</CardTitle>
      </CardHeader>
      <CardContent className="flex min-w-0 flex-col gap-3 wrap-anywhere text-sm">{children}</CardContent>
    </Card>
  );
}

export function NeedsYou({ runs }: { runs: readonly RunItem[] }) {
  const pending = runs.filter((r) => r.state === "waiting");
  return (
    <div className="flex flex-col gap-2">
      {pending.length ? (
        pending.map((r) => (
          <Link
            key={r.run.id}
            href={runHref(r) + (r.legacy ? "&" : "?") + "decision=1"}
            className="rounded-lg bg-amber-500/10 p-2 text-xs hover:underline"
          >
            {r.tag} · {r.open[0] || r.phase?.summary || r.phaseText}
          </Link>
        ))
      ) : (
        <EmptyRun>No pending decisions.</EmptyRun>
      )}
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
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,1fr)_19rem]">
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
              <Select value={mode} disabled={busy} onValueChange={(value) => setMode(value as AgentMode)}>
                <SelectTrigger size="sm" aria-label="Review mode" className="min-w-0 max-w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectGroup>
                    {Object.entries(reviews).map(([value, label]) => (
                      <SelectItem key={value} value={value}>
                        Review · {label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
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
                <Collapsible>
                  <CollapsibleTrigger asChild>
                    <Button type="button" variant="ghost" size="sm" className="group w-full justify-between">
                      API contract
                      <ChevronDown className="group-data-[state=open]:rotate-180" />
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent className="pt-3">
                    <pre className="overflow-auto whitespace-pre-wrap text-xs">
                      {JSON.stringify({ session: { mode }, turn: { text: goal.trim() } }, null, 2)}
                    </pre>
                  </CollapsibleContent>
                </Collapsible>
                <Button disabled={busy} className="self-start" onClick={() => start(goal.trim(), mode)}>
                  Start run
                </Button>
              </div>
            )}
          </Panel>
        )}
        <Panel title="Run history">
          {runs.length ? (
            <div className="@container min-w-0">
              <Table aria-label="Run history" className="@max-[42rem]:block">
                <TableHeader className="@max-[42rem]:sr-only text-muted-foreground">
                  <TableRow>
                    {["Run", "What it did", "Status", "Output", "Started"].map((h) => (
                      <TableHead key={h} className="px-2 font-medium">
                        {h}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody className="@max-[42rem]:block">
                  {runs.map((r) => {
                    const date = startedAt(r.run);
                    return (
                      <TableRow
                        key={r.run.id}
                        className="cursor-pointer border-t hover:bg-muted/50 [&>td]:p-2 @max-[42rem]:grid @max-[42rem]:grid-cols-[auto_minmax(0,1fr)_auto] @max-[42rem]:items-center @max-[42rem]:py-2 @max-[42rem]:[&>td]:p-1"
                        onClick={() => router.push(runHref(r))}
                      >
                        <TableCell>
                          <Link className="font-mono" href={runHref(r)} onClick={(e) => e.stopPropagation()}>
                            {r.tag}
                          </Link>
                        </TableCell>
                        <TableCell>
                          <div className="max-w-40 truncate font-medium @max-[42rem]:max-w-full" title={r.title}>
                            {r.title}
                          </div>
                          <span className="text-muted-foreground">
                            {r.state === "done"
                              ? "Done"
                              : r.phase
                                ? r.phase.title + " · " + r.phase.phase + "/9"
                                : r.loading
                                  ? "Loading…"
                                  : "Phase unavailable"}
                          </span>
                        </TableCell>
                        <TableCell>
                          {r.state === "unknown" ? (
                            <Badge variant="secondary">{r.loading ? "Loading…" : "Status unavailable"}</Badge>
                          ) : (
                            <StatusPill
                              status={r.state === "active" ? "running" : r.state === "done" ? "completed" : "waiting"}
                            />
                          )}
                        </TableCell>
                        <TableCell
                          className="max-w-32 truncate @max-[42rem]:col-span-2 @max-[42rem]:max-w-full @max-[42rem]:text-xs"
                          title={r.progress?.clean_version ?? undefined}
                        >
                          <span className="hidden @max-[42rem]:inline">Output · </span>
                          {r.progress?.clean_version || "No output yet"}
                        </TableCell>
                        <TableCell className="@max-[42rem]:text-xs">
                          {date ? (
                            <time dateTime={date} title={new Date(date).toLocaleString()}>
                              {new Date(date).toLocaleString("en", {
                                month: "short",
                                day: "numeric",
                                hour: "numeric",
                                minute: "2-digit",
                              })}
                            </time>
                          ) : (
                            "Not recorded"
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          ) : (
            <EmptyRun>No runs yet.</EmptyRun>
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
            <EmptyRun>No active run.</EmptyRun>
          )}
        </Panel>
        <Panel title="Setup">
          {chips}Purpose · {setup.purpose || "Not set"}
          {!setup.locks.length && (
            <span className="text-muted-foreground text-xs">No locked constraints recorded.</span>
          )}
        </Panel>
        <Panel title="Recent agent activity">
          {activity.length ? (
            activity.map((a) => (
              <Link key={a.r.run.id + a.key} className="text-sm hover:underline" href={runHref(a.r)}>
                {a.r.tag} · {a.what}
              </Link>
            ))
          ) : (
            <EmptyRun>No activity recorded.</EmptyRun>
          )}
        </Panel>
      </aside>
    </div>
  );
}
