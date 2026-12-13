"use client";

import { useState } from "react";

import { Check, Code2, Copy } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import {
  type BoxSummary,
  type CountGridChartModel,
  formatCompactNumber,
  type GroupBoxesChartModel,
  type HistogramChartModel,
  type HorizontalBarChartModel,
  type LinesChartModel,
  type MatrixChartModel,
  type PanelsChartModel,
  parseEdaSpec,
  type RelationChartModel,
  type ScreeChartModel,
  type StackedSharesChartModel,
} from "./eda-spec-parser";

const SERIES_COLORS = [
  "var(--color-sky-500)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-1)",
];

const seriesColor = (index: number) => SERIES_COLORS[index % SERIES_COLORS.length];

const pctFmt = (value: number) => `${Math.round(value * 100)}%`;

function HorizontalBarsView({ model }: { model: HorizontalBarChartModel }) {
  const config: ChartConfig = Object.fromEntries(
    model.seriesKeys.map((key, index) => [key, { label: key, color: seriesColor(index) }]),
  );
  const chartHeight = Math.max(180, Math.min(440, model.rows.length * 30 + 48));

  return (
    <ChartContainer
      config={config}
      className="aspect-auto w-full"
      style={{ height: `${chartHeight}px` }}
      role="img"
      aria-label={model.meta.title ?? `${model.valueTitle} by ${model.labelTitle}`}
    >
      <BarChart data={model.rows} layout="vertical" margin={{ top: 4, right: 16, bottom: 20, left: 8 }}>
        <CartesianGrid horizontal={false} strokeDasharray="3 3" strokeOpacity={0.5} />
        <XAxis
          type="number"
          domain={model.isPercent ? [0, 1] : [0, "auto"]}
          tickFormatter={model.isPercent ? pctFmt : formatCompactNumber}
          tickLine={false}
          axisLine={false}
          label={{
            value: model.valueTitle,
            position: "insideBottom",
            offset: -10,
            className: "fill-muted-foreground text-[11px]",
          }}
        />
        <YAxis type="category" dataKey="label" width={116} tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
        <ChartTooltip content={<ChartTooltipContent />} />
        {model.seriesKeys.length > 1 && <Legend />}
        {model.seriesKeys.map((key, index) => (
          <Bar
            key={key}
            dataKey={key}
            name={key}
            fill={seriesColor(index)}
            stackId={model.stacked ? "stack" : undefined}
            maxBarSize={22}
            radius={model.stacked ? 0 : [0, 4, 4, 0]}
          />
        ))}
      </BarChart>
    </ChartContainer>
  );
}

