"use client";

import { useEffect, useRef, useState } from "react";

import { motion } from "motion/react";

import type {
  OutcomeShapeColumn,
  OutcomeShapeGroup,
  OutcomeShapes,
} from "@/lib/api/services/dsw/eda-features-patterns-outcome";

import type { OutcomeLink } from "../finding-summary";
import {
  groupName,
  groupReading,
  niceTicks,
  outcomeRange,
  outcomeReading,
  shapeEnds,
  shapeTitle,
} from "./outcome-shape-model";
import { formatMaybeInt } from "./scene-shared";

const LEFT = 46;
const RIGHT = 22;
const TOP = 26;
const PLOT = 178;
/** The rows of each group stand in a strip of their own under the plot. */
const ROWS = 34;
const BASE = TOP + PLOT + 14 + ROWS;
const HEIGHT = BASE + 44;

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

const clipped = (text: string, room: number) => {
  const most = Math.max(3, Math.floor(room / 6.4));
  return text.length > most ? `${text.slice(0, most - 1)}…` : text;
};

function GroupTable({ column, shapes }: { column: OutcomeShapeColumn; shapes: OutcomeShapes }) {
  return (
    <table className="sr-only">
      <caption>
        {shapes.outcome} by {column.column}
      </caption>
      <tbody>
        {column.groups.map((group) => (
          <tr key={groupName(group)}>
            <th scope="row">{groupName(group)}</th>
            <td>{groupReading(group, shapes)}</td>
            <td>{formatMaybeInt(group.n)} rows</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** How the outcome changes along one column: the middle and the middle half of each group of rows. */
export function OutcomeShape({
  link,
  column,
  shapes,
  reducedMotion,
}: {
  link: OutcomeLink;
  column: OutcomeShapeColumn;
  shapes: OutcomeShapes;
  reducedMotion: boolean;
}) {
  const [box, width] = useWidth();
  const [hovered, setHovered] = useState<number | null>(null);
  const { groups } = column;
  const ordered = column.kind === "number";
  const share = shapes.level !== null;
  const [low, high] = outcomeRange(shapes);
  const right = Math.max(LEFT + 1, width - RIGHT);
  const y = (value: number) => TOP + PLOT - ((value - low) / (high - low || 1)) * PLOT;

  const places = groups.map((group) => group.at ?? 0);
  const [first, last] = [Math.min(...places), Math.max(...places)];
  const pad = (last - first) * 0.06 || 1;
  const lane = (right - LEFT) / groups.length;
  const onScale = (value: number) => LEFT + ((value - first + pad) / (last - first + 2 * pad)) * (right - LEFT);
  const x = (group: OutcomeShapeGroup, i: number) => (ordered ? onScale(group.at ?? 0) : LEFT + lane * (i + 0.5));

  const spots = groups.map(x);
  const closest = Math.min(lane, ...spots.slice(1).map((spot, i) => spot - spots[i]));
  const thick = Math.max(4, Math.min(14, closest * 0.6));
  const most = Math.max(...groups.map((group) => group.n));
  const ends = shapeEnds(groups, ordered);
  const appear = (i: number) => ({
    initial: reducedMotion ? false : { opacity: 0 },
    animate: { opacity: 1 },
    transition: { duration: 0.25, delay: i * 0.05 },
  });
  const shown = hovered === null ? null : groups[hovered];

  return (
    <figure className="flex min-w-0 flex-col gap-1">
      <figcaption>
        <p className="text-balance font-heading font-semibold text-base text-foreground leading-snug [overflow-wrap:anywhere]">
          {shapeTitle(link, shapes)}
        </p>
        <p className="mt-0.5 text-muted-foreground text-xs leading-relaxed">
          {share
            ? `The dot is the share of “${shapes.level}” in each group of rows.`
            : `The dot is the middle ${shapes.outcome} of each group of rows. The bar holds the middle half of the group.`}
        </p>
      </figcaption>
      <div ref={box} className="relative min-w-0" style={{ height: HEIGHT }}>
        {width > 0 && (
          <svg width={width} height={HEIGHT} className="block overflow-visible" aria-hidden="true">
            <text x={0} y={10} className="fill-muted-foreground text-[11px]">
              {share ? `Share of “${shapes.level}”` : shapes.outcome}
            </text>
            {niceTicks(low, high, 4).map((tick) => (
              <g key={tick}>
                <line x1={LEFT} x2={right} y1={y(tick)} y2={y(tick)} className="stroke-border" />
                <text
                  x={LEFT - 8}
                  y={y(tick) + 4}
                  textAnchor="end"
                  className="fill-muted-foreground text-[11px] tabular-nums"
                >
                  {outcomeReading(tick, share)}
                </text>
              </g>
            ))}
            {ordered && (
              <motion.polyline
                key={column.column}
                points={groups.map((group, i) => `${spots[i]},${y(group.middle)}`).join(" ")}
                className="fill-none stroke-teal-600 dark:stroke-teal-400"
                strokeWidth={2}
                strokeLinejoin="round"
                {...appear(groups.length)}
              />
            )}
            {groups.map((group, i) => {
              const tall = Math.max(2, (group.n / most) * ROWS);
              return (
                <motion.g key={`${column.column}:${groupName(group)}`} {...appear(i)}>
                  {group.low != null && group.high != null && (
                    <rect
                      x={spots[i] - thick / 2}
                      y={y(group.high)}
                      width={thick}
                      height={Math.max(2, y(group.low) - y(group.high))}
                      rx={thick / 2}
                      className="fill-teal-600/20 dark:fill-teal-400/25"
                    />
                  )}
                  <circle
                    cx={spots[i]}
                    cy={y(group.middle)}
                    r={hovered === i ? 6.5 : 5}
                    strokeWidth={2}
                    className="fill-teal-600 stroke-card dark:fill-teal-400"
                  />
                  {ends.includes(i) && (
                    <text
                      x={spots[i]}
                      y={y(group.high ?? group.middle) - 9}
                      textAnchor="middle"
                      className="fill-foreground font-semibold text-xs tabular-nums"
                    >
                      {outcomeReading(group.middle, share)}
                    </text>
                  )}
                  <rect
                    x={spots[i] - thick / 2}
                    y={BASE - tall}
                    width={thick}
                    height={tall}
                    rx={2}
                    className="fill-muted-foreground/35"
                  />
                  {!ordered && (
                    <text x={spots[i]} y={BASE + 17} textAnchor="middle" className="fill-muted-foreground text-[11px]">
                      {clipped(groupName(group), lane - 6)}
                    </text>
                  )}
                </motion.g>
              );
            })}
            <text x={LEFT - 8} y={BASE} textAnchor="end" className="fill-muted-foreground text-[11px]">
              rows
            </text>
            {ordered &&
              niceTicks(first - pad, last + pad, width < 480 ? 4 : 8).map((tick) => (
                <text
                  key={tick}
                  x={onScale(tick)}
                  y={BASE + 17}
                  textAnchor="middle"
                  className="fill-muted-foreground text-[11px] tabular-nums"
                >
                  {outcomeReading(tick, false)}
                </text>
              ))}
            <text
              x={(LEFT + right) / 2}
              y={BASE + 36}
              textAnchor="middle"
              className="fill-muted-foreground text-[11px]"
            >
              {column.column}
            </text>
            {groups.map((group, i) => {
              const from = i === 0 ? LEFT : (spots[i - 1] + spots[i]) / 2;
              const to = i === groups.length - 1 ? right : (spots[i] + spots[i + 1]) / 2;
              return (
                <rect
                  key={groupName(group)}
                  x={from}
                  y={0}
                  width={Math.max(0, to - from)}
                  height={BASE}
                  fill="transparent"
                  onPointerEnter={() => setHovered(i)}
                  onPointerLeave={() => setHovered(null)}
                />
              );
            })}
          </svg>
        )}
        {shown && hovered !== null && spots[hovered] !== undefined && (
          <div
            className="pointer-events-none absolute z-10 w-52 rounded-md border bg-popover px-2.5 py-2 text-popover-foreground text-xs shadow-md"
            style={{
              top: Math.min(TOP + PLOT - 40, y(shown.low ?? shown.middle) + 12),
              left: Math.max(0, Math.min(width - 208, spots[hovered] - 104)),
            }}
          >
            <p className="font-medium [overflow-wrap:anywhere]">
              {column.column}: {groupName(shown)}
            </p>
            <p className="mt-0.5 text-muted-foreground">{groupReading(shown, shapes)}</p>
            <p className="text-muted-foreground">{formatMaybeInt(shown.n)} rows</p>
          </div>
        )}
      </div>
      {column.left_out > 0 && (
        <p className="text-[11px] text-muted-foreground">
          {formatMaybeInt(column.left_out)} {column.left_out === 1 ? "row is" : "rows are"} not drawn, in smaller
          groups.
        </p>
      )}
      <GroupTable column={column} shapes={shapes} />
    </figure>
  );
}
