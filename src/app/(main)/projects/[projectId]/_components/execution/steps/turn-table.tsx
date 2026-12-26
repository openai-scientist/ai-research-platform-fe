"use client";

import type { ReactNode } from "react";

import { cn } from "cn";
import { Lock, LockOpen } from "lucide-react";

import type { ExecutionDesign } from "@/lib/api/services/fetch-execution";

import { type KeptAside, metricOf } from "../execution-model";
import { bestAt, bestModel, type SceneModel, type Score, sceneModels, type Turns, turnsOf } from "../scene-model";

/* The test as one picture for the whole stage: a row for each turn, which rows the models learn from and which one
   they are scored on, and the scores beside it. The plan leaves it empty, the run fills it in, and the last row is
   the one test on the rows kept aside. */

const number = (n: number) => n.toLocaleString("en-US");
/** More models than this do not fit beside the rows: they are listed under them. */
const BESIDE = 4;

type Shade = "learn" | "test" | "none";

const SHADES: Record<Shade, string> = {
  learn: "bg-sky-600/20 dark:bg-sky-400/25",
  test: "bg-sky-600 dark:bg-sky-400",
  none: "bg-muted-foreground/10",
};

function shadeOf(turns: Turns, turn: number, part: number): Shade {
  if (turns.way === "parts") return part === turn ? "test" : "learn";
  // rows in time order: learn from what came before, be scored on what comes next
  if (part <= turn) return "learn";
  return part === turn + 1 ? "test" : "none";
}

/** The rows as one line: those of the run in their parts, then those kept aside, as long as they are many. */
function RowsLine({
  development,
  aside,
  shades,
  open,
}: {
  development: number;
  aside: number;
  shades: Shade[];
  /** The rows kept aside are the ones scored. */
  open?: boolean;
}) {
  return (
    <span className="flex h-2 items-stretch gap-2.5" aria-hidden>
      <span className="flex min-w-0 gap-0.5" style={{ flex: `${development} 1 0%` }}>
        {shades.map((shade, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts stay in their order
          <span key={i} className={cn("min-w-0 flex-1 rounded-full", SHADES[shade])} />
        ))}
      </span>
      {aside > 0 && (
        <span
          className={cn("min-w-12 rounded-full", open ? "bg-amber-500" : "bg-amber-500/20")}
          style={{ flex: `${aside} 1 0%` }}
        />
      )}
    </span>
  );
}

const Waiting = ({ pulse }: { pulse?: boolean }) => (
  <span
    className={cn(
      "inline-block size-1.5 rounded-full bg-muted-foreground/35",
      pulse && "bg-sky-500 motion-safe:animate-pulse",
    )}
    aria-hidden
  />
);

function Value({ value, best, enter }: { value: number; best: boolean; enter: boolean }) {
  return (
    <span
      className={cn(
        "tabular-nums",
        best ? "font-semibold text-teal-700 dark:text-teal-300" : "text-foreground",
        enter && "fade-in animate-in duration-300",
      )}
    >
      {value.toFixed(2)}
    </span>
  );
}

function asideState({ planned, opened, openedBefore }: KeptAside): string {
  if (opened) return "opened";
  if (openedBefore) return "opened before";
  return planned ? "kept aside" : "not tested";
}

export interface TurnTableProps {
  design: ExecutionDesign;
  /** The rows the models learn from. */
  development: number;
  kept: KeptAside;
  /** What each model scored in the turns; absent before the run is done. */
  scores?: Map<string, Score>;
  /** What each model scored on the rows kept aside. */
  last?: Map<string, Score>;
  /** How many scores to show so far, turn after turn, or model after model in the last test. */
  given?: number;
  /** What the reader should look at. */
  focus?: "turns" | "last";
  /** The turn that is lit up while the models learn. */
  turn?: number | null;
  /** The sandbox is at work on what is in focus. */
  working?: boolean;
  /** Stands where the scores of the last test will be. */
  lastNote?: ReactNode;
}