function SingleBoxStrip({ box, logScale }: { box: BoxSummary; logScale: boolean }) {
  const minVal = box.lo;
  const maxVal = box.hi;
  const transform = (v: number) => (logScale && v > 0 ? Math.log10(v) : v);
  const tMin = transform(minVal);
  const tMax = transform(maxVal);
  const span = tMax - tMin || 1;
  const pos = (v: number) => 24 + ((transform(v) - tMin) / span) * 352;

  const xLo = pos(box.lo);
  const xQ1 = pos(box.q1);
  const xMed = pos(box.median);
  const xQ3 = pos(box.q3);
  const xHi = pos(box.hi);

  return (
    <div className="flex flex-col gap-1 border-t pt-2">
      <svg
        viewBox="0 0 400 44"
        className="h-11 w-full overflow-visible"
        role="img"
        aria-label={`Box summary: min ${formatCompactNumber(box.lo)}, Q1 ${formatCompactNumber(box.q1)}, median ${formatCompactNumber(box.median)}, Q3 ${formatCompactNumber(box.q3)}, max ${formatCompactNumber(box.hi)}`}
      >
        <line x1={xLo} x2={xHi} y1={16} y2={16} className="stroke-muted-foreground" strokeWidth={1.5} />
        <line x1={xLo} x2={xLo} y1={10} y2={22} className="stroke-muted-foreground" strokeWidth={1.5} />
        <line x1={xHi} x2={xHi} y1={10} y2={22} className="stroke-muted-foreground" strokeWidth={1.5} />
        <rect
          x={xQ1}
          y={8}
          width={Math.max(2, xQ3 - xQ1)}
          height={16}
          rx={3}
          className="fill-sky-500/35 stroke-sky-600 dark:stroke-sky-400"
          strokeWidth={1.5}
        />
        <line x1={xMed} x2={xMed} y1={7} y2={25} className="stroke-foreground" strokeWidth={2} />
        <text x={xLo} y={38} textAnchor="middle" className="fill-muted-foreground font-mono text-[9px]">
          {formatCompactNumber(box.lo)}
        </text>
        <text x={xMed} y={38} textAnchor="middle" className="fill-foreground font-medium font-mono text-[9px]">
          med {formatCompactNumber(box.median)}
        </text>
        <text x={xHi} y={38} textAnchor="middle" className="fill-muted-foreground font-mono text-[9px]">
          {formatCompactNumber(box.hi)}
        </text>
      </svg>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span>
          Whiskers: <code className="font-mono text-foreground">{formatCompactNumber(box.lo)}</code> to{" "}
          <code className="font-mono text-foreground">{formatCompactNumber(box.hi)}</code>
        </span>
        <span>
          IQR: <code className="font-mono text-foreground">{formatCompactNumber(box.q1)}</code>–
          <code className="font-mono text-foreground">{formatCompactNumber(box.q3)}</code> · Median{" "}
          <code className="font-mono text-foreground">{formatCompactNumber(box.median)}</code>
        </span>
      </div>
    </div>
  );
}

function HistogramView({ model }: { model: HistogramChartModel }) {
  const config: ChartConfig = {
    count: { label: model.yTitle, color: "var(--color-sky-500)" },
  };

  return (
    <div className="flex flex-col gap-2">
      <ChartContainer
        config={config}
        className="aspect-auto h-[210px] w-full"
        role="img"
        aria-label={model.meta.title ?? `Histogram of ${model.xTitle}`}
      >
        <BarChart data={model.bins} margin={{ top: 6, right: 12, bottom: 24, left: 4 }}>
          <CartesianGrid vertical={false} strokeDasharray="3 3" strokeOpacity={0.5} />
          <XAxis
            dataKey="rangeLabel"
            tickLine={false}
            axisLine={false}
            minTickGap={20}
            tick={{ fontSize: 10 }}
            label={{
              value: model.xTitle,
              position: "insideBottom",
              offset: -14,
              className: "fill-muted-foreground text-[11px]",
            }}
          />
          <YAxis
            domain={[0, "auto"]}
            tickLine={false}
            axisLine={false}
            width={48}
            tickFormatter={formatCompactNumber}
            tick={{ fontSize: 11 }}
          />
          <ChartTooltip content={<ChartTooltipContent />} />
          <Bar dataKey="count" name={model.yTitle} fill="var(--color-sky-500)" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ChartContainer>
      {model.box && <SingleBoxStrip box={model.box} logScale={model.logScale} />}
    </div>
  );
}

