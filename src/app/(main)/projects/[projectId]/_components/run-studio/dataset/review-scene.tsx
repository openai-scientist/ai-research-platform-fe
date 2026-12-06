"use client";

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { ArrowRight, Check, FileText, Maximize2, RotateCcw, SkipForward } from "lucide-react";
import { motion } from "motion/react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { AgentRole } from "@/lib/run-stream/contract";
import {
  type DatasetActivity,
  type DatasetState,
  number,
  record,
  records,
  string,
  strings,
  words,
} from "@/lib/run-stream/dataset-model";

import { AgentAvatar, AgentCursor, launchFlight } from "../run-bits";
import { AGENTS } from "../run-meta";
import { Bone, PendingLines } from "../scenes/scene-ui";
import { useSceneAutoPlay } from "../use-scene-auto-play";
import { DataTable, Signal } from "./scene-ui";
import { reviewOpenPoints } from "./screens";
import { fitnessVerdictTone } from "./semantics";
import type { DatasetArtifacts } from "./use-artifacts";

const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });

function displayValue(value: unknown) {
  const n = number(value);
  return n === undefined ? (string(value) ?? "—") : numberFormat.format(n);
}

function hasRecordKeys(value: unknown) {
  return Object.keys(record(value)).length > 0;
}

function severityTone(severity: unknown) {
  if (severity === "blocking") return "bad" as const;
  if (severity === "major") return "warn" as const;
  if (severity === "minor") return "info" as const;
  return "normal" as const;
}

function readableLocator(locator: string) {
  const parts = locator
    .replace(/^snapshot\.?/, "")
    .split(/[./:]/)
    .filter((part) => part && !/^\d+$/.test(part));
  return parts.length ? parts.map((part) => part.replaceAll("_", " ")).join(" · ") : locator;
}

function humanProvenance(value: unknown) {
  const source = string(record(value).source) ?? string(record(value).meaning) ?? string(value);
  if (!source) return undefined;
  return source.toLowerCase() === "model" || source.toLowerCase() === "llm" ? "Model generated" : words(source);
}

function roleBadgeStyle(roleName: string) {
  const r = roleName.toLowerCase();
  if (r.includes("outcome")) {
    return "bg-violet-500/12 text-violet-700 dark:text-violet-300";
  }
  if (r.includes("exposure")) {
    return "bg-sky-500/12 text-sky-700 dark:text-sky-300";
  }
  if (r.includes("covariate") || r.includes("adjust")) {
    return "bg-teal-500/12 text-teal-700 dark:text-teal-300";
  }
  return "bg-muted text-muted-foreground";
}

function ReviewEvidenceDialog({
  title,
  description,
  actionLabel,
  children,
}: {
  title: string;
  description: string;
  actionLabel: string;
  children: ReactNode;
}) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="link" size="xs" className="h-auto p-0 text-left">
          {actionLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[85vh] max-w-4xl flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
        <DialogHeader className="border-b px-4 py-3 pr-12">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">{description}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">{children}</div>
      </DialogContent>
    </Dialog>
  );
}

export function ReviewSummary({
  state,
  artifacts,
  topic,
  compact = false,
  pendingReview = false,
  activeAudit = false,
}: {
  state: DatasetState;
  artifacts: DatasetArtifacts;
  topic: string;
  compact?: boolean;
  pendingReview?: boolean;
  activeAudit?: boolean;
}) {
  const map = records(artifacts.snapshot.question_map);
  const question = map.map((entry) => string(entry.question)).find(Boolean) ?? topic;
  const verdict = record(artifacts.snapshot.fitness_verdict);
  const suitability = string(verdict.verdict);
  const findings = records(artifacts.findings.findings);
  const openFindings = findings.filter((entry) => entry.open === true);
  const gaps = map.filter((entry) => entry.coverage === "gap");
  const limitations = [...new Set([...strings(artifacts.card.caveats), ...strings(artifacts.snapshot.table_limits)])];
  const candidates = [
    ...openFindings
      .filter((entry) => entry.severity === "blocking")
      .map((entry) => ({
        label: "Open review finding",
        text: string(entry.issue),
        severity: string(entry.severity),
        open: true,
      })),
    ...gaps.map((entry) => ({
      label: "Coverage gap",
      text: string(entry.note) ?? `${words(displayValue(entry.requirement ?? entry.kind))} has no mapped column.`,
    })),
    ...openFindings.map((entry) => ({
      label: "Open review finding",
      text: string(entry.issue),
      severity: string(entry.severity),
      open: true,
    })),
    ...limitations.map((text) => ({ label: "Recorded limitation", text })),
    ...strings(verdict.reasons).map((text) => ({ label: "Recorded rationale", text })),
  ].filter((issue): issue is { label: string; text: string; severity?: string; open?: boolean } =>
    Boolean(issue.text?.trim()),
  );
  const seenIssues = new Set<string>();
  const issues = candidates.filter(({ text }) => {
    const key = text.trim().replace(/\s+/g, " ").toLowerCase();
    if (seenIssues.has(key)) return false;
    seenIssues.add(key);
    return true;
  });
  const priority = issues[0];
  const openPoints = reviewOpenPoints(state);
  const reviewLabel =
    openPoints !== undefined
      ? `No blocking point · ${openPoints} left open`
      : state.review?.passed === true
        ? state.review.findings
          ? `Passed · ${state.review.findings} ${state.review.findings === 1 ? "point" : "points"} raised`
          : "Approved"
        : state.review?.passed === false
          ? "Changes requested"
          : state.status === "RUNNING"
            ? "In progress"
            : "Awaiting review";
  const normalizedVerdict = suitability?.toLowerCase().replace(/[ -]+/g, "_");
  const handoffLabel =
    state.status === "ACCEPTED"
      ? "Accepted"
      : state.status === "COMPLETED"
        ? "Ready"
        : state.status === "FAILED"
          ? "Failed"
          : state.status === "STOPPED"
            ? "Stopped"
            : state.status === "GAP"
              ? "Blocked"
              : "Awaiting handoff";
  const verdictLabel =
    normalizedVerdict === "fit_with_limits"
      ? "Fit with limits"
      : normalizedVerdict === "not_fit"
        ? "Not fit"
        : suitability
          ? words(suitability)
          : "Not recorded";

  let nextAction: string;
  if (pendingReview) {
    nextAction = "Reviewer audits the assembled Data Card before unlocking handoff.";
  } else if (state.gate?.screen === "review") {
    nextAction = "Answer the stage review: accept the data card, or send it back with a note.";
  } else if (state.status === "ACCEPTED") {
    nextAction = "The reviewed Data Card handoff was accepted.";
  } else if (openPoints !== undefined && state.status === "COMPLETED") {
    nextAction = `Accept the stage to pass the Data Card to Hypothesis; the ${openPoints} open review ${
      openPoints === 1 ? "point goes" : "points go"
    } with it as recorded limits.`;
  } else if (state.review?.passed === false) {
    nextAction = "Address or respond to the returned review findings before handoff.";
  } else if (state.status === "RUNNING" && state.review?.passed === undefined) {
    nextAction = "Waiting for the independent review result. Hypothesis follows review and handoff acceptance.";
  } else if (normalizedVerdict === "not_fit") {
    nextAction = "Resolve the recorded limitations before considering handoff.";
  } else if (state.status === "COMPLETED") {
    nextAction = "The reviewed Data Card is ready for the next-stage handoff.";
  } else if (normalizedVerdict === "fit_with_limits") {
    nextAction = "Use the dataset within its recorded limits.";
  } else if (state.status === "RUNNING") {
    nextAction = "Review is still in progress.";
  } else {
    nextAction = "Await the recorded review verdict and handoff status.";
  }

  const handoffTone =
    state.status === "ACCEPTED"
      ? "good"
      : state.status === "COMPLETED"
        ? "info"
        : state.status === "GAP"
          ? "warn"
          : state.status === "FAILED"
            ? "bad"
            : "normal";

  return (
    <section
      data-cursor="audit-readiness"
      className={cn(
        "min-w-0 rounded-xl bg-card p-4 text-card-foreground ring-1 transition-all duration-300",
        activeAudit ? "ring-2 ring-emerald-500/45 bg-emerald-500/[0.03]" : "ring-foreground/10",
        pendingReview && "opacity-80",
      )}
    >
      <header className="mb-3 flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="font-semibold text-sm">Review readiness</h3>
        <span className="text-muted-foreground text-xs">Data Card → Hypothesis handoff</span>
      </header>
      <ul
        className={cn(
          "grid min-w-0 divide-y divide-border/60 border-y border-border/60",
          !compact && "sm:grid-cols-3 sm:divide-y-0 sm:divide-x",
        )}
      >
        <li className={cn("flex min-w-0 items-center justify-between gap-2 py-2", !compact && "sm:px-3 sm:first:pl-0")}>
          <span className="text-xs text-muted-foreground">Dataset verdict</span>
          {pendingReview ? (
            <span className="font-mono text-[11px] text-muted-foreground">Checking…</span>
          ) : (
            <Signal tone={fitnessVerdictTone(suitability)}>{verdictLabel}</Signal>
          )}
        </li>
        <li className={cn("flex min-w-0 items-center justify-between gap-2 py-2", !compact && "sm:px-3")}>
          <span className="text-xs text-muted-foreground">Review approval</span>
          {pendingReview ? (
            <span className="font-mono text-[11px] text-muted-foreground">Awaiting audit…</span>
          ) : (
            <Signal
              tone={
                openPoints || state.review?.passed === false
                  ? "warn"
                  : state.review?.passed === true || openPoints === 0
                    ? "good"
                    : "normal"
              }
            >
              {reviewLabel}
            </Signal>
          )}
        </li>
        <li className={cn("flex min-w-0 items-center justify-between gap-2 py-2", !compact && "sm:px-3 sm:last:pr-0")}>
          <span className="text-xs text-muted-foreground">Handoff acceptance</span>
          {pendingReview ? (
            <span className="font-mono text-[11px] text-muted-foreground">Locked</span>
          ) : (
            <Signal tone={handoffTone}>{handoffLabel}</Signal>
          )}
        </li>
      </ul>

      {!compact && question && (
        <p className="mt-3 max-w-5xl break-words text-sm font-medium leading-relaxed">{question}</p>
      )}
      <p className="mt-2.5 text-xs text-muted-foreground">Next · {nextAction}</p>

      {!pendingReview &&
        (priority ? (
          <div className="mt-3 border-l-2 border-amber-500/70 pl-3">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                {priority.label}
              </span>
              {priority.severity && <Signal tone={severityTone(priority.severity)}>{words(priority.severity)}</Signal>}
              {priority.open && <Signal tone="warn">Open</Signal>}
            </div>
            <p className="mt-1 max-w-5xl break-words text-sm leading-relaxed">{priority.text}</p>
            {issues.length > 1 && (
              <div className="mt-2">
                <ReviewEvidenceDialog
                  title="Recorded review items"
                  description="Review findings, coverage gaps, limitations, and recorded rationale."
                  actionLabel={`Open ${issues.length} recorded items`}
                >
                  <ul className="flex list-disc flex-col gap-2 break-words pl-4">
                    {issues.map((issue) => (
                      <li key={`${issue.label}:${issue.text}`}>
                        <span className="font-medium">{issue.label}</span>
                        {issue.severity && <span className="text-muted-foreground"> · {words(issue.severity)}</span>}
                        {issue.open && <span className="text-muted-foreground"> · Open</span>}
                        <p className="whitespace-pre-wrap text-muted-foreground">{issue.text}</p>
                      </li>
                    ))}
                  </ul>
                </ReviewEvidenceDialog>
              </div>
            )}
          </div>
        ) : (
          <p className="mt-3 text-xs text-muted-foreground">
            {normalizedVerdict === "fit_with_limits"
              ? "The verdict includes limits, but no itemized limitation was published."
              : "No open findings or recorded limitations were published."}
          </p>
        ))}
    </section>
  );
}

