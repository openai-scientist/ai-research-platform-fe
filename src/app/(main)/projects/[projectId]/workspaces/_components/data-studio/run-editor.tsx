"use client";

import { useState } from "react";

import { cn } from "cn";
import {
  CheckCircle2,
  ChevronRight,
  Clock,
  Database,
  FileText,
  Lock,
  LockOpen,
  Shield,
  Sparkles,
  Target,
  Wrench,
  XCircle,
} from "lucide-react";

import { EmptyState } from "@/components/affectui/empty-state-clean";
import { SegmentedControl } from "@/components/affectui/segmented-control-clean";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { DraftAnswerText } from "../../../explore/_components/explore-live-activity";
import type { DataSheetWorkspaceController } from "./sheet/use-data-sheet-workspace";
import { dswTone } from "./studio-tone";
import type { TimelineItem } from "./timeline-reducer";
import { stepKindLabel, versionLabel } from "./workflow/phase-5-treat/treat-model";
import { PHASE_META_BY_KEY } from "./workflow/phase-status";
import type { WorkflowPhaseKey } from "./workflow/types";

export type View = "grid" | "report" | "card";
export function viewOf(phase?: WorkflowPhaseKey): View {
  return phase === "handoff" ? "card" : phase === "explore" || phase === "verify" ? "report" : "grid";
}

type ReportMode = "summary" | "log";

