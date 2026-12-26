"use client";

import { useEffect, useState } from "react";

import { ChevronDown } from "lucide-react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { ExecutionDesign, Part, SandboxRun } from "@/lib/api/services/fetch-execution";

import type { KeptAside } from "../execution-model";
import { LOG_MS, useStreamed } from "../live";
import { type Moment, momentOf, replayed, scoresOf, scoresReading, strokes } from "../scene-model";
import { RunLog } from "./run-log";
import { cloudParts, RowCloud, Scene, ScoreLanes, StageLine, UnseenLines, useTurn, WaitingLanes } from "./test-scene";

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor(s / 60) % 60;
  return `${hours ? `${hours}:${two(minutes)}` : minutes}:${two(s % 60)}`;
};

/** The time since a run started, by the second. */
function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <span
      className="shrink-0 font-mono text-muted-foreground text-xs tabular-nums"
      role="timer"
      aria-label="Time since it started"
    >
      {clock(now - Date.parse(since))}
    </span>
  );
}

/** One run as a picture: where it is while it works, its scores one by one when they come in. */
export function RunScene({
  run,
  design,
  part,
  since,
  play,
  kept,
  rows,
  first,
}: {
  run: SandboxRun | undefined;
  design: ExecutionDesign | undefined;
  part: Part;
  since: string | undefined;
  /** Grows each time the result should be written out again. */
  play: number;
  kept: KeptAside;
  /** All the rows of the locked data. */
  rows: number | undefined;
  /** The run on the development rows, beside which the one on the rows kept aside is read. */
  first?: SandboxRun;
}) {
  const done = run?.status === "done" && Boolean(run.result);
  const working = run?.status === "running";
  const mine = scoresOf(run, design);
  const models = design?.configs.length ?? 0;
  const cells = part === "sealed" ? models : models * Math.max(1, ...[...mine.values()].map((s) => s.byPart.length));
  const total = strokes(cells);
  const shown = useStreamed(total, play, LOG_MS);
  const told = { design, part, kept: kept.rows };

  let moment: (Moment & { cells?: number }) | null = null;
  if (working) moment = momentOf(run.stage, told);
  else if (done && shown < total) moment = replayed(shown, cells, told);

  const unseen = part === "sealed" && !kept.openedBefore;
  let now = "This run has not started yet.";
  if (moment) now = moment.text;
  else if (done) now = scoresReading(run, design, unseen) || "The run is finished and its results are recorded.";

  const drawn = design && models > 0 && (!done || mine.size > 0);
  const parts = part === "development" ? cloudParts(design) : 1;
  const cycling = useTurn(moment?.stage === "train", parts);
  // a replay lights the part whose scores are landing
  const landing =
    !working && moment?.stage === "score" && parts > 1 ? Math.floor((moment.cells ?? 0) / models) % parts : null;
  const turn = cycling ?? landing;
  const given = moment?.cells ?? Number.POSITIVE_INFINITY;
  const cloud = rows !== undefined && (
    <RowCloud
      development={Math.max(0, rows - kept.rows)}
      kept={part === "development" ? { ...kept, opened: false } : kept}
      parts={parts}
      turn={turn}
    />
  );

  let picture = cloud;
  if (drawn && part === "sealed" && done)
    picture = (
      <UnseenLines
        design={design}
        development={scoresOf(first, design)}
        sealed={mine}
        kept={kept.rows}
        locked={false}
        given={given}
      />
    );
  else if (drawn)
    picture = (
      <div className="grid @2xl:grid-cols-[12rem_minmax(0,1fr)] grid-cols-1 items-center gap-x-8 gap-y-5">
        <div className="flex flex-col gap-1.5">
          {cloud}
          {turn !== null && (
            <p className="text-center text-[11.5px] text-muted-foreground leading-snug">
              Bright: the part being tested. The rest is what the models learn from.
            </p>
          )}
        </div>
        {done ? (
          <ScoreLanes design={design} scores={mine} given={given} />
        ) : (
          <WaitingLanes design={design} working={working} />
        )}
      </div>
    );

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Scene
        line={(working || done) && <StageLine at={moment?.stage ?? null} />}
        now={now}
        aside={working && since ? <Elapsed since={since} /> : undefined}
      >
        {picture}
        {working && (
          <p className="text-[11.5px] text-muted-foreground leading-relaxed">
            The sandbox gives all the scores at once when it ends, and they land here. You can leave this page.
            {turn !== null && " The moving dots show how the test works, not how far it is."}
          </p>
        )}
      </Scene>
      {run && done && (
        <Collapsible className="group" defaultOpen={!drawn}>
          <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm px-1 py-1 text-muted-foreground text-xs outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            Every step of this run, and its checks for leaks
            <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" aria-hidden />
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-1.5">
            <RunLog run={run} design={design} play={drawn ? 0 : play} />
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}
