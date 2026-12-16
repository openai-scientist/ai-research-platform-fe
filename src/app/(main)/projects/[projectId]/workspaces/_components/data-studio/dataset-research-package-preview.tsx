"use client";

import { useState } from "react";

import { cn } from "cn";
import {
  AlertTriangle,
  Ban,
  BarChart3,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Circle,
  Clock,
  Database,
  Download,
  Eye,
  FileText,
  FlaskConical,
  Layers,
  Lock,
  LockOpen,
  Shield,
  ShieldCheck,
  Sparkles,
  Target,
  Users,
  Wrench,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Separator } from "@/components/ui/separator";
import type { StepItem } from "@/lib/api/services/dsw";

import {
  buildDatasetResearchPackageModel,
  type DataSourceScope,
  type DatasetResearchPackageModel,
} from "./dataset-research-package-model";
import type { ReadinessStatus } from "./readiness-model";
import type { DataSheetWorkspaceController } from "./sheet/use-data-sheet-workspace";
import { summarizeBindingConstraints } from "./steward-context";
import { dswTone } from "./studio-tone";
import type { TimelineItem } from "./timeline-reducer";
import { STEP_CLASS_LABELS, shortHash, stepKindLabel } from "./workflow/phase-5-treat/treat-model";
import { formatConstraintValue } from "./workflow/phase-8-handoff/handoff-helpers";

const numFmt = new Intl.NumberFormat("en-US");

const PACKAGE_SECTIONS = [
  { id: "pkg-01", num: "01", label: "Understanding" },
  { id: "pkg-02", num: "02", label: "IDA" },
  { id: "pkg-03", num: "03", label: "Cleaning" },
  { id: "pkg-04", num: "04", label: "EDA" },
  { id: "pkg-05", num: "05", label: "Mining" },
  { id: "pkg-06", num: "06", label: "Opportunities" },
  { id: "pkg-07", num: "07", label: "Readiness" },
  { id: "pkg-08", num: "08", label: "Evidence" },
] as const;