type DictionaryEntry = {
  name: string;
  meaning?: string;
  unit?: string;
  source?: string;
  role?: string;
};

type SlotKey =
  | "slot-question"
  | "slot-exposure"
  | "slot-outcome"
  | "slot-covariates"
  | "slot-profile"
  | "slot-dictionary"
  | "slot-caveats";

type ComponentRow = {
  id: string;
  category: string;
  summary: string;
  detail?: string;
  slot: SlotKey;
  sectionAnchor: string;
  flightLabel: string;
  flightTone: string;
};

type AuditStep = {
  id: string;
  target: string;
  label: string;
};

function FullDataCardModalContent({
  title,
  description,
  question,
  facts,
  rows,
  caveats,
  codebook,
}: {
  title: string;
  description?: string;
  question?: string;
  facts: readonly (readonly [string, string])[];
  rows: readonly DictionaryEntry[];
  caveats: readonly string[];
  codebook?: string;
}) {
  return (
    <article className="flex min-w-0 flex-col gap-4">
      <header className="flex flex-col gap-3 border-border/60 border-b pb-4">
        <h3 className="flex items-start gap-2 font-semibold text-lg">
          <FileText className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 break-words">{title}</span>
        </h3>
        {question && <p className="font-medium text-foreground text-sm leading-relaxed">{question}</p>}
        {description && <p className="break-words text-muted-foreground text-sm leading-relaxed">{description}</p>}
        {facts.length > 0 && (
          <dl className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-4">
            {facts.map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-muted-foreground text-xs">{label}</dt>
                <dd className="break-words font-medium text-sm">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </header>

      {rows.length > 0 && (
        <section className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2">
            <h4 className="font-semibold text-xs">Column dictionary</h4>
            <span className="font-mono text-muted-foreground text-xs">
              {rows.length} {rows.length === 1 ? "column" : "columns"}
            </span>
          </div>
          <DataTable
            labels={["Column", "Role", "Meaning", "Unit", "Source"]}
            columnWidths={["22%", "14%", "34%", "14%", "16%"]}
            rows={rows.map((row) => [
              <span key="col" className="font-medium text-foreground">
                {row.name}
              </span>,
              row.role ? (
                <span
                  key="role"
                  className={cn(
                    "inline-flex rounded-full px-2 py-0.5 font-medium text-[11px]",
                    roleBadgeStyle(row.role),
                  )}
                >
                  {words(row.role)}
                </span>
              ) : (
                "—"
              ),
              row.meaning ?? "—",
              <span key="unit" className="text-muted-foreground">
                {row.unit ?? "—"}
              </span>,
              row.source ? (
                <Signal key="source" tone="info">
                  {humanProvenance(row.source)}
                </Signal>
              ) : (
                "—"
              ),
            ])}
          />
        </section>
      )}

      {(Boolean(codebook) || caveats.length > 0) && (
        <section className="flex flex-col gap-2 border-border/60 border-t pt-3">
          <h4 className="font-semibold text-xs">
            Limitations and provenance{caveats.length > 0 ? ` · ${caveats.length}` : ""}
          </h4>
          {codebook && (
            <p className="flex flex-wrap items-center gap-2 break-all text-xs">
              <Signal tone="info">Codebook</Signal>
              <span>{codebook}</span>
            </p>
          )}
          {caveats.length > 0 && (
            <ul className="list-disc space-y-1.5 pl-4 text-sm leading-relaxed">
              {caveats.map((value) => (
                <li key={value} className="break-words">
                  {value}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </article>
  );
}

const playedReviewStages = new Set<string>();

export function ReviewScene({
  state,
  artifacts,
  topic,
  events,
  active,
  reducedMotion,
  follow = true,
}: {
  state: DatasetState;
  artifacts: DatasetArtifacts;
  topic: string;
  events: DatasetActivity[];
  active: boolean;
  reducedMotion: boolean;
  follow?: boolean;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const cardScrollRef = useRef<HTMLDivElement>(null);
  const scrollRafRef = useRef<number | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [scrollTick, setScrollTick] = useState(0);
  const [highlightedAnchor, setHighlightedAnchor] = useState<string | null>(null);

  const { card, snapshot } = artifacts;
  const findings = records(artifacts.findings.findings);
  const answers = records(artifacts.revision.items);
  const review = state.review;
  // records() builds new arrays: keep them as long as the artifact holds the same lists, so the rows and steps built
  // from them stay the same objects and the playback below is not restarted by every render
  const vars = useMemo(() => records(card.variables), [card.variables]);
  const dictionary = useMemo(() => records(snapshot.dictionary), [snapshot.dictionary]);
  const mapEntries = useMemo(() => records(snapshot.question_map), [snapshot.question_map]);
  const hasDataCard = hasRecordKeys(card) || dictionary.length > 0 || mapEntries.length > 0;

  const source = record(card.source);
  const title = string(card.title) ?? string(source.filename) ?? "Data Card";
  const description = string(card.description);
  const codebook = string(source.codebook);
  const question = mapEntries.map((entry) => string(entry.question)).find(Boolean) ?? topic;

  // Split metrics
  const splitRecord = { ...record(card.split), ...record(snapshot.split) };
  const expRows = number(splitRecord.n_exploration) ?? number(record(splitRecord.parts).exploration);
  const confRows = number(splitRecord.n_confirmation) ?? number(record(splitRecord.parts).confirmation);
  const reserveRows = number(splitRecord.n_reserve) ?? number(record(splitRecord.parts).reserve) ?? 0;
  // the reserve is part of the table too: shares are of every row the split drew, not of two parts
  const totalSplit = (expRows ?? 0) + (confRows ?? 0) + reserveRows;
  const share = (rows: number) => (totalSplit > 0 ? (rows / totalSplit) * 100 : 0);
  const expPct = totalSplit > 0 && expRows !== undefined ? share(expRows) : null;
  const confPct = totalSplit > 0 && confRows !== undefined ? share(confRows) : null;
  const reservePct = share(reserveRows);
  const splitText =
    expRows !== undefined && confRows !== undefined
      ? [
          `${displayValue(expRows)} explore`,
          `${displayValue(confRows)} confirm`,
          ...(reserveRows > 0 ? [`${displayValue(reserveRows)} reserve`] : []),
        ].join(" · ")
      : null;

  // Question role groupings + column -> role lookup
  const roleGroups = useMemo(() => {
    const columnRoles = new Map<string, string>();
    const exposures: { col?: string; gap: boolean; note?: string; req?: string }[] = [];
    const outcomes: { col?: string; gap: boolean; coverage?: string; req?: string }[] = [];
    const covariates: { col?: string; gap: boolean; req?: string }[] = [];

    for (const entry of mapEntries) {
      const kind = (string(entry.kind ?? entry.role) ?? "covariate").toLowerCase();
      const col = string(entry.column);
      const coverage = string(entry.coverage);
      const gap = coverage?.toLowerCase() === "gap" || !col;
      const req = string(entry.requirement);
      const note = string(entry.note);
      if (col && !columnRoles.has(col)) {
        columnRoles.set(col, kind);
      }
      if (kind.includes("exposure")) {
        exposures.push({ col, gap, note, req });
      } else if (kind.includes("outcome")) {
        outcomes.push({ col, gap, coverage, req });
      } else if (/covariate|confounder|control/.test(kind)) {
        covariates.push({ col, gap, req });
      }
      // a population row says who the question is about: it names no column the analysis adjusts for
    }
    return { columnRoles, exposures, outcomes, covariates };
  }, [mapEntries]);

  const facts = useMemo(() => {
    const raw = [
      ["Source file", string(source.filename)],
      ["Rows", number(card.n_rows) === undefined ? undefined : displayValue(card.n_rows)],
      ["Columns", number(card.n_columns) === undefined ? undefined : displayValue(card.n_columns)],
      [
        expPct !== null && confPct !== null ? "Holdout split" : "Unit of observation",
        expPct !== null && confPct !== null ? splitText : string(card.unit_of_observation),
      ],
    ] as const;
    return raw.flatMap(([label, value]) => (value ? [[label, value] as const] : []));
  }, [card.n_columns, card.n_rows, card.unit_of_observation, confPct, expPct, source.filename, splitText]);

  const rows: DictionaryEntry[] = useMemo(() => {
    const base = dictionary.length
      ? dictionary.map((row) => ({
          name: displayValue(row.column),
          meaning: string(row.meaning),
          unit: string(row.unit) ?? string(row.measure),
          source: string(record(row.origin).meaning) ?? string(row.origin),
        }))
      : vars.map((row) => ({
          name: displayValue(row.name),
          meaning: string(row.description) ?? string(row.label),
          unit: string(row.measure),
          source: string(row.label_source),
        }));
    return base.map((item) => ({
      ...item,
      role: roleGroups.columnRoles.get(item.name),
    }));
  }, [dictionary, roleGroups.columnRoles, vars]);

  const caveats = useMemo(
    () => [...new Set([...strings(card.caveats), ...strings(snapshot.table_limits)])],
    [card.caveats, snapshot.table_limits],
  );

  // Build the structured table of components that fly into the Data Card
  const componentRows: ComponentRow[] = useMemo(() => {
    if (!hasDataCard) return [];
    const list: ComponentRow[] = [];

    if (question) {
      list.push({
        id: "question",
        category: "Question",
        summary: question,
        slot: "slot-question",
        sectionAnchor: "dc-sec-question",
        flightLabel: "Research question",
        flightTone: "bg-sky-600 text-white",
      });
    }

    if (roleGroups.exposures.length > 0) {
      const first = roleGroups.exposures[0];
      const mappedCols = roleGroups.exposures.flatMap((e) => (e.col ? [e.col] : []));
      list.push({
        id: "exposure",
        category: "Exposure",
        summary: mappedCols.length > 0 ? mappedCols.join(", ") : (first.req ?? "Procedural arm"),
        detail: mappedCols.length > 0 ? "Mapped column" : "Coverage gap · analysis procedure",
        slot: "slot-exposure",
        sectionAnchor: "dc-sec-question",
        flightLabel: mappedCols.length > 0 ? `Exposure · ${mappedCols[0]}` : "Exposure · Coverage gap",
        flightTone: mappedCols.length > 0 ? "bg-sky-600 text-white" : "bg-amber-600 text-white",
      });
    }

    if (roleGroups.outcomes.length > 0) {
      const mappedCols = roleGroups.outcomes.flatMap((o) => (o.col ? [o.col] : []));
      const cov = roleGroups.outcomes[0]?.coverage;
      list.push({
        id: "outcome",
        category: "Outcome",
        summary: mappedCols.length > 0 ? mappedCols.join(", ") : (roleGroups.outcomes[0]?.req ?? "Outcome"),
        detail: cov ? `${words(cov)} role` : undefined,
        slot: "slot-outcome",
        sectionAnchor: "dc-sec-question",
        flightLabel: mappedCols.length > 0 ? `Outcome · ${mappedCols[0]}` : "Outcome role",
        flightTone: "bg-violet-600 text-white",
      });
    }

    if (roleGroups.covariates.length > 0) {
      const mappedCols = roleGroups.covariates.flatMap((c) => (c.col ? [c.col] : []));
      const previewCols =
        mappedCols.length > 2
          ? `${mappedCols.slice(0, 2).join(", ")} +${mappedCols.length - 2} more`
          : mappedCols.join(", ") ||
            `${roleGroups.covariates.length} ${roleGroups.covariates.length === 1 ? "covariate" : "covariates"}`;
      list.push({
        id: "covariates",
        category: "Covariates",
        summary: previewCols,
        detail: `${mappedCols.length || roleGroups.covariates.length} candidate ${(mappedCols.length || roleGroups.covariates.length) === 1 ? "predictor" : "predictors"}`,
        slot: "slot-covariates",
        sectionAnchor: "dc-sec-question",
        flightLabel: `${mappedCols.length || roleGroups.covariates.length} covariates`,
        flightTone: "bg-teal-600 text-white",
      });
    }

    list.push({
      id: "profile",
      category: "Profile & split",
      summary: `${number(card.n_rows) !== undefined ? `${displayValue(card.n_rows)} rows` : title}${number(card.n_columns) !== undefined ? ` · ${displayValue(card.n_columns)} cols` : ""}`,
      detail: expPct !== null && confPct !== null ? `Sealed rows: ${splitText}` : string(card.unit_of_observation),
      slot: "slot-profile",
      sectionAnchor: "dc-sec-profile",
      flightLabel: number(card.n_rows) !== undefined ? `${displayValue(card.n_rows)} rows · sealed` : "Profile & split",
      flightTone: "bg-teal-600 text-white",
    });

    if (rows.length > 0) {
      list.push({
        id: "dictionary",
        category: "Dictionary",
        summary: `${rows.length} typed ${rows.length === 1 ? "column" : "columns"} & units`,
        detail: "Meanings, units & provenance",
        slot: "slot-dictionary",
        sectionAnchor: "dc-sec-dict",
        flightLabel: `${rows.length} column specs`,
        flightTone: "bg-sky-600 text-white",
      });
    }

    if (caveats.length > 0) {
      list.push({
        id: "caveats",
        category: "Caveats",
        summary: `${caveats.length} recorded ${caveats.length === 1 ? "limitation" : "limitations"}`,
        detail: "Carried forward to Hypothesis",
        slot: "slot-caveats",
        sectionAnchor: "dc-sec-caveats",
        flightLabel: `${caveats.length} caveats`,
        flightTone: "bg-amber-600 text-white",
      });
    }

    return list;
  }, [
    card.n_columns,
    card.n_rows,
    card.unit_of_observation,
    caveats.length,
    expPct,
    confPct,
    hasDataCard,
    question,
    roleGroups.covariates,
    roleGroups.exposures,
    roleGroups.outcomes,
    rows.length,
    title,
    splitText,
  ]);

  // Build Reviewer's section-by-section audit steps immediately following assembly
  const auditSteps: AuditStep[] = useMemo(() => {
    if (!hasDataCard) return [];
    const list: AuditStep[] = [];
    if (question || mapEntries.length > 0) {
      list.push({
        id: "audit-question",
        target: "dc-sec-question",
        label: "Auditing question roles & coverage gaps",
      });
    }
    list.push({
      id: "audit-profile",
      target: "dc-sec-profile",
      label: "Verifying dataset dimensions & holdout seal",
    });
    if (rows.length > 0) {
      list.push({
        id: "audit-dict",
        target: "dc-sec-dict",
        label: `Auditing ${rows.length} column definitions & role bindings`,
      });
    }
    if (caveats.length > 0) {
      list.push({
        id: "audit-caveats",
        target: "dc-sec-caveats",
        label: `Checking ${caveats.length} recorded caveats`,
      });
    }
    list.push({
      id: "audit-signoff",
      target: "audit-readiness",
      label: "Recording final review verdict & readiness",
    });
    return list;
  }, [caveats.length, hasDataCard, mapEntries.length, question, rows.length]);

  const totalSteps = componentRows.length + auditSteps.length;
  const stageCacheKey = state.stageId ?? "stage";
  const autoPlay = useSceneAutoPlay(
    `dataset-review:${stageCacheKey}`,
    active,
    hasDataCard,
    reducedMotion,
    playedReviewStages.has(stageCacheKey),
  );
  const shouldPlayInitial = autoPlay && totalSteps > 0 && !playedReviewStages.has(stageCacheKey);

  const [stepIdx, setStepIdx] = useState<number>(() => (shouldPlayInitial ? 0 : totalSteps));
  const [landedIds, setLandedIds] = useState<ReadonlySet<string>>(() =>
    shouldPlayInitial ? new Set() : new Set(componentRows.map((c) => c.id)),
  );
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [cursorTarget, setCursorTarget] = useState<string | null>(null);
  const [clickKey, setClickKey] = useState(0);
  const [replayCount, setReplayCount] = useState(0);

  // Sync if data card arrives dynamically after mount
  useEffect(() => {
    if (!hasDataCard || totalSteps === 0) return;
    if (reducedMotion || (!autoPlay && replayCount === 0)) {
      playedReviewStages.add(stageCacheKey);
      setLandedIds(new Set(componentRows.map((c) => c.id)));
      setStepIdx(totalSteps);
      return;
    }
    if (!playedReviewStages.has(stageCacheKey) && stepIdx >= totalSteps && replayCount === 0) {
      setLandedIds(new Set());
      setStepIdx(0);
    }
  }, [autoPlay, componentRows, hasDataCard, reducedMotion, replayCount, stageCacheKey, stepIdx, totalSteps]);

  const isSettled =
    !hasDataCard ||
    reducedMotion ||
    totalSteps === 0 ||
    stepIdx >= totalSteps ||
    (replayCount === 0 && (!autoPlay || playedReviewStages.has(stageCacheKey)));
  const isAssemblePhase = !isSettled && stepIdx < componentRows.length;
  const isAuditPhase = !isSettled && stepIdx >= componentRows.length;
  const activeAuditIdx = isAuditPhase ? stepIdx - componentRows.length : -1;
  const activeAuditStep = activeAuditIdx >= 0 ? auditSteps[activeAuditIdx] : undefined;
  const activeCompRow = isAssemblePhase ? componentRows[stepIdx] : undefined;
  // The playback moves on step by step: it restarts when the step changes, not when a render rebuilds the same step.
  const activeCompKey = activeCompRow?.id;
  const activeAuditKey = activeAuditStep?.id;
  const activeRef = useRef({ activeCompRow, activeAuditStep });
  activeRef.current = { activeCompRow, activeAuditStep };

  const cursorAgent: AgentRole | null = isSettled ? null : isAuditPhase ? "reviewer" : "steward";

  // Smoothly align workspace into viewport on mount or replay
  useEffect(() => {
    if (reducedMotion || ((!autoPlay || !follow) && replayCount === 0)) return;
    const el = hostRef.current;
    if (!el) return;
    const scroller = el.closest<HTMLElement>('[aria-label="Dataset scene"]');
    if (!scroller) return;
    const timer = window.setTimeout(() => {
      const rect = el.getBoundingClientRect();
      const sRect = scroller.getBoundingClientRect();
      if (rect.top < sRect.top + 8 || rect.bottom > sRect.bottom - 8) {
        const delta = rect.top - sRect.top - 12;
        if (Math.abs(delta) > 10) {
          scroller.scrollBy({ top: delta, behavior: "smooth" });
        }
      }
    }, 90);
    return () => window.clearTimeout(timer);
  }, [autoPlay, follow, reducedMotion, replayCount]);

  const scrollCardToAnchor = useCallback((anchorAttr: string) => {
    const cardBody = cardScrollRef.current;
    const host = hostRef.current;
    if (!cardBody || !host) return;
    const targetEl = host.querySelector<HTMLElement>(
      `[data-cursor="${CSS.escape(anchorAttr)}"], [data-slot="${CSS.escape(anchorAttr)}"]`,
    );
    if (!targetEl || !cardBody.contains(targetEl)) return;
    if (anchorAttr === "dc-sec-question" || anchorAttr === "slot-question") {
      cardBody.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    const tRect = targetEl.getBoundingClientRect();
    const cRect = cardBody.getBoundingClientRect();
    if (tRect.bottom > cRect.bottom - 24) {
      cardBody.scrollBy({ top: tRect.bottom - cRect.bottom + 40, behavior: "smooth" });
    } else if (tRect.top < cRect.top + 20) {
      cardBody.scrollBy({ top: tRect.top - cRect.top - 28, behavior: "smooth" });
    }
  }, []);

  // Main choreography engine:
  // Act 1 (Steward): Move cursor to table row -> Click + launchFlight -> Land in Data Card slot
  // Act 2 (Reviewer): Move cursor across Data Card sections -> Stamp each -> Sign off Review readiness
  useEffect(() => {
    if (isSettled) {
      if (hasDataCard && totalSteps > 0) {
        playedReviewStages.add(stageCacheKey);
      }
      setSendingId(null);
      setCursorTarget(null);
      return;
    }

    const timers: number[] = [];

    const { activeCompRow, activeAuditStep } = activeRef.current;
    if (isAssemblePhase && activeCompKey && activeCompRow) {
      const rowCursorId = `comp-row-${activeCompRow.id}`;
      setCursorTarget(rowCursorId);
      scrollCardToAnchor(activeCompRow.sectionAnchor);

      // 1) Cursor arrives at table row, clicks, and launches flying chip into Data Card
      timers.push(
        window.setTimeout(() => {
          setClickKey((k) => k + 1);
          setSendingId(activeCompRow.id);
          const host = hostRef.current;
          const fromEl = host?.querySelector(`[data-flight-from="${CSS.escape(activeCompRow.id)}"]`);
          const toEl =
            host?.querySelector(`[data-slot="${CSS.escape(activeCompRow.slot)}"]`) ??
            host?.querySelector(`[data-cursor="${CSS.escape(activeCompRow.sectionAnchor)}"]`);
          launchFlight(fromEl, toEl, activeCompRow.flightLabel, activeCompRow.flightTone);
        }, 260),
      );

      // 2) Chip touches down inside Data Card -> slot springs open!
      timers.push(
        window.setTimeout(() => {
          setSendingId(null);
          setLandedIds((prev) => {
            const next = new Set(prev);
            next.add(activeCompRow.id);
            return next;
          });
        }, 860),
      );

      // 3) Advance to next row
      timers.push(
        window.setTimeout(() => {
          setStepIdx((idx) => idx + 1);
        }, 1060),
      );
    } else if (isAuditPhase && activeAuditKey && activeAuditStep) {
      setSendingId(null);
      scrollCardToAnchor(activeAuditStep.target);
      setCursorTarget(activeAuditStep.target);

      timers.push(
        window.setTimeout(() => {
          setClickKey((k) => k + 1);
        }, 260),
      );

      timers.push(
        window.setTimeout(() => {
          setStepIdx((idx) => idx + 1);
        }, 880),
      );
    }

    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
  }, [
    activeAuditKey,
    activeCompKey,
    hasDataCard,
    isAssemblePhase,
    isAuditPhase,
    isSettled,
    scrollCardToAnchor,
    stageCacheKey,
    totalSteps,
  ]);

  const handleCardScroll = useCallback(() => {
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      setScrollTick((t) => t + 1);
    });
  }, []);

  useEffect(
    () => () => {
      if (scrollRafRef.current !== null) window.cancelAnimationFrame(scrollRafRef.current);
    },
    [],
  );

  const handleReplay = useCallback(() => {
    if (cardScrollRef.current) {
      cardScrollRef.current.scrollTo({ top: 0, behavior: "auto" });
    }
    setHighlightedAnchor(null);
    setSendingId(null);
    setLandedIds(new Set());
    setReplayCount((c) => c + 1);
    setStepIdx(0);
  }, []);

  const handleSkip = useCallback(() => {
    playedReviewStages.add(stageCacheKey);
    if (cardScrollRef.current) {
      cardScrollRef.current.scrollTo({ top: 0, behavior: "smooth" });
    }
    setSendingId(null);
    setLandedIds(new Set(componentRows.map((c) => c.id)));
    setStepIdx(totalSteps);
  }, [componentRows, stageCacheKey, totalSteps]);

  const handleInspectComponent = useCallback(
    (anchor: string) => {
      if (!isSettled) return;
      setHighlightedAnchor(anchor);
      scrollCardToAnchor(anchor);
      window.setTimeout(() => {
        setHighlightedAnchor((prev) => (prev === anchor ? null : prev));
      }, 1500);
    },
    [isSettled, scrollCardToAnchor],
  );

  // Section audit stamp flags
  // the review audited every section when it ended with no blocking point, even with points left open
  const cleared = review?.passed === true || reviewOpenPoints(state) !== undefined;
  const auditFlags = useMemo(() => {
    if (isSettled) {
      return {
        questionAudited: cleared,
        profileAudited: cleared,
        dictAudited: cleared,
        caveatsAudited: cleared,
        signedOff: cleared,
      };
    }
    const passedIds = new Set<string>();
    for (let i = 0; i <= activeAuditIdx && i < auditSteps.length; i++) {
      passedIds.add(auditSteps[i].id);
    }
    return {
      questionAudited: cleared && passedIds.has("audit-question"),
      profileAudited: cleared && passedIds.has("audit-profile"),
      dictAudited: cleared && passedIds.has("audit-dict"),
      caveatsAudited: cleared && passedIds.has("audit-caveats"),
      signedOff: cleared && passedIds.has("audit-signoff"),
    };
  }, [activeAuditIdx, auditSteps, cleared, isSettled]);

  const responseFor = (id: string) => answers.find((entry) => entry.finding_id === id);
  const hasResponses = findings.some((finding) => {
    const answer = responseFor(displayValue(finding.finding_id));
    return Boolean(string(answer?.outcome) || string(answer?.note));
  });

  if (!hasDataCard) {
    if (active) {
      return (
        <div
          role="status"
          aria-label="Preparing Data Card components"
          className="mx-auto flex w-full max-w-4xl flex-col gap-4 rounded-xl bg-card p-5 ring-1 ring-foreground/10"
        >
          <div className="flex items-center gap-2.5 text-xs">
            <AgentAvatar agent="steward" size="sm" />
            <span className={cn("font-semibold", AGENTS.steward.text)}>{AGENTS.steward.name}</span>
            <span className="text-muted-foreground">· Collecting dataset components for Data Card…</span>
          </div>
          <PendingLines lines={4} />
        </div>
      );
    }
    return <ReviewSummary state={state} artifacts={artifacts} topic={topic} compact={false} />;
  }

  const questionHasGap = roleGroups.exposures.some((e) => e.gap) || roleGroups.outcomes.some((o) => o.gap);
  const placedCount = isSettled ? componentRows.length : landedIds.size;
  const hasAnyRoleSlot = componentRows.some((c) => c.id === "exposure" || c.id === "outcome" || c.id === "covariates");

  return (
    <div ref={hostRef} data-intake-animating={!isSettled ? "true" : undefined} className="relative min-w-0">
      <AgentCursor
        agent={!reducedMotion ? cursorAgent : null}
        container={hostRef}
        target={cursorTarget}
        version={`${stepIdx}:${scrollTick}:${landedIds.size}:${events.length}`}
        clickKey={clickKey}
      />

      <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
        {/* LEFT COLUMN: Component Table (click-to-fly into Data Card) + Review Readiness */}
        <div className="flex min-w-0 flex-col gap-4">
          <section className="min-w-0 overflow-hidden rounded-xl bg-card text-card-foreground ring-1 ring-foreground/10">
            <header className="flex flex-wrap items-center justify-between gap-2 border-border/60 border-b px-4 py-3">
              <div className="min-w-0">
                <h3 className="font-semibold text-sm">Data Card components</h3>
                <p className="text-muted-foreground text-xs">
                  {isAssemblePhase
                    ? "Steward selects each component to assemble the Data Card."
                    : isAuditPhase
                      ? "All components bound — Reviewer is auditing the Data Card."
                      : "Click any component to locate it inside the Data Card."}
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-muted px-2.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                {placedCount}/{componentRows.length} placed
              </span>
            </header>

            <table className="w-full table-fixed border-collapse text-left text-xs">
              <colgroup>
                <col style={{ width: "26%" }} />
                <col style={{ width: "52%" }} />
                <col style={{ width: "22%" }} />
              </colgroup>
              <thead>
                <tr className="border-border/60 border-b bg-muted/40 text-[10.5px] text-muted-foreground uppercase tracking-wide">
                  <th scope="col" className="px-3.5 py-2 font-medium">
                    Component
                  </th>
                  <th scope="col" className="px-2.5 py-2 font-medium">
                    Recorded value
                  </th>
                  <th scope="col" className="px-3.5 py-2 text-right font-medium">
                    Data Card
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {componentRows.map((comp) => {
                  const placed = isSettled || landedIds.has(comp.id);
                  const sending = sendingId === comp.id;
                  const targeted = !isSettled && activeCompRow?.id === comp.id;

                  return (
                    <tr
                      key={comp.id}
                      data-cursor={`comp-row-${comp.id}`}
                      onClick={() => handleInspectComponent(comp.sectionAnchor)}
                      className={cn(
                        "transition-colors duration-200",
                        isSettled && "cursor-pointer hover:bg-muted/50",
                        (targeted || sending) && "bg-teal-500/10 ring-1 ring-inset ring-teal-500/35",
                      )}
                    >
                      <th scope="row" className="px-3.5 py-2.5 align-top font-medium text-foreground">
                        <span data-flight-from={comp.id} className="inline-block">
                          {comp.category}
                        </span>
                      </th>
                      <td className="px-2.5 py-2.5 align-top">
                        <p className="line-clamp-2 break-words font-medium text-foreground/90 leading-snug">
                          {comp.summary}
                        </p>
                        {comp.detail && (
                          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{comp.detail}</p>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 text-right align-top">
                        {sending ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-teal-500/15 px-2 py-0.5 font-medium text-[10.5px] text-teal-700 dark:text-teal-300">
                            Sending
                            <ArrowRight className="size-2.5" />
                          </span>
                        ) : placed ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 font-medium text-[10.5px] text-emerald-700 dark:text-emerald-300">
                            <Check className="size-2.5" strokeWidth={2.75} />
                            Placed
                          </span>
                        ) : (
                          <span className="inline-flex rounded-full bg-muted px-2 py-0.5 font-mono text-[10.5px] text-muted-foreground">
                            Ready
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          <ReviewSummary
            state={state}
            artifacts={artifacts}
            topic={topic}
            compact
            pendingReview={!isSettled && !auditFlags.signedOff}
            activeAudit={!isSettled && activeAuditStep?.id === "audit-signoff"}
          />

          {isSettled && findings.length > 0 && (
            <div className="border-t border-border/60 pt-2">
              <ReviewEvidenceDialog
                title={review?.round ? `Review findings · Round ${review.round}` : "Review findings"}
                description="Recorded issues, evidence locations, proposed fixes, and researcher responses."
                actionLabel={`Open review findings · ${findings.length}`}
              >
                <DataTable
                  rowHeaderMono={false}
                  columnWidths={hasResponses ? ["16%", "34%", "27%", "23%"] : ["17%", "43%", "40%"]}
                  labels={
                    hasResponses
                      ? ["Finding", "Issue and evidence", "Proposed fix", "Researcher response"]
                      : ["Finding", "Issue and evidence", "Proposed fix"]
                  }
                  rows={findings.map((finding) => {
                    const id = displayValue(finding.finding_id);
                    const answer = responseFor(id);
                    const anchor = record(finding.anchor);
                    const response = [
                      string(answer?.outcome) && words(string(answer?.outcome) ?? ""),
                      string(answer?.note),
                    ]
                      .filter(Boolean)
                      .join(" · ");
                    return [
                      <div key="finding" className="flex min-w-0 flex-col items-start gap-2">
                        <span className="font-mono text-xs text-muted-foreground">Finding {id}</span>
                        <div className="flex flex-wrap gap-1.5">
                          {string(finding.severity) && (
                            <Signal tone={severityTone(finding.severity)}>
                              {words(displayValue(finding.severity))}
                            </Signal>
                          )}
                          {string(finding.author) && (
                            <Signal tone={finding.author === "reviewer" ? "info" : "normal"}>
                              {words(displayValue(finding.author))}
                            </Signal>
                          )}
                          {finding.open === true && <Signal tone="warn">Open</Signal>}
                          {finding.open === false && (
                            <Signal tone="good">
                              <Check className="size-3.5" /> Closed
                            </Signal>
                          )}
                        </div>
                        {string(finding.category) && (
                          <span className="text-muted-foreground text-xs">{words(displayValue(finding.category))}</span>
                        )}
                      </div>,
                      <div key="issue" className="min-w-0">
                        <p className="max-w-[54rem] whitespace-pre-wrap break-words text-sm leading-relaxed">
                          {string(finding.issue)?.replaceAll("_", " ") ?? "Review finding"}
                        </p>
                        {string(anchor.locator) && (
                          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/60 pt-2">
                            <span className="text-muted-foreground text-xs">Evidence source</span>
                            <Signal tone="info">{readableLocator(string(anchor.locator) ?? "")}</Signal>
                          </div>
                        )}
                      </div>,
                      <p
                        key="suggestion"
                        className="max-w-[42rem] whitespace-pre-wrap break-words text-sm leading-relaxed"
                      >
                        {string(finding.suggestion)?.replaceAll("_", " ") ?? "—"}
                      </p>,
                      ...(hasResponses
                        ? [
                            <p
                              key="response"
                              className="max-w-[36rem] whitespace-pre-wrap break-words text-sm leading-relaxed"
                            >
                              {response || "—"}
                            </p>,
                          ]
                        : []),
                    ];
                  })}
                />
              </ReviewEvidenceDialog>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: The Data Card receiving flying components, then audited in-place */}
        <div className="min-w-0 xl:sticky xl:top-4">
          <section
            className={cn(
              "min-w-0 rounded-xl bg-card p-4 text-card-foreground ring-1 transition-all duration-300",
              isAuditPhase ? "ring-indigo-500/35" : "ring-foreground/10",
            )}
          >
            <header className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <h3 className="truncate font-semibold text-sm">
                  {reviewOpenPoints(state) !== undefined
                    ? `Data Card · ${reviewOpenPoints(state)} review ${reviewOpenPoints(state) === 1 ? "point" : "points"} open`
                    : review?.passed === false
                      ? "Data Card · Changes requested"
                      : auditFlags.signedOff
                        ? "Reviewed Data Card"
                        : isSettled
                          ? "Data Card · Review pending"
                          : isAuditPhase
                            ? "Auditing Data Card"
                            : "Assembling Data Card"}
                </h3>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2 text-xs">
                {(isSettled || auditFlags.signedOff) && (
                  <>
                    <Signal tone="info">Primary</Signal>
                    <span className="font-mono text-muted-foreground">v1</span>
                  </>
                )}
                {!isSettled ? (
                  <Button type="button" variant="ghost" size="xs" onClick={handleSkip}>
                    <SkipForward className="size-3.5" aria-hidden />
                    Show result
                  </Button>
                ) : (
                  !reducedMotion && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={handleReplay}
                      aria-label="Replay Data Card assembly and review"
                    >
                      <RotateCcw className="size-3" aria-hidden />
                      Replay
                    </Button>
                  )
                )}
                {isSettled && (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => setExpanded(true)}
                    aria-label="Expand Reviewed Data Card"
                  >
                    <Maximize2 aria-hidden />
                    Expand
                  </Button>
                )}
              </div>
            </header>

            {isSettled && review?.passed === undefined && state.status === "RUNNING" && (
              <p role="status" className="mb-3 text-muted-foreground text-xs leading-relaxed">
                Data Card assembled. Waiting for the independent review result before handoff to Hypothesis.
              </p>
            )}

            {!isSettled && (
              <div
                className={cn(
                  "mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors",
                  isAuditPhase ? "border-indigo-500/30 bg-indigo-500/8" : "border-teal-500/30 bg-teal-500/8",
                )}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <AgentAvatar agent={isAuditPhase ? "reviewer" : "steward"} size="sm" />
                  <span
                    className={cn("shrink-0 font-semibold", isAuditPhase ? AGENTS.reviewer.text : AGENTS.steward.text)}
                  >
                    {isAuditPhase ? AGENTS.reviewer.name : AGENTS.steward.name}
                  </span>
                  <span className="truncate text-foreground/90">
                    {isAuditPhase
                      ? activeAuditStep?.label
                      : activeCompRow
                        ? `Adding ${activeCompRow.category.toLowerCase()} to Data Card`
                        : "Preparing Data Card"}
                  </span>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                  {isAuditPhase
                    ? `Audit ${activeAuditIdx + 1}/${auditSteps.length}`
                    : `Build ${stepIdx + 1}/${componentRows.length}`}
                </span>
              </div>
            )}

            <div
              ref={cardScrollRef}
              onScroll={handleCardScroll}
              className="flex min-w-0 max-h-[68vh] flex-col gap-4 overflow-y-auto rounded-lg bg-muted/25 p-4"
            >
              {/* SECTION 1: Question & Role Alignment */}
              {(Boolean(question) || hasAnyRoleSlot) && (
                <div
                  data-cursor="dc-sec-question"
                  className={cn(
                    "flex flex-col gap-2.5 rounded-lg border-border/60 border-b pb-3.5 transition-all duration-300",
                    (activeAuditStep?.id === "audit-question" || highlightedAnchor === "dc-sec-question") &&
                      "-mx-2 bg-indigo-500/8 px-2 pt-1.5 ring-1 ring-indigo-500/30",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[11px] text-muted-foreground uppercase tracking-wide">
                      1 · Question & role alignment
                    </span>
                    {auditFlags.questionAudited && (
                      <motion.span
                        initial={reducedMotion || isSettled ? false : { scale: 0.85, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium text-[10.5px]",
                          questionHasGap
                            ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                            : "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
                        )}
                      >
                        <Check className="size-2.5" strokeWidth={2.75} />
                        {questionHasGap ? "Reviewed · 1 gap noted" : "Roles verified"}
                      </motion.span>
                    )}
                  </div>

                  {question && (
                    <div data-slot="slot-question">
                      {isSettled || landedIds.has("question") ? (
                        <motion.p
                          initial={reducedMotion || isSettled ? false : { opacity: 0, scale: 0.98, y: 4 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          className="break-words font-semibold text-foreground text-sm leading-snug"
                        >
                          {question}
                        </motion.p>
                      ) : (
                        <div className="rounded-md border border-border/70 border-dashed px-3 py-2 text-muted-foreground text-xs">
                          Waiting for research question…
                        </div>
                      )}
                    </div>
                  )}

                  {hasAnyRoleSlot && (
                    <div className="grid min-w-0 gap-2 sm:grid-cols-3">
                      {roleGroups.exposures.length > 0 && (
                        <div
                          data-slot="slot-exposure"
                          className={cn(
                            "rounded-lg border p-2.5 text-xs transition-all",
                            isSettled || landedIds.has("exposure")
                              ? roleGroups.exposures[0]?.gap
                                ? "border-amber-500/45 border-dashed bg-amber-500/[0.06]"
                                : "border-border/70 bg-background/80"
                              : "border-border/60 border-dashed bg-background/30",
                          )}
                        >
                          {isSettled || landedIds.has("exposure") ? (
                            <motion.div
                              initial={reducedMotion || isSettled ? false : { opacity: 0, scale: 0.95 }}
                              animate={{ opacity: 1, scale: 1 }}
                              className="flex flex-col gap-1"
                            >
                              <span
                                className={cn(
                                  "w-fit rounded-full px-1.5 py-px font-medium text-[10px]",
                                  roleGroups.exposures[0]?.gap
                                    ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                                    : roleBadgeStyle("exposure"),
                                )}
                              >
                                {roleGroups.exposures[0]?.gap ? "Exposure · Gap" : "Exposure"}
                              </span>
                              {/* one line per mapped column, so a second exposure is not cut off */}
                              {(() => {
                                const cols = roleGroups.exposures.flatMap((e) => (e.col ? [e.col] : []));
                                return (
                                  <>
                                    {(cols.length ? cols : [roleGroups.exposures[0]?.req ?? "Procedural"]).map(
                                      (col) => (
                                        <b
                                          key={col}
                                          title={col}
                                          className="line-clamp-2 break-words font-mono text-[11.5px] text-foreground"
                                        >
                                          {col}
                                        </b>
                                      ),
                                    )}
                                    <span className="line-clamp-1 text-[10.5px] text-muted-foreground">
                                      {roleGroups.exposures[0]?.gap
                                        ? "Analysis procedure"
                                        : cols.length > 1
                                          ? "Mapped columns"
                                          : "Mapped column"}
                                    </span>
                                  </>
                                );
                              })()}
                            </motion.div>
                          ) : (
                            <Bone active={false} className="h-8 w-full" />
                          )}
                        </div>
                      )}

                      {roleGroups.outcomes.length > 0 && (
                        <div
                          data-slot="slot-outcome"
                          className={cn(
                            "rounded-lg border p-2.5 text-xs transition-all",
                            isSettled || landedIds.has("outcome")
                              ? "border-border/70 bg-background/80"
                              : "border-border/60 border-dashed bg-background/30",
                          )}
                        >
                          {isSettled || landedIds.has("outcome") ? (
                            <motion.div
                              initial={reducedMotion || isSettled ? false : { opacity: 0, scale: 0.95 }}
                              animate={{ opacity: 1, scale: 1 }}
                              className="flex flex-col gap-1"
                            >
                              <span
                                className={cn(
                                  "w-fit rounded-full px-1.5 py-px font-medium text-[10px]",
                                  roleBadgeStyle("outcome"),
                                )}
                              >
                                Outcome
                              </span>
                              <b className="line-clamp-2 break-words font-mono text-[11.5px] text-foreground">
                                {roleGroups.outcomes.flatMap((o) => (o.col ? [o.col] : [])).join(", ") || "Outcome"}
                              </b>
                              <span className="line-clamp-1 text-[10.5px] text-muted-foreground">
                                {roleGroups.outcomes[0]?.coverage
                                  ? `${words(roleGroups.outcomes[0].coverage)} target`
                                  : "Target variable"}
                              </span>
                            </motion.div>
                          ) : (
                            <Bone active={false} className="h-8 w-full" />
                          )}
                        </div>
                      )}

                      {roleGroups.covariates.length > 0 && (
                        <div
                          data-slot="slot-covariates"
                          className={cn(
                            "rounded-lg border p-2.5 text-xs transition-all",
                            isSettled || landedIds.has("covariates")
                              ? "border-border/70 bg-background/80"
                              : "border-border/60 border-dashed bg-background/30",
                          )}
                        >
                          {isSettled || landedIds.has("covariates") ? (
                            <motion.div
                              initial={reducedMotion || isSettled ? false : { opacity: 0, scale: 0.95 }}
                              animate={{ opacity: 1, scale: 1 }}
                              className="flex flex-col gap-1"
                            >
                              <span
                                className={cn(
                                  "w-fit rounded-full px-1.5 py-px font-medium text-[10px]",
                                  roleBadgeStyle("covariate"),
                                )}
                              >
                                Covariates
                              </span>
                              <b className="truncate font-semibold text-[11.5px] text-foreground">
                                {roleGroups.covariates.flatMap((c) => (c.col ? [c.col] : [])).length ||
                                  roleGroups.covariates.length}{" "}
                                {(roleGroups.covariates.flatMap((c) => (c.col ? [c.col] : [])).length ||
                                  roleGroups.covariates.length) === 1
                                  ? "column"
                                  : "columns"}
                              </b>
                              <span className="line-clamp-1 text-[10.5px] text-muted-foreground">
                                Candidate predictors
                              </span>
                            </motion.div>
                          ) : (
                            <Bone active={false} className="h-8 w-full" />
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* SECTION 2: Dataset Overview & Holdout Split */}
              <div
                data-cursor="dc-sec-profile"
                data-slot="slot-profile"
                className={cn(
                  "flex flex-col gap-2.5 rounded-lg border-border/60 border-b pb-3.5 transition-all duration-300",
                  (activeAuditStep?.id === "audit-profile" || highlightedAnchor === "dc-sec-profile") &&
                    "-mx-2 bg-indigo-500/8 px-2 pt-1.5 ring-1 ring-indigo-500/30",
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[11px] text-muted-foreground uppercase tracking-wide">
                    2 · Dataset & holdout split
                  </span>
                  {auditFlags.profileAudited && (
                    <motion.span
                      initial={reducedMotion || isSettled ? false : { scale: 0.85, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 font-medium text-[10.5px] text-emerald-700 dark:text-emerald-300"
                    >
                      <Check className="size-2.5" strokeWidth={2.75} />
                      Verified
                    </motion.span>
                  )}
                </div>

                {isSettled || landedIds.has("profile") ? (
                  <motion.div
                    initial={reducedMotion || isSettled ? false : { opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex flex-col gap-2.5"
                  >
                    <p className="font-semibold text-base text-foreground">{title}</p>
                    {description && (
                      <p className="break-words text-muted-foreground text-xs leading-relaxed">{description}</p>
                    )}
                    {facts.length > 0 && (
                      <dl className="grid min-w-0 grid-cols-2 gap-3">
                        {facts.map(([label, value]) => (
                          <div key={label} className="min-w-0">
                            <dt className="text-muted-foreground text-[11px]">{label}</dt>
                            <dd className="break-words font-medium text-xs">{value}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    {expPct !== null && confPct !== null && (
                      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
                        <span className="bg-teal-500" style={{ width: `${expPct}%` }} />
                        <span className="bg-violet-500" style={{ width: `${confPct}%` }} />
                        {reservePct > 0 && (
                          <span className="bg-muted-foreground/40" style={{ width: `${reservePct}%` }} />
                        )}
                      </div>
                    )}
                  </motion.div>
                ) : (
                  <div className="rounded-md border border-border/70 border-dashed px-3 py-3 text-muted-foreground text-xs">
                    Waiting for dataset profile & sealed split…
                  </div>
                )}
              </div>

              {/* SECTION 3: Role-Bound Column Dictionary */}
              {rows.length > 0 && (
                <div
                  data-cursor="dc-sec-dict"
                  data-slot="slot-dictionary"
                  className={cn(
                    "flex flex-col gap-2 rounded-lg transition-all duration-300",
                    (activeAuditStep?.id === "audit-dict" || highlightedAnchor === "dc-sec-dict") &&
                      "-mx-2 bg-indigo-500/8 px-2 py-1.5 ring-1 ring-indigo-500/30",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[11px] text-muted-foreground uppercase tracking-wide">
                      3 · Column dictionary ({rows.length})
                    </span>
                    {auditFlags.dictAudited && (
                      <motion.span
                        initial={reducedMotion || isSettled ? false : { scale: 0.85, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 font-medium text-[10.5px] text-emerald-700 dark:text-emerald-300"
                      >
                        <Check className="size-2.5" strokeWidth={2.75} />
                        {rows.length}/{rows.length} audited
                      </motion.span>
                    )}
                  </div>

                  {isSettled || landedIds.has("dictionary") ? (
                    <motion.ul
                      initial={reducedMotion || isSettled ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="divide-y divide-border/50 rounded-lg border border-border/60 bg-background/70"
                    >
                      {rows.map((row, idx) => (
                        <li key={`${row.name}-${idx}`} className="flex flex-col gap-1 px-3 py-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium font-mono text-foreground">{row.name}</span>
                              {row.role && (
                                <span
                                  className={cn(
                                    "rounded-full px-1.5 py-px font-medium text-[10px]",
                                    roleBadgeStyle(row.role),
                                  )}
                                >
                                  {words(row.role)}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {row.unit && <span className="text-[11px] text-muted-foreground">{row.unit}</span>}
                              {row.source && <Signal tone="info">{humanProvenance(row.source)}</Signal>}
                            </div>
                          </div>
                          {row.meaning && <p className="text-muted-foreground leading-relaxed">{row.meaning}</p>}
                        </li>
                      ))}
                    </motion.ul>
                  ) : (
                    <div className="rounded-md border border-border/70 border-dashed px-3 py-3 text-muted-foreground text-xs">
                      Waiting for {rows.length} column specifications…
                    </div>
                  )}
                </div>
              )}

              {/* SECTION 4: Recorded Caveats */}
              {caveats.length > 0 && (
                <div
                  data-cursor="dc-sec-caveats"
                  data-slot="slot-caveats"
                  className={cn(
                    "flex flex-col gap-1.5 rounded-lg border-border/60 border-t pt-3 transition-all duration-300",
                    (activeAuditStep?.id === "audit-caveats" || highlightedAnchor === "dc-sec-caveats") &&
                      "-mx-2 bg-indigo-500/8 px-2 pb-1.5 ring-1 ring-indigo-500/30",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[11px] text-muted-foreground uppercase tracking-wide">
                      4 · Recorded caveats ({caveats.length})
                    </span>
                    {auditFlags.caveatsAudited && (
                      <motion.span
                        initial={reducedMotion || isSettled ? false : { scale: 0.85, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 font-medium text-[10.5px] text-emerald-700 dark:text-emerald-300"
                      >
                        <Check className="size-2.5" strokeWidth={2.75} />
                        Checked
                      </motion.span>
                    )}
                  </div>

                  {isSettled || landedIds.has("caveats") ? (
                    <motion.ul
                      initial={reducedMotion || isSettled ? false : { opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="list-disc space-y-1 pl-4 text-muted-foreground text-xs leading-relaxed"
                    >
                      {caveats.map((item) => (
                        <li key={item} className="break-words">
                          {item}
                        </li>
                      ))}
                    </motion.ul>
                  ) : (
                    <div className="rounded-md border border-border/70 border-dashed px-3 py-2.5 text-muted-foreground text-xs">
                      Waiting for recorded limitations…
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogContent className="flex max-h-[88vh] w-[min(94vw,68rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
          <DialogHeader className="shrink-0 border-b px-5 py-4 pr-12 sm:px-6">
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle>Reviewed Data Card</DialogTitle>
              <Signal tone="info">Primary</Signal>
              <span className="font-mono text-muted-foreground text-xs">v1</span>
            </div>
            <DialogDescription className="text-xs">
              The full Data Card document and column dictionary handed off to Hypothesis.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
            <FullDataCardModalContent
              title={title}
              description={description}
              question={question}
              facts={facts}
              rows={rows}
              caveats={caveats}
              codebook={codebook}
            />
          </div>
          <DialogFooter className="mx-0 mb-0 shrink-0 border-t bg-muted/40 px-5 py-3 sm:px-6">
            <Button type="button" variant="outline" size="sm" onClick={() => setExpanded(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