const INTERNAL_ID_TAG =
  /\s*\[(?:(?:finding|step|ver|version|datasetversion|check|artifact|doc|run|job)-[a-z0-9_-]+|column:[^\]]+)(?:\s*[;,]\s*(?:(?:finding|step|ver|version|datasetversion|check|artifact|doc|run|job)-[a-z0-9_-]+|column:[^\]]+))*\](?!\()/gi;

function cleanReportText(text: string): string {
  return text
    .replace(INTERNAL_ID_TAG, "")
    .replace(/[ \t]+([.,;:])/g, "$1")
    .trim();
}

function phaseChip(phase?: WorkflowPhaseKey | null): string | null {
  if (!phase) return null;
  const meta = PHASE_META_BY_KEY[phase];
  if (!meta) return null;
  const title = meta.key === "verify" ? "Validate" : meta.title;
  return `${String(meta.number).padStart(2, "0")} · ${title}`;
}

const numFmt = new Intl.NumberFormat("en-US");

function RunReportPanel({ items, sheet }: { items: TimelineItem[]; sheet: DataSheetWorkspaceController }) {
  const [mode, setMode] = useState<ReportMode>("summary");
  const reports = items.filter(
    (i) => i.kind === "critic_card" || i.kind === "agent_message" || i.kind === "decision_note",
  );

  // Group all entries by phase in chronological order for editorial document reading
  const sections: { key: string; label: string; entries: typeof reports }[] = [];
  for (const item of reports) {
    const label = phaseChip(item.phase) ?? "General";
    const last = sections.at(-1);
    if (last && last.label === label) {
      last.entries.push(item);
    } else {
      sections.push({ key: `${label}-${item.id}`, label, entries: [item] });
    }
  }

  const agentCount = reports.filter((i) => i.kind === "agent_message" && i.actor !== "critic").length;
  const criticCount = reports.filter((i) => i.kind === "critic_card" || i.actor === "critic").length;
  const milestoneCount = reports.filter((i) => i.kind === "decision_note").length;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-background px-5 py-6 sm:px-10 sm:py-8">
      <article className="mx-auto flex w-full max-w-3xl flex-col gap-8">
        {/* Research-Run style dark editorial report hero banner (matches Image #11) */}
        <header className="flex flex-col gap-4">
          <div className="flex flex-col gap-4 rounded-2xl bg-foreground px-6 py-5 text-background">
            <span className="font-mono text-[10.5px] uppercase tracking-widest opacity-65">
              Data preparation · Report
            </span>
            <h2 className="font-semibold text-xl leading-snug tracking-tight sm:text-2xl">
              {sheet.datasetInfo?.datasetName ?? "Workspace run report"}
            </h2>
            <dl className="grid grid-cols-2 gap-4 border-t border-background/15 pt-4 text-xs sm:grid-cols-5">
              <div>
                <dt className="text-[11px] opacity-65">Rows</dt>
                <dd className="mt-0.5 font-mono font-semibold tabular-nums">{numFmt.format(sheet.totalRows)}</dd>
              </div>
              <div>
                <dt className="text-[11px] opacity-65">Columns</dt>
                <dd className="mt-0.5 font-mono font-semibold tabular-nums">
                  {sheet.columns.length || sheet.schema?.columns.length || 0}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] opacity-65">Holdout seal</dt>
                <dd className="mt-0.5 font-semibold">
                  {sheet.sealed ? (sheet.exploratoryOnly ? "Explore only" : "Sealed") : "Not sealed"}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] opacity-65">Analyses</dt>
                <dd className="mt-0.5 font-mono font-semibold tabular-nums">
                  {agentCount} · {criticCount} critic
                </dd>
              </div>
              <div>
                <dt className="text-[11px] opacity-65">Cleaning steps</dt>
                <dd className="mt-0.5 font-mono font-semibold tabular-nums">
                  {sheet.sortedSteps.filter((s) => s.state === "approved").length} / {sheet.sortedSteps.length}
                </dd>
              </div>
            </dl>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-muted-foreground text-xs tabular-nums">
              {milestoneCount} recorded milestones across this run
            </p>
            {reports.length > 0 && (
              <SegmentedControl<ReportMode>
                aria-label="Report view"
                size="sm"
                value={mode}
                onChange={setMode}
                options={[
                  { value: "summary", label: "Report" },
                  { value: "log", label: `Event log (${reports.length})` },
                ]}
              />
            )}
          </div>
        </header>

        {reports.length === 0 ? (
          <EmptyState
            icon={<FileText className={`size-5 ${dswTone.analysisIcon}`} />}
            title="No report entries yet"
            text="Analyses, phase summaries, and Skeptic reviews will assemble into a structured report here as the run progresses."
          />
        ) : mode === "log" ? (
          /* Dense, cardless chronological audit log */
          <ol className="divide-y border-y text-xs">
            {reports.map((item) => {
              const isCritic = item.actor === "critic" || item.kind === "critic_card";
              const isAgent = item.kind === "agent_message" && !isCritic;
              const phaseLabel = phaseChip(item.phase);
              const text =
                item.kind === "agent_message"
                  ? (cleanReportText(item.text).split("\n")[0] ?? "")
                  : cleanReportText(
                      [item.title, item.kind === "critic_card" ? item.subtitle : item.detail]
                        .filter(Boolean)
                        .join(" — "),
                    );
              return (
                <li key={item.id} className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-baseline gap-3 py-2.5">
                  <span
                    className={cn(
                      "truncate font-mono text-[11px] font-medium",
                      isCritic ? dswTone.attentionIcon : isAgent ? dswTone.analysisIcon : "text-muted-foreground",
                    )}
                  >
                    {isCritic ? "Skeptic" : isAgent ? "Data agent" : "Steward"}
                  </span>
                  <div className="min-w-0">
                    <span className="text-foreground/90 leading-relaxed">{text}</span>
                    {phaseLabel && (
                      <span className="ml-2 font-mono text-[10.5px] text-muted-foreground">{phaseLabel}</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        ) : (
          /* Editorial Research Report grouped by Phase — clean typography, margin quotes, collapsible events */
          <div className="flex flex-col gap-9">
            {sections.map((section) => {
              const analyses = section.entries.filter((e) => e.kind === "agent_message" && e.actor !== "critic");
              const summaries = section.entries.filter(
                (e) => e.kind === "decision_note" && /^summary of/i.test(e.title),
              );
              const criticVerdicts = section.entries.filter(
                (e) =>
                  (e.kind === "critic_card" || e.actor === "critic") &&
                  !(e.kind === "critic_card" && /^the critic is checking/i.test(e.title)),
              );
              const otherEvents = section.entries.filter(
                (e) => !analyses.includes(e) && !summaries.includes(e) && !criticVerdicts.includes(e),
              );

              if (
                analyses.length === 0 &&
                summaries.length === 0 &&
                criticVerdicts.length === 0 &&
                otherEvents.length === 0
              ) {
                return null;
              }

              return (
                <section key={section.key} className="flex flex-col gap-4">
                  <div className="flex items-baseline justify-between gap-2 border-b pb-1.5">
                    <h3 className="font-mono font-semibold text-xs text-foreground uppercase tracking-wider">
                      {section.label}
                    </h3>
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      {section.entries.length} {section.entries.length === 1 ? "entry" : "entries"}
                    </span>
                  </div>

                  {/* Phase summary lead */}
                  {summaries.map((s) => {
                    const detail = s.kind === "decision_note" ? cleanReportText(s.detail ?? "") : "";
                    if (!detail) return null;
                    return (
                      <p key={s.id} className="text-muted-foreground text-sm leading-relaxed">
                        {detail}
                      </p>
                    );
                  })}

                  {/* Main Data agent prose / tables */}
                  {analyses.map((a) =>
                    a.kind === "agent_message" ? (
                      <div key={a.id} className="min-w-0 text-sm">
                        <DraftAnswerText text={cleanReportText(a.text)} writing={false} animate={false} />
                      </div>
                    ) : null,
                  )}

                  {/* Skeptic review notes as quiet editorial margin callouts */}
                  {criticVerdicts.length > 0 && (
                    <div className="flex flex-col gap-2">
                      {criticVerdicts.map((c) => {
                        const body =
                          c.kind === "agent_message"
                            ? cleanReportText(c.text)
                            : cleanReportText(
                                [c.title, c.kind === "critic_card" ? c.subtitle : c.detail].filter(Boolean).join(" — "),
                              );
                        return (
                          <blockquote
                            key={c.id}
                            className="border-l-2 border-amber-500/60 pl-3.5 text-muted-foreground text-xs leading-relaxed"
                          >
                            <span className={`mr-1.5 font-semibold ${dswTone.attentionIcon}`}>Skeptic review:</span>
                            <span className="text-foreground/85">{body}</span>
                          </blockquote>
                        );
                      })}
                    </div>
                  )}

                  {/* Quiet collapsible trail for minor milestones */}
                  {otherEvents.length > 0 && (
                    <Collapsible className="group">
                      <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1 text-muted-foreground text-xs transition-colors hover:text-foreground">
                        <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" />
                        <span>
                          {otherEvents.length} recorded {otherEvents.length === 1 ? "event" : "events"}
                        </span>
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <ul className="mt-2 flex flex-col gap-1 border-l pl-3 text-muted-foreground text-xs">
                          {otherEvents.map((ev) => (
                            <li key={ev.id} className="leading-relaxed">
                              <span className="font-medium text-foreground/80">
                                {ev.kind === "agent_message" ? "Note" : cleanReportText(ev.title)}
                              </span>
                              {ev.kind === "decision_note" && ev.detail ? (
                                <span> — {cleanReportText(ev.detail)}</span>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      </CollapsibleContent>
                    </Collapsible>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </article>
    </div>
  );
}

function DataCardPanel({ sheet, version }: { sheet: DataSheetWorkspaceController; version?: string }) {
  const lockedConstraints = sheet.constraints.filter((c) => c.binding);
  const advisoryConstraints = sheet.constraints.filter((c) => !c.binding);
  const candidateQuestions = sheet.handoff?.candidate_questions ?? [];

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-muted/20 p-4 sm:p-6">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
        {/* Dataset Passport Hero */}
        <section
          aria-label="Dataset passport"
          className="flex flex-col overflow-hidden rounded-2xl bg-card shadow-2xs ring-1 ring-border"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-teal-500/[0.04] px-5 py-4">
            <div className="flex min-w-0 items-center gap-3">
              <span className={`grid size-10 shrink-0 place-items-center rounded-xl border ${dswTone.data}`}>
                <Database aria-hidden className="size-4.5" />
              </span>
              <div className="min-w-0">
                <h2 className="truncate font-semibold text-base">{version ?? sheet.activeDatasetName}</h2>
                <p className="text-muted-foreground text-xs">Data card · handoff passport for downstream research</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {sheet.headVersion && (
                <Badge variant="secondary" className={`font-mono text-xs ${dswTone.data}`}>
                  {versionLabel(sheet.headVersion)}
                </Badge>
              )}
              <Badge variant="secondary" className={sheet.sealed ? dswTone.complete : dswTone.attention}>
                {sheet.sealed ? (
                  <Lock data-icon="inline-start" className="size-3" />
                ) : (
                  <LockOpen data-icon="inline-start" className="size-3" />
                )}
                {sheet.sealed ? "Holdout sealed" : "Not sealed"}
              </Badge>
            </div>
          </div>

          <dl className="grid grid-cols-2 divide-x divide-y sm:grid-cols-4 sm:divide-y-0">
            <div className="flex flex-col gap-0.5 px-5 py-3.5">
              <dt className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">Rows</dt>
              <dd className="font-mono font-semibold text-base tabular-nums">{numFmt.format(sheet.totalRows)}</dd>
            </div>
            <div className="flex flex-col gap-0.5 px-5 py-3.5">
              <dt className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">Columns</dt>
              <dd className="font-mono font-semibold text-base tabular-nums">{sheet.columns.length}</dd>
            </div>
            <div className="flex flex-col gap-0.5 px-5 py-3.5">
              <dt className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">Outcome</dt>
              <dd className="truncate">
                {sheet.declaredOutcome ? (
                  <Badge variant="secondary" className={`gap-1 font-mono text-xs ${dswTone.analysis}`}>
                    <Target className="size-3" aria-hidden />
                    {sheet.declaredOutcome}
                  </Badge>
                ) : (
                  <span className="text-muted-foreground text-sm">Not set</span>
                )}
              </dd>
            </div>
            <div className="flex flex-col gap-0.5 px-5 py-3.5">
              <dt className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">Cleaning steps</dt>
              <dd className="font-mono font-semibold text-base tabular-nums">{sheet.sortedSteps.length}</dd>
            </div>
          </dl>
        </section>

        {/* Constraints & Guardrails */}
        <section
          aria-label="Constraints"
          className="flex flex-col overflow-hidden rounded-2xl bg-card shadow-2xs ring-1 ring-border"
        >
          <div className="flex items-center justify-between gap-2 border-b px-5 py-3">
            <div className="flex items-center gap-2">
              <Shield className={`size-4 ${dswTone.attentionIcon}`} aria-hidden />
              <h3 className="font-semibold text-sm">Constraints &amp; guardrails</h3>
            </div>
            <span className="font-mono text-muted-foreground text-xs tabular-nums">
              {lockedConstraints.length} locked · {advisoryConstraints.length} advisory
            </span>
          </div>

          {sheet.constraints.length === 0 && sheet.forbiddenColumns.length === 0 ? (
            <p className="px-5 py-5 text-muted-foreground text-xs">No constraints recorded yet.</p>
          ) : (
            <div className="flex flex-col divide-y">
              {sheet.constraints.map((c) => (
                <div key={`${c.kind}:${c.rule}`} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                  <Badge
                    variant="secondary"
                    className={cn(
                      "h-5 shrink-0 px-2 text-[10.5px]",
                      c.binding ? dswTone.attention : "text-muted-foreground",
                    )}
                  >
                    {c.binding ? "Locked" : "Advisory"}
                  </Badge>
                  <span className="min-w-0 flex-1 text-foreground/90 text-xs leading-relaxed">{c.rule}</span>
                  {c.columns.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {c.columns.map((col) => (
                        <Badge key={col} variant="outline" className="h-5 font-mono text-[10.5px]">
                          {col}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {sheet.forbiddenColumns.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 px-5 py-3 text-xs">
                  <span className="font-medium text-muted-foreground">Forbidden predictors:</span>
                  {sheet.forbiddenColumns.map((col) => (
                    <Badge key={col} variant="secondary" className={`h-5 font-mono text-[10.5px] ${dswTone.rejected}`}>
                      {col}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Cleaning Recipe */}
        <section
          aria-label="Cleaning recipe"
          className="flex flex-col overflow-hidden rounded-2xl bg-card shadow-2xs ring-1 ring-border"
        >
          <div className="flex items-center justify-between gap-2 border-b px-5 py-3">
            <div className="flex items-center gap-2">
              <Wrench className={`size-4 ${dswTone.analysisIcon}`} aria-hidden />
              <h3 className="font-semibold text-sm">Cleaning recipe</h3>
            </div>
            <span className="font-mono text-muted-foreground text-xs tabular-nums">
              {sheet.sortedSteps.length} {sheet.sortedSteps.length === 1 ? "step" : "steps"}
            </span>
          </div>

          {sheet.sortedSteps.length === 0 ? (
            <p className="px-5 py-5 text-muted-foreground text-xs">
              No cleaning steps recorded yet. Approved steps from Phase 6 (Treat) will appear here.
            </p>
          ) : (
            <ol className="divide-y">
              {sheet.sortedSteps.map((s, idx) => {
                const StateIcon = s.state === "approved" ? CheckCircle2 : s.state === "rejected" ? XCircle : Clock;
                const stateTone =
                  s.state === "approved"
                    ? dswTone.complete
                    : s.state === "rejected"
                      ? dswTone.rejected
                      : dswTone.attention;
                return (
                  <li key={s.id} className="flex flex-wrap items-start gap-3 px-5 py-3.5 text-xs">
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border bg-muted/50 font-mono text-[10.5px] text-muted-foreground">
                      {idx + 1}
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-foreground">{stepKindLabel(s.kind)}</span>
                        <Badge variant="secondary" className={`h-5 gap-1 px-2 text-[10.5px] capitalize ${stateTone}`}>
                          <StateIcon className="size-3" aria-hidden />
                          {s.state}
                        </Badge>
                        <span className="text-muted-foreground">by {s.proposed_by}</span>
                      </div>
                      {s.reason && <p className="text-muted-foreground leading-relaxed">{s.reason}</p>}
                      {s.columns.length > 0 && (
                        <div className="mt-0.5 flex flex-wrap gap-1">
                          {s.columns.map((col) => (
                            <Badge key={col} variant="outline" className="h-4.5 font-mono text-[10px]">
                              {col}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        {/* Candidate Research Questions */}
        {candidateQuestions.length > 0 && (
          <section
            aria-label="Candidate questions"
            className="flex flex-col overflow-hidden rounded-2xl bg-card shadow-2xs ring-1 ring-border"
          >
            <div className="flex items-center gap-2 border-b px-5 py-3">
              <Sparkles className={`size-4 ${dswTone.dataIcon}`} aria-hidden />
              <h3 className="font-semibold text-sm">Candidate questions for downstream study</h3>
            </div>
            <ul className="divide-y">
              {candidateQuestions.map((q) => (
                <li key={q.text} className="px-5 py-3 text-sm text-foreground/90 leading-relaxed">
                  {q.text}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

type DeliverableTab = "data" | "issues" | "explore" | "card";

function deliverableTabFor(view: View, phase: WorkflowPhaseKey): DeliverableTab {
  if (view === "card") return "card";
  if (phase === "survey" || phase === "diagnose" || phase === "treat") return "issues";
  if (phase === "explore") return "explore";
  if (phase === "verify" || phase === "handoff") return "card";
  return "data";
}

export function RunEditor({
  sheet,
  items,
  view,
  select,
  onSelectPhase,
  children,
  waiting,
  working: _working,
  version,
}: {
  sheet: DataSheetWorkspaceController;
  items: TimelineItem[];
  view: View;
  select: (v: View) => void;
  onSelectPhase?: (phase: WorkflowPhaseKey) => void;
  children: React.ReactNode;
  waiting: boolean;
  working: boolean;
  version?: string;
}) {
  const isReport = view === "report";
  const activeTab = deliverableTabFor(view, sheet.activePhase);
  const waitingPhase =
    items.findLast((i) => (i.kind === "ask_question" || i.kind === "approval_request") && i.state === "open")?.phase ??
    sheet.activePhase;
  const waitingTab = deliverableTabFor("grid", waitingPhase);

  const findingsCount = sheet.allFindings.length;
  const stepsCount = sheet.sortedSteps?.length ?? 0;
  const issuesBadge =
    stepsCount > 0 ? `${findingsCount} · ${stepsCount}` : findingsCount > 0 ? String(findingsCount) : null;

  const tabs: { key: DeliverableTab; label: string; badge?: string | null }[] = [
    { key: "data", label: "Data" },
    { key: "issues", label: "Quality & Clean", badge: issuesBadge },
    { key: "explore", label: "Explore" },
    { key: "card", label: "Data Card" },
  ];

  const handleTabChange = (next: DeliverableTab) => {
    if (next === "data") {
      select("grid");
      if (sheet.activePhase !== "choose" && sheet.activePhase !== "intake" && sheet.activePhase !== "understand") {
        onSelectPhase?.("understand");
      }
      return;
    }
    if (next === "issues") {
      select("grid");
      if (sheet.activePhase !== "survey" && sheet.activePhase !== "diagnose" && sheet.activePhase !== "treat") {
        onSelectPhase?.("survey");
      }
      return;
    }
    if (next === "explore") {
      select("grid");
      if (sheet.activePhase !== "explore") onSelectPhase?.("explore");
      return;
    }
    if (next === "card") {
      select("grid");
      if (sheet.activePhase !== "verify" && sheet.activePhase !== "handoff") {
        onSelectPhase?.("handoff");
      }
    }
  };

  return (
    <>
      <div className="flex shrink-0 items-center justify-between gap-2 border-b bg-card px-2">
        <Tabs
          value={isReport ? "" : activeTab}
          onValueChange={(v) => handleTabChange(v as DeliverableTab)}
          className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
        >
          <TabsList aria-label="Run deliverables" variant="line" className="w-max">
            {tabs.map((tab) => (
              <TabsTrigger key={tab.key} value={tab.key} aria-controls="run-view" className="gap-1.5 whitespace-nowrap">
                {waiting && tab.key === waitingTab && (
                  <span role="img" className="text-amber-600" aria-label="Needs you">
                    ●
                  </span>
                )}
                <span>{tab.label}</span>
                {tab.badge && (
                  <span className="rounded-full bg-muted px-1.5 py-px font-mono text-[10.5px] text-muted-foreground tabular-nums">
                    {tab.badge}
                  </span>
                )}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <Button
          type="button"
          size="xs"
          variant={isReport ? "secondary" : "ghost"}
          onClick={() => select(isReport ? "grid" : "report")}
          aria-pressed={isReport}
          className="h-7 shrink-0 gap-1.5 whitespace-nowrap text-xs"
        >
          <FileText className="size-3.5" aria-hidden />
          Report
        </Button>
      </div>

      <div
        id="run-view"
        role="tabpanel"
        aria-label={isReport ? "Run report" : (tabs.find((t) => t.key === activeTab)?.label ?? "Workspace view")}
        className="flex min-h-0 flex-1 flex-col"
      >
        {view === "grid" ? (
          children
        ) : view === "report" ? (
          <RunReportPanel items={items} sheet={sheet} />
        ) : (
          <DataCardPanel sheet={sheet} version={version} />
        )}
      </div>
    </>
  );
}