function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function buildStandaloneHtml(model: DatasetResearchPackageModel, steps: readonly StepItem[]): string {
  const title = escapeHtml(model.title);
  const readiness = model.readiness ? escapeHtml(model.readiness.level.replace("_", " ")) : "Not assessed";
  const history =
    model.cleaning.approvedStepsCount > 0 || (model.snapshot.steps ?? 0) > 0
      ? `Cleaned (${Math.max(model.cleaning.approvedStepsCount, model.snapshot.steps ?? 0)} steps)`
      : "Unknown (no pre-upload history proven)";
  const rulesHtml = model.constraints.binding
    .map((c) => `<li><strong>${escapeHtml(c.columns.join(", ") || c.kind)}</strong>: ${escapeHtml(c.rule)}</li>`)
    .join("");
  const stepsHtml = steps
    .map(
      (s, i) =>
        `<li><strong>${i + 1}. ${escapeHtml(stepKindLabel(s.kind))}</strong> (${escapeHtml(s.state)}) — ${escapeHtml(s.reason || "No rationale recorded")}${s.columns.length ? ` [${escapeHtml(s.columns.join(", "))}]` : ""}</li>`,
    )
    .join("");
  const oppHtml = model.opportunities
    .map(
      (o) =>
        `<li><strong>${escapeHtml(o.text)}</strong><br/><small>Source: ${escapeHtml(o.source || "—")} · Claim: ${escapeHtml(o.claim || "—")} · ${o.looks} looks · ${o.runs} runs</small></li>`,
    )
    .join("");
  const limHtml = model.limitations
    .map(
      (l) =>
        `<li><strong>${escapeHtml(l.title)}</strong> (${escapeHtml(l.category)})${l.detail ? ` — ${escapeHtml(l.detail)}` : ""}</li>`,
    )
    .join("");
  const provHtml = model.provenanceFields
    .map((f) => `<tr><th>${escapeHtml(f.label)}</th><td><code>${escapeHtml(f.fullValue ?? f.value)}</code></td></tr>`)
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title} — Dataset Research Package</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #18181b; background: #fafafa; margin: 0; padding: 2rem 1rem; line-height: 1.55; }
  main { max-width: 860px; margin: 0 auto; background: #fff; border: 1px solid #e4e4e7; border-radius: 16px; padding: 2rem; }
  h1 { margin: 0 0 .25rem; font-size: 1.5rem; }
  h2 { margin: 1.75rem 0 .5rem; font-size: 1.05rem; border-bottom: 1px solid #e4e4e7; padding-bottom: .35rem; }
  .meta { color: #52525b; font-size: .875rem; display: flex; flex-wrap: wrap; gap: .5rem 1.25rem; margin-bottom: 1rem; }
  ul, ol { padding-left: 1.25rem; margin: .5rem 0; }
  li { margin-bottom: .4rem; font-size: .92rem; }
  table { width: 100%; border-collapse: collapse; font-size: .85rem; margin-top: .5rem; }
  th, td { text-align: left; padding: .4rem .5rem; border-bottom: 1px solid #f4f4f5; }
  th { color: #52525b; width: 34%; }
  code { font-family: ui-monospace, SFMono-Regular, monospace; font-size: .85em; }
</style>
</head>
<body>
<main>
  <h1>${title}</h1>
  <div class="meta">
    <span><strong>Readiness:</strong> ${readiness}</span>
    <span><strong>Processing history:</strong> ${escapeHtml(history)}</span>
    <span><strong>Shape:</strong> ${numFmt.format(model.session.rows)} × ${numFmt.format(model.session.columns)}</span>
    <span><strong>Seal:</strong> ${escapeHtml(resolveSealLabel(model.session.sealed, model.session.exploratoryOnly))}</span>
  </div>
  <h2>01. Dataset Understanding</h2>
  <p>${escapeHtml(model.understanding.domain ?? "No dataset domain context documented yet.")}</p>
  <h2>02. Initial Data Assessment (IDA)</h2>
  <p>Findings: ${escapeHtml(formatIdaFindings(model.ida))} · Outcome: ${escapeHtml(model.session.outcome ?? "Not set")}</p>
  <h2>03. Cleaning &amp; Decisions</h2>
  ${stepsHtml ? `<ol>${stepsHtml}</ol>` : `<p>${escapeHtml(formatCleaningEmptyText(model.cleaning, model.snapshot.steps))}</p>`}
  <h2>04. EDA Gallery</h2>
  <p>${model.edaAndReport.edaChartsCount} charts · ${escapeHtml(formatOutcomeStatus(model.edaAndReport))} · ${numFmt.format(model.session.recordedLooks)} recorded outcome looks</p>
  <h2>05. Mining Findings</h2>
  <p>${model.edaAndReport.analysesCount} analysis entries · ${model.edaAndReport.criticCount} independent critique reviews</p>
  <h2>06. Research Opportunity Map</h2>
  ${oppHtml ? `<ul>${oppHtml}</ul>` : "<p>No candidate research opportunities recorded yet.</p>"}
  <h2>07. Readiness &amp; Limitations</h2>
  ${limHtml ? `<ul>${limHtml}</ul>` : "<p>No limitations currently recorded.</p>"}
  <h2>08. Constraints &amp; Provenance</h2>
  ${rulesHtml ? `<ul>${rulesHtml}</ul>` : "<p>No binding constraints recorded.</p>"}
  ${provHtml ? `<table><tbody>${provHtml}</tbody></table>` : ""}
</main>
</body>
</html>`;
}

function scopeBadgeLabel(scope: DataSourceScope): string {
  return scope === "handoff" ? "Handoff snapshot" : "Current session";
}

function scopeBadgeClass(scope: DataSourceScope): string {
  return scope === "handoff" ? dswTone.data : "bg-muted text-muted-foreground";
}

function readinessTone(level: ReadinessStatus): string {
  if (level === "confirmation") return dswTone.complete;
  if (level === "analysis") return dswTone.analysis;
  return dswTone.attention;
}

function stepStateIcon(state: StepItem["state"]) {
  if (state === "approved") return CheckCircle2;
  if (state === "rejected") return XCircle;
  return Clock;
}

function stepStateTone(state: StepItem["state"]): string {
  if (state === "approved") return dswTone.complete;
  if (state === "rejected") return dswTone.rejected;
  return dswTone.attention;
}

function resolveSealLabel(sealed: boolean, exploratoryOnly: boolean): string {
  if (!sealed) return "Not sealed";
  return exploratoryOnly ? "Explore only" : "Holdout sealed";
}

function resolveProcessingHistory(model: DatasetResearchPackageModel): { label: string; detail: string } {
  const appliedSteps = Math.max(model.cleaning.approvedStepsCount, model.snapshot.steps ?? 0);
  if (appliedSteps > 0) {
    return {
      label: "Cleaned",
      detail: `${appliedSteps} approved ${appliedSteps === 1 ? "step" : "steps"} applied in DSW from Original`,
    };
  }
  return {
    label: "Unknown",
    detail: "No pre-upload cleaning history proven; Original file preserved intact",
  };
}

function resolveSnapshotStatus(snapshot: DatasetResearchPackageModel["snapshot"]): string {
  if (snapshot.available) {
    return snapshot.schemaVersion ? `Schema v${snapshot.schemaVersion}` : "Recorded";
  }
  return snapshot.loading ? "Loading…" : "Unavailable";
}

function formatIdaFindings(ida: DatasetResearchPackageModel["ida"]): string {
  if (ida.problemCount !== null) {
    const openSuffix = ida.unclassifiedCount ? ` (${ida.unclassifiedCount} open)` : "";
    return `${ida.problemCount} issues${openSuffix}`;
  }
  if (ida.findingsCount !== null) return `${ida.findingsCount} findings`;
  return "Not checked";
}

function formatOutcomeStatus(edaAndReport: DatasetResearchPackageModel["edaAndReport"]): string {
  if (!edaAndReport.outcomeUnlocked) return "Outcome gated";
  if (edaAndReport.hasPrediction) return "Prediction logged";
  return edaAndReport.predictionNote || "Outcome viewed";
}

function formatCleaningMeta(stepsCount: number, cleaning: DatasetResearchPackageModel["cleaning"]): string | undefined {
  if (stepsCount > 0) return `${cleaning.approvedStepsCount}/${stepsCount} approved`;
  if (cleaning.phaseStepsCount !== null) return `${cleaning.phaseStepsCount} recorded`;
  return undefined;
}

function formatCleaningEmptyText(
  cleaning: DatasetResearchPackageModel["cleaning"],
  snapshotSteps: number | null,
): string {
  if (cleaning.phaseStepsCount && cleaning.phaseStepsCount > 0) {
    const unit = cleaning.phaseStepsCount === 1 ? "step" : "steps";
    return `${cleaning.phaseStepsCount} cleaning ${unit} recorded in this workspace (open the Treat phase to load individual step details).`;
  }
  if (snapshotSteps && snapshotSteps > 0) {
    const unit = snapshotSteps === 1 ? "step" : "steps";
    return `${snapshotSteps} ${unit} summarized in the handoff snapshot.`;
  }
  return "No cleaning steps recorded yet. Approved steps from Treat appear here.";
}

function SectionHeading({
  id,
  number,
  title,
  subtitle,
  scope,
  meta,
}: {
  id?: string;
  number: string;
  title: string;
  subtitle?: string;
  scope?: DataSourceScope;
  meta?: string;
}) {
  return (
    <div id={id} className="scroll-mt-4 flex flex-col gap-1 border-b pb-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="inline-flex h-5 items-center rounded-md bg-muted px-1.5 font-mono font-medium text-[11px] text-muted-foreground tabular-nums">
            {number}
          </span>
          <h3 className="font-semibold text-foreground text-sm tracking-tight">{title}</h3>
          {scope && (
            <Badge variant="secondary" className={cn("h-5 px-2 font-normal text-[10.5px]", scopeBadgeClass(scope))}>
              {scopeBadgeLabel(scope)}
            </Badge>
          )}
        </div>
        {meta && <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{meta}</span>}
      </div>
      {subtitle && <p className="text-muted-foreground text-xs leading-relaxed">{subtitle}</p>}
    </div>
  );
}

export function DatasetResearchPackageContent({
  model,
  steps,
}: {
  model: DatasetResearchPackageModel;
  steps: readonly StepItem[];
}) {
  const [checksOpen, setChecksOpen] = useState(false);
  const [rawConstraintsOpen, setRawConstraintsOpen] = useState(false);
  const [provenanceOpen, setProvenanceOpen] = useState(false);

  const sealLabel = resolveSealLabel(model.session.sealed, model.session.exploratoryOnly);
  const history = resolveProcessingHistory(model);
  const suiteAndSource = [model.snapshot.suiteVersion, model.snapshot.source].filter(Boolean).join(" · ");
  const ruleSummary = summarizeBindingConstraints(model.constraints.binding, model.session.sealed);
  const hasPlainRules =
    Boolean(ruleSummary.target) ||
    Boolean(ruleSummary.timeOrder) ||
    Boolean(ruleSummary.chronological) ||
    Boolean(ruleSummary.groupBy) ||
    (ruleSummary.excludedColumns?.length ?? 0) > 0;

  const handleExportHtml = () => {
    const html = buildStandaloneHtml(model, steps);
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const slug =
      model.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "dataset-research-package";
    const link = document.createElement("a");
    link.href = url;
    link.download = `${slug}-research-package.html`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success("Research package exported as HTML", { description: `${slug}-research-package.html` });
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-background px-4 py-5 sm:px-8 sm:py-6">
      <article className="mx-auto flex w-full max-w-4xl flex-col gap-7">
        {/* Masthead: Executive Passport + Quick 8-section Navigation */}
        <section
          aria-label="Dataset passport"
          className="flex flex-col overflow-hidden rounded-2xl border bg-card shadow-2xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/20 px-4 py-3.5 sm:px-5">
            <div className="flex min-w-0 items-center gap-3">
              <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg border", dswTone.data)}>
                <Database aria-hidden className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="font-mono text-[10.5px] text-muted-foreground uppercase tracking-wider">
                  Data Card · Dataset Research Package preview
                </p>
                <h2 className="truncate font-semibold text-base text-foreground">{model.title}</h2>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {model.readiness && (
                <Badge variant="secondary" className={cn("capitalize", readinessTone(model.readiness.level))}>
                  <ShieldCheck data-icon="inline-start" />
                  Readiness: {model.readiness.level.replace("_", " ")}
                </Badge>
              )}
              <Badge variant="secondary" className={model.session.sealed ? dswTone.complete : dswTone.attention}>
                {model.session.sealed ? <Lock data-icon="inline-start" /> : <LockOpen data-icon="inline-start" />}
                {sealLabel}
              </Badge>
              <Badge variant="outline" className="text-muted-foreground" title={history.detail}>
                History: {history.label}
              </Badge>
              <Badge variant="outline" className="text-muted-foreground">
                {model.published ? "Published" : "Draft preview · not published"}
              </Badge>
              <Button type="button" size="xs" variant="outline" onClick={handleExportHtml}>
                <Download data-icon="inline-start" />
                Export HTML
              </Button>
            </div>
          </div>

          {/* Quick section jump bar */}
          <nav
            aria-label="Research package sections"
            className="flex flex-wrap items-center gap-1.5 border-b bg-background/60 px-4 py-2 sm:px-5"
          >
            {PACKAGE_SECTIONS.map((sec) => (
              <Button
                key={sec.id}
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => document.getElementById(sec.id)?.scrollIntoView({ behavior: "smooth", block: "start" })}
                className="h-6 gap-1 rounded-full px-2.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <span className="font-mono text-[10px] opacity-70">{sec.num}</span>
                <span>{sec.label}</span>
              </Button>
            ))}
          </nav>

          {/* Explicit separation: Current session vs Handoff snapshot */}
          <div className="grid grid-cols-1 divide-y md:grid-cols-2 md:divide-x md:divide-y-0">
            <div className="flex flex-col gap-2 px-4 py-3.5 sm:px-5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground text-xs">Current session</span>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {model.session.totalPhases > 0
                    ? `${model.session.donePhases}/${model.session.totalPhases} phases done`
                    : "Live workspace"}
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                <div>
                  <dt className="text-[11px] text-muted-foreground">Shape</dt>
                  <dd className="font-mono font-medium tabular-nums">
                    {numFmt.format(model.session.rows)} × {numFmt.format(model.session.columns)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-muted-foreground">Clean version</dt>
                  <dd className="truncate font-mono font-medium">
                    {model.session.cleanVersionLabel ?? "Not built yet"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-muted-foreground">Outcome</dt>
                  <dd className="truncate">
                    {model.session.outcome ? (
                      <span className="inline-flex items-center gap-1 font-mono font-medium">
                        <Target className="size-3 shrink-0" aria-hidden />
                        {model.session.outcome}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">Not set</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-muted-foreground">Outcome looks</dt>
                  <dd className="font-mono font-medium tabular-nums">{numFmt.format(model.session.recordedLooks)}</dd>
                </div>
              </dl>
            </div>

            <div className="flex flex-col gap-2 px-4 py-3.5 sm:px-5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground text-xs">Handoff snapshot</span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {resolveSnapshotStatus(model.snapshot)}
                </span>
              </div>
              {model.snapshot.available ? (
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                  <div>
                    <dt className="text-[11px] text-muted-foreground">Snapshot shape</dt>
                    <dd className="font-mono font-medium tabular-nums">
                      {model.snapshot.rows !== null && model.snapshot.columns !== null
                        ? `${numFmt.format(model.snapshot.rows)} × ${numFmt.format(model.snapshot.columns)}`
                        : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-muted-foreground">Clean version</dt>
                    <dd className="truncate font-mono font-medium">
                      {model.snapshot.cleanVersionLabel ?? "—"}
                      {model.snapshot.steps !== null ? ` · ${model.snapshot.steps} steps` : ""}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-muted-foreground">Outcome</dt>
                    <dd className="truncate font-mono font-medium">
                      {model.snapshot.outcome ?? "Not set"}
                      {model.snapshot.positiveClass ? ` (${model.snapshot.positiveClass})` : ""}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-muted-foreground">Suite / source</dt>
                    <dd className="truncate font-mono text-muted-foreground">
                      {suiteAndSource.length > 0 ? suiteAndSource : "—"}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="text-muted-foreground text-xs leading-relaxed">
                  No handoff snapshot is recorded yet. These figures reflect the current session.
                </p>
              )}
            </div>
          </div>

          {model.versionMismatch && (
            <div className="border-t bg-amber-500/8 px-4 py-2.5 text-amber-900 text-xs sm:px-5 dark:text-amber-200">
              Current session clean version ({model.session.cleanVersionLabel}) differs from the handoff snapshot (
              {model.snapshot.cleanVersionLabel}). Refresh or re-verify before relying on the snapshot downstream.
            </div>
          )}
        </section>

        {/* 01 · Dataset Understanding */}
        <section aria-label="Dataset understanding" className="flex flex-col gap-3">
          <SectionHeading
            id="pkg-01"
            number="01"
            title="Dataset understanding"
            subtitle="What this dataset represents, how it was generated, and how much of its meaning is verified."
            scope="session"
            meta={model.understanding.certainty ? `Context: ${model.understanding.certainty}` : undefined}
          />

          <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 text-xs">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-[11px] text-muted-foreground">Domain &amp; scope</p>
                <p className="mt-0.5 text-foreground text-sm leading-relaxed">
                  {model.understanding.domain ?? "No dataset domain context has been documented yet."}
                </p>
              </div>
              <Badge variant="outline" className="shrink-0 font-normal text-[11px]">
                <BookOpen data-icon="inline-start" />
                {model.understanding.documentedColumns ?? 0}/{model.session.columns} columns described
              </Badge>
            </div>

            {model.understanding.datasheetEntries.length > 0 && (
              <dl className="grid grid-cols-1 gap-3 border-t pt-3 sm:grid-cols-2">
                {model.understanding.datasheetEntries.map((entry) => (
                  <div key={entry.key} className="flex flex-col gap-0.5 rounded-lg bg-muted/30 px-3 py-2">
                    <dt className="font-medium text-[11px] text-muted-foreground">{entry.label}</dt>
                    <dd className="text-foreground/90 leading-snug">{entry.value}</dd>
                  </div>
                ))}
              </dl>
            )}

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t pt-2.5 text-[11px] text-muted-foreground">
              <span>
                Processing history: <strong className="font-medium text-foreground">{history.label}</strong> (
                {history.detail})
              </span>
              {model.understanding.confirmedColumns !== null && (
                <span className="font-mono tabular-nums">Confirmed roles: {model.understanding.confirmedColumns}</span>
              )}
              {model.understanding.sourceDocumentsCount !== null && (
                <span className="font-mono tabular-nums">Source docs: {model.understanding.sourceDocumentsCount}</span>
              )}
            </div>
          </div>
        </section>

        {/* 02 · Initial Data Assessment (IDA) */}
        <section aria-label="Initial data assessment" className="flex flex-col gap-3">
          <SectionHeading
            id="pkg-02"
            number="02"
            title="Initial data assessment (IDA)"
            subtitle="Structural profile, quality findings screened before cleaning, and check coverage."
            scope="session"
          />

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border bg-card px-3.5 py-3">
              <p className="text-[11px] text-muted-foreground">Rows</p>
              <p className="mt-0.5 font-mono font-semibold text-base tabular-nums">
                {numFmt.format(model.session.rows)}
              </p>
            </div>
            <div className="rounded-xl border bg-card px-3.5 py-3">
              <p className="text-[11px] text-muted-foreground">Columns</p>
              <p className="mt-0.5 font-mono font-semibold text-base tabular-nums">
                {numFmt.format(model.session.columns)}
              </p>
            </div>
            <div className="rounded-xl border bg-card px-3.5 py-3">
              <p className="text-[11px] text-muted-foreground">IDA findings</p>
              <p className="mt-0.5 font-mono font-semibold text-sm tabular-nums">{formatIdaFindings(model.ida)}</p>
            </div>
            <div className="rounded-xl border bg-card px-3.5 py-3">
              <p className="text-[11px] text-muted-foreground">Check coverage</p>
              <p className="mt-0.5 font-mono font-semibold text-sm tabular-nums">
                {model.ida.coverageChecked !== null && model.ida.coverageTotal !== null
                  ? `${model.ida.coverageChecked}/${model.ida.coverageTotal} checked`
                  : "Not loaded"}
              </p>
            </div>
          </div>
        </section>

        {/* 03 · Cleaning & Decisions */}
        <section aria-label="Cleaning recipe" className="flex flex-col gap-3">
          <SectionHeading
            id="pkg-03"
            number="03"
            title="Cleaning & decisions"
            subtitle="Reproducible steps applied from Original to the current Working Revision, with rationale and approval."
            scope="session"
            meta={formatCleaningMeta(steps.length, model.cleaning)}
          />

          {steps.length === 0 ? (
            <div className="rounded-xl border border-dashed px-4 py-4 text-muted-foreground text-xs leading-relaxed">
              {formatCleaningEmptyText(model.cleaning, model.snapshot.steps)}
            </div>
          ) : (
            <ol className="divide-y rounded-xl border bg-card">
              {steps.map((s, idx) => {
                const StateIcon = stepStateIcon(s.state);
                const tierLabel = STEP_CLASS_LABELS[s.step_class] ?? s.step_class;
                return (
                  <li key={s.id} className="flex flex-wrap items-start gap-3 px-4 py-3 text-xs">
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border bg-muted/50 font-mono text-[10.5px] text-muted-foreground">
                      {idx + 1}
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Wrench className={cn("size-3.5 shrink-0", dswTone.analysisIcon)} aria-hidden />
                        <span className="font-semibold text-foreground text-sm">{stepKindLabel(s.kind)}</span>
                        <Badge variant="outline" className="h-5 px-1.5 font-mono text-[10px] text-muted-foreground">
                          {tierLabel}
                        </Badge>
                        <Badge
                          variant="secondary"
                          className={cn("h-5 gap-1 px-2 text-[10.5px] capitalize", stepStateTone(s.state))}
                        >
                          <StateIcon data-icon="inline-start" />
                          {s.state}
                        </Badge>
                        <span className="text-muted-foreground">by {s.proposed_by}</span>
                      </div>
                      {s.reason && <p className="text-foreground/85 leading-relaxed">{s.reason}</p>}
                      {s.reviewer && (
                        <p className="text-[11px] text-muted-foreground">
                          {s.state === "rejected" ? "Rejected" : "Approved"} by{" "}
                          <span className="font-mono">{s.reviewer}</span>
                          {s.review_reason ? ` — ${s.review_reason}` : ""}
                        </p>
                      )}
                      {s.columns.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {s.columns.map((col) => (
                            <Badge key={col} variant="outline" className="h-5 font-mono text-[10px]">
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

        {/* 04 · EDA Gallery */}
        <section aria-label="EDA gallery" className="flex flex-col gap-3">
          <SectionHeading
            id="pkg-04"
            number="04"
            title="EDA gallery & outcome exploration"
            subtitle="Exploratory charts and look-ledger status computed without peeking at protected holdout rows."
            scope="session"
            meta={`${model.edaAndReport.edaChartsCount} charts`}
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1 rounded-xl border bg-card p-3.5 text-xs">
              <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <BarChart3 className="size-3.5" aria-hidden />
                Cached EDA charts
              </span>
              <span className="font-mono font-semibold text-base tabular-nums">
                {model.edaAndReport.edaChartsCount > 0 ? model.edaAndReport.edaChartsCount : "None cached"}
              </span>
              <span className="text-[11px] text-muted-foreground">
                Open the Explore phase to inspect interactive charts.
              </span>
            </div>
            <div className="flex flex-col gap-1 rounded-xl border bg-card p-3.5 text-xs">
              <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Eye className="size-3.5" aria-hidden />
                Outcome inspection
              </span>
              <span className="font-semibold text-foreground text-sm">{formatOutcomeStatus(model.edaAndReport)}</span>
              <span className="text-[11px] text-muted-foreground">
                {model.edaAndReport.outcomeUnlocked
                  ? model.edaAndReport.hasPrediction
                    ? "Expectation logged before opening outcome."
                    : "Exploratory look recorded without a prior prediction."
                  : "Outcome remains locked until inspected in Explore."}
              </span>
            </div>
            <div className="flex flex-col gap-1 rounded-xl border bg-card p-3.5 text-xs">
              <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <FileText className="size-3.5" aria-hidden />
                Recorded looks &amp; report
              </span>
              <span className="font-mono font-semibold text-base tabular-nums">
                {numFmt.format(model.session.recordedLooks)} {model.session.recordedLooks === 1 ? "look" : "looks"}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {model.edaAndReport.analysesCount} analyses · {model.edaAndReport.criticCount} critic notes
              </span>
            </div>
          </div>
        </section>

        {/* 05 · Mining Findings */}
        <section aria-label="Mining findings" className="flex flex-col gap-3">
          <SectionHeading
            id="pkg-05"
            number="05"
            title="Mining findings & independent review"
            subtitle="Structured patterns, subgroup checks, and skeptic reviews recorded during exploration."
            scope="session"
            meta={`${model.edaAndReport.analysesCount} analyses · ${model.edaAndReport.criticCount} critic`}
          />

          <div className="flex flex-col gap-2 rounded-xl border bg-card p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                <FlaskConical className="size-3.5 text-muted-foreground" aria-hidden />
                {model.edaAndReport.analysesCount > 0
                  ? `${model.edaAndReport.analysesCount} exploratory analysis ${model.edaAndReport.analysesCount === 1 ? "entry" : "entries"} recorded in the technical report`
                  : "No structured mining findings recorded yet"}
              </span>
              {model.edaAndReport.critiqueState && (
                <Badge variant="outline" className="font-mono text-[10.5px] capitalize">
                  Critique: {model.edaAndReport.critiqueState}
                </Badge>
              )}
            </div>
            <p className="text-muted-foreground leading-relaxed">
              Open the <strong className="font-medium text-foreground">Report</strong> view for the full chronological
              narrative and tool evidence. Patterns require statistical correction and stability checks before promoting
              them to formal research hypotheses.
            </p>
          </div>
        </section>

        {/* 06 · Research Opportunity Map (strictly from candidate_questions, no fabricated RQs) */}
        <section aria-label="Research opportunities" className="flex flex-col gap-3">
          <SectionHeading
            id="pkg-06"
            number="06"
            title="Research opportunity map"
            subtitle="Review the source, supporting runs and limitations before choosing a research question."
            scope="handoff"
            meta={`${model.opportunities.length} recorded`}
          />

          {model.opportunities.length === 0 ? (
            <div className="rounded-xl border border-dashed px-4 py-4 text-muted-foreground text-xs">
              {model.snapshot.available
                ? "No candidate questions are recorded in the handoff snapshot yet."
                : "Research opportunities will appear here after handoff."}
            </div>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
              {model.opportunities.map((opp) => (
                <li key={opp.id} className="flex flex-col gap-2 px-4 py-3.5 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="min-w-0 flex-1 font-medium text-foreground text-sm leading-snug">{opp.text}</p>
                    {opp.label && (
                      <Badge variant="secondary" className={cn("h-5 shrink-0 text-[10.5px]", dswTone.attention)}>
                        <Sparkles data-icon="inline-start" />
                        {opp.label}
                      </Badge>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                    {opp.claim && (
                      <Badge variant="outline" className="h-5 font-mono text-[10.5px]">
                        Claim: {opp.claim}
                      </Badge>
                    )}
                    <span className="font-mono">Source: {opp.source.trim() ? opp.source : "—"}</span>
                    {opp.run && <span className="font-mono">· Run: {opp.run}</span>}
                    <span className="font-mono tabular-nums">
                      · {numFmt.format(opp.looks)} {opp.looks === 1 ? "look" : "looks"}
                    </span>
                    <span className="font-mono tabular-nums">
                      · {numFmt.format(opp.runs)} {opp.runs === 1 ? "run" : "runs"}
                    </span>
                    {opp.version && <span className="font-mono">· Version: {opp.version}</span>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* 07 · Readiness, Scientific Summary & Limitations */}
        <section aria-label="Readiness and limitations" className="flex flex-col gap-3">
          <SectionHeading
            id="pkg-07"
            number="07"
            title="Readiness & limitations"
            subtitle="What level of analysis this version safely supports today — and every limitation carried forward."
            scope={model.readiness?.source ?? (model.snapshot.available ? "handoff" : "session")}
            meta={
              model.limitations.length > 0
                ? `${model.limitations.length} ${model.limitations.length === 1 ? "limitation" : "limitations"}`
                : undefined
            }
          />

          {model.readiness ? (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {model.readiness.levels.map((lvl) => (
                  <div
                    key={lvl.level}
                    className={cn(
                      "flex flex-col gap-1 rounded-xl border px-3.5 py-2.5 text-xs",
                      lvl.reached ? "bg-card" : "bg-muted/25",
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium capitalize">{lvl.level}</span>
                      <Badge
                        variant="secondary"
                        className={cn(
                          "h-5 px-1.5 text-[10px]",
                          lvl.reached ? dswTone.complete : "text-muted-foreground",
                        )}
                      >
                        {!lvl.totalCount ? "Not assessed" : lvl.reached ? "Reached" : "Not reached"}
                      </Badge>
                    </div>
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      {lvl.totalCount ? `${lvl.metCount}/${lvl.totalCount} conditions met` : "No conditions reported"}
                    </span>
                  </div>
                ))}
              </div>

              <p className="text-muted-foreground text-xs leading-relaxed">
                Readiness applies only to the assessed version and scope.
                {model.verification ? ` Verification: ${model.verification.label}.` : ""}
              </p>

              {model.readiness.unmet.length > 0 && (
                <Collapsible open={checksOpen} onOpenChange={setChecksOpen} className="group">
                  <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1 font-medium text-foreground text-xs hover:underline">
                    <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" />
                    <span>
                      Why higher readiness is limited ({model.readiness.unmet.length} unmet{" "}
                      {model.readiness.unmet.length === 1 ? "condition" : "conditions"})
                    </span>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <ul className="mt-2 flex flex-col gap-1.5 border-l pl-3 text-xs">
                      {model.readiness.unmet.map((gap) => (
                        <li key={`${gap.tier}:${gap.name}`} className="flex items-start gap-2 leading-relaxed">
                          <Circle className="mt-1 size-2.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
                          <span className="min-w-0">
                            <span className="font-mono text-[11px] text-foreground capitalize">{gap.tier}</span>
                            <span className="text-muted-foreground"> · {gap.name}: </span>
                            <span className="text-foreground/90">{gap.why}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </CollapsibleContent>
                </Collapsible>
              )}
            </div>
          ) : (
            <p className="text-muted-foreground text-xs leading-relaxed">
              Not assessed. Complete the data checks to see which analyses this version supports.
            </p>
          )}

          {model.limitations.length > 0 ? (
            <ul className="flex flex-col gap-2 rounded-xl border border-amber-500/25 bg-amber-500/[0.05] px-4 py-3 text-xs dark:border-amber-400/25 dark:bg-amber-400/[0.06]">
              {model.limitations.map((lim) => (
                <li key={lim.id} className="flex flex-col gap-0.5 leading-relaxed">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-foreground">{lim.title}</span>
                    <span className="font-mono text-[10.5px] text-muted-foreground">
                      ({lim.category} · {scopeBadgeLabel(lim.source).toLowerCase()})
                    </span>
                  </div>
                  {lim.detail && <p className="text-muted-foreground">{lim.detail}</p>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground text-xs">
              No verification, scoped-readiness, critique, or open timing limitations are currently recorded.
            </p>
          )}
        </section>

        {/* 08 · Evidence, Constraints & Handoff Contract */}
        <section aria-label="Constraints and handoff contract" className="flex flex-col gap-3">
          <SectionHeading
            id="pkg-08"
            number="08"
            title="Evidence, constraints & handoff contract"
            subtitle="Plain-English modeling rules, leakage safeguards, purpose views, and cryptographic provenance."
            scope={model.constraints.source}
            meta={`${model.constraints.binding.length} binding · ${model.constraints.advisory.length} advisory`}
          />

          {/* Plain-English Study Rules Summary */}
          {hasPlainRules && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {ruleSummary.target && (
                <div className="flex items-start justify-between gap-2 rounded-xl border bg-card px-3.5 py-2.5 text-xs">
                  <div className="flex items-start gap-2">
                    <Target className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                    <div>
                      <p className="font-medium text-foreground">Target to predict</p>
                      <p className="text-[11px] text-muted-foreground">Outcome column to explain</p>
                    </div>
                  </div>
                  <Badge variant="secondary" className="font-mono text-[11px]">
                    {ruleSummary.target}
                  </Badge>
                </div>
              )}
              {(Boolean(ruleSummary.timeOrder) || Boolean(ruleSummary.chronological)) && (
                <div className="flex items-start justify-between gap-2 rounded-xl border bg-card px-3.5 py-2.5 text-xs">
                  <div className="flex items-start gap-2">
                    <CalendarClock className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                    <div>
                      <p className="font-medium text-foreground">Time order</p>
                      <p className="text-[11px] text-muted-foreground">
                        {ruleSummary.chronological ? "Validate on newer rows only" : "Chronological order"}
                      </p>
                    </div>
                  </div>
                  <Badge variant="secondary" className="font-mono text-[11px]">
                    {ruleSummary.timeOrder ?? "Row order"}
                  </Badge>
                </div>
              )}
              {ruleSummary.groupBy && (
                <div className="flex items-start justify-between gap-2 rounded-xl border bg-card px-3.5 py-2.5 text-xs">
                  <div className="flex items-start gap-2">
                    <Users className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                    <div>
                      <p className="font-medium text-foreground">Keep groups together</p>
                      <p className="text-[11px] text-muted-foreground">Same group stays on one split side</p>
                    </div>
                  </div>
                  <Badge variant="secondary" className="font-mono text-[11px]">
                    {ruleSummary.groupBy}
                  </Badge>
                </div>
              )}
              {(ruleSummary.excludedColumns?.length ?? 0) > 0 && (
                <div className="flex flex-col gap-1.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3.5 py-2.5 text-xs sm:col-span-2 dark:border-amber-400/25 dark:bg-amber-400/[0.08]">
                  <div className="flex items-center gap-1.5 font-medium text-foreground">
                    <Ban className="size-3.5 text-amber-700 dark:text-amber-300" aria-hidden />
                    <span>Excluded from predictors (leakage prevention)</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(ruleSummary.excludedColumns ?? []).map((col) => (
                      <Badge key={col} variant="outline" className="bg-background font-mono text-[11px]">
                        {col}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Full technical constraints (collapsible when plain rules already summarized) */}
          {model.constraints.binding.length === 0 &&
          model.constraints.advisory.length === 0 &&
          model.constraints.forbiddenColumns.length === 0 ? (
            <p className="text-muted-foreground text-xs">No downstream constraints recorded yet.</p>
          ) : (
            <Collapsible
              open={!hasPlainRules || rawConstraintsOpen}
              onOpenChange={setRawConstraintsOpen}
              className="group"
            >
              {hasPlainRules && (
                <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1 font-medium text-muted-foreground text-xs hover:text-foreground">
                  <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" />
                  <span>
                    View raw contract rules ({model.constraints.binding.length + model.constraints.advisory.length})
                  </span>
                </CollapsibleTrigger>
              )}
              <CollapsibleContent>
                <div className={cn("flex flex-col divide-y rounded-xl border bg-card", hasPlainRules && "mt-2")}>
                  {[...model.constraints.binding, ...model.constraints.advisory].map((c, idx) => {
                    const valueText = formatConstraintValue(c.value);
                    return (
                      <div
                        key={`${idx}:${c.kind}:${c.columns.join(",")}:${c.rule}`}
                        className="flex flex-wrap items-start gap-2.5 px-4 py-3 text-xs"
                      >
                        <Badge
                          variant="secondary"
                          className={cn(
                            "h-5 shrink-0 px-2 text-[10.5px]",
                            c.binding ? dswTone.attention : "text-muted-foreground",
                          )}
                        >
                          <Shield data-icon="inline-start" />
                          {c.binding ? "Binding" : "Advisory"}
                        </Badge>
                        <div className="min-w-0 flex-1">
                          <p className="text-foreground/90 leading-relaxed">{c.rule}</p>
                          {valueText && (
                            <p className="mt-0.5 font-mono text-[10.5px] text-muted-foreground">{valueText}</p>
                          )}
                        </div>
                        {c.columns.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {c.columns.map((col) => (
                              <Badge key={col} variant="outline" className="h-5 font-mono text-[10px]">
                                {col}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {model.constraints.forbiddenColumns.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 px-4 py-3 text-xs">
                      <span className="font-medium text-muted-foreground">Forbidden predictors:</span>
                      {model.constraints.forbiddenColumns.map((col) => (
                        <Badge
                          key={col}
                          variant="secondary"
                          className={cn("h-5 font-mono text-[10.5px]", dswTone.rejected)}
                        >
                          {col}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              </CollapsibleContent>
            </Collapsible>
          )}

          {model.views.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1.5 font-medium text-foreground text-xs">
                <Layers className="size-3.5 text-muted-foreground" aria-hidden />
                <span>Purpose views ({model.views.length})</span>
              </div>
              <ul className="divide-y rounded-xl border bg-card text-xs">
                {model.views.map((view) => (
                  <li key={view.id} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2.5">
                    <div className="min-w-0 flex-1">
                      <span className="font-mono font-medium text-foreground">{view.name}</span>
                      <span className="text-muted-foreground"> — {view.purpose}</span>
                    </div>
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      {numFmt.format(view.rows)} rows · {view.columns.length} cols · {shortHash(view.tier3_sha256, 8)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <Separator />

          {/* Recorded Provenance only (collapsible, never fabricated) */}
          <div className="flex flex-col gap-2">
            {model.provenanceFields.length > 0 ? (
              <Collapsible open={provenanceOpen} onOpenChange={setProvenanceOpen} className="group">
                <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1 font-medium text-foreground text-xs hover:underline">
                  <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" />
                  <span>Recorded provenance &amp; hashes ({model.provenanceFields.length})</span>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-2 rounded-lg border bg-muted/20 p-3 text-xs sm:grid-cols-2">
                    {model.provenanceFields.map((field) => (
                      <div key={field.label} className="flex flex-col gap-0.5">
                        <dt className="text-[11px] text-muted-foreground">{field.label}</dt>
                        <dd
                          title={field.fullValue}
                          className={cn("truncate text-foreground", field.mono && "font-mono text-[11.5px]")}
                        >
                          {field.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </CollapsibleContent>
              </Collapsible>
            ) : (
              <p className="text-muted-foreground text-xs">
                No cryptographic hashes or handoff manifest fields are recorded yet.
              </p>
            )}

            <Alert>
              <AlertTriangle />
              <AlertTitle className="text-xs">Downstream handoff scope</AlertTitle>
              <AlertDescription className="text-xs leading-relaxed">
                This Data Card previews the Dataset Research Package from recorded workspace state. Publication, version
                pinning, and downstream Hypothesis &amp; Question consumption are governed by the backend handoff
                contract and are not triggered from this preview.
              </AlertDescription>
            </Alert>
          </div>
        </section>
      </article>
    </div>
  );
}

export function DatasetResearchPackagePreview({
  sheet,
  items,
  version,
}: {
  sheet: DataSheetWorkspaceController;
  items: readonly TimelineItem[];
  version?: string;
}) {
  const model = buildDatasetResearchPackageModel({ sheet, items, version });
  return <DatasetResearchPackageContent model={model} steps={sheet.sortedSteps} />;
}
