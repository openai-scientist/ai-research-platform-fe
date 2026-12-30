"use client";

import { useEffect, useState } from "react";

import type { ExecutionDesign, Part, SandboxRun } from "@/lib/api/services/fetch-execution";

import type { KeptAside } from "../execution-model";
import { LOG_MS, useStreamed } from "../live";
import { momentOf, scoresOf, scoresReading, turnsOf, turnsWon } from "../scene-model";
import { RunLog } from "./run-log";
import { Scene } from "./test-scene";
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

/** One run as a picture that keeps its place: empty while the run works, its scores landing in it when they come. */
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
  const shown = useStreamed(cells, play, LOG_MS);
  const landing = done && shown < cells;

  const unseen = part === "sealed" && !kept.openedBefore;
  let now = "This run has not started yet.";
  if (working) now = momentOf(run.stage, { design, part, kept: kept.rows }).text;
  else if (landing) now = "The scores are in.";
  else if (done) now = scoresReading(run, design, unseen) || "The run is finished and its results are recorded.";

  const drawn = Boolean(design && rows !== undefined && models > 0 && (!done || mine.size > 0));
  const won = design && done && !landing ? turnsWon(design, part === "sealed" ? scoresOf(first, design) : mine) : null;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Scene now={now} aside={working && since ? <Elapsed since={since} /> : undefined}>
        {drawn && design && rows !== undefined && (
          <>
            <TurnTable
              design={design}
              development={Math.max(0, rows - kept.rows)}
              kept={kept}
              scores={part === "sealed" ? scoresOf(first, design) : done ? mine : undefined}
              last={part === "sealed" && done ? mine : undefined}
              given={landing ? shown : undefined}
              focus={part === "sealed" ? "last" : "turns"}
              working={working}
              lastNote={kept.opened ? "In the Confirm step" : "Not opened yet"}
            />
            {part === "development" && (
              <div className="flex flex-col gap-1">
                {/* its line is kept, so that nothing moves when it comes */}
                {(working || landing || won !== null) && (
                  <p className="min-h-5 text-foreground text-xs leading-relaxed">{won}</p>
                )}
                <TurnsKey design={design} />
              </div>
            )}
          </>
        )}
        {working && (
          <p className="text-[11.5px] text-muted-foreground leading-relaxed">
            The scores land here when the test ends. You can leave this page.
          </p>
        )}
      </Scene>
      {run && done && !drawn && <RunLog run={run} design={design} play={play} />}
    </div>
  );
}
