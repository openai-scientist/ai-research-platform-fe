"use client";

import { useEffect, useState } from "react";

import type { ExecutionDesign, Part, SandboxRun } from "@/lib/api/services/fetch-execution";

import type { KeptAside } from "../execution-model";
import { LOG_MS, useStreamed } from "../live";
import { type Moment, momentOf, replayed, scoresOf, scoresReading, strokes, turnsOf, turnsWon } from "../scene-model";
import { RunLog } from "./run-log";
import { Scene, StageLine, useTurn } from "./test-scene";
import { TurnsKey, TurnTable } from "./turn-table";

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
  const turns = part === "development" ? turnsOf(design) : null;
  const cells = models * (turns?.each ? turns.drawn : 1);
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

  const drawn = Boolean(design && rows !== undefined && models > 0 && (!done || mine.size > 0));
  const cycling = useTurn(moment?.stage === "train", turns?.drawn ?? 1);
  // a replay lights the turn whose scores are landing
  const landing =
    !working && moment?.stage === "score" && turns?.each ? Math.floor((moment.cells ?? 0) / models) : null;
  const turn = cycling ?? landing;
  const won = design && done && !moment ? turnsWon(design, part === "sealed" ? scoresOf(first, design) : mine) : null;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Scene
        line={(working || done) && <StageLine at={moment?.stage ?? null} />}
        now={now}
        aside={working && since ? <Elapsed since={since} /> : undefined}
      >
        {drawn && design && rows !== undefined && (
          <>
            <TurnTable
              design={design}
              development={Math.max(0, rows - kept.rows)}
              kept={kept}
              scores={part === "sealed" ? scoresOf(first, design) : done ? mine : undefined}
              last={part === "sealed" && done ? mine : undefined}
              given={moment?.cells}
              focus={part === "sealed" ? "last" : "turns"}
              turn={turn}
              working={working}
              lastNote={kept.opened ? "In the Confirm step" : "Not opened yet"}
            />
            {part === "development" && (
              <div className="flex flex-col gap-1">
                {won && <p className="text-foreground text-xs leading-relaxed">{won}</p>}
                <TurnsKey design={design} />
              </div>
            )}
          </>
        )}
        {working && (
          <p className="text-[11.5px] text-muted-foreground leading-relaxed">
            The sandbox gives all the scores at once when it ends, and they land here. You can leave this page.
            {turn !== null && " The moving highlight shows how the test works, not how far it is."}
          </p>
        )}
      </Scene>
      {run && done && !drawn && <RunLog run={run} design={design} play={play} />}
    </div>
  );
}
