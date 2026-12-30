"use client";

import type { ReactNode } from "react";

import { Pie, PieChart } from "recharts";

import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";

export interface DonutShare {
  key: string;
  label: string;
  value: number;
  /** A CSS colour: a theme variable or one of Tailwind's. */
  color: string;
  /** Under the name in the legend. */
  note?: string;
}

const full = new Intl.NumberFormat("en-US");

/** Parts of one whole as a ring, with the whole in the middle and every part named beside its share. */
export function ShareDonut({
  shares,
  center,
  caption,
  format = (value) => full.format(value),
}: {
  readonly shares: readonly DonutShare[];
  readonly center: ReactNode;
  readonly caption: string;
  readonly format?: (value: number) => string;
}) {
  const parts = shares.filter((share) => share.value > 0);
  const total = parts.reduce((sum, share) => sum + share.value, 0);
  const config: ChartConfig = Object.fromEntries(parts.map(({ key, label, color }) => [key, { label, color }]));
  const slices = parts.length > 0 ? parts.map((part) => ({ ...part, fill: part.color })) : [];

  return (
    <div className="flex min-w-0 flex-col items-center gap-5">
      <div className="relative">
        <ChartContainer config={config} className="aspect-square h-44">
          <PieChart>
            {/* the ring itself, so that an empty chart still reads as one */}
            <Pie
              data={[{ value: 1 }]}
              dataKey="value"
              innerRadius="72%"
              outerRadius="100%"
              fill="var(--color-muted)"
              stroke="none"
              isAnimationActive={false}
              tooltipType="none"
            />
            <Pie
              data={slices}
              dataKey="value"
              nameKey="key"
              innerRadius="72%"
              outerRadius="100%"
              startAngle={90}
              endAngle={-270}
              cornerRadius={5}
              stroke="var(--card)"
              strokeWidth={parts.length > 1 ? 3 : 0}
            />
            {parts.length > 0 && (
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    hideLabel
                    nameKey="key"
                    formatter={(value, name) => (
                      <span className="flex w-full items-center justify-between gap-4">
                        <span className="text-muted-foreground">{config[String(name)]?.label}</span>
                        <span className="font-medium tabular-nums">{format(Number(value))}</span>
                      </span>
                    )}
                  />
                }
              />
            )}
          </PieChart>
        </ChartContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-heading font-semibold text-2xl tabular-nums leading-tight">{center}</span>
          <span className="text-muted-foreground text-xs">{caption}</span>
        </div>
      </div>
      {parts.length > 0 && (
        <ul className="flex w-full flex-col gap-2 text-sm">
          {parts.map((part) => (
            <li key={part.key} className="flex min-w-0 items-baseline gap-2">
              <span
                className="size-2.5 shrink-0 self-center rounded-[3px]"
                style={{ backgroundColor: part.color }}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 truncate" title={part.note ? `${part.label}: ${part.note}` : part.label}>
                {part.label}
                {part.note && <span className="text-muted-foreground text-xs"> · {part.note}</span>}
              </span>
              <span className="shrink-0 font-medium tabular-nums">{format(part.value)}</span>
              <span className="w-9 shrink-0 text-right text-muted-foreground text-xs tabular-nums">
                {Math.round((part.value / total) * 100)}%
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
