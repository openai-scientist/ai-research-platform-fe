"use client";

import { useMemo, useState } from "react";

import { cn } from "cn";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FileArchive,
  FileCode2,
  Info,
  Lock,
  Rocket,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useApiQuery } from "@/hooks/use-api";
import { dswRootKey, useDswWorkingRevisionQuery } from "@/hooks/use-dsw-workflow";
import {
  dswHandoff,
  formatReadinessLevelLabel,
  type HandedConstraint,
  type StudioLimitationItem,
} from "@/lib/api/services/dsw";

import { findingWords } from "../../../../../_components/finding-words";
import { WorkspaceAskButton } from "../../../workspace-ask";
import { currentHandoffForVersion, deriveReadinessView, openReason } from "../../readiness-model";
import { SplitBasis } from "../../split-basis";
import { stripInternalIdsFromCopy } from "../../timeline-reducer";
import { versionLabel } from "../../workflow/phase-5-treat/treat-model";
import {
  limitsBesideVerification,
  UNIT_UNKNOWN_TITLE,
  unlistedNotes,
  viewLimitations,
} from "../../workflow/phase-7-verify/verify-model";
import { formatConstraintValue } from "../../workflow/phase-8-handoff/handoff-helpers";
import { PurposeViewsCard } from "../../workflow/phase-8-handoff/purpose-views-card";
import { useSealCounts } from "../../workspace-adapter";
import { plainCheckName } from "../check-names";
import { DswLiveActionStrip, DswLiveScanBeam } from "../dsw-live-blueprints";
import type { LiveAgentChoreography } from "../live-agent-choreography";
import { readinessCheckName, readinessGap } from "../readiness-names";
import { StoryNarratorBar, StoryReplayButton, useGuidedStory } from "../result-story";
import type { DataSheetWorkspaceController } from "../use-data-sheet-workspace";
import { HandoffSummary, type HandoffSummaryInput, handoffSummary } from "./handoff-summary";
import { formatMaybeInt, SceneDetailDialog } from "./scene-shared";

type HandoffTab = "guardrails" | "limitations" | "columns" | "questions";

const SILENT_CODES = [
  "DATA_REFUSED",
  "NOT_SEALED",
  "DATASET_FILE_MISSING",
  "PARENT_UNREADABLE",
  "NOT_FOUND",
  "FORBIDDEN",
  "WORKSPACE_NOT_OPENED",
] as const;

const CONSTRAINT_LABELS: Record<string, string> = {
  outcome: "Prediction target",
  forbidden_column: "Excluded from prediction",
  forbidden_predictor: "Excluded from prediction",
  split_by_group: "Split by group",
  group_unit: "Group split unit",
  keep_row_order: "Time order",
  time_index: "Time index",
  time_order: "Time order",
  no_shuffle: "No row shuffling",
  sealed_part: "Reserved data",
  exploratory_only: "Exploratory only",
  identifier: "Record identifier",
  weights: "Sampling weights",
  learn_in_fold: "Fit inside each fold",
};

const CHECK_SUBTITLE_LABELS: Record<string, string> = {
  mcd: "Robust covariance outlier check",
  isolation_forest: "Isolation forest anomaly check",
  sorted_by_outcome: "Row ordering check",
  key_candidates: "Unique key candidate check",
  exact_duplicates: "Duplicate row check",
  out_of_range: "Range bounds check",
  missing_word: "Missing-value token check",
};

function humanizeKey(raw: string): string {
  return (
    CONSTRAINT_LABELS[raw] ??
    CHECK_SUBTITLE_LABELS[raw] ??
    raw
      .replaceAll("_", " ")
      .replace(/^\w/, (c) => c.toUpperCase())
      .trim()
  );
}

interface ParsedLimitationRow {
  key: string;
  source: string;
  sourceLabel: string;
  title: string;
  note: string | null;
  columns: string[];
  code?: string | null;
}

function parseLimitationEntry(item: StudioLimitationItem, index: number): ParsedLimitationRow {
  const source = item.source || "verification";
  const srcLabel =
    source === "verification"
      ? "Verification"
      : source === "critique"
        ? "Critique"
        : source.replace(/^\w/, (c) => c.toUpperCase());
  const detail = item.detail;

  if (typeof detail === "string" && detail.trim()) {
    return {
      key: `${source}-${index}`,
      source,
      sourceLabel: srcLabel,
      title: findingWords(detail.trim()),
      note: null,
      columns: [],
    };
  }

  if (detail && typeof detail === "object" && !Array.isArray(detail)) {
    const rec = detail as Record<string, unknown>;
    const rawCols = Array.isArray(rec.columns) ? rec.columns.map((c) => String(c)).filter(Boolean) : [];
    const rawCheck = typeof rec.check === "string" ? rec.check : null;
    const notRechecked = Boolean(rec.note);

    if (rec.kind === "finding" || rec.kind === "coverage" || rec.kind === "limitation") {
      const parsed = viewLimitations([rec])[0];
      if (parsed) {
        // a limitation comes in words, and may name a column as it is written
        const cleanTitle =
          rec.kind === "limitation"
            ? parsed.title
            : (rec.kind === "finding" && rawCheck ? plainCheckName(rawCheck) : parsed.title)
                .replace(/\s+left unresolved$/i, "")
                .replaceAll("_", " ")
                .trim()
                .replace(/^\w/, (c) => c.toUpperCase());
        const checkText =
          rawCheck && rec.kind !== "finding" ? (CHECK_SUBTITLE_LABELS[rawCheck] ?? humanizeKey(rawCheck)) : null;
        const noteParts = [
          parsed.reason,
          checkText && checkText.toLowerCase() !== cleanTitle.toLowerCase() ? checkText : null,
          notRechecked ? "Not checked again after cleaning" : null,
        ].filter(Boolean);
        return {
          key: `${source}-${parsed.key}-${index}`,
          source,
          sourceLabel: srcLabel,
          title: cleanTitle || "Recorded limitation",
          note: noteParts.length > 0 ? noteParts.join(" · ") : null,
          columns: rawCols,
          code: parsed.code,
        };
      }
    }

    const text = rec.text ?? rec.message ?? rec.reason ?? rec.summary ?? rec.label;
    if (typeof text === "string" && text.trim()) {
      return {
        key: `${source}-${index}`,
        source,
        sourceLabel: srcLabel,
        title: text.trim(),
        note: null,
        columns: rawCols,
      };
    }
  }

  return {
    key: `${source}-${index}`,
    source,
    sourceLabel: srcLabel,
    title: "Recorded limitation",
    note: null,
    columns: [],
  };
}