function GroupBoxesView({ model }: { model: GroupBoxesChartModel }) {
  const globalMin = Math.min(...model.rows.map((r) => r.lo));
  const globalMax = Math.max(...model.rows.map((r) => r.hi));
  const span = globalMax - globalMin || 1;

  const rowHeight = 28;
  const labelWidth = 110;
  const plotWidth = 270;
  const padRight = 20;
  const totalWidth = labelWidth + plotWidth + padRight;
  const totalHeight = model.rows.length * rowHeight + 34;

  const toX = (v: number) => labelWidth + ((v - globalMin) / span) * plotWidth;

  return (
    <div className="flex flex-col gap-1.5 overflow-x-auto">
      <svg
        viewBox={`0 0 ${totalWidth} ${totalHeight}`}
        className="min-w-[340px] w-full"
        role="img"
        aria-label={model.meta.title ?? `${model.valueTitle} across ${model.groupTitle}`}
      >
        {model.rows.map((row, idx) => {
          const y = idx * rowHeight + 14;
          const xLo = toX(row.lo);
          const xQ1 = toX(row.q1);
          const xMed = toX(row.median);
          const xQ3 = toX(row.q3);
          const xHi = toX(row.hi);
          return (
            <g key={row.group}>
              <title>
                {`${row.group}: min ${formatCompactNumber(row.lo)}, Q1 ${formatCompactNumber(row.q1)}, median ${formatCompactNumber(row.median)}, Q3 ${formatCompactNumber(row.q3)}, max ${formatCompactNumber(row.hi)}${row.count !== null ? ` (n=${row.count})` : ""}`}
              </title>
              <text x={labelWidth - 8} y={y + 4} textAnchor="end" className="fill-foreground text-[10px]">
                {row.group.length > 15 ? `${row.group.slice(0, 14)}…` : row.group}
              </text>
              <line x1={xLo} x2={xHi} y1={y} y2={y} className="stroke-muted-foreground" strokeWidth={1.5} />
              <line x1={xLo} x2={xLo} y1={y - 5} y2={y + 5} className="stroke-muted-foreground" strokeWidth={1.5} />
              <line x1={xHi} x2={xHi} y1={y - 5} y2={y + 5} className="stroke-muted-foreground" strokeWidth={1.5} />
              <rect
                x={xQ1}
                y={y - 6}
                width={Math.max(2, xQ3 - xQ1)}
                height={12}
                rx={2}
                className="fill-sky-500/35 stroke-sky-600 dark:stroke-sky-400"
                strokeWidth={1.25}
              />
              <line x1={xMed} x2={xMed} y1={y - 7} y2={y + 7} className="stroke-foreground" strokeWidth={2} />
            </g>
          );
        })}
        <line
          x1={labelWidth}
          x2={labelWidth + plotWidth}
          y1={totalHeight - 22}
          y2={totalHeight - 22}
          className="stroke-border"
        />
        <text x={labelWidth} y={totalHeight - 8} className="fill-muted-foreground font-mono text-[9px]">
          {formatCompactNumber(globalMin)}
        </text>
        <text
          x={labelWidth + plotWidth / 2}
          y={totalHeight - 8}
          textAnchor="middle"
          className="fill-muted-foreground text-[10px]"
        >
          {model.valueTitle}
        </text>
        <text
          x={labelWidth + plotWidth}
          y={totalHeight - 8}
          textAnchor="end"
          className="fill-muted-foreground font-mono text-[9px]"
        >
          {formatCompactNumber(globalMax)}
        </text>
      </svg>
    </div>
  );
}

function StackedSharesView({ model }: { model: StackedSharesChartModel }) {
  const config: ChartConfig = Object.fromEntries(
    model.levels.map((level, index) => [level, { label: level, color: seriesColor(index) }]),
  );
  const chartHeight = Math.max(180, Math.min(420, model.rows.length * 32 + 56));

  return (
    <ChartContainer
      config={config}
      className="aspect-auto w-full"
      style={{ height: `${chartHeight}px` }}
      role="img"
      aria-label={model.meta.title ?? `${model.levelTitle} within ${model.groupTitle}`}
    >
      <BarChart data={model.rows} layout="vertical" margin={{ top: 4, right: 16, bottom: 20, left: 8 }}>
        <CartesianGrid horizontal={false} strokeDasharray="3 3" strokeOpacity={0.5} />
        <XAxis
          type="number"
          domain={[0, 1]}
          tickFormatter={pctFmt}
          tickLine={false}
          axisLine={false}
          label={{
            value: "Share of group rows",
            position: "insideBottom",
            offset: -10,
            className: "fill-muted-foreground text-[11px]",
          }}
        />
        <YAxis type="category" dataKey="group" width={116} tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
        <ChartTooltip content={<ChartTooltipContent />} />
        <Legend />
        {model.levels.map((level, index) => (
          <Bar key={level} dataKey={level} name={level} fill={seriesColor(index)} stackId="share" maxBarSize={22} />
        ))}
      </BarChart>
    </ChartContainer>
  );
}

