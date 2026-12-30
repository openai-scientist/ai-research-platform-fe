"use client";

import { useState } from "react";

import Link from "next/link";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { useApiMutation } from "@/hooks/use-api";
import { useFamilyQuery } from "@/hooks/use-design-query";
import { designKeys } from "@/lib/api/query-keys";
import {
  type Design,
  type FamilyCombine,
  type FigurePlan,
  fetchDesign,
  type Protocol,
  type Reading,
} from "@/lib/api/services/fetch-design";
import { useAddressRunId } from "@/lib/projects/address-scope";
import { projectRefOf } from "@/lib/projects/project-ref";
import { designUrl } from "@/lib/projects/project-url";

import { figureText } from "../execution/execution-model";
import { AskButton } from "./design-ask";
import { hypothesisBadge, STATUS, words } from "./design-labels";

/* Step 5 written out before any result, as a reader of the plan meets it: how each result will be read (an interval
   drawn against zero and the smallest difference that matters), the figures the report will show, and how the
   hypotheses of one input document are read together. */

const FIT: Record<Reading["hypothesis"], { label: string; tone: string; bar: string }> = {
  fits: {
    label: "Fits the prediction",
    tone: "bg-emerald-500/12 text-emerald-800 dark:text-emerald-200",
    bar: "var(--color-emerald-500)",
  },
  fits_side: {
    label: "On the predicted side, size open",
    tone: "bg-teal-500/12 text-teal-800 dark:text-teal-200",
    bar: "var(--color-teal-500)",
  },
  against: {
    label: "Against the prediction",
    tone: "bg-rose-500/12 text-rose-800 dark:text-rose-200",
    bar: "var(--color-rose-500)",
  },
  not_settled: {
    label: "Not settled",
    tone: "bg-muted text-muted-foreground",
    bar: "var(--color-slate-400)",
  },
  no_test: { label: "No test", tone: "bg-muted text-muted-foreground", bar: "var(--color-sky-500)" },
  qualifies: {
    label: "Qualifies the reading",
    tone: "bg-amber-500/12 text-amber-900 dark:text-amber-200",
    bar: "var(--color-amber-500)",
  },
};

/** Where an interval of each conclusion lies, in units of the smallest difference (sign-only rules use the same). */
const INTERVAL: Record<string, [number, number]> = {
  better_meaningful: [1.2, 1.8],
  better_size_unclear: [0.35, 1.45],
  equivalent: [-0.6, 0.6],
  worse_meaningful: [-1.8, -1.2],
  worse: [-1.6, -0.35],
  inconclusive: [-0.8, 1.5],
};

/** A small drawing of the interval a conclusion needs: zero, the smallest difference either side, and the interval. */
function IntervalSketch({ id, margin, color }: { id: string; margin: boolean; color: string }) {
  const span = INTERVAL[id];
  if (!span) return null;
  const W = 132;
  const x = (v: number) => ((v + 2) / 4) * W;
  const [a, b] = span;
  return (
    <svg
      viewBox={`0 0 ${W} 26`}
      className="h-[26px] w-[132px] shrink-0"
      role="img"
      aria-label="Where the interval lies"
    >
      <line x1={0} x2={W} y1={13} y2={13} stroke="var(--color-border)" />
      {margin && (
        <>
          <line x1={x(-1)} x2={x(-1)} y1={4} y2={22} stroke="var(--color-muted-foreground)" strokeDasharray="2 2" />
          <line x1={x(1)} x2={x(1)} y1={4} y2={22} stroke="var(--color-muted-foreground)" strokeDasharray="2 2" />
        </>
      )}
      <line x1={x(0)} x2={x(0)} y1={2} y2={24} stroke="var(--color-foreground)" strokeWidth={1.2} />
      <line x1={x(a)} x2={x(b)} y1={13} y2={13} stroke={color} strokeWidth={4} strokeLinecap="round" />
      <circle cx={x((a + b) / 2)} cy={13} r={3.5} fill="var(--color-background)" stroke={color} strokeWidth={2} />
    </svg>
  );
}

