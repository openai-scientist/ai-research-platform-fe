"use client";

import { useMemo, useState } from "react";

import Link from "next/link";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Database,
  GitFork,
  Lock,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import { motion } from "motion/react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { invalidateHswWorkspace } from "@/hooks/use-hsw-workflow";
import {
  hswApi,
  type QuestionCanvasResponse,
  type QuestionHandoffResponse,
  type QuestionProgressResponse,
  type ResearchQuestionItem,
} from "@/lib/api/services/hsw";

import { workspaceUrl } from "../workspace-links";
import { IntakeDialog, ProposeQuestionDialog } from "./hsw-dialogs";
import { DiscourseFlowGraph } from "./hsw-visuals";

const CLAIM_CEILING_BY_FAMILY: Record<string, string> = {
  describe: "Descriptive",
  monitor: "Descriptive",
  measure: "Descriptive",
  explore: "Exploratory",
  structure: "Exploratory",
  compare: "Association",
  associate: "Association",
  predict: "Predictive",
  effect: "Causal",
  other: "Exploratory",
};

type ContextLens = "fork" | "contract" | "ethics";

interface ParsedPrivacyWarning {
  raw: string;
  column: string | null;
  levels: number | null;
  totalRows: number | null;
  pct: number | null;
  note: string;
}

function parsePrivacyWarning(raw: string): ParsedPrivacyWarning {
  const m = raw.match(/^([^:]+):\s*(\d[\d,]*)\s+levels?\s+for\s+(\d[\d,]*)\s+rows?(?:[;,.]\s*(.*))?$/i);
  if (m) {
    const column = m[1].trim();
    const levels = Number(m[2].replaceAll(",", ""));
    const totalRows = Number(m[3].replaceAll(",", ""));
    const pct = totalRows > 0 ? Math.min(100, (levels / totalRows) * 100) : null;
    return { raw, column, levels, totalRows, pct, note: (m[4] ?? "").trim() };
  }
  const colon = raw.indexOf(":");
  if (colon > 0) {
    return {
      raw,
      column: raw.slice(0, colon).trim(),
      levels: null,
      totalRows: null,
      pct: null,
      note: raw.slice(colon + 1).trim(),
    };
  }
  return { raw, column: null, levels: null, totalRows: null, pct: null, note: raw };
}