function describeRule(c: HandedConstraint) {
  const original = stripInternalIdsFromCopy(c.rule || "");
  const label = CONSTRAINT_LABELS[c.kind] ?? humanizeKey(c.kind);
  if (c.kind === "outcome") return { label, rule: "The value this study aims to explain or predict." };
  if (c.kind === "split_by_group" || c.kind === "group_unit") {
    return { label, rule: "Rows with the same value belong together: keep them on one side of every split." };
  }
  if (c.kind === "sealed_part") return { label, rule: "Use these rows only once, for the final test." };
  if (c.kind === "time_index" && /^the time of each row: order by it, and validate on later times/i.test(original)) {
    return { label: "Date or time", rule: "Use this column to put records in time order." };
  }
  if (/^do not shuffle the rows[;:] validate on later rows only\.?$/i.test(original)) {
    return { label, rule: "Keep rows in time order. Validate only on later records." };
  }
  if (c.kind === "forbidden_column" || c.kind === "forbidden_predictor") {
    if (/names the case|^identifier$/i.test(original)) {
      return { label: "Identifier", rule: "This identifies a record. Exclude it from prediction." };
    }
    if (/known only after the outcome/i.test(original)) {
      return { label, rule: "These values are unavailable at prediction time." };
    }
  }
  return { label, rule: original || label };
}

function summarizeConstraints(list: readonly HandedConstraint[]) {
  const merged = new Map<
    string,
    {
      key: string;
      kind: string;
      label: string;
      columns: string[];
      rule: string;
      notes: Set<string>;
      binding: boolean;
    }
  >();
  for (const c of list) {
    const { label, rule } = describeRule(c);
    const machineOnly = c.kind === "split_by_group" || c.kind === "group_unit" || c.kind === "sealed_part";
    const val = stripInternalIdsFromCopy(machineOnly ? "" : (formatConstraintValue(c.value) ?? ""))
      .split(" · ")
      .filter((part) => part && !part.endsWith(":") && !c.rule?.includes(part.replace(/^why: /, "")))
      .join(" · ");
    const isExclusion = c.kind === "forbidden_column" || c.kind === "forbidden_predictor";
    const key = `${c.kind}::${c.binding ? "1" : "0"}::${rule}::${isExclusion ? "" : val}`;
    const note = val.replace(/^reason: /i, "");
    let group = merged.get(key);
    if (!group) {
      group = { key, kind: c.kind, label, columns: [], rule, notes: new Set(), binding: c.binding };
      merged.set(key, group);
    }
    for (const col of c.columns) {
      if (!group.columns.includes(col)) group.columns.push(col);
    }
    if (note) group.notes.add(note);
  }
  return Array.from(merged.values());
}

function formatColList(columns: readonly string[]): string {
  if (columns.length === 0) return "Entire table";
  return columns.join(", ");
}

function HandoffHint({ text, label }: { text: string; label: string }) {
  const [pinned, setPinned] = useState(false);
  const contentClass =
    "max-h-[50dvh] max-w-[min(24rem,calc(100vw-2rem))] overflow-y-auto text-[13px] leading-5 [overflow-wrap:anywhere]";

  return (
    <Popover open={pinned} onOpenChange={setPinned}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={label}
              className="cursor-pointer text-teal-700 dark:text-teal-400"
            >
              <Info aria-hidden />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        {!pinned && (
          <TooltipContent sideOffset={5} collisionPadding={12} className={contentClass}>
            {text}
          </TooltipContent>
        )}
      </Tooltip>
      <PopoverContent
        aria-label={label}
        collisionPadding={12}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        className={cn("w-96 p-3", contentClass)}
      >
        {text}
      </PopoverContent>
    </Popover>
  );
}