export function ReadingsTable({ protocol }: { protocol: Protocol }) {
  const rows = protocol.readings ?? [];
  if (!rows.length) return null;
  const margin = protocol.analysis.rule.sesoi != null;
  const main = rows.filter((r) => r.hypothesis !== "qualifies");
  const extra = rows.filter((r) => r.hypothesis === "qualifies");
  return (
    <section
      aria-label="How each result will be read"
      className="flex flex-col gap-3 rounded-2xl bg-card p-5 ring-1 ring-foreground/10"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="font-semibold text-sm">How each result will be read</h3>
        <span className="text-muted-foreground text-xs">
          Fixed before any result{margin ? `: zero, and ±${protocol.analysis.rule.sesoi} dashed` : ""}
        </span>
      </div>
      <ol className="flex flex-col">
        {main.map((r) => (
          <li
            key={r.id}
            className="grid grid-cols-[132px_minmax(0,1fr)] items-start gap-x-4 gap-y-1 border-b py-3 last:border-0 max-sm:grid-cols-1"
          >
            <IntervalSketch id={r.id} margin={margin} color={FIT[r.hypothesis].bar} />
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-sm">{r.conclusion}</span>
                <span className={cn("rounded-full px-2 py-0.5 text-xs", FIT[r.hypothesis].tone)}>
                  {FIT[r.hypothesis].label}
                </span>
                <AskButton focus={{ kind: "reading", label: r.conclusion, text: `${r.when}. ${r.say}` }} />
              </div>
              <p className="text-muted-foreground text-sm">If: {r.when}.</p>
              <p className="text-sm">The report says: {r.say}</p>
            </div>
          </li>
        ))}
      </ol>
      {extra.length > 0 && (
        <div className="flex flex-col gap-2 rounded-xl bg-amber-500/8 p-3">
          <span className="font-medium text-amber-900 text-xs dark:text-amber-200">Whatever the result</span>
          <ul className="flex flex-col gap-1.5">
            {extra.map((r) => (
              <li key={r.id} className="text-sm leading-relaxed">
                {r.say}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** A thumbnail of each kind of figure: what the reader will see, drawn small. */
function Thumb({ kind }: { kind: string }) {
  const ink = "var(--color-foreground)";
  const soft = "var(--color-muted-foreground)";
  const blue = "var(--color-sky-500)";
  const common = { fill: "none", stroke: ink, strokeWidth: 1.4 } as const;
  const shapes: Record<string, React.ReactNode> = {
    flow: (
      <>
        {[6, 30, 54].map((x, i) => (
          <rect key={x} x={x} y={10 + i * 2} width={18} height={20 - i * 4} rx={2} {...common} />
        ))}
        <path d="M24 20h6M48 20h6" stroke={soft} />
      </>
    ),
    effect: (
      <>
        <line x1={38} x2={38} y1={4} y2={36} stroke={ink} />
        <line x1={54} x2={54} y1={4} y2={36} stroke={soft} strokeDasharray="2 2" />
        <line x1={22} x2={22} y1={4} y2={36} stroke={soft} strokeDasharray="2 2" />
        <line x1={44} x2={68} y1={20} y2={20} stroke={blue} strokeWidth={4} strokeLinecap="round" />
      </>
    ),
    folds: (
      <>
        {[10, 22, 34, 46, 58].map((x, i) => (
          <g key={x}>
            <circle cx={x} cy={28 - (i % 3) * 3} r={2.5} fill={soft} />
            <circle cx={x + 6} cy={14 - (i % 2) * 3} r={2.5} fill={blue} />
            <line x1={x} x2={x + 6} y1={28 - (i % 3) * 3} y2={14 - (i % 2) * 3} stroke={soft} />
          </g>
        ))}
      </>
    ),
    configs: (
      <>
        {[10, 20, 30].map((y, i) => (
          <g key={y}>
            <line x1={20 + i * 6} x2={46 + i * 8} y1={y} y2={y} stroke={i ? blue : soft} strokeWidth={2} />
            <circle cx={33 + i * 7} cy={y} r={3} fill={i ? blue : soft} />
          </g>
        ))}
      </>
    ),
    robustness: (
      <>
        <line x1={38} x2={38} y1={2} y2={38} stroke={soft} strokeDasharray="2 2" />
        {[8, 16, 24, 32].map((y, i) => (
          <line key={y} x1={40 + i} x2={62 - i * 2} y1={y} y2={y} stroke={i ? soft : blue} strokeWidth={3} />
        ))}
      </>
    ),
    calibration: (
      <>
        <path d="M6 36L70 4" stroke={soft} strokeDasharray="3 2" />
        <path d="M6 34L20 30L34 22L48 14L62 8" {...common} stroke={blue} />
      </>
    ),
    pr_curve: <path d="M6 6Q30 8 44 18T70 36" {...common} stroke={blue} />,
    roc_curve: (
      <>
        <path d="M6 36L70 4" stroke={soft} strokeDasharray="3 2" />
        <path d="M6 36Q10 8 70 4" {...common} stroke={blue} />
      </>
    ),
    residuals: (
      <>
        <path d="M6 36L70 4" stroke={soft} strokeDasharray="3 2" />
        {[
          [14, 30],
          [22, 28],
          [30, 20],
          [40, 18],
          [50, 12],
          [60, 10],
        ].map(([cx, cy]) => (
          <circle key={cx} cx={cx} cy={cy} r={2.2} fill={blue} />
        ))}
      </>
    ),
    groups: (
      <>
        <rect x={14} y={12} width={16} height={18} rx={3} {...common} />
        <rect x={44} y={6} width={16} height={18} rx={3} {...common} stroke={blue} />
        <line x1={14} x2={30} y1={22} y2={22} stroke={ink} />
        <line x1={44} x2={60} y1={14} y2={14} stroke={blue} />
      </>
    ),
    describe: (
      <>
        {[
          [6, 6],
          [15, 10],
          [24, 18],
          [33, 26],
          [42, 20],
          [51, 12],
          [60, 6],
        ].map(([x, h]) => (
          <rect key={x} x={x} y={36 - h} width={7} height={h} fill={soft} />
        ))}
        <line x1={36} x2={36} y1={2} y2={36} stroke={blue} strokeWidth={2} />
      </>
    ),
    clusters: (
      <>
        {[
          [16, 14],
          [20, 20],
          [12, 22],
          [52, 12],
          [58, 18],
          [48, 28],
          [56, 28],
        ].map(([cx, cy], i) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={2.6} fill={i < 3 ? soft : blue} />
        ))}
      </>
    ),
    forecast: (
      <>
        <path d="M4 28L16 22L28 26L40 16L52 18" {...common} stroke={soft} />
        <path d="M40 16L52 14L64 10" {...common} stroke={blue} strokeDasharray="3 2" />
      </>
    ),
    ablation: (
      <>
        {[22, 14, 8].map((w, i) => (
          <rect key={w} x={8} y={8 + i * 10} width={w * 2} height={6} rx={2} fill={i ? soft : blue} />
        ))}
      </>
    ),
    screen: (
      <>
        {[30, 24, 18, 12, 8, 5].map((w, i) => (
          <rect key={w} x={6} y={4 + i * 6} width={w * 2} height={4} rx={1} fill={i < 3 ? blue : soft} />
        ))}
        <line x1={34} x2={34} y1={2} y2={38} stroke={ink} strokeDasharray="2 2" />
      </>
    ),
  };
  return (
    <svg viewBox="0 0 76 40" className="h-10 w-[76px] shrink-0" aria-hidden>
      {shapes[kind] ?? null}
    </svg>
  );
}

export function FigurePlanList({ figures }: { figures: FigurePlan[] }) {
  if (!figures.length) return null;
  return (
    <section
      aria-label="Figures the report will show"
      className="flex flex-col gap-3 rounded-2xl bg-card p-5 ring-1 ring-foreground/10"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="font-semibold text-sm">Figures the report will show</h3>
        <span className="text-muted-foreground text-xs">Chosen now, so no figure is picked after the result</span>
      </div>
      <ol className="grid gap-3 sm:grid-cols-2">
        {figures.map((f) => (
          <li key={f.id} className="flex gap-3 rounded-xl bg-muted/45 p-3">
            <Thumb kind={f.key} />
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="font-medium text-sm">
                {f.id}. {figureText(f.title)}
              </span>
              <span className="text-muted-foreground text-xs leading-relaxed">{figureText(f.shows)}</span>
              <span className="text-xs leading-relaxed">Lets you check: {f.answers.toLowerCase()}</span>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/* ---- the hypotheses of one input document ----------------------------------------------------------------------- */

/** The hypotheses handed on with this one, to move between their designs. */
export function FamilySwitch({ projectId, design }: { projectId: string; design: Design }) {
  // the hypotheses of one input were designed together, in this design's run
  const runId = useAddressRunId();
  const members = design.family?.members ?? [];
  if (members.length < 2) return null;
  const mine = String((design.question.hypothesis as { id?: string } | null)?.id ?? "");
  return (
    <nav aria-label="Hypotheses of this study" className="flex shrink-0 items-center gap-1 rounded-full bg-muted p-0.5">
      {members.map((m) => {
        const on = m.hypothesis === mine;
        const cls = cn(
          "rounded-full px-2.5 py-0.5 font-medium text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring",
          on ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
          !m.design_id && "opacity-50",
        );
        if (on || !m.design_id) {
          return (
            <span key={m.hypothesis} className={cls} title={m.statement} aria-current={on ? "page" : undefined}>
              {hypothesisBadge(m.hypothesis, members)}
            </span>
          );
        }
        return (
          <Link
            key={m.hypothesis}
            href={designUrl(projectRefOf(projectId), m.design_id, runId)}
            className={cls}
            title={m.statement}
          >
            {hypothesisBadge(m.hypothesis, members)}
          </Link>
        );
      })}
    </nav>
  );
}

function statusText(id: string | null, status: Design["status"] | undefined) {
  if (!id) return "Not designed";
  return status ? STATUS[status].label : "";
}

function ruleShort(sesoi: number | null | undefined, rule: string | null | undefined) {
  if (!rule) return "–";
  return sesoi != null ? `Meaningful beyond ${sesoi}` : "Sign only";
}

const COMBINE_LABEL: Record<FamilyCombine, string> = {
  holm: "One family, Holm",
  all: "All must hold",
  separate: "Separate questions",
};

/** The study's table of hypotheses: each with its plan as it stands, and how they combine into one conclusion. */
export function FamilyCard({
  projectId,
  workspaceId,
  design,
  editable,
}: {
  projectId: string;
  workspaceId: string;
  design: Design;
  editable: boolean;
}) {
  const key = design.family?.key;
  const query = useFamilyQuery(projectId, workspaceId, key);
  const runId = useAddressRunId();
  const queryClient = useQueryClient();
  const family = query.data;
  const [choice, setChoice] = useState<FamilyCombine | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const save = useApiMutation(
    (v: { combine: FamilyCombine; reason: string | null }) =>
      fetchDesign.putFamily(projectId, workspaceId, key ?? "", v),
    [designKeys.family(projectId, workspaceId, key ?? ""), designKeys.list(projectId, workspaceId)],
  );
  if (!key || !family) return null;
  const mine = String((design.question.hypothesis as { id?: string } | null)?.id ?? "");
  const combine = choice ?? family.combine;
  const why = reason ?? family.reason ?? "";
  const changed = combine !== family.combine || why !== (family.reason ?? "");
  const canEdit = editable && family.can_change;
  return (
    <section
      aria-label="The hypotheses of this study"
      className="flex flex-col gap-4 rounded-2xl bg-card p-5 ring-1 ring-foreground/10"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="font-semibold text-sm">The hypotheses of this study</h3>
        <span className="flex items-center gap-1 text-muted-foreground text-xs">
          Each has its own design; they are read together
          <AskButton
            focus={{ kind: "family", label: "The hypotheses of this study", text: COMBINE_LABEL[family.combine] }}
          />
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="text-left text-muted-foreground text-xs">
              <th className="py-1.5 pr-3 font-normal">Hypothesis</th>
              <th className="py-1.5 pr-3 font-normal">Answer counts when</th>
              <th className="py-1.5 pr-3 font-normal">Level</th>
              <th className="py-1.5 pr-3 font-normal">Power</th>
              <th className="py-1.5 font-normal">Design</th>
            </tr>
          </thead>
          <tbody>
            {family.hypotheses.map((h) => (
              <tr key={h.hypothesis} className={cn("border-t align-top", h.hypothesis === mine && "bg-muted/40")}>
                <td className="py-2.5 pr-3">
                  <span className="flex items-start gap-2">
                    <span className="mt-px rounded-md bg-foreground px-1.5 py-0.5 font-semibold text-[11px] text-background">
                      {hypothesisBadge(h.hypothesis, family.hypotheses)}
                    </span>
                    <span className="min-w-0">
                      {h.statement}
                      {!h.primary && <span className="ml-1 text-muted-foreground text-xs">(secondary)</span>}
                    </span>
                  </span>
                </td>
                <td className="py-2.5 pr-3 text-muted-foreground">
                  {ruleShort(h.sesoi, h.rule)}
                  {h.alpha != null && h.alpha < 0.05 ? `, at α ${h.alpha}` : ""}
                </td>
                <td className="py-2.5 pr-3">{h.level ? words(h.level) : "–"}</td>
                <td className="py-2.5 pr-3 tabular-nums">{h.power != null ? `${Math.round(h.power * 100)}%` : "–"}</td>
                <td className="py-2.5">
                  {h.design_id && h.hypothesis !== mine ? (
                    <Link
                      href={designUrl(projectRefOf(projectId), h.design_id, runId)}
                      className="text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
                    >
                      {h.status ? STATUS[h.status].label : "Open"}
                    </Link>
                  ) : (
                    <span className="text-muted-foreground">{statusText(h.design_id, h.status)}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <fieldset className="flex flex-col gap-2" disabled={!canEdit}>
        <legend className="mb-1 font-medium text-sm">How they make one conclusion</legend>
        <RadioGroup
          aria-label="How they make one conclusion"
          value={combine ?? ""}
          onValueChange={(value) => setChoice(value as FamilyCombine)}
          disabled={!canEdit}
          className="md:grid-cols-3"
        >
          {family.options.map((o) => (
            <label
              key={o.value}
              htmlFor={`family-${key}-${o.value}`}
              className={cn(
                "flex cursor-pointer flex-col gap-1 rounded-xl p-3 ring-1 transition-colors",
                combine === o.value
                  ? "bg-foreground/[0.04] ring-foreground/50"
                  : "ring-foreground/10 hover:bg-muted/50",
                !canEdit && "cursor-default",
              )}
            >
              <span className="flex items-center gap-2 font-medium text-sm">
                <RadioGroupItem id={`family-${key}-${o.value}`} value={o.value} />
                {COMBINE_LABEL[o.value]}
              </span>
              <span className="text-muted-foreground text-xs leading-relaxed">{o.text}</span>
            </label>
          ))}
        </RadioGroup>
        {combine === "separate" && (
          <Textarea
            value={why}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Why is each hypothesis its own question, with no claim from the family as a whole?"
            className="min-h-16"
            maxLength={1200}
          />
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-muted-foreground text-xs">
            {family.combine_set_by === "standard" ? "The standard's default" : "Set by the researcher"}
            {!family.can_change && " · fixed: a hypothesis was submitted or locked"}
          </span>
          {canEdit && changed && (
            <Button
              size="sm"
              disabled={save.isPending}
              onClick={() => {
                if (combine === "separate" && !why.trim()) {
                  toast.error("Say why the hypotheses are separate questions.");
                  return;
                }
                save.mutate(
                  { combine, reason: why.trim() || null },
                  {
                    onSuccess: async () => {
                      toast.success(`Hypotheses now read as "${COMBINE_LABEL[combine]}".`);
                      setChoice(null);
                      setReason(null);
                      await queryClient.invalidateQueries({
                        queryKey: designKeys.detail(projectId, workspaceId, design.id),
                      });
                    },
                  },
                );
              }}
            >
              Save how they combine
            </Button>
          )}
        </div>
      </fieldset>
    </section>
  );
}