export function TurnTable({
  design,
  development,
  kept,
  scores,
  last,
  given = Number.POSITIVE_INFINITY,
  focus = "turns",
  turn = null,
  working = false,
  lastNote,
}: TurnTableProps) {
  const models = sceneModels(design);
  const turns = turnsOf(design);
  const higher = design.rule.higher_is_better;
  const aside = kept.rows;
  const hasLast = aside > 0 && kept.planned;
  const enter = given !== Number.POSITIVE_INFINITY;

  // the count of scores given so far is about the part in focus: the other is there in full
  const inTurns = focus === "turns" ? given : Number.POSITIVE_INFINITY;
  const inLast = focus === "last" ? given : Number.POSITIVE_INFINITY;
  const rounds = Math.max(1, ...[...(scores?.values() ?? [])].map((s) => s.byPart.length));
  const each = Boolean(turns?.each && scores && rounds === turns.drawn);
  const complete = inTurns >= (each ? rounds : 1) * models.length;
  const best = scores && complete ? bestModel(scores, higher) : null;
  const lastBest = last && inLast >= models.length ? bestModel(last, higher) : null;

  const learnt: Shade[] = Array.from({ length: turns ? turns.parts : 1 }, () => "learn");
  const rows = Array.from({ length: turns?.drawn ?? 0 }, (_, t) => ({
    key: `turn-${t + 1}`,
    label: `Turn ${t + 1}`,
    shades: Array.from({ length: turns?.parts ?? 1 }, (_, part) => (turns ? shadeOf(turns, t, part) : "learn")),
    dim: focus === "last" || (turn !== null && turn !== t),
    cell: (model: SceneModel, i: number) => {
      const value = scores?.get(model.id)?.byPart[t];
      if (each && value !== undefined && t * models.length + i < inTurns)
        return <Value value={value} best={bestAt(scores, t, higher) === model.id} enter={enter && focus === "turns"} />;
      return each || !scores ? <Waiting pulse={working && focus === "turns" && turn === t} /> : null;
    },
  }));

  const average = (model: SceneModel) => {
    const score = scores?.get(model.id);
    if (!score || !complete) return null;
    return (
      <span className="flex flex-col">
        <Value value={score.value} best={best === model.id} enter={enter && focus === "turns"} />
        {!each && score.byPart.length > 1 && (
          <span className="text-[10.5px] text-muted-foreground tabular-nums">
            {Math.min(...score.byPart).toFixed(2)} to {Math.max(...score.byPart).toFixed(2)}
          </span>
        )}
      </span>
    );
  };
  const lastCell = (model: SceneModel, i: number) => {
    const score = last?.get(model.id);
    return score && i < inLast ? (
      <Value value={score.value} best={lastBest === model.id} enter={enter && focus === "last"} />
    ) : (
      <Waiting pulse={working && focus === "last"} />
    );
  };

  const showNote = hasLast && !last && !(working && focus === "last") && lastNote;
  const lastOpen = Boolean(last) || (working && focus === "last");
  const dimmed = "opacity-45 transition-opacity duration-300";
  const label = "py-1.5 pr-3 text-left font-normal text-muted-foreground text-xs whitespace-nowrap";
  const center = "px-1.5 py-1.5 text-center text-xs";
  const LockIcon = kept.opened ? LockOpen : Lock;
  const beside = models.length > 0 && models.length <= BESIDE;

  let cut = "";
  if (turns?.way === "parts") cut = `, in ${turns.all / turns.repeats} parts`;
  else if (turns) cut = ", in time order";
  const heading = (
    <span className="flex items-start gap-2.5">
      <span className="min-w-0" style={{ flex: `${development} 1 0%` }}>
        <strong className="font-semibold text-foreground">{number(development)} rows</strong>
        {cut}
      </span>
      {aside > 0 && (
        <span className="min-w-12" style={{ flex: `${aside} 1 0%` }}>
          <strong className="block whitespace-nowrap font-semibold text-foreground">
            {number(aside)}
            <span className="@2xl:inline hidden"> rows</span>
          </strong>
          <span className="block leading-tight">{asideState(kept)}</span>
        </span>
      )}
    </span>
  );

  /** The picture with its scores beside it, or alone with the models listed under it. */
  const table = (withModels: boolean) => (
    <table className="w-full table-fixed border-collapse">
      <caption className="sr-only">
        {turns ? "The turns of the test" : "The test"}: the rows each uses and what each model scores
      </caption>
      <colgroup>
        <col className="w-[4.75rem]" />
        <col />
        {withModels && models.map((m) => <col key={m.id} className="w-[17%]" />)}
      </colgroup>
      <thead>
        <tr className="align-bottom">
          <td />
          <th scope="col" className="pb-2 text-left font-normal text-[11.5px] text-muted-foreground leading-snug">
            {heading}
          </th>
          {withModels &&
            models.map((m) => (
              <th
                key={m.id}
                scope="col"
                className="px-1.5 pb-2 text-center font-semibold text-foreground text-xs leading-snug [overflow-wrap:anywhere]"
              >
                {m.name}
                {!scores && (
                  <span className="mt-0.5 block font-normal text-[11px] text-muted-foreground leading-snug">
                    {m.baseline ? "The one to beat" : m.reads}
                  </span>
                )}
              </th>
            ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className={cn("transition-opacity duration-300", row.dim && dimmed)}>
            <th scope="row" className={label}>
              {row.label}
            </th>
            <td className="py-1.5">
              <RowsLine development={development} aside={aside} shades={row.shades} />
            </td>
            {withModels &&
              models.map((m, i) => (
                <td key={m.id} className={center}>
                  {row.cell(m, i)}
                </td>
              ))}
          </tr>
        ))}
        {(!turns || (withModels && scores)) && (
          <tr className={cn(turns && "border-border/70 border-t", focus === "last" && dimmed)}>
            <th scope="row" className={cn(label, "font-medium text-foreground")}>
              {turns ? "Average" : "Score"}
            </th>
            <td className="py-1.5">{!turns && <RowsLine development={development} aside={aside} shades={learnt} />}</td>
            {withModels &&
              models.map((m) => (
                <td key={m.id} className={center}>
                  {average(m) ?? <Waiting pulse={working && focus === "turns"} />}
                </td>
              ))}
          </tr>
        )}
        {hasLast && (
          <tr className="border-border/70 border-t">
            <th scope="row" className={cn(label, "py-3", focus === "last" && "font-medium text-foreground")}>
              Last test
            </th>
            <td className="py-3">
              <span className="relative block">
                <RowsLine development={development} aside={aside} shades={learnt} open={lastOpen} />
                {!lastOpen && (
                  <span className="absolute inset-0 flex items-center gap-2.5">
                    <span style={{ flex: `${development} 1 0%` }} />
                    <span className="grid min-w-12 place-items-center" style={{ flex: `${aside} 1 0%` }}>
                      <span className="grid size-5 place-items-center rounded-full bg-card">
                        <LockIcon className="size-3 text-amber-700 dark:text-amber-400" aria-hidden />
                      </span>
                    </span>
                  </span>
                )}
              </span>
            </td>
            {withModels &&
              (showNote ? (
                <td colSpan={models.length} className={cn(center, "py-3 text-muted-foreground")}>
                  {showNote}
                </td>
              ) : (
                models.map((m, i) => (
                  <td key={m.id} className={cn(center, "py-3")}>
                    {lastCell(m, i)}
                  </td>
                ))
              ))}
          </tr>
        )}
      </tbody>
    </table>
  );

  const list = models.length > 0 && (
    <ul className="divide-y divide-border/60 border-border/70 border-t" aria-label="Models">
      {models.map((m, i) => (
        <li key={m.id} className="flex flex-col gap-1.5 py-2.5 text-xs">
          <p className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 font-semibold text-foreground leading-snug [overflow-wrap:anywhere]">
              {m.name}
              {!scores && (
                <span className="block font-normal text-[11px] text-muted-foreground">
                  {m.baseline ? "The one to beat" : m.reads}
                </span>
              )}
            </span>
            {(scores ?? last) && (
              <span className="flex shrink-0 gap-5 text-right">
                {scores && (
                  <span className={cn("flex flex-col items-end", focus === "last" && dimmed)}>
                    <span className="text-[10.5px] text-muted-foreground">{turns ? "Average" : "Score"}</span>
                    {average(m) ?? <Waiting pulse={working} />}
                  </span>
                )}
                {(last ?? (working && focus === "last")) && (
                  <span className="flex flex-col items-end">
                    <span className="text-[10.5px] text-muted-foreground">Last test</span>
                    {lastCell(m, i)}
                  </span>
                )}
              </span>
            )}
          </p>
          {each && focus === "turns" && rows.length <= 6 && (
            <span
              className="grid text-[11px]"
              style={{ gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))` }}
            >
              {rows.map((row) => (
                <span key={row.key} className="flex flex-col">
                  <span className="text-[10.5px] text-muted-foreground">{row.label}</span>
                  <span>{row.cell(m, i)}</span>
                </span>
              ))}
            </span>
          )}
        </li>
      ))}
    </ul>
  );

  return (
    <div className="min-w-0">
      {beside && <div className="@2xl:block hidden">{table(true)}</div>}
      <div className={cn("flex flex-col gap-3", beside && "@2xl:hidden")}>
        {table(false)}
        {showNote && <p className="text-[11.5px] text-muted-foreground">Last test: {showNote}</p>}
        {list}
      </div>
    </div>
  );
}

/** How to read the colours of the turns, and how many there are when not all are drawn. */
export function TurnsKey({ design, measure = false }: { design: ExecutionDesign; measure?: boolean }) {
  const turns = turnsOf(design);
  const metric = metricOf(design.metric);
  return (
    <p className="text-[11.5px] text-muted-foreground leading-relaxed">
      {measure && (
        <>
          <strong className="font-medium text-foreground">{metric.short}</strong> is {metric.meaning}.{" "}
        </>
      )}
      {turns?.way === "parts" &&
        "Each turn, the models learn from the faint parts and are scored on the bright one, which they have not seen."}
      {turns?.way === "forward" &&
        "Each turn, the models learn from the faint, earlier rows and are scored on the bright ones that come next."}
      {design.validation?.scheme === "group_kfold" &&
        design.validation.unit?.length &&
        ` Rows with the same ${design.validation.unit.join(" and ")} always stay in one part.`}
      {turns && turns.repeats > 1 && ` This is done ${turns.repeats} times, with the rows cut differently each time.`}
      {turns?.cut && ` The plan has ${turns.all} turns: the picture shows how they work with ${turns.drawn}.`}
    </p>
  );
}