export function HswContextTab({
  phase,
  projectId,
  workspaceId,
  canWrite,
  progress,
  canvas,
  handoff,
  onOpenHypotheses,
}: {
  phase: "question" | "context";
  projectId: string;
  workspaceId: string;
  canWrite: boolean;
  progress: QuestionProgressResponse | undefined;
  canvas: QuestionCanvasResponse | undefined;
  handoff?: QuestionHandoffResponse | undefined;
  onOpenHypotheses?: () => void;
}) {
  const queryClient = useQueryClient();

  const questions: ResearchQuestionItem[] = progress?.questions ?? [];
  const hypothesesCount = progress?.hypotheses?.length ?? 0;
  const intake = canvas?.intake ?? handoff?.intake ?? null;
  const purpose = handoff?.purpose ?? null;
  const ethicsItems = handoff?.ethics?.items ?? [];
  const ethicsWarnings = handoff?.ethics?.warnings ?? [];
  const linkedData = progress?.data;
  const unseenRows = linkedData?.held_out?.unseen ?? null;

  const roleGroups = useMemo(() => {
    const raw = linkedData?.roles;
    const outcome: string[] = [];
    const unit: string[] = [];
    const time: string[] = [];
    const identifier: string[] = [];
    const measures: string[] = [];
    if (raw && typeof raw === "object") {
      for (const [col, role] of Object.entries(raw)) {
        const r = String(role ?? "").toLowerCase();
        if (r === "outcome" || r === "target") outcome.push(col);
        else if (r === "unit" || r === "group") unit.push(col);
        else if (r === "time" || r === "date") time.push(col);
        else if (r === "identifier" || r === "id") identifier.push(col);
        else measures.push(col);
      }
    }
    return {
      outcome,
      unit,
      time,
      identifier,
      measures,
      total: outcome.length + unit.length + time.length + identifier.length + measures.length,
    };
  }, [linkedData?.roles]);

  const domainDisplay = useMemo(() => {
    const raw = linkedData?.domain?.trim();
    if (!raw) return null;
    if (raw.toLowerCase() === "confirmed") return "Domain confirmed";
    return raw;
  }, [linkedData?.domain]);

  const [intakeOpen, setIntakeOpen] = useState(false);
  const [proposeOpen, setProposeOpen] = useState(false);
  const [choosingId, setChoosingId] = useState<string | null>(null);
  const [lens, setLens] = useState<ContextLens>("fork");

  const parsedWarnings = useMemo(
    () => ethicsWarnings.map(parsePrivacyWarning).sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1)),
    [ethicsWarnings],
  );

  const holdoutStats = useMemo(() => {
    const sealed = linkedData?.held_out?.rows ?? unseenRows;
    if (sealed == null || sealed <= 0) return null;
    const fromWarn = parsedWarnings.find((w) => w.totalRows != null && w.totalRows > sealed)?.totalRows ?? null;
    const scopeMatch = intake?.scope?.match(/(\d[\d,]*)\s+(?:retail\s+)?(?:loan\s+)?(?:applications|rows|records)/i);
    const fromScope = scopeMatch ? Number(scopeMatch[1].replaceAll(",", "")) : null;
    const total = fromWarn ?? (fromScope && fromScope > sealed ? fromScope : null);
    if (!total) return { sealed, explore: null, total: null, sealedPct: null };
    const explore = Math.max(0, total - sealed);
    const sealedPct = Math.round((sealed / total) * 100);
    return { sealed, explore, total, sealedPct };
  }, [intake?.scope, linkedData?.held_out?.rows, parsedWarnings, unseenRows]);

  const addressedEthicsCount = ethicsItems.filter((i) => i.answered ?? Boolean(i.answer ?? i.choice)).length;

  const flowColumns = useMemo(() => {
    const cols = new Set<string>();
    for (const q of questions) {
      for (const list of Object.values(q.targets ?? {})) {
        for (const c of list) cols.add(c);
      }
    }
    return Array.from(cols);
  }, [questions]);

  const handleChooseQuestion = async (q: ResearchQuestionItem) => {
    if (!canWrite || choosingId) return;
    setChoosingId(q.id);
    try {
      await hswApi.chooseQuestion(
        projectId,
        workspaceId,
        q.id,
        "Selected as primary research question for downstream hypothesis and design stages.",
      );
      toast.success("Primary research question selected.");
      await invalidateHswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Could not choose research question.");
    } finally {
      setChoosingId(null);
    }
  };

  return (
    <article className="@container flex w-full min-w-0 flex-col gap-5">
      {/* 1. Compact semantic provenance & action strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3.5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {linkedData?.workspace_id ? (
            <Link
              href={workspaceUrl(projectId, linkedData.workspace_id)}
              className="inline-flex items-center gap-1.5 rounded-full border border-teal-700/25 bg-teal-500/10 px-2.5 py-0.5 font-medium text-teal-900 transition-colors hover:bg-teal-500/15 dark:border-teal-400/30 dark:text-teal-200"
            >
              <Lock className="size-3 text-teal-700 dark:text-teal-300" aria-hidden />
              <span>Data Card pinned</span>
              <ArrowRight className="size-3 opacity-70" aria-hidden />
            </Link>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2.5 py-0.5 text-muted-foreground">
              <Database className="size-3" aria-hidden />
              No Data Card pinned
            </span>
          )}
          {linkedData?.readiness && (
            <span className="inline-flex items-center gap-1 rounded-full border border-indigo-700/25 bg-indigo-500/10 px-2.5 py-0.5 font-mono text-[11px] text-indigo-800 capitalize dark:border-indigo-400/30 dark:text-indigo-300">
              <ShieldCheck className="size-3" aria-hidden />
              {linkedData.readiness} ceiling
            </span>
          )}
          {unseenRows != null && unseenRows > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-600/25 bg-amber-500/10 px-2.5 py-0.5 font-mono text-[11px] text-amber-900 tabular-nums dark:border-amber-400/30 dark:text-amber-200">
              {unseenRows.toLocaleString("en-US")} unseen holdout rows
            </span>
          )}
        </div>

        {canWrite && (
          <div className="flex flex-wrap items-center gap-2">
            {phase === "context" ? (
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="h-7 whitespace-nowrap"
                onClick={() => setIntakeOpen(true)}
              >
                {intake?.problem ? "Edit context" : "Define problem"}
              </Button>
            ) : (
              <Button type="button" size="xs" className="h-7 whitespace-nowrap" onClick={() => setProposeOpen(true)}>
                <Plus data-icon="inline-start" />
                Propose question
              </Button>
            )}
          </div>
        )}
      </div>
      {phase === "context" ? (
        <div className="flex flex-col gap-5">
          {/* Executive Charter Header + 3 Clickable KPI Cards */}
          <section className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5 border-l-2 border-teal-700/55 pl-4 dark:border-teal-400/55">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] text-muted-foreground">
                <span className="font-medium uppercase tracking-wider">Study charter</span>
                {domainDisplay && (
                  <>
                    <span aria-hidden>·</span>
                    <span className="text-foreground/85">{domainDisplay}</span>
                  </>
                )}
              </div>
              {intake?.problem ? (
                <>
                  <p className="font-heading text-[17px] font-semibold text-foreground leading-snug tracking-tight">
                    {intake.problem}
                  </p>
                  {intake.scope && (
                    <p className="font-mono text-[11.5px] text-muted-foreground leading-relaxed">{intake.scope}</p>
                  )}
                </>
              ) : (
                <p className="text-muted-foreground text-xs leading-relaxed">
                  No problem statement recorded yet. Start the Hypothesis agent or click &ldquo;Define problem&rdquo; to
                  frame the decision this study informs.
                </p>
              )}
            </div>

            <div className="grid gap-2.5 @xl:grid-cols-3">
              {/* KPI 1: Holdout protection */}
              <button
                type="button"
                onClick={() => setLens("contract")}
                className={cn(
                  "flex cursor-pointer flex-col gap-1.5 rounded-xl border bg-card p-3.5 text-left transition-colors hover:border-foreground/25",
                  lens === "contract" && "border-teal-700/40 bg-teal-500/[0.03] dark:border-teal-400/40",
                )}
              >
                <span className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
                  Holdout protection
                </span>
                <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                  <span className="font-semibold text-base text-foreground">
                    {holdoutStats ? `${holdoutStats.sealed.toLocaleString("en-US")} sealed` : "Not sealed"}
                  </span>
                  {holdoutStats?.sealedPct != null && (
                    <span className="text-muted-foreground text-xs">({holdoutStats.sealedPct}%)</span>
                  )}
                </div>
                {holdoutStats?.sealedPct != null ? (
                  <div className="mt-0.5 flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-secondary">
                    <span
                      className="rounded-l-full bg-teal-600/85 dark:bg-teal-400/85"
                      style={{ width: `${100 - holdoutStats.sealedPct}%` }}
                    />
                    <span className="rounded-r-full bg-amber-500" style={{ width: `${holdoutStats.sealedPct}%` }} />
                  </div>
                ) : (
                  <span className="text-[11px] text-muted-foreground">Confirmation holdout status</span>
                )}
              </button>

              {/* KPI 2: Data contract */}
              <button
                type="button"
                onClick={() => setLens("contract")}
                className={cn(
                  "flex cursor-pointer flex-col gap-1.5 rounded-xl border bg-card p-3.5 text-left transition-colors hover:border-foreground/25",
                  lens === "contract" && "border-teal-700/40 bg-teal-500/[0.03] dark:border-teal-400/40",
                )}
              >
                <span className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
                  Data contract
                </span>
                <div className="flex flex-wrap items-baseline gap-1.5 font-mono tabular-nums">
                  <span className="font-semibold text-base text-foreground">{roleGroups.total} cols</span>
                  {roleGroups.outcome[0] && (
                    <span className="truncate text-teal-800 text-xs dark:text-teal-300">
                      · target: {roleGroups.outcome[0]}
                    </span>
                  )}
                </div>
                <span className="truncate text-[11px] text-muted-foreground">
                  {roleGroups.unit[0] ? `unit: ${roleGroups.unit[0]}` : "Schema roles"}
                  {roleGroups.time[0] ? ` · time: ${roleGroups.time[0]}` : ""}
                </span>
              </button>

              {/* KPI 3: Governance */}
              <button
                type="button"
                onClick={() => setLens("ethics")}
                className={cn(
                  "flex cursor-pointer flex-col gap-1.5 rounded-xl border bg-card p-3.5 text-left transition-colors hover:border-foreground/25",
                  lens === "ethics" && "border-teal-700/40 bg-teal-500/[0.03] dark:border-teal-400/40",
                )}
              >
                <span className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
                  Governance
                </span>
                <div className="flex flex-wrap items-baseline gap-1.5 font-mono tabular-nums">
                  <span className="font-semibold text-base text-foreground">
                    {addressedEthicsCount}/{ethicsItems.length || 5} ethics
                  </span>
                  {parsedWarnings.length > 0 && (
                    <span className="text-amber-800 text-xs dark:text-amber-300">
                      · {parsedWarnings.length} privacy {parsedWarnings.length === 1 ? "flag" : "flags"}
                    </span>
                  )}
                </div>
                <span className="truncate text-[11px] text-muted-foreground">
                  {parsedWarnings.length > 0
                    ? `Highest uniqueness: ${parsedWarnings[0].column ?? "quasi-id"}`
                    : "All ethics checks addressed"}
                </span>
              </button>
            </div>
          </section>

          {/* 3 Switchable Visual Lenses */}
          <div className="flex flex-col gap-4">
            <div
              role="tablist"
              aria-label="Context inspection lenses"
              className="flex flex-wrap items-center gap-1.5 border-b border-border/70 pb-3"
            >
              {(
                [
                  { id: "fork", label: "Decision fork", icon: GitFork, count: null },
                  {
                    id: "contract",
                    label: "Data contract",
                    icon: Database,
                    count: roleGroups.total > 0 ? `${roleGroups.total} cols` : null,
                  },
                  {
                    id: "ethics",
                    label: "Ethics & privacy",
                    icon: ShieldCheck,
                    count: ethicsItems.length > 0 ? `${addressedEthicsCount}/${ethicsItems.length}` : null,
                  },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = lens === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setLens(item.id)}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 font-medium text-xs transition-colors",
                      active
                        ? "border-teal-800 bg-teal-800 text-white dark:border-teal-500 dark:bg-teal-500 dark:text-slate-950"
                        : "border-border bg-card text-muted-foreground hover:border-foreground/25 hover:text-foreground",
                    )}
                  >
                    <Icon className="size-3.5" aria-hidden />
                    <span>{item.label}</span>
                    {item.count && (
                      <span
                        className={cn(
                          "font-mono text-[10.5px] tabular-nums",
                          active ? "opacity-85" : "text-muted-foreground/80",
                        )}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* LENS 1: Decision Fork SVG */}
            {lens === "fork" && (
              <section aria-label="Decision fork" className="flex flex-col gap-3.5">
                {purpose ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[10.5px] font-medium text-muted-foreground uppercase tracking-wider">
                        How study findings change the decision
                      </span>
                      {purpose.users && (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-muted/35 px-2.5 py-0.5 text-muted-foreground text-xs">
                          <Users className="size-3 shrink-0" aria-hidden />
                          <span>{purpose.users}</span>
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 items-center gap-3 @2xl:grid-cols-[minmax(0,15rem)_3.25rem_minmax(0,1fr)] @2xl:gap-0">
                      {/* Root Goal Node */}
                      <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-muted/35 p-4">
                        <span className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
                          Study goal
                        </span>
                        <p className="font-medium text-foreground text-xs leading-relaxed">
                          {purpose.use ?? "No study goal recorded yet."}
                        </p>
                      </div>

                      {/* Curved Bézier Decision Fork SVG */}
                      <svg
                        aria-hidden
                        viewBox="0 0 52 136"
                        className="hidden h-34 w-full text-border @2xl:block"
                        fill="none"
                      >
                        <path
                          d="M 0 68 C 24 68, 24 30, 48 30"
                          className="stroke-teal-600 dark:stroke-teal-400"
                          strokeWidth="2"
                        />
                        <path
                          d="M 0 68 C 24 68, 24 106, 48 106"
                          className="stroke-amber-500"
                          strokeWidth="2"
                          strokeDasharray="4 3"
                        />
                        <circle cx="48" cy="30" r="3.5" className="fill-teal-600 dark:fill-teal-400" />
                        <circle cx="48" cy="106" r="3.5" className="fill-amber-500" />
                      </svg>

                      {/* Action Branches */}
                      <div className="flex flex-col gap-3">
                        <div className="flex flex-col gap-1.5 rounded-xl border border-teal-700/25 bg-teal-500/[0.06] p-4 text-xs dark:border-teal-400/25">
                          <div className="flex items-center gap-1.5 font-mono text-[10.5px] font-semibold text-teal-800 uppercase tracking-wider dark:text-teal-300">
                            <span className="size-1.5 rounded-full bg-teal-600 dark:bg-teal-400" aria-hidden />
                            If supported → Action A
                          </div>
                          <p className="text-foreground/90 leading-relaxed">{purpose.if_a ?? "No action specified."}</p>
                        </div>

                        <div className="flex flex-col gap-1.5 rounded-xl border border-amber-600/25 bg-amber-500/[0.06] p-4 text-xs dark:border-amber-400/25">
                          <div className="flex items-center gap-1.5 font-mono text-[10.5px] font-semibold text-amber-800 uppercase tracking-wider dark:text-amber-300">
                            <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />
                            If refuted → Action B
                          </div>
                          <p className="text-foreground/90 leading-relaxed">
                            {purpose.if_b ?? "No fallback action specified."}
                          </p>
                        </div>
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="rounded-xl border border-dashed bg-muted/20 px-5 py-8 text-center text-muted-foreground text-xs">
                    No decision purpose recorded yet. Define what changes if the hypothesis is supported or refuted.
                  </p>
                )}
              </section>
            )}

            {/* LENS 2: Data Contract (Holdout Split + All 17 Schema Roles) */}
            {lens === "contract" && (
              <section aria-label="Inherited data contract" className="flex flex-col gap-4">
                <div className="grid gap-3 @xl:grid-cols-2">
                  <div className="flex flex-col gap-2 rounded-xl border bg-card p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
                        Domain &amp; readiness
                      </span>
                      {linkedData?.domain_known && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-teal-500/12 px-2 py-px font-mono text-[10px] text-teal-800 dark:text-teal-300">
                          <Check className="size-2.5" aria-hidden />
                          Confirmed
                        </span>
                      )}
                    </div>
                    <p className="font-medium text-foreground text-sm">{domainDisplay ?? "Domain not confirmed yet"}</p>
                    <p className="text-muted-foreground text-xs">
                      Claim ceiling:{" "}
                      <span className="font-medium text-foreground capitalize">
                        {linkedData?.readiness ?? "Exploratory"}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-col gap-2 rounded-xl border bg-card p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
                        Holdout split
                      </span>
                      {holdoutStats?.sealedPct != null && (
                        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                          {100 - holdoutStats.sealedPct}% / {holdoutStats.sealedPct}%
                        </span>
                      )}
                    </div>
                    {holdoutStats?.sealedPct != null ? (
                      <>
                        <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-secondary">
                          <span
                            className="rounded-l-full bg-teal-600/85 dark:bg-teal-400/85"
                            style={{ width: `${100 - holdoutStats.sealedPct}%` }}
                          />
                          <span
                            className="rounded-r-full bg-amber-500"
                            style={{ width: `${holdoutStats.sealedPct}%` }}
                          />
                        </div>
                        <div className="flex flex-wrap justify-between gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                          <span>
                            Explore:{" "}
                            <strong className="font-medium text-foreground">
                              {holdoutStats.explore?.toLocaleString("en-US")} rows
                            </strong>
                          </span>
                          <span>
                            Sealed:{" "}
                            <strong className="font-medium text-amber-800 dark:text-amber-300">
                              {holdoutStats.sealed.toLocaleString("en-US")} rows
                            </strong>
                          </span>
                        </div>
                      </>
                    ) : (
                      <p className="text-muted-foreground text-xs">
                        {holdoutStats
                          ? `${holdoutStats.sealed.toLocaleString("en-US")} sealed confirmation rows held out.`
                          : "No confirmation holdout recorded."}
                      </p>
                    )}
                  </div>
                </div>

                {roleGroups.total > 0 && (
                  <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-mono text-[10.5px] font-medium text-muted-foreground uppercase tracking-wider">
                        Inherited column blueprint
                      </span>
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {roleGroups.total} columns
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                      {roleGroups.outcome.map((col) => (
                        <span
                          key={`bp-out-${col}`}
                          className="inline-flex items-center gap-1 rounded-md border border-teal-700/30 bg-teal-500/12 px-2 py-0.5 text-teal-900 dark:border-teal-400/35 dark:text-teal-200"
                        >
                          <span className="opacity-65">target:</span>
                          {col}
                        </span>
                      ))}
                      {roleGroups.unit.map((col) => (
                        <span
                          key={`bp-unit-${col}`}
                          className="inline-flex items-center gap-1 rounded-md border border-indigo-700/30 bg-indigo-500/12 px-2 py-0.5 text-indigo-900 dark:border-indigo-400/35 dark:text-indigo-200"
                        >
                          <span className="opacity-65">unit:</span>
                          {col}
                        </span>
                      ))}
                      {roleGroups.time.map((col) => (
                        <span
                          key={`bp-time-${col}`}
                          className="inline-flex items-center gap-1 rounded-md border border-sky-700/30 bg-sky-500/12 px-2 py-0.5 text-sky-900 dark:border-sky-400/35 dark:text-sky-200"
                        >
                          <span className="opacity-65">time:</span>
                          {col}
                        </span>
                      ))}
                      {roleGroups.identifier.map((col) => (
                        <span
                          key={`bp-id-${col}`}
                          className="inline-flex items-center gap-1 rounded-md border border-border bg-secondary px-2 py-0.5 text-muted-foreground"
                        >
                          <span className="opacity-70">id:</span>
                          {col}
                        </span>
                      ))}
                      {roleGroups.measures.map((col) => (
                        <span
                          key={`bp-m-${col}`}
                          className="inline-flex items-center rounded-md border border-border/80 bg-muted/35 px-2 py-0.5 text-foreground/85"
                        >
                          {col}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* LENS 3: Ethics & Privacy (Re-identification Exposure Bars + 5-Point Ledger) */}
            {lens === "ethics" && (
              <section
                aria-label="Ethics and privacy"
                className="grid gap-4 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]"
              >
                {/* Left: Re-identification Exposure Meter */}
                <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <ShieldAlert className="size-3.5 text-amber-600 dark:text-amber-400" aria-hidden />
                      <span className="font-mono text-[10.5px] font-medium text-muted-foreground uppercase tracking-wider">
                        Privacy exposure
                      </span>
                    </div>
                    <span className="rounded-full bg-amber-500/12 px-2 py-px font-mono text-[10.5px] text-amber-800 tabular-nums dark:text-amber-300">
                      {parsedWarnings.length} {parsedWarnings.length === 1 ? "flag" : "flags"}
                    </span>
                  </div>

                  {parsedWarnings.length > 0 ? (
                    <div className="flex flex-col gap-3">
                      {parsedWarnings.map((w) => (
                        <div key={w.raw} className="flex flex-col gap-1.5 text-xs">
                          <div className="flex items-baseline justify-between gap-2">
                            <code className="font-mono font-semibold text-foreground">{w.column ?? "Quasi-ID"}</code>
                            {w.pct != null && w.levels != null && w.totalRows != null ? (
                              <span className="font-mono text-[11px] text-amber-800 tabular-nums dark:text-amber-300">
                                {w.levels.toLocaleString("en-US")}/{w.totalRows.toLocaleString("en-US")} (
                                {w.pct.toFixed(1)}%)
                              </span>
                            ) : null}
                          </div>
                          {w.pct != null ? (
                            <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                              <div
                                className="h-full rounded-full bg-amber-500/85 dark:bg-amber-400/85"
                                style={{ width: `${Math.max(6, Math.round(w.pct))}%` }}
                              />
                            </div>
                          ) : (
                            <p className="text-muted-foreground text-xs">{w.note}</p>
                          )}
                        </div>
                      ))}
                      <p className="border-t border-dashed border-border/80 pt-2.5 text-[11px] text-muted-foreground leading-relaxed">
                        High-cardinality columns can single out individual rows; aggregate or bin values before sharing
                        results externally.
                      </p>
                    </div>
                  ) : (
                    <p className="text-muted-foreground text-xs leading-relaxed">
                      No high-cardinality re-identification warnings were flagged on this dataset.
                    </p>
                  )}
                </div>

                {/* Right: Compact 5-point Ethics Sign-Off Ledger */}
                <div className="flex flex-col gap-2 rounded-xl border bg-card p-4">
                  <div className="flex items-center justify-between gap-2 pb-1">
                    <span className="font-mono text-[10.5px] font-medium text-muted-foreground uppercase tracking-wider">
                      Ethics sign-off
                    </span>
                    <span className="rounded-full bg-teal-500/12 px-2 py-px font-mono text-[10.5px] text-teal-800 tabular-nums dark:text-teal-300">
                      {addressedEthicsCount}/{ethicsItems.length} passed
                    </span>
                  </div>
                  {ethicsItems.length > 0 ? (
                    <ul className="divide-y divide-border/70">
                      {ethicsItems.map((item, idx) => {
                        const isDone = item.answered ?? Boolean(item.answer ?? item.choice);
                        const guardrail = item.system ?? item.reason;
                        const statusLabel = item.choice ?? item.answer ?? (isDone ? "addressed" : "pending");
                        return (
                          <li key={item.key ?? `eth-${idx}`} className="flex items-start gap-2.5 py-2.5 text-xs">
                            <CheckCircle2
                              className={cn(
                                "mt-0.5 size-3.5 shrink-0",
                                isDone ? "text-teal-700 dark:text-teal-400" : "text-amber-600 dark:text-amber-400",
                              )}
                              aria-hidden
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-2">
                                <span className="font-medium text-foreground leading-snug">
                                  {item.question ?? item.key}
                                </span>
                                <span
                                  className={cn(
                                    "shrink-0 rounded px-1.5 py-px font-mono text-[10px] capitalize",
                                    isDone
                                      ? "bg-teal-500/10 text-teal-800 dark:text-teal-300"
                                      : "bg-amber-500/12 text-amber-800 dark:text-amber-300",
                                  )}
                                >
                                  {statusLabel}
                                </span>
                              </div>
                              {guardrail && (
                                <p className="mt-0.5 text-[11px] text-muted-foreground leading-relaxed">{guardrail}</p>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="text-muted-foreground text-xs">No ethics checklist items recorded yet.</p>
                  )}
                </div>
              </section>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {/* 1. Crisp Research Discourse Flow (Data Signals -> Question -> Hypotheses) */}
          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono text-[10.5px] font-medium text-muted-foreground uppercase tracking-wider">
                Research flow · Data → Question → Hypotheses
              </span>
              <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                {flowColumns.length} signals → {questions.length}Q → {hypothesesCount}H
              </span>
            </div>
            <DiscourseFlowGraph
              dataLabel={
                linkedData?.readiness
                  ? `Data Card (${linkedData.readiness})`
                  : linkedData?.workspace_id
                    ? "Data Card"
                    : "No linked data"
              }
              linkedQuestions={
                new Set(
                  (progress?.hypotheses ?? [])
                    .map((h) => h.question_id ?? h.question)
                    .filter((id): id is string => Boolean(id)),
                )
              }
              columns={flowColumns}
              questions={questions}
              hypotheses={progress?.hypotheses ?? []}
              hypothesesCount={hypothesesCount}
              onOpenHypotheses={onOpenHypotheses}
            />
          </section>

          {/* 2. Question Specification, Completion Bar, Threats & Rivals */}
          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-heading font-semibold text-base text-foreground tracking-tight">
                Question specification &amp; guardrails
              </h3>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {questions.length} recorded
              </span>
            </div>

            {questions.length === 0 ? (
              <p className="border-y border-border/60 py-4 text-muted-foreground text-xs leading-relaxed">
                No research questions proposed yet. Start the Hypothesis agent to draft candidates from your Data Card,
                or click &ldquo;Propose question&rdquo; above.
              </p>
            ) : (
              <ol className="divide-y divide-border/60 border-y border-border/60">
                {questions.map((q, idx) => {
                  const isPrimary = Boolean(q.chosen || q.chosen_by);
                  const ceiling = CLAIM_CEILING_BY_FAMILY[q.family] ?? "Exploratory";
                  const targetEntries = Object.entries(q.targets ?? {}).filter(([, cols]) => cols.length > 0);
                  const threats = q.threats ?? [];
                  const rivals = q.rivals ?? [];
                  return (
                    <motion.li
                      id={"question-" + q.id}
                      tabIndex={-1}
                      key={q.id}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.28, delay: idx * 0.06, ease: [0.16, 1, 0.3, 1] }}
                      className="flex flex-col gap-4 py-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] font-semibold text-foreground">
                              Q{idx + 1}
                            </span>
                            <span className="font-mono text-[11px] text-muted-foreground capitalize">
                              {q.family} · ceiling: {ceiling}
                            </span>
                            {q.unit && <span className="font-mono text-[11px] text-muted-foreground">· {q.unit}</span>}
                          </div>
                          <p className="mt-1.5 font-heading text-[15px] font-medium text-foreground leading-snug">
                            {q.text}
                          </p>
                          {q.why_it_matters && (
                            <p className="mt-1 text-muted-foreground text-xs leading-relaxed">{q.why_it_matters}</p>
                          )}
                          {targetEntries.length > 0 && (
                            <div className="mt-2.5 flex flex-wrap gap-1.5 font-mono text-[11px]">
                              {targetEntries.map(([role, cols]) => (
                                <span
                                  key={role}
                                  className="rounded-md border border-sky-700/20 bg-sky-500/8 px-2 py-0.5 text-sky-900 dark:border-sky-400/25 dark:text-sky-200"
                                >
                                  {role}: {cols.join(", ")}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="shrink-0">
                          {isPrimary ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-teal-500/12 px-2.5 py-0.5 font-mono text-[11px] font-medium text-teal-800 dark:text-teal-300">
                              <Check className="size-3" aria-hidden />
                              Primary
                            </span>
                          ) : canWrite ? (
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              disabled={choosingId !== null}
                              onClick={() => void handleChooseQuestion(q)}
                              className="h-7 text-xs"
                            >
                              {choosingId === q.id ? "Choosing…" : "Choose primary"}
                            </Button>
                          ) : (
                            <span className="font-mono text-[11px] text-muted-foreground">Candidate</span>
                          )}
                        </div>
                      </div>

                      {/* Scope details: Population + Done when */}
                      {(q.population || q.done_when) && (
                        <div className="grid gap-3 @xl:grid-cols-2">
                          {q.population && (
                            <div className="border-l-2 border-border pl-3 text-xs">
                              <div className="font-mono text-[10px] text-muted-foreground uppercase tracking-wider">
                                Target population
                              </div>
                              <p className="mt-0.5 text-foreground/85 leading-relaxed">{q.population}</p>
                            </div>
                          )}
                          {q.done_when && (
                            <div className="border-l-2 border-teal-700/45 pl-3 text-xs dark:border-teal-400/45">
                              <div className="font-mono text-[10px] text-teal-800 uppercase tracking-wider dark:text-teal-300">
                                Completion bar (done when)
                              </div>
                              <p className="mt-0.5 text-foreground/85 leading-relaxed">{q.done_when}</p>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Guardrails: Methodological threats + Rival explanations */}
                      {(threats.length > 0 || rivals.length > 0) && (
                        <div className="grid gap-3 @xl:grid-cols-2">
                          {threats.length > 0 && (
                            <div className="rounded-lg border border-rose-700/20 bg-rose-500/[0.04] p-3 text-xs dark:border-rose-400/25">
                              <div className="font-mono text-[10px] font-medium text-rose-800 uppercase tracking-wider dark:text-rose-300">
                                Methodological threats ({threats.length})
                              </div>
                              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-foreground/85 leading-relaxed">
                                {threats.map((item) => (
                                  <li key={item}>{item}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {rivals.length > 0 && (
                            <div className="rounded-lg border border-indigo-700/20 bg-indigo-500/[0.04] p-3 text-xs dark:border-indigo-400/25">
                              <div className="font-mono text-[10px] font-medium text-indigo-800 uppercase tracking-wider dark:text-indigo-300">
                                Rival explanations ({rivals.length})
                              </div>
                              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-foreground/85 leading-relaxed">
                                {rivals.map((item) => (
                                  <li key={item}>{item}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      )}
                    </motion.li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>
      )}
      {canWrite && (
        <>
          <IntakeDialog
            open={intakeOpen}
            onOpenChange={setIntakeOpen}
            projectId={projectId}
            workspaceId={workspaceId}
            initialProblem={intake?.problem ?? ""}
            initialScope={intake?.scope ?? ""}
          />
          <ProposeQuestionDialog
            open={proposeOpen}
            onOpenChange={setProposeOpen}
            projectId={projectId}
            workspaceId={workspaceId}
          />
        </>
      )}
    </article>
  );
}
