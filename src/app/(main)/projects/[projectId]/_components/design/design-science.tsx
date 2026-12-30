"use client";

import { cn } from "cn";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts";

import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import type {
  Balance,
  Estimator,
  EValuePlan,
  MissingPlan,
  SampleSize,
  SubgroupPlan,
  TablePlan,
} from "@/lib/api/services/fetch-design";

import { Figure } from "./design-figures";
import { words } from "./design-labels";

/* The parts of a statistical analysis plan beyond the core, drawn as a reader of a methods section expects them:
   missing data as bars against the 5% line, balance as a love plot, the rows a model needs as a gauge, the E-value
   as a curve, the report's tables as empty frames. */

function Waiting({ children }: { children: string }) {
  return <p className="rounded-xl bg-muted/40 px-4 py-3 text-muted-foreground text-sm">{children}</p>;
}

/* ---- missing data ------------------------------------------------------------------------------------------- */

const MISSING_CHART = { share: { label: "Missing", color: "var(--color-sky-500)" } } satisfies ChartConfig;

export function MissingFigure({ plan, n }: { plan: MissingPlan; n: number | string }) {
  if (plan.primary === "pending") return <Waiting>{plan.primary_text}</Waiting>;
  const data = plan.rows.slice(0, 14).map((r) => ({ column: r.column, share: r.share, use: r.use }));
  return (
    <Figure
      n={n}
      title="How much is missing in each column the plan reads."
      caption={`${plan.primary_text}${plan.mechanism ? ` Why: ${words(plan.mechanism)}${plan.reason ? `, ${plan.reason}` : ""}.` : ""}`}
      legend={[
        { label: "Up to 5%", swatch: "bg-sky-500" },
        { label: "Above 5%: the reason matters", swatch: "bg-amber-500" },
      ]}
    >
      <div className="p-3 sm:p-4">
        {data.length === 0 ? (
          <p className="text-muted-foreground text-sm">No column read by the plan has a missing value.</p>
        ) : (
          <ChartContainer config={MISSING_CHART} className="w-full" style={{ height: 36 + data.length * 30 }}>
            <BarChart data={data} layout="vertical" margin={{ left: 8, right: 48, top: 4, bottom: 4 }}>
              <XAxis
                type="number"
                domain={[0, Math.max(0.1, ...data.map((d) => d.share))]}
                tickFormatter={(v: number) => `${Math.round(v * 100)}%`}
                tickLine={false}
                axisLine={false}
                fontSize={11}
              />
              <YAxis type="category" dataKey="column" width={120} tickLine={false} axisLine={false} fontSize={11} />
              <ChartTooltip content={<ChartTooltipContent hideIndicator />} />
              <ReferenceLine x={0.05} stroke="var(--color-amber-500)" strokeDasharray="4 3" />
              <Bar
                dataKey="share"
                radius={4}
                barSize={14}
                label={{
                  position: "right",
                  fontSize: 11,
                  formatter: (v: unknown) => `${(Number(v) * 100).toFixed(1)}%`,
                }}
              >
                {data.map((d) => (
                  <Cell key={d.column} fill={d.share > 0.05 ? "var(--color-amber-500)" : "var(--color-sky-500)"} />
                ))}
              </Bar>
            </BarChart>
          </ChartContainer>
        )}
        {plan.sensitivity.length > 0 && (
          <ul className="mt-3 flex list-disc flex-col gap-1 pl-5 text-sm">
            {plan.sensitivity.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        )}
        {plan.limit && <p className="mt-2 text-amber-800 text-sm dark:text-amber-200">{plan.limit}</p>}
      </div>
    </Figure>
  );
}

/* ---- balance: a love plot ----------------------------------------------------------------------------------- */

const HELD = {
  main: "adjusted for",
  beside: "only in a check",
  none: "not adjusted for",
  out: "left out",
} as const;

export function LovePlot({ balance, n, labels }: { balance: Balance; n: number | string; labels: [string, string] }) {
  if (balance.verdict === "pending" || balance.rows.length === 0) return <Waiting>{balance.text}</Waiting>;
  const rows = balance.rows;
  const span = Math.max(0.5, ...rows.map((r) => Math.abs(r.smd) * 1.15));
  const W = 520;
  const left = 140;
  const row = 30;
  const H = 34 + rows.length * row;
  const x = (v: number) => left + ((v + span) / (2 * span)) * (W - left - 16);
  const lines = [-0.25, -0.1, 0.1, 0.25].filter((v) => Math.abs(v) < span);
  return (
    <Figure
      n={n}
      title={`Balance of the two groups: the standardized difference of each column (${labels[0]} minus ${labels[1]}).`}
      caption={balance.text}
      legend={[
        { label: "Within 0.1", swatch: "bg-emerald-500" },
        { label: "0.1 to 0.25", swatch: "bg-amber-500" },
        { label: "Beyond 0.25", swatch: "bg-rose-500" },
      ]}
    >
      <div className="overflow-x-auto p-3 sm:p-4">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[420px]" role="img" aria-label="Love plot">
          {lines.map((v) => (
            <line
              key={v}
              x1={x(v)}
              x2={x(v)}
              y1={8}
              y2={H - 18}
              stroke={Math.abs(v) === 0.1 ? "var(--color-emerald-500)" : "var(--color-rose-500)"}
              strokeOpacity={0.5}
              strokeDasharray="4 3"
            />
          ))}
          <line x1={x(0)} x2={x(0)} y1={4} y2={H - 18} stroke="var(--color-foreground)" strokeOpacity={0.6} />
          {[-span, 0, span].map((v) => (
            <text key={v} x={x(v)} y={H - 4} textAnchor="middle" fontSize={10} fill="var(--color-muted-foreground)">
              {v.toFixed(2)}
            </text>
          ))}
          {rows.map((r, i) => {
            const y = 20 + i * row;
            const a = Math.abs(r.smd);
            let tone = "var(--color-emerald-500)";
            if (a > 0.25) tone = "var(--color-rose-500)";
            else if (a > 0.1) tone = "var(--color-amber-500)";
            return (
              <g key={r.column}>
                <text x={left - 10} y={y + 4} textAnchor="end" fontSize={11} fill="var(--color-foreground)">
                  {r.column.length > 18 ? `${r.column.slice(0, 17)}…` : r.column}
                </text>
                {r.held && r.held !== "main" && (
                  <text x={left - 10} y={y + 14} textAnchor="end" fontSize={8.5} fill="var(--color-muted-foreground)">
                    {HELD[r.held]}
                  </text>
                )}
                <line x1={left} x2={W - 16} y1={y} y2={y} stroke="var(--color-border)" />
                <circle cx={x(r.smd)} cy={y} r={6} fill={tone}>
                  <title>{`${r.column}: ${r.smd.toFixed(2)} (${r.a} vs ${r.b})${r.held ? `, ${HELD[r.held]}` : ""}`}</title>
                </circle>
              </g>
            );
          })}
        </svg>
      </div>
    </Figure>
  );
}

/* ---- the rows a prediction model needs ---------------------------------------------------------------------- */

export function SizeGauge({ size, n }: { size: SampleSize; n: number | string }) {
  const top = Math.max(size.n, size.required) * 1.12;
  const at = (v: number) => `${Math.min(100, (v / top) * 100)}%`;
  // newer plans show the two counts and judge neither
  const fill = { true: "bg-emerald-500", false: "bg-rose-500", null: "bg-sky-500" }[`${size.enough ?? null}`];
  return (
    <Figure
      n={n}
      title="Rows the models need, by Riley's criteria, against the rows there are."
      caption={`${size.text} ${size.r2_basis}`}
      legend={[
        { label: "Rows there are", swatch: fill },
        { label: "Each criterion", swatch: "bg-foreground" },
      ]}
    >
      <div className="flex flex-col gap-4 p-4 sm:p-5">
        <div className="relative h-9 w-full rounded-lg bg-muted">
          <div className={cn("absolute inset-y-0 left-0 rounded-lg opacity-70", fill)} style={{ width: at(size.n) }} />
          {size.criteria.map((c) => (
            <div key={c.name} className="absolute inset-y-[-4px] w-0.5 bg-foreground" style={{ left: at(c.required) }}>
              <span className="sr-only">{`${c.name}: ${c.required}`}</span>
            </div>
          ))}
          <span className="absolute inset-y-0 left-3 flex items-center font-medium text-sm tabular-nums">
            {size.n.toLocaleString("en-US")} rows
          </span>
        </div>
        <ul className="grid gap-2 sm:grid-cols-3">
          {size.criteria.map((c) => (
            <li key={c.name} className="flex flex-col rounded-lg bg-muted/50 px-3 py-2">
              <span className="font-semibold text-lg tabular-nums">{c.required.toLocaleString("en-US")}</span>
              <span className="text-muted-foreground text-xs leading-snug">{c.name}</span>
            </li>
          ))}
        </ul>
        <p className="text-muted-foreground text-xs">
          {size.parameters} parameters
          {size.prevalence != null ? `, outcome share ${(size.prevalence * 100).toFixed(1)}%` : ""}, anticipated R²{" "}
          {size.r2}
        </p>
      </div>
    </Figure>
  );
}

/* ---- unmeasured confounding: the E-value -------------------------------------------------------------------- */

const E_CHART = { e_value: { label: "E-value", color: "var(--color-violet-500)" } } satisfies ChartConfig;

export function EValueFigure({ plan, sesoi, n }: { plan: EValuePlan; sesoi: number | null; n: number | string }) {
  const data = plan.curve.map((c) => ({ effect: Number(c.effect.toPrecision(3)), e_value: c.e_value }));
  return (
    <Figure
      n={n}
      title="Unmeasured confounding: how strong a hidden confounder would need to be, by the size of the difference."
      caption={`${plan.text} ${plan.report} Scale: ${plan.scale.toLowerCase()}.`}
    >
      <div className="p-3 sm:p-4">
        {data.length < 2 ? (
          <p className="text-muted-foreground text-sm">The curve is drawn once the counts are read on the data host.</p>
        ) : (
          <ChartContainer config={E_CHART} className="h-52 w-full">
            <LineChart data={data} margin={{ left: 0, right: 16, top: 12, bottom: 4 }}>
              <CartesianGrid vertical={false} strokeDasharray="3 3" />
              <XAxis dataKey="effect" tickLine={false} axisLine={false} fontSize={11} />
              <YAxis domain={[1, "auto"]} tickLine={false} axisLine={false} width={36} fontSize={11} />
              <ChartTooltip content={<ChartTooltipContent />} />
              {sesoi != null && (
                <ReferenceLine
                  x={Number(sesoi.toPrecision(3))}
                  stroke="var(--color-amber-500)"
                  label={{ value: "your margin", position: "insideTopRight", fontSize: 11 }}
                />
              )}
              <Line dataKey="e_value" type="monotone" stroke="var(--color-e_value)" strokeWidth={2} dot />
            </LineChart>
          </ChartContainer>
        )}
      </div>
    </Figure>
  );
}

/* ---- subgroups ---------------------------------------------------------------------------------------------- */

export function SubgroupList({ plan }: { plan: SubgroupPlan }) {
  return (
    <section className="flex flex-col gap-2 rounded-2xl bg-card p-5 ring-1 ring-foreground/10">
      <h3 className="font-semibold text-sm">Subgroups declared now</h3>
      <p className="text-muted-foreground text-sm">{plan.text}</p>
      {plan.subgroups.map((g) => (
        <div key={g.column} className="flex flex-col gap-1 rounded-xl bg-muted/45 p-3 text-sm">
          <span className="font-medium">{g.column}</span>
          <span className="text-muted-foreground">{g.reason}</span>
          {g.direction && <span>Expected: {g.direction}</span>}
          <span className="text-muted-foreground text-xs">
            {g.test} · {g.credible.join(" · ")}
          </span>
        </div>
      ))}
    </section>
  );
}

/* ---- the report's tables, as empty frames ------------------------------------------------------------------- */

export function TablePlanList({ tables }: { tables: TablePlan[] }) {
  if (!tables.length) return null;
  return (
    <section
      aria-label="Tables the report will show"
      className="flex flex-col gap-3 rounded-2xl bg-card p-5 ring-1 ring-foreground/10"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="font-semibold text-sm">Tables the report will show</h3>
        <span className="text-muted-foreground text-xs">Empty until Execution fills them</span>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        {tables.map((t) => (
          <figure key={t.id} className="flex min-w-0 flex-col gap-2 rounded-xl bg-muted/40 p-3">
            <figcaption className="text-sm">
              <span className="font-medium">
                {t.id}. {t.title}
              </span>
              <span className="block text-muted-foreground text-xs">{t.note}</span>
            </figcaption>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[280px] text-xs">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-1 pr-2 font-normal" />
                    {t.columns.map((c) => (
                      <th key={c} className="py-1 pr-2 font-normal">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {t.rows.slice(0, 6).map((r) => (
                    <tr key={r} className="border-b last:border-0">
                      <td className="py-1 pr-2">{r}</td>
                      {t.columns.map((c) => (
                        <td key={c} className="py-1 pr-2 text-muted-foreground/60">
                          –
                        </td>
                      ))}
                    </tr>
                  ))}
                  {t.rows.length > 6 && (
                    <tr>
                      <td className="py-1 text-muted-foreground" colSpan={t.columns.length + 1}>
                        and {t.rows.length - 6} more rows
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </figure>
        ))}
      </div>
    </section>
  );
}

/* ---- how the estimate is computed --------------------------------------------------------------------------- */

export function EstimatorCard({ estimator }: { estimator: Estimator }) {
  const rows = [
    ["Model", estimator.model],
    ["Estimate", estimator.contrast],
    ["Interval", estimator.interval],
  ];
  return (
    <section
      aria-label="How the estimate is computed"
      className="flex flex-col gap-3 rounded-2xl bg-card p-5 ring-1 ring-foreground/10"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="font-semibold text-sm">How the estimate is computed: {estimator.name}</h3>
        <span className="text-muted-foreground text-xs">{estimator.source}</span>
      </div>
      <ol className="grid gap-2 md:grid-cols-3">
        {rows.map(([k, v], i) => (
          <li key={k} className="flex flex-col gap-1 rounded-xl bg-muted/45 p-3">
            <span className="text-muted-foreground text-xs">
              {i + 1}. {k}
            </span>
            <span className="text-sm leading-relaxed">{v}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