function CountGridView({ model }: { model: CountGridChartModel }) {
  const minX = Math.min(...model.cells.map((c) => c.x0));
  const maxX = Math.max(...model.cells.map((c) => c.x1));
  const minY = Math.min(...model.cells.map((c) => c.y0));
  const maxY = Math.max(...model.cells.map((c) => c.y1));
  const maxCount = Math.max(...model.cells.map((c) => c.count), 1);

  const spanX = maxX - minX || 1;
  const spanY = maxY - minY || 1;

  const padLeft = 48;
  const padTop = 10;
  const size = 220;
  const padBottom = 34;
  const totalW = padLeft + size + 16;
  const totalH = padTop + size + padBottom;

  const toX = (v: number) => padLeft + ((v - minX) / spanX) * size;
  const toY = (v: number) => padTop + size - ((v - minY) / spanY) * size;

  return (
    <div className="flex flex-col items-center gap-1.5">
      <svg
        viewBox={`0 0 ${totalW} ${totalH}`}
        className="max-h-[280px] w-full max-w-[340px]"
        role="img"
        aria-label={model.meta.title ?? `${model.xTitle} vs ${model.yTitle} count grid`}
      >
        <rect
          x={padLeft}
          y={padTop}
          width={size}
          height={size}
          className="fill-muted/35 stroke-border"
          strokeWidth={1}
        />
        {model.cells.map((cell) => {
          const x = toX(cell.x0);
          const w = Math.max(1, toX(cell.x1) - x);
          const yTop = toY(cell.y1);
          const h = Math.max(1, toY(cell.y0) - yTop);
          const opacity = 0.15 + 0.85 * (cell.count / maxCount);
          return (
            <rect
              key={`${cell.x0}:${cell.y0}`}
              x={x}
              y={yTop}
              width={w}
              height={h}
              fill="var(--color-sky-500)"
              fillOpacity={opacity}
            >
              <title>
                {`${model.xTitle} [${formatCompactNumber(cell.x0)}, ${formatCompactNumber(cell.x1)}] × ${model.yTitle} [${formatCompactNumber(cell.y0)}, ${formatCompactNumber(cell.y1)}]: ${cell.count.toLocaleString()} rows`}
              </title>
            </rect>
          );
        })}
        <text x={padLeft} y={padTop + size + 14} className="fill-muted-foreground font-mono text-[9px]">
          {formatCompactNumber(minX)}
        </text>
        <text
          x={padLeft + size / 2}
          y={padTop + size + 26}
          textAnchor="middle"
          className="fill-muted-foreground text-[10px]"
        >
          {model.xTitle}
        </text>
        <text
          x={padLeft + size}
          y={padTop + size + 14}
          textAnchor="end"
          className="fill-muted-foreground font-mono text-[9px]"
        >
          {formatCompactNumber(maxX)}
        </text>
        <text x={padLeft - 6} y={padTop + 8} textAnchor="end" className="fill-muted-foreground font-mono text-[9px]">
          {formatCompactNumber(maxY)}
        </text>
        <text x={padLeft - 6} y={padTop + size} textAnchor="end" className="fill-muted-foreground font-mono text-[9px]">
          {formatCompactNumber(minY)}
        </text>
        <text
          x={12}
          y={padTop + size / 2}
          textAnchor="middle"
          transform={`rotate(-90 12 ${padTop + size / 2})`}
          className="fill-muted-foreground text-[10px]"
        >
          {model.yTitle}
        </text>
      </svg>
      <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
        <span>Density:</span>
        <span>low</span>
        <span className="inline-flex h-2.5 w-16 rounded-sm bg-gradient-to-r from-sky-500/15 to-sky-500" />
        <span>{maxCount.toLocaleString()} rows/cell</span>
      </div>
    </div>
  );
}