export function HandoffScene({
  controller,
  liveAgent,
  onInspectColumnInTable,
}: {
  controller: DataSheetWorkspaceController;
  liveAgent?: LiveAgentChoreography;
  onInspectColumnInTable?: (column: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<HandoffTab>("guardrails");
  const [readinessDialogOpen, setReadinessDialogOpen] = useState(false);

  const {
    projectId,
    workspaceId,
    datasetInfo,
    canWrite,
    checked,
    progress,
    handoff: snapshot,
    handoffLoading,
    resultSchema: schema,
    dictionary,
    forbiddenColumns,
    declaredOutcome,
    activeDatasetName,
    onSelectPhase,
    setInspector,
    studioSummary,
    recordedLinks,
    totalRows,
    headVersion,
    sortedSteps,
  } = controller;

  const reviewSummary = studioSummary?.review ?? null;
  const published =
    controller.hasPublished ||
    (reviewSummary?.publication.published ?? progress.phases?.find((p) => p.key === "handoff")?.published === true);

  const workingRevision = useDswWorkingRevisionQuery({
    projectId,
    workspaceId,
    datasetId: datasetInfo?.datasetId,
    versionId: datasetInfo?.versionId,
    enabled: Boolean(checked && projectId),
  });
  const revisionNumber = workingRevision.revisionNumber;
  const activeRunId = workingRevision.runId;

  const previewQuery = useApiQuery(
    [...dswRootKey(projectId, workspaceId), "publish-preview", activeRunId ?? "default", revisionNumber ?? 0],
    async (signal) =>
      (await dswHandoff.getPublishPreview(projectId, workspaceId, revisionNumber ?? 1, signal, activeRunId)).data,
    {
      enabled: Boolean(checked && revisionNumber !== null),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );

  const provenanceVersion = reviewSummary?.provenance.clean_version ?? progress.clean_version;
  const handoff = currentHandoffForVersion(snapshot, provenanceVersion);
  const readiness = progress.readiness ?? handoff?.readiness;
  const verification = progress.verification ?? handoff?.verification;

  const constraints = useMemo(
    () =>
      reviewSummary && reviewSummary.safeguards.constraints.length > 0
        ? reviewSummary.safeguards.constraints
        : (progress.constraints ?? handoff?.constraints ?? []),
    [reviewSummary, progress.constraints, handoff?.constraints],
  );
  const groupedConstraints = useMemo(() => summarizeConstraints(constraints), [constraints]);
  const hasMixedConstraintLevels = useMemo(
    () => groupedConstraints.some((c) => c.binding) && groupedConstraints.some((c) => !c.binding),
    [groupedConstraints],
  );

  const readinessView = useMemo(() => deriveReadinessView(readiness), [readiness]);
  const reviewReadinessCounts = reviewSummary?.readiness.assessed ? reviewSummary.readiness.counts : null;
  const metConditions = reviewReadinessCounts ? reviewReadinessCounts.passed : readinessView.metCount;
  const availableConditions = reviewReadinessCounts ? reviewReadinessCounts.available : readinessView.conditions.length;
  const blockedConditions = reviewReadinessCounts
    ? reviewReadinessCounts.blocked
    : Math.max(0, availableConditions - metConditions);
  const readinessLabel = reviewSummary
    ? formatReadinessLevelLabel(reviewSummary.readiness.level, reviewSummary.readiness.assessed)
    : readinessView.label;

  const sealCountsFromApi = useSealCounts(projectId, workspaceId, controller.sealed ? datasetInfo?.versionId : null);
  const holdoutSplit = useMemo((): (NonNullable<HandoffSummaryInput["split"]> & { explorePct: number }) | null => {
    if (controller.publishedSplit) return controller.publishedSplit;
    if (sealCountsFromApi && sealCountsFromApi.exploration + sealCountsFromApi.confirmation > 0) {
      const sum = sealCountsFromApi.exploration + sealCountsFromApi.confirmation;
      return {
        exploration: sealCountsFromApi.exploration,
        confirmation: sealCountsFromApi.confirmation,
        explorePct: Math.round((sealCountsFromApi.exploration / sum) * 100),
      };
    }
    if (controller.sealed && !controller.exploratoryOnly && totalRows > 0) {
      const sealCond = readinessView.conditions.find((c) => c.name === "confirmatory_seal");
      const sealConstraint = constraints.find((c) => c.kind === "sealed_part");
      const text = [sealCond?.why, sealConstraint?.rule].filter(Boolean).join(" ");
      const rowsMatch = text.match(/(\d[\d,]*)\s+rows?\s+(?:kept|held|sealed|confirmatory)/i);
      if (rowsMatch) {
        const confRows = Number(rowsMatch[1].replaceAll(",", ""));
        if (Number.isFinite(confRows) && confRows > 0 && confRows < totalRows) {
          const expRows = totalRows - confRows;
          return {
            exploration: expRows,
            confirmation: confRows,
            explorePct: Math.round((expRows / totalRows) * 100),
          };
        }
      }
    }
    return null;
  }, [
    controller.publishedSplit,
    sealCountsFromApi,
    controller.sealed,
    controller.exploratoryOnly,
    totalRows,
    readinessView.conditions,
    constraints,
  ]);

  const identifiers = useMemo(
    () =>
      new Set([
        ...controller.identifiers,
        ...(recordedLinks?.notCompared ?? []).filter((item) => item.reason === "identifier").map((item) => item.column),
      ]),
    [recordedLinks?.notCompared, controller.identifiers],
  );

  const columnRoles = useMemo(() => {
    const names =
      schema && schema.columns.length > 0
        ? schema.columns.map((c) => c.name)
        : controller.sheetData.headers.map((h) => h.name);
    const forbiddenSet = new Set(forbiddenColumns);
    const meaningMap = new Map((dictionary?.columns ?? []).map((m) => [m.column, m]));
    const timeCols = new Set(
      constraints
        .filter((c) => c.kind === "time_index" || c.kind === "keep_row_order" || c.kind === "time_order")
        .flatMap((c) => c.columns),
    );

    return names.map((name) => {
      const meaning = meaningMap.get(name);
      if (forbiddenSet.has(name)) {
        return {
          name,
          kind: "blocked" as const,
          label: "Excluded",
          note: meaning?.meaning ?? "Excluded from prediction",
        };
      }
      if (declaredOutcome && name === declaredOutcome) {
        return { name, kind: "target" as const, label: "Target", note: meaning?.meaning ?? "Declared outcome column" };
      }
      if (timeCols.has(name) || meaning?.role === "time") {
        return { name, kind: "time" as const, label: "Time index", note: meaning?.meaning ?? "Chronological ordering" };
      }
      if (identifiers.has(name)) {
        return {
          name,
          kind: "identifier" as const,
          label: "Identifier",
          note: meaning?.meaning ?? "Names a record, so it predicts nothing",
        };
      }
      return { name, kind: "predictor" as const, label: "Predictor", note: meaning?.meaning ?? "Eligible predictor" };
    });
  }, [
    schema,
    controller.sheetData.headers,
    forbiddenColumns,
    dictionary?.columns,
    constraints,
    declaredOutcome,
    identifiers,
  ]);

  const timeIndexCol = useMemo(() => columnRoles.find((c) => c.kind === "time")?.name ?? null, [columnRoles]);
  const allowedCount = useMemo(
    () => columnRoles.filter((c) => c.kind === "predictor" || c.kind === "time").length,
    [columnRoles],
  );

  const verifiedLimitations = useMemo<ParsedLimitationRow[]>(() => {
    const summaryItems = reviewSummary?.limitations.items ?? [];
    if (summaryItems.length > 0) {
      return summaryItems.map((item, idx) => parseLimitationEntry(item, idx));
    }
    return viewLimitations(verification?.limitations ?? []).map((lv, idx) => ({
      key: `${lv.key}-${idx}`,
      source: "verification",
      sourceLabel: "Verification",
      title:
        lv.kind === "limitation"
          ? lv.title
          : lv.title
              .replace(/\s+left unresolved$/i, "")
              .replaceAll("_", " ")
              .replace(/^\w/, (c) => c.toUpperCase()),
      note: lv.kind === "limitation" ? (lv.reason ?? null) : lv.detail,
      columns: [],
      code: lv.code,
    }));
  }, [reviewSummary?.limitations.items, verification?.limitations]);

  const parsedLimitations = useMemo<ParsedLimitationRow[]>(() => {
    const items = reviewSummary?.limitations.items ?? [];
    const told =
      items.length > 0
        ? items.map(({ detail }) =>
            detail && typeof detail === "object" ? (detail as Record<string, unknown>) : { text: detail },
          )
        : (verification?.limitations ?? []);
    const beside = limitsBesideVerification(previewQuery.data?.limitations ?? [], told, published);
    return [
      ...verifiedLimitations,
      ...beside.map(({ key, text }) => ({
        key,
        source: "publish",
        sourceLabel: "Publish",
        title: findingWords(text).replace(/^\w/, (c) => c.toUpperCase()),
        note: null,
        columns: [],
      })),
    ];
  }, [
    reviewSummary?.limitations.items,
    verification?.limitations,
    verifiedLimitations,
    previewQuery.data?.limitations,
    published,
  ]);

  const totalLimitations =
    (reviewSummary?.limitations.total ?? verifiedLimitations.length) +
    (parsedLimitations.length - verifiedLimitations.length);
  const otherNotes = unlistedNotes(reviewSummary?.readiness.scoped ?? [], parsedLimitations);

  const approvedStepsCount =
    studioSummary?.treat.steps.filter((s) => s.state === "approved").length ??
    sortedSteps.filter((s) => s.state === "approved").length;

  // the card is about the cleaned table, not the file it came from
  const cleanRows = handoff?.clean_version?.rows ?? totalRows;
  const cleanVersionText = handoff?.clean_version
    ? `Clean v${handoff.clean_version.number}`
    : reviewSummary?.provenance.clean_version
      ? "Clean copy"
      : headVersion
        ? `Clean ${versionLabel(headVersion)}`
        : "Working copy";

  const integrityErrors = previewQuery.data?.integrity_errors ?? [];
  const candidateQuestions = handoff?.candidate_questions ?? [];
  const viewsCount = handoff?.views?.length ?? 0;

  const tabs: Array<{ id: HandoffTab; label: string; count: number }> = [
    { id: "guardrails", label: "Usage rules", count: groupedConstraints.length },
    { id: "limitations", label: "Limitations", count: totalLimitations },
    { id: "columns", label: "Columns", count: columnRoles.length },
    ...(candidateQuestions.length > 0 || viewsCount > 0
      ? [{ id: "questions" as const, label: "Handoff", count: candidateQuestions.length + viewsCount }]
      : []),
  ];

  const tierProgress = useMemo(() => {
    const labelFor = (lvl: string) => {
      const lower = lvl.toLowerCase();
      if (lower.startsWith("explor")) return "Exploration";
      if (lower.startsWith("analy")) return "Analysis";
      if (lower.startsWith("confirm")) return "Confirm";
      return lvl.replace(/^\w/, (c) => c.toUpperCase());
    };
    if (reviewSummary && reviewSummary.readiness.tiers.length > 0) {
      return reviewSummary.readiness.tiers.map((t) => ({
        key: t.level,
        label: labelFor(t.level),
        passed: t.counts.passed,
        available: t.counts.available,
      }));
    }
    return readinessView.levels.map((lvl) => ({
      key: lvl.level,
      label: labelFor(lvl.level),
      passed: lvl.conditions.filter((c) => c.holds).length,
      available: lvl.conditions.length,
    }));
  }, [reviewSummary, readinessView.levels]);

  const readinessCircumference = 2 * Math.PI * 40;
  const readinessRatio = availableConditions > 0 ? Math.min(1, metConditions / availableConditions) : 0;
  const readinessDash = readinessCircumference * readinessRatio;
  const isReadyConfirmation =
    (reviewSummary?.readiness.level ?? readinessView.status) === "confirmation" && !holdoutSplit?.opened;

  const showHoldoutBand = Boolean(holdoutSplit ?? (controller.sealed && !controller.exploratoryOnly));
  const analysis = tierProgress.find((tier) => tier.key.toLowerCase().startsWith("analy"));
  const analysisPending = analysis ? Math.max(0, analysis.available - analysis.passed) : 0;
  const explorationOnly = reviewSummary?.readiness.assessed
    ? reviewSummary.readiness.level?.toLowerCase().startsWith("explor")
    : readinessView.status === "exploration";
  const statedReadiness = explorationOnly || holdoutSplit?.opened ? "Ready for exploration" : readinessLabel;
  const hasBlockedCols = forbiddenColumns.length > 0;
  const blockedChecks = (reviewSummary?.readiness.tiers ?? [])
    .flatMap((tier) => tier.checks)
    .filter((check) => check.status === "blocked");
  const unitOpen = blockedChecks.some((check) => check.name === "unit_known");
  const leftOpen = parsedLimitations.find((item) => item.code === "phase_exit_unmet")?.title;
  const summary = handoffSummary({
    level: reviewSummary?.readiness.assessed
      ? (reviewSummary.readiness.level?.toLowerCase() ?? null)
      : readinessView.status,
    split: holdoutSplit,
    totalRows,
    outcome: declaredOutcome ?? null,
    inputs: columnRoles
      .filter((c) => c.kind === "predictor" || (c.kind === "time" && !identifiers.has(c.name)))
      .map((c) => c.name),
    linked: (recordedLinks?.links ?? []).filter((link) => link.linked).map((link) => link.column),
    rules: groupedConstraints,
    // a step left open: what is open says more than that it is
    notPassed: blockedChecks.map((check) =>
      check.name === "phase_exits_met" && leftOpen ? stripInternalIdsFromCopy(leftOpen) : readinessGap(check.name),
    ),
    // the open check already says it
    limitations: parsedLimitations
      .filter((item) => !(unitOpen && item.title === UNIT_UNKNOWN_TITLE))
      .map((item) => stripInternalIdsFromCopy(item.title)),
  });

  // the rule is about rows still unread: once they were read, it says what is left of them
  const ruleText = (c: { kind: string; rule: string }) =>
    c.kind === "sealed_part" && holdoutSplit?.opened
      ? "These rows were already looked at. They cannot confirm anything new."
      : c.rule;

  const effectiveTab: HandoffTab = tabs.some((t) => t.id === activeTab) ? activeTab : "guardrails";
  const showHandoffBlueprint = Boolean(liveAgent?.working && !published && groupedConstraints.length === 0);

  const sealStages = useMemo(
    () => [
      { id: "explore", label: "Exploration split" },
      ...(declaredOutcome ? [{ id: "target", label: "Prediction target" }] : []),
      ...(hasBlockedCols ? [{ id: "leakage", label: "Leakage exclusions" }] : []),
      ...(showHoldoutBand ? [{ id: "holdout", label: "Reserved holdout" }] : []),
    ],
    [declaredOutcome, hasBlockedCols, showHoldoutBand],
  );
  const sealStageIdx = useMemo(() => new Map(sealStages.map((s, i) => [s.id, i])), [sealStages]);

  const guided = useGuidedStory({
    scopeKey: `${controller.activeRunId ?? "run"}:handoff`,
    total: sealStages.length,
    beatsPerItem: 1,
    beatMs: 750,
    isLive: Boolean(controller.story.live || liveAgent?.working) && !showHandoffBlueprint && sealStages.length > 0,
    reducedMotion: controller.reducedMotion,
    signature: `handoff:${published ? "pub" : "draft"}:${metConditions}/${availableConditions}`,
    scrollBlock: "nearest",
  });
  const activeSealStage = guided.playing ? (sealStages[guided.activeIndex] ?? null) : null;
  const bindStage = (id: string) => {
    const idx = sealStageIdx.get(id);
    return idx !== undefined ? guided.bindItem(idx) : undefined;
  };
  const stageClass = (id: string) => {
    const idx = sealStageIdx.get(id);
    if (idx === undefined || !guided.playing) return "";
    const st = guided.itemState(idx);
    if (st === "waiting") return "opacity-30";
    if (st === "active") return "ring-2 ring-sky-500/50 scale-[1.01]";
    return "";
  };

  if (published && !progress.clean_version) {
    const datasheet = studioSummary?.brief?.datasheet;
    return (
      <section className="space-y-3 rounded-xl border bg-card p-5 text-sm" aria-label="Published handoff">
        <h3 className="font-semibold">Published dataset</h3>
        {typeof datasheet?.intended_uses === "string" && <p>{datasheet.intended_uses}</p>}
        {typeof datasheet?.unit_of_observation === "string" && <p>{datasheet.unit_of_observation}</p>}
        <p className="text-muted-foreground">
          The working table is unavailable for this completed run. Open Handoffs in Data preparation to inspect the
          published package.
        </p>
      </section>
    );
  }

  return (
    <article data-dsw-waiting={showHandoffBlueprint} className="@container relative flex w-full min-w-0 flex-col gap-4">
      {liveAgent?.working && <DswLiveActionStrip choreography={liveAgent} reducedMotion={controller.reducedMotion} />}

      {!showHandoffBlueprint && <HandoffSummary {...summary} />}

      {/* 1. Unified Release Passport Card (ZERO duplication — replaces separate KPI row + giant anatomy box) */}
      <section
        data-dsw-reveal="summary"
        aria-label="Handoff package summary"
        className={cn(
          "relative overflow-hidden rounded-xl border border-border/80 bg-card",
          liveAgent?.working && "border-sky-500/40 ring-1 ring-sky-500/15",
        )}
      >
        {liveAgent?.working && <DswLiveScanBeam actor={liveAgent.actor} reducedMotion={controller.reducedMotion} />}
        {/* Top bar: Dataset title + Version + Publish status + Download/Publish actions */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-border/70 border-b px-5 py-3.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h3 className="font-(family-name:--font-lora) font-normal text-[19px] text-foreground leading-snug">
              {activeDatasetName}
            </h3>
            <span className="font-mono text-muted-foreground text-xs">{cleanVersionText}</span>
            <Badge
              variant="outline"
              className={cn(
                "h-5 px-2 text-[10.5px]",
                published
                  ? "border-teal-600/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                  : "border-border bg-secondary/75 text-foreground/80",
              )}
            >
              {published ? "Published" : "Draft"}
            </Badge>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            {revisionNumber !== null ? (
              <>
                <Button asChild size="xs" variant="outline" className="h-7.5 whitespace-nowrap">
                  <a
                    href={dswHandoff.notebookDownloadUrl(projectId, workspaceId, revisionNumber, activeRunId)}
                    download
                  >
                    <FileCode2 data-icon="inline-start" className="size-3.5" />
                    Notebook
                    <Download data-icon="inline-end" className="size-3" />
                  </a>
                </Button>
                <Button asChild size="xs" variant="outline" className="h-7.5 whitespace-nowrap">
                  <a
                    href={dswHandoff.reviewPackDownloadUrl(projectId, workspaceId, revisionNumber, activeRunId)}
                    download
                  >
                    <FileArchive data-icon="inline-start" className="size-3.5" />
                    Review pack
                    <Download data-icon="inline-end" className="size-3" />
                  </a>
                </Button>
                {canWrite &&
                  (progress.publication_review?.code || previewQuery.data?.publication_review?.code ? (
                    <Button type="button" size="xs" variant="outline" onClick={() => onSelectPhase("verify")}>
                      Review in Step 8
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="xs"
                      disabled={
                        (!published && !progress.phases.some((phase) => phase.key === "handoff" && phase.current)) ||
                        !previewQuery.isSuccess ||
                        previewQuery.isFetching ||
                        previewQuery.data?.publication_review?.code !== null
                      }
                      className="h-7.5 whitespace-nowrap"
                      onClick={() => setInspector({ kind: "handoff_publish" })}
                    >
                      <Rocket data-icon="inline-start" className="size-3.5" />
                      {published ? "Publish new version" : "Publish version"}
                    </Button>
                  ))}
              </>
            ) : (
              checked &&
              !workingRevision.isPending && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="h-7.5 whitespace-nowrap"
                  onClick={() => onSelectPhase("treat")}
                >
                  {workingRevision.isFetching ? "Checking revisions…" : "Review cleaning steps"}
                  <ArrowRight data-icon="inline-end" className="size-3" />
                </Button>
              )
            )}
          </div>
        </header>

        {/* Readiness and dataset overview */}
        <div className="grid grid-cols-1 divide-y divide-border/70 @2xl:grid-cols-[15.5rem_1fr] @2xl:divide-x @2xl:divide-y-0">
          {/* Left: Radial Readiness Gauge + 3-tier progress bars */}
          <div className="flex flex-col items-center justify-center gap-3 px-5 py-5">
            <button
              type="button"
              disabled={availableConditions === 0}
              onClick={() => setReadinessDialogOpen(true)}
              className={cn(
                "group relative grid place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                availableConditions > 0 ? "cursor-pointer" : "cursor-default",
              )}
              aria-label={
                availableConditions > 0
                  ? `${metConditions} of ${availableConditions} readiness checks passed. Open criteria details.`
                  : "Readiness not assessed"
              }
            >
              <svg width="104" height="104" viewBox="0 0 104 104" aria-hidden="true" className="overflow-visible">
                <circle cx="52" cy="52" r="40" fill="none" strokeWidth="7.5" className="stroke-muted" />
                {availableConditions > 0 && (
                  <circle
                    cx="52"
                    cy="52"
                    r="40"
                    fill="none"
                    strokeWidth="7.5"
                    strokeLinecap="round"
                    data-dsw-ring=""
                    strokeDasharray={`${readinessDash} ${readinessCircumference}`}
                    transform="rotate(-90 52 52)"
                    className="stroke-teal-600 transition-[stroke-dasharray] duration-500 dark:stroke-teal-400"
                  />
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-mono font-bold text-foreground text-lg leading-none tabular-nums">
                  {availableConditions > 0 ? `${metConditions}/${availableConditions}` : "—"}
                </span>
                <span className="mt-1 text-[10px] text-muted-foreground">
                  {availableConditions > 0 ? "passed" : "not assessed"}
                </span>
              </div>
            </button>

            <Badge
              variant="outline"
              className={cn(
                "h-5.5 px-2.5 text-[11px]",
                isReadyConfirmation
                  ? "border-teal-600/35 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                  : blockedConditions > 0
                    ? "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:text-amber-300"
                    : "border-border bg-muted/40 text-muted-foreground",
              )}
            >
              {statedReadiness}
            </Badge>
            {explorationOnly && (
              <p className="text-center text-xs leading-relaxed text-muted-foreground">
                {analysisPending > 0
                  ? `${published ? "Published for exploration only." : "Explore the data now."} ${analysisPending} ${analysisPending === 1 ? "check remains" : "checks remain"} before analysis.`
                  : "Use this version for exploration only."}
              </p>
            )}

            {tierProgress.length > 0 && (
              <div className="flex w-full flex-col gap-1.5 pt-1">
                {tierProgress.map((tier) => {
                  const pct = tier.available > 0 ? Math.round((tier.passed / tier.available) * 100) : 0;
                  return (
                    <div key={tier.key} className="grid grid-cols-[4.75rem_1fr_2rem] items-center gap-2 text-[11px]">
                      <span className="truncate text-muted-foreground">{tier.label}</span>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-teal-600/85 dark:bg-teal-400/85"
                          data-dsw-bar="left"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="text-right font-mono text-[10.5px] text-muted-foreground tabular-nums">
                        {tier.available > 0 ? `${tier.passed}/${tier.available}` : "—"}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {availableConditions > 0 && (
              <button
                type="button"
                onClick={() => setReadinessDialogOpen(true)}
                className="inline-flex cursor-pointer items-center gap-0.5 font-medium text-[11px] text-muted-foreground transition-colors hover:text-foreground"
              >
                View readiness checks
                <ChevronRight className="size-3" aria-hidden />
              </button>
            )}
          </div>

          {/* Dataset overview */}
          <div className="flex min-w-0 flex-col justify-between gap-3.5 px-5 py-5">
            <StoryNarratorBar story={guided} className="-mx-5 -mt-5 mb-1">
              {activeSealStage?.id === "explore" && (
                <>
                  Locking <strong>exploration slice</strong> (
                  {holdoutSplit
                    ? `${formatMaybeInt(holdoutSplit.exploration)} rows`
                    : `${formatMaybeInt(totalRows)} rows`}
                  )
                </>
              )}
              {activeSealStage?.id === "target" && (
                <>
                  Binding prediction target <strong className="font-mono">{declaredOutcome}</strong> with {allowedCount}{" "}
                  allowed inputs
                </>
              )}
              {activeSealStage?.id === "leakage" && (
                <>
                  Blocking <strong>{forbiddenColumns.length} leakage</strong>{" "}
                  {forbiddenColumns.length === 1 ? "column" : "columns"} from downstream prediction
                </>
              )}
              {activeSealStage?.id === "holdout" && (
                <>
                  Sealing <strong>confirmatory holdout</strong> (
                  {holdoutSplit ? `${formatMaybeInt(holdoutSplit.confirmation)} rows` : "reserved rows"}) for final test
                </>
              )}
            </StoryNarratorBar>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <span className="font-heading font-semibold text-foreground text-xs">Dataset overview</span>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatMaybeInt(cleanRows)} rows × {columnRoles.length} columns
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] text-muted-foreground">
                  {[
                    approvedStepsCount > 0
                      ? `${approvedStepsCount} cleaning ${approvedStepsCount === 1 ? "step" : "steps"}`
                      : "Original intake",
                    timeIndexCol ? `Time: ${timeIndexCol}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <StoryReplayButton story={guided} label="Replay seal" />
              </div>
            </div>

            <div
              ref={bindStage("target")}
              className={cn(
                "flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md text-xs transition-all duration-300",
                stageClass("target"),
              )}
            >
              {declaredOutcome && (
                <button
                  type="button"
                  onClick={() =>
                    onInspectColumnInTable ? onInspectColumnInTable(declaredOutcome) : setActiveTab("columns")
                  }
                  className="flex max-w-full cursor-pointer flex-wrap items-center gap-2 text-left hover:underline"
                >
                  Prediction target
                  <span className="rounded-md bg-foreground px-2 py-1 font-medium text-background [overflow-wrap:anywhere]">
                    {declaredOutcome}
                  </span>
                </button>
              )}
              <span className="text-muted-foreground">
                {allowedCount} input {allowedCount === 1 ? "column" : "columns"}
                {timeIndexCol ? " including time" : ""}
              </span>
            </div>
            <div
              data-dsw-reveal="split"
              className={cn("grid flex-1 gap-2", hasBlockedCols && "@3xl:grid-cols-[2fr_1fr]")}
            >
              <div className="flex min-w-0 flex-col gap-2">
                <button
                  ref={bindStage("explore")}
                  type="button"
                  onClick={() => setActiveTab("columns")}
                  className={cn(
                    "flex min-h-24 flex-1 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-teal-600/35 bg-teal-500/10 p-3 text-teal-900 transition-all duration-300 hover:bg-teal-500/15 dark:text-teal-200",
                    stageClass("explore"),
                  )}
                >
                  <span className="font-semibold text-sm tabular-nums">
                    {holdoutSplit
                      ? `${formatMaybeInt(holdoutSplit.exploration)} rows (${holdoutSplit.explorePct}%)`
                      : `${formatMaybeInt(cleanRows)} rows in total`}
                  </span>
                  <span className="text-xs">{holdoutSplit ? "Available for exploration" : "View dataset columns"}</span>
                  <SplitBasis split={holdoutSplit} rows={cleanRows} />
                </button>
                {showHoldoutBand && (
                  <div
                    ref={bindStage("holdout")}
                    className={cn(
                      "ds-stripes flex items-center justify-center gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-center text-amber-900 text-xs transition-all duration-300 dark:text-amber-200",
                      stageClass("holdout"),
                    )}
                  >
                    <Lock className="size-3.5 shrink-0" aria-hidden />
                    <span>
                      {holdoutSplit && (
                        <strong className="font-semibold">
                          {formatMaybeInt(holdoutSplit.confirmation)} rows ({100 - holdoutSplit.explorePct}%) ·{" "}
                        </strong>
                      )}
                      {holdoutSplit?.opened ? "Already read by a test" : "Reserved for final testing"}
                    </span>
                  </div>
                )}
              </div>
              {hasBlockedCols && (
                <button
                  ref={bindStage("leakage")}
                  type="button"
                  onClick={() => setActiveTab("guardrails")}
                  className={cn(
                    "flex min-w-0 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/5 p-3 text-rose-800 text-xs transition-all duration-300 hover:bg-rose-500/10 dark:text-rose-200",
                    stageClass("leakage"),
                  )}
                >
                  <span className="font-semibold">
                    {forbiddenColumns.length} {forbiddenColumns.length === 1 ? "column" : "columns"} excluded from
                    prediction
                  </span>
                  <span className="flex flex-wrap justify-center gap-x-3 gap-y-1 font-mono text-[11px] [overflow-wrap:anywhere]">
                    {forbiddenColumns.map((col) => (
                      <span key={col}>{col}</span>
                    ))}
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium">
                    View usage rules <ChevronRight className="size-3" aria-hidden />
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Clean single-line footer only when verification needs attention or publish checks exist */}
        {(verification?.clean === false || (canWrite && revisionNumber !== null && integrityErrors.length > 0)) && (
          <footer className="flex flex-wrap items-center justify-between gap-2 border-border/70 border-t bg-muted/25 px-5 py-2.5 text-xs">
            <span className="flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
              <ShieldCheck className="size-3.5 shrink-0" aria-hidden />
              <span>
                {verification?.clean === false
                  ? explorationOnly
                    ? "Fine to explore. The open data checks only hold back analysis and testing."
                    : "This version still has unresolved data checks."
                  : `${integrityErrors.length} publication check${integrityErrors.length === 1 ? "" : "s"} need attention.`}
              </span>
            </span>
            <div className="flex items-center gap-1.5">
              {canWrite && revisionNumber !== null && integrityErrors.length > 0 && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="h-6.5 bg-background text-[11px]"
                  onClick={() => {
                    for (const issue of integrityErrors) {
                      toast.error(issue.message || "Review the publication requirements.");
                    }
                  }}
                >
                  Publish checks
                </Button>
              )}
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="h-6.5 gap-1 text-muted-foreground hover:text-foreground"
                onClick={() => onSelectPhase("verify")}
              >
                Review in Step 8
                <ChevronRight data-icon="inline-end" className="size-3" />
              </Button>
            </div>
          </footer>
        )}
      </section>

      {/* 2. Single Tabbed Detail Card (focused view, zero visual overload) */}
      <section
        data-dsw-reveal="details"
        aria-label="Handoff package details"
        className="overflow-hidden rounded-xl border border-border/80 bg-card"
      >
        <div
          role="tablist"
          aria-label="Handoff details sections"
          className="flex flex-wrap items-center gap-1 border-border/70 border-b px-4"
        >
          {tabs.map((tab) => {
            const active = effectiveTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "relative -mb-px inline-flex shrink-0 cursor-pointer items-center gap-1.5 border-b-2 px-3 py-3 text-xs font-medium whitespace-nowrap transition-colors",
                  active
                    ? "border-foreground text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn(
                    "font-mono text-[11px] tabular-nums",
                    active ? "text-foreground/75" : "text-muted-foreground/70",
                  )}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: Guardrails (clean flat 3-column table) */}
        {effectiveTab === "guardrails" && (
          <div>
            {groupedConstraints.length === 0 ? (
              <p className="flex items-center gap-2 px-5 py-8 text-muted-foreground text-xs">
                <Lock className="size-3.5 shrink-0" aria-hidden />
                {handoffLoading ? "Loading usage rules…" : "No usage rules recorded yet."}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <Table className="text-xs @max-2xl:block">
                  <TableHeader className="@max-2xl:sr-only">
                    <TableRow className="border-border/70 bg-muted/25 hover:bg-muted/25">
                      <TableHead className="h-9 w-48 pl-5 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                        Rule
                      </TableHead>
                      <TableHead className="h-9 w-56 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                        Applies to
                      </TableHead>
                      <TableHead className="h-9 pr-5 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                        Description
                      </TableHead>
                      {hasMixedConstraintLevels && (
                        <TableHead className="h-9 w-24 pr-5 text-right font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                          Level
                        </TableHead>
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody className="@max-2xl:block">
                    {groupedConstraints.map((c) => {
                      const dotTone =
                        c.kind === "outcome"
                          ? "bg-teal-600 dark:bg-teal-400"
                          : c.kind === "time_index" ||
                              c.kind === "time_order" ||
                              c.kind === "keep_row_order" ||
                              c.kind === "no_shuffle"
                            ? "bg-sky-500 dark:bg-sky-400"
                            : c.kind === "sealed_part" || c.kind === "exploratory_only"
                              ? "bg-amber-500 dark:bg-amber-400"
                              : c.kind === "forbidden_column" ||
                                  c.kind === "forbidden_predictor" ||
                                  c.kind === "identifier"
                                ? "bg-rose-500 dark:bg-rose-400"
                                : "bg-muted-foreground/50";
                      const visibleCols = c.columns.slice(0, 3);
                      const hiddenCols = c.columns.slice(3);

                      return (
                        <TableRow
                          key={c.key}
                          className="border-border/60 hover:bg-muted/20 @max-2xl:flex @max-2xl:flex-col @max-2xl:gap-1.5 @max-2xl:px-5 @max-2xl:py-3 @max-2xl:[&>td]:p-0"
                        >
                          <TableCell className="whitespace-nowrap py-3 pl-5 font-medium text-foreground">
                            <span className="inline-flex items-center gap-2">
                              <span className={cn("size-1.5 shrink-0 rounded-full", dotTone)} aria-hidden />
                              <span>{c.label}</span>
                            </span>
                          </TableCell>
                          <TableCell className="max-w-56 whitespace-normal py-3">
                            {c.kind === "sealed_part" && holdoutSplit ? (
                              <span className="inline-flex rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[11px] text-amber-800 tabular-nums dark:border-amber-400/35 dark:text-amber-300">
                                {formatMaybeInt(holdoutSplit.confirmation)} rows
                              </span>
                            ) : c.columns.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {visibleCols.map((col) => (
                                  <code
                                    key={col}
                                    className="rounded border border-border/75 bg-muted/45 px-1.5 py-0.5 font-mono text-[11px] text-foreground/90"
                                  >
                                    {col}
                                  </code>
                                ))}
                                {hiddenCols.length > 0 && (
                                  <span
                                    title={c.columns.join(", ")}
                                    className="rounded border border-border/70 bg-muted/30 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
                                  >
                                    +{hiddenCols.length}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-muted-foreground">{formatColList(c.columns)}</span>
                            )}
                          </TableCell>
                          <TableCell className="whitespace-normal py-3 pr-5 text-foreground/85 leading-relaxed">
                            {c.notes.size > 0 ? (
                              <Collapsible>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                  <span>{ruleText(c)}</span>
                                  <WorkspaceAskButton
                                    focus={{
                                      kind: "constraint",
                                      label: c.label,
                                      detail: c.columns.length > 0 ? c.columns.join(", ") : c.rule.slice(0, 120),
                                    }}
                                  />
                                  <CollapsibleTrigger asChild>
                                    <button
                                      type="button"
                                      className="inline-flex cursor-pointer items-center gap-0.5 whitespace-nowrap rounded px-1.5 py-0.5 font-medium text-[11px] text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground [&[aria-expanded=true]>svg]:rotate-180"
                                    >
                                      <span>Rationale ({c.notes.size})</span>
                                      <ChevronDown className="size-3 transition-transform" aria-hidden />
                                    </button>
                                  </CollapsibleTrigger>
                                </div>
                                <CollapsibleContent>
                                  <ul className="mt-2 space-y-1 border-border/75 border-l-2 pl-3 text-[11.5px] text-muted-foreground leading-relaxed [overflow-wrap:anywhere]">
                                    {[...c.notes].map((note) => (
                                      <li key={note}>{note}</li>
                                    ))}
                                  </ul>
                                </CollapsibleContent>
                              </Collapsible>
                            ) : (
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <span>{ruleText(c)}</span>
                                <WorkspaceAskButton
                                  focus={{
                                    kind: "constraint",
                                    label: c.label,
                                    detail: c.columns.length > 0 ? c.columns.join(", ") : c.rule.slice(0, 120),
                                  }}
                                />
                              </div>
                            )}
                          </TableCell>
                          {hasMixedConstraintLevels && (
                            <TableCell className="py-3 pr-5 text-right font-mono text-[11px] text-muted-foreground">
                              {c.binding ? "Binding" : "Info"}
                            </TableCell>
                          )}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: Limitations (clean flat table, humanized check names, scoped tracked separately) */}
        {effectiveTab === "limitations" && (
          <div>
            {parsedLimitations.length === 0 ? (
              <p className="px-5 py-8 text-center text-muted-foreground text-xs">
                No verification or critique limitations recorded.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <Table className="text-xs">
                  <TableHeader>
                    <TableRow className="border-border/70 bg-muted/25 hover:bg-muted/25">
                      <TableHead className="h-9 pl-5 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                        Limitation
                      </TableHead>
                      <TableHead className="hidden h-9 w-64 sm:table-cell font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                        Affected columns
                      </TableHead>
                      <TableHead className="hidden h-9 w-28 pr-5 sm:table-cell text-right font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                        Source
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {parsedLimitations.map((item) => (
                      <TableRow key={item.key} className="border-border/60 hover:bg-muted/20">
                        <TableCell className="whitespace-normal py-3 pl-5 max-sm:pr-5">
                          <div className="font-medium text-foreground">{stripInternalIdsFromCopy(item.title)}</div>
                          {item.note && (
                            <div className="mt-0.5 text-[11px] text-muted-foreground">
                              {stripInternalIdsFromCopy(item.note)}
                            </div>
                          )}
                          <div className="mt-1 font-mono text-[11px] text-muted-foreground [overflow-wrap:anywhere] sm:hidden">
                            {item.columns.length > 0 ? formatColList(item.columns) : "Dataset-level"} ·{" "}
                            {item.sourceLabel}
                          </div>
                        </TableCell>
                        <TableCell
                          className="hidden max-w-64 py-3 sm:table-cell font-mono text-[11.5px] text-muted-foreground"
                          title={item.columns.join(", ") || "Dataset-level"}
                        >
                          <span className="block whitespace-normal [overflow-wrap:anywhere]">
                            {item.columns.length > 0 ? formatColList(item.columns) : "Dataset-level"}
                          </span>
                        </TableCell>
                        <TableCell className="hidden py-3 pr-5 sm:table-cell text-right font-mono text-[11px] text-muted-foreground">
                          {item.sourceLabel}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}

            {otherNotes.length > 0 && (
              <div className="border-border/70 border-t bg-muted/20 px-5 py-3 text-xs">
                <div className="font-medium text-foreground">Other notes ({otherNotes.length})</div>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-muted-foreground">
                  {otherNotes.map((note) => (
                    <li key={note}>{stripInternalIdsFromCopy(note)}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: Columns (clean role table replacing the 15-chip wall) */}
        {effectiveTab === "columns" && (
          <div className="overflow-x-auto">
            <Table className="text-xs">
              <TableHeader>
                <TableRow className="border-border/70 bg-muted/25 hover:bg-muted/25">
                  <TableHead className="h-9 w-52 pl-5 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Column
                  </TableHead>
                  <TableHead className="h-9 font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Meaning / usage rule
                  </TableHead>
                  <TableHead className="h-9 w-36 pr-5 text-right font-mono font-normal text-[10.5px] text-muted-foreground uppercase tracking-wider">
                    Role
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {columnRoles.map((col) => (
                  <TableRow
                    key={col.name}
                    onClick={() => onInspectColumnInTable?.(col.name)}
                    className={cn(
                      "group border-border/60 transition-colors",
                      onInspectColumnInTable && "cursor-pointer hover:bg-muted/25",
                    )}
                  >
                    <TableCell className="py-2.5 pl-5 font-mono font-semibold text-foreground">{col.name}</TableCell>
                    <TableCell className="whitespace-normal py-2.5 text-muted-foreground">
                      <span className="whitespace-normal">{stripInternalIdsFromCopy(col.note)}</span>
                    </TableCell>
                    <TableCell className="py-2.5 pr-5 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Badge
                          variant="outline"
                          className={cn(
                            "h-5 px-2 font-medium text-[10.5px]",
                            col.kind === "target"
                              ? "border-teal-600/35 bg-teal-500/12 text-teal-800 dark:border-teal-400/40 dark:text-teal-300"
                              : col.kind === "blocked"
                                ? "border-rose-500/30 bg-rose-500/10 text-rose-800 dark:border-rose-400/35 dark:text-rose-300"
                                : "border-border/80 bg-muted/40 text-foreground/80",
                          )}
                        >
                          {col.label}
                        </Badge>
                        {onInspectColumnInTable && (
                          <ExternalLink
                            className="size-3 text-muted-foreground/30 transition-colors group-hover:text-foreground/70"
                            aria-hidden
                          />
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}

        {/* TAB 4: Candidate Research Questions & Purpose Views for Hypothesis */}
        {effectiveTab === "questions" && (
          <div className="flex flex-col divide-y divide-border/70">
            {candidateQuestions.length > 0 && (
              <ul className="divide-y divide-border/60">
                {candidateQuestions.map((q, idx) => {
                  const description = [q.claim, q.source]
                    .map((value) => stripInternalIdsFromCopy(value ?? "").replaceAll("_", " "))
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <li key={`${q.text.slice(0, 24)}-${idx}`} className="flex items-center gap-2 px-5 py-2.5">
                      <p className="min-w-0 font-medium text-sm leading-5 [overflow-wrap:anywhere]">
                        {stripInternalIdsFromCopy(q.text)}
                      </p>
                      {description && (
                        <HandoffHint text={description} label={`Why question ${idx + 1} was suggested`} />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {viewsCount > 0 && (
              <div className="p-5">
                <PurposeViewsCard
                  projectId={projectId}
                  workspaceId={workspaceId}
                  datasetId={datasetInfo?.datasetId}
                  canWrite={canWrite}
                  checked={checked}
                  handoff={handoff}
                  schemaColumns={[...(schema?.columns ?? [])]}
                  forbiddenColumns={[...forbiddenColumns]}
                />
              </div>
            )}
          </div>
        )}
      </section>

      {/* Readiness Criteria Detail Dialog */}
      <SceneDetailDialog
        open={readinessDialogOpen}
        onOpenChange={setReadinessDialogOpen}
        title="Readiness criteria"
        description={`${statedReadiness} · ${metConditions}/${availableConditions} readiness checks passed`}
      >
        <div className="flex flex-col gap-4 text-xs">
          {(reviewSummary?.readiness.tiers ?? []).length > 0
            ? reviewSummary?.readiness.tiers.map((tier) => (
                <div key={tier.level} className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between font-semibold text-foreground capitalize">
                    <span>{tier.level}</span>
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      {tier.counts.passed}/{tier.counts.available} passed
                    </span>
                  </div>
                  <ul className="divide-y rounded-lg border">
                    {tier.checks.map((c) => (
                      <li key={c.name} className="flex items-start gap-2 px-3 py-2">
                        <span
                          className={cn(
                            "mt-0.5 shrink-0 font-mono",
                            c.status === "passed"
                              ? "text-teal-700 dark:text-teal-400"
                              : c.status === "blocked"
                                ? "text-rose-700 dark:text-rose-400"
                                : "text-muted-foreground",
                          )}
                        >
                          {c.status === "passed" ? <Check className="size-3.5" /> : c.status === "blocked" ? "!" : "–"}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-foreground">{readinessCheckName(c.name)}</div>
                          {c.why && c.status !== "passed" && (
                            <p className="text-muted-foreground">{openReason(c.why)}</p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            : readinessView.levels.map((lvl) => (
                <div key={lvl.level} className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between font-semibold text-foreground">
                    <span>{lvl.label}</span>
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      {lvl.conditions.filter((c) => c.holds).length}/{lvl.conditions.length}
                    </span>
                  </div>
                  <ul className="divide-y rounded-lg border">
                    {lvl.conditions.map((c) => (
                      <li key={c.name} className="flex items-start gap-2 px-3 py-2">
                        <span className={cn("mt-0.5 font-mono", c.holds ? "text-teal-700" : "text-amber-600")}>
                          {c.holds ? "✓" : "○"}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-foreground">{readinessCheckName(c.name)}</div>
                          {c.why && !c.holds && <p className="text-muted-foreground">{openReason(c.why)}</p>}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
        </div>
      </SceneDetailDialog>
    </article>
  );
}