function MatrixView({ model }: { model: MatrixChartModel }) {
  const valueByPair = new Map(model.cells.map((c) => [`${c.a}\u0000${c.b}`, c.value]));
  const showNumbers = model.labels.length <= 8;

  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto">
        <Table
          className="w-full border-collapse text-[10px]"
          aria-label={model.meta.title ?? `${model.valueTitle} matrix`}
        >
          <TableHeader>
            <TableRow>
              <TableHead className="p-1 text-left font-normal text-muted-foreground" />
              {model.labels.map((col) => (
                <TableHead
                  key={col}
                  className="max-w-16 truncate p-1 text-center font-medium font-mono text-muted-foreground"
                  title={col}
                >
                  {col.length > 9 ? `${col.slice(0, 8)}…` : col}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {model.labels.map((row) => (
              <TableRow key={row}>
                <TableHead
                  className="max-w-24 truncate pr-2 text-right font-medium font-mono text-muted-foreground"
                  title={row}
                >
                  {row.length > 12 ? `${row.slice(0, 11)}…` : row}
                </TableHead>
                {model.labels.map((col) => {
                  const val = valueByPair.get(`${row}\u0000${col}`) ?? null;
                  const mag = val !== null ? Math.min(1, Math.abs(val)) : 0;
                  let cellTone = "bg-muted/30 text-muted-foreground";
                  if (val !== null) {
                    if (val >= 0.7) cellTone = "bg-sky-500/75 text-white";
                    else if (val >= 0.4) cellTone = "bg-sky-500/45 text-foreground";
                    else if (val > 0.1) cellTone = "bg-sky-500/20 text-foreground";
                    else if (val <= -0.7) cellTone = "bg-rose-500/75 text-white";
                    else if (val <= -0.4) cellTone = "bg-rose-500/45 text-foreground";
                    else if (val < -0.1) cellTone = "bg-rose-500/20 text-foreground";
                    else cellTone = "bg-muted/40 text-muted-foreground";
                  }
                  return (
                    <TableCell
                      key={`${row}:${col}`}
                      title={`${row} × ${col}: ${val !== null ? val.toFixed(2) : "—"}`}
                      className={`h-7 min-w-7 border border-background text-center font-mono ${cellTone}`}
                      style={val !== null && mag > 0 ? undefined : undefined}
                    >
                      {showNumbers && val !== null ? val.toFixed(2) : ""}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span>{model.valueTitle} (−1 to +1)</span>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-xs bg-rose-500/70" /> −1
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-xs bg-muted" /> 0
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2.5 rounded-xs bg-sky-500/70" /> +1
          </span>
        </div>
      </div>
    </div>
  );
}

function LinesView({ model }: { model: LinesChartModel }) {
  const config: ChartConfig = Object.fromEntries(
    model.series.map((s, idx) => [s, { label: s, color: seriesColor(idx) }]),
  );

  return (
    <ChartContainer
      config={config}
      className="aspect-auto h-[240px] w-full"
      role="img"
      aria-label={model.meta.title ?? `${model.yTitle} over ${model.xTitle}`}
    >
      <LineChart data={model.rows} margin={{ top: 8, right: 16, bottom: 24, left: 6 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" strokeOpacity={0.5} />
        <XAxis
          dataKey="x"
          tickLine={false}
          axisLine={false}
          tick={{ fontSize: 11 }}
          label={{
            value: model.xTitle,
            position: "insideBottom",
            offset: -14,
            className: "fill-muted-foreground text-[11px]",
          }}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={48}
          tickFormatter={formatCompactNumber}
          tick={{ fontSize: 11 }}
        />
        <ChartTooltip content={<ChartTooltipContent />} />
        <Legend />
        {model.series.map((s, idx) => (
          <Line
            key={s}
            type="monotone"
            dataKey={s}
            name={s}
            stroke={seriesColor(idx)}
            strokeWidth={2}
            dot={{ r: 3 }}
            connectNulls
          />
        ))}
      </LineChart>
    </ChartContainer>
  );
}

function ScreeView({ model }: { model: ScreeChartModel }) {
  const config: ChartConfig = {
    share: { label: "Component share", color: "var(--color-sky-500)" },
    cumulative: { label: "Cumulative share", color: "var(--foreground)" },
  };

  return (
    <ChartContainer
      config={config}
      className="aspect-auto h-[230px] w-full"
      role="img"
      aria-label={model.meta.title ?? "Principal component scree plot"}
    >
      <ComposedChart data={model.points} margin={{ top: 8, right: 16, bottom: 16, left: 6 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" strokeOpacity={0.5} />
        <XAxis dataKey="component" tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
        <YAxis domain={[0, 1]} tickFormatter={pctFmt} tickLine={false} axisLine={false} width={44} />
        <ChartTooltip content={<ChartTooltipContent />} />
        <Legend />
        <ReferenceLine y={0.8} stroke="var(--color-amber-500)" strokeDasharray="4 4" />
        <Bar dataKey="share" name="Component share" fill="var(--color-sky-500)" radius={[3, 3, 0, 0]} maxBarSize={32} />
        <Line
          type="monotone"
          dataKey="cumulative"
          name="Cumulative share"
          stroke="var(--foreground)"
          strokeWidth={2}
          dot={{ r: 3 }}
        />
      </ComposedChart>
    </ChartContainer>
  );
}

function RelationView({ model }: { model: RelationChartModel }) {
  const config: ChartConfig = {
    strength: { label: "-log10(p)", color: "var(--color-emerald-500)" },
  };
  const chartHeight = Math.max(200, Math.min(520, model.records.length * 28 + 56));

  return (
    <div className="flex flex-col gap-2">
      <ChartContainer
        config={config}
        className="aspect-auto w-full"
        style={{ height: `${chartHeight}px` }}
        role="img"
        aria-label={model.meta.title ?? "Column relation strength vs permutation noise bar"}
      >
        <BarChart data={model.records} layout="vertical" margin={{ top: 8, right: 20, bottom: 24, left: 10 }}>
          <CartesianGrid horizontal={false} strokeDasharray="3 3" strokeOpacity={0.5} />
          <XAxis
            type="number"
            domain={[0, model.cap]}
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11 }}
            label={{
              value: model.xTitle,
              position: "insideBottom",
              offset: -14,
              className: "fill-muted-foreground text-[11px]",
            }}
          />
          <YAxis
            type="category"
            dataKey="column"
            width={120}
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11 }}
          />
          <ChartTooltip content={<ChartTooltipContent />} />
          {model.noiseBar !== null && (
            <ReferenceLine
              x={model.noiseBar}
              stroke="var(--color-amber-600)"
              strokeDasharray="4 4"
              strokeWidth={2}
              label={{
                value: `Noise bar (${model.noiseBar.toFixed(2)})`,
                position: "top",
                className: "fill-amber-700 dark:fill-amber-300 text-[10px] font-medium",
              }}
            />
          )}
          <Bar dataKey="strength" name="-log10(p)" maxBarSize={20} radius={[0, 4, 4, 0]}>
            {model.records.map((entry) => (
              <Cell
                key={entry.column}
                fill={entry.aboveNoise ? "var(--color-emerald-500)" : "var(--color-slate-400)"}
              />
            ))}
          </Bar>
        </BarChart>
      </ChartContainer>
      <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-xs bg-emerald-500" /> Beats noise bar
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-xs bg-slate-400" /> At or below noise bar
        </span>
        {model.noiseBar !== null && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0 w-4 border-amber-600 border-t-2 border-dashed" /> Permutation noise bar (
            {model.noiseBar.toFixed(2)})
          </span>
        )}
      </div>
    </div>
  );
}

function PanelsView({ model }: { model: PanelsChartModel }) {
  const maxVal = Math.max(...model.records.map((r) => r.value), model.isPercent ? 1 : 0.001);

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5">
      {model.panels.map((panel) => {
        const rows = model.records.filter((r) => r.panel === panel);
        return (
          <div key={panel} className="flex flex-col gap-1 rounded-md border bg-muted/20 p-2">
            <span className="font-mono font-semibold text-[10px] text-muted-foreground">Panel {panel}</span>
            <div className="flex h-16 items-end gap-1">
              {rows.map((row) => (
                <div
                  key={`${panel}:${row.group}`}
                  className="flex-1 rounded-t-xs bg-sky-500/80"
                  style={{ height: `${Math.max(4, Math.round((row.value / maxVal) * 100))}%` }}
                  title={`${row.group}: ${model.isPercent ? pctFmt(row.value) : formatCompactNumber(row.value)}`}
                />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function EdaChartRenderer({ spec }: { spec: Record<string, unknown> | null }) {
  const [inspectOpen, setInspectOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!spec) return null;

  const parsed = parseEdaSpec(spec);

  const handleCopySpec = () => {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard.writeText(JSON.stringify(spec, null, 2)).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className="flex flex-col gap-2.5 rounded-lg border bg-background p-3">
      {parsed && parsed.meta.subtitles.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
          {parsed.meta.subtitles.map((line) => (
            <Badge key={line} variant="secondary" className="font-normal text-[10px]">
              {line}
            </Badge>
          ))}
        </div>
      )}

      {parsed?.kind === "bars" && <HorizontalBarsView model={parsed} />}
      {parsed?.kind === "histogram" && <HistogramView model={parsed} />}
      {parsed?.kind === "group_boxes" && <GroupBoxesView model={parsed} />}
      {parsed?.kind === "stacked_shares" && <StackedSharesView model={parsed} />}
      {parsed?.kind === "count_grid" && <CountGridView model={parsed} />}
      {parsed?.kind === "matrix" && <MatrixView model={parsed} />}
      {parsed?.kind === "lines" && <LinesView model={parsed} />}
      {parsed?.kind === "scree" && <ScreeView model={parsed} />}
      {parsed?.kind === "relation" && <RelationView model={parsed} />}
      {parsed?.kind === "panels" && <PanelsView model={parsed} />}

      {!parsed && (
        <p className="rounded-md border border-dashed bg-muted/25 px-3 py-2 text-muted-foreground text-xs">
          Chart spec returned in an unrecognized Vega-Lite format. Inspect the raw JSON below.
        </p>
      )}

      <Collapsible open={inspectOpen} onOpenChange={setInspectOpen}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" size="xs" className="text-muted-foreground">
              <Code2 data-icon="inline-start" />
              {inspectOpen ? "Hide Vega-Lite spec" : "Inspect Vega-Lite spec"}
            </Button>
          </CollapsibleTrigger>
          {inspectOpen && (
            <Button type="button" variant="outline" size="xs" onClick={handleCopySpec}>
              {copied ? (
                <Check data-icon="inline-start" className="text-emerald-600" />
              ) : (
                <Copy data-icon="inline-start" />
              )}
              {copied ? "Copied" : "Copy JSON"}
            </Button>
          )}
        </div>
        <CollapsibleContent>
          <pre className="mt-2 max-h-64 overflow-auto rounded-md border bg-muted/40 p-2.5 font-mono text-[11px] text-foreground">
            {JSON.stringify(spec, null, 2)}
          </pre>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
