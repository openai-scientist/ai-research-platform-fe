import type {
  CandidateQuestion,
  DataHandoffDocument,
  HandedConstraint,
  HandedView,
  OpenTimingQuestion,
  Readiness,
  ReadinessLevel,
} from "@/lib/api/services/dsw";

import { deriveReadinessView } from "./readiness-model";
import { isExploratoryLook } from "./sheet/outcome-intent";
import type { DataSheetWorkspaceController } from "./sheet/use-data-sheet-workspace";
import type { TimelineItem } from "./timeline-reducer";
import { shortHash, versionLabel } from "./workflow/phase-5-treat/treat-model";
import { englishVerdict, viewLimitations } from "./workflow/phase-7-verify/verify-model";
import { partitionConstraints } from "./workflow/phase-8-handoff/handoff-helpers";

export type DataSourceScope = "handoff" | "session";

export interface PackageLimitation {
  id: string;
  source: DataSourceScope;
  category: "verification" | "scope" | "critique" | "timing";
  title: string;
  detail: string | null;
}

export interface PackageOpportunity {
  id: string;
  text: string;
  source: string;
  run: string;
  claim: string;
  label: string;
  runs: number;
  looks: number;
  version: string | null;
}

export interface ReadinessConditionGap {
  tier: ReadinessLevel;
  name: string;
  why: string;
}

export interface PackageReadinessSummary {
  source: DataSourceScope;
  level: ReadinessLevel | "preparing" | "not_assessed";
  levels: Array<{
    level: ReadinessLevel;
    reached: boolean;
    metCount: number;
    totalCount: number;
    conditions: Array<{ name: string; holds: boolean; why: string }>;
  }>;
  unmet: ReadinessConditionGap[];
  scoped: Readiness["scoped"];
}

export interface PackageProvenanceField {
  label: string;
  value: string;
  mono?: boolean;
  fullValue?: string;
}

export interface DatasetResearchPackageModel {
  title: string;
  published: boolean;
  session: {
    rows: number;
    columns: number;
    outcome: string | null;
    sealed: boolean;
    exploratoryOnly: boolean;
    cleanVersionId: string | null;
    cleanVersionLabel: string | null;
    recordedLooks: number;
    donePhases: number;
    totalPhases: number;
    activePhase: string;
  };
  snapshot: {
    available: boolean;
    loading: boolean;
    rows: number | null;
    columns: number | null;
    steps: number | null;
    outcome: string | null;
    positiveClass: string | null;
    cleanVersionId: string | null;
    cleanVersionLabel: string | null;
    schemaVersion: string | null;
    suiteVersion: string | null;
    source: string | null;
  };
  versionMismatch: boolean;
  readiness: PackageReadinessSummary | null;
  verification: {
    source: DataSourceScope;
    clean: boolean;
    label: string;
  } | null;
  limitations: PackageLimitation[];
  openTimingQuestions: OpenTimingQuestion[];
  opportunities: PackageOpportunity[];
  constraints: {
    source: DataSourceScope;
    binding: HandedConstraint[];
    advisory: HandedConstraint[];
    forbiddenColumns: string[];
  };
  views: HandedView[];
  understanding: {
    domain: string | null;
    certainty: "settled" | "uncertain" | null;
    datasheetEntries: Array<{ key: string; label: string; value: string }>;
    documentedColumns: number | null;
    confirmedColumns: number | null;
    sourceDocumentsCount: number | null;
  };
  ida: {
    findingsCount: number | null;
    problemCount: number | null;
    unclassifiedCount: number | null;
    coverageChecked: number | null;
    coverageTotal: number | null;
  };
  cleaning: {
    loadedStepsCount: number;
    approvedStepsCount: number;
    phaseStepsCount: number | null;
    phasePendingCount: number | null;
    cleanVersionsCount: number | null;
  };
  edaAndReport: {
    edaChartsCount: number;
    outcomeUnlocked: boolean;
    hasPrediction: boolean;
    predictionNote: string | null;
    analysesCount: number;
    criticCount: number;
    milestonesCount: number;
    critiqueState: string | null;
  };
  provenanceFields: PackageProvenanceField[];
}

const DATASHEET_LABELS: ReadonlyArray<{ key: string; label: string }> = [
  { key: "unit_of_observation", label: "Observation unit" },
  { key: "collection", label: "Data generation" },
  { key: "sampling", label: "Sampling" },
  { key: "time_and_place", label: "Time & place" },
  { key: "purpose", label: "Purpose" },
  { key: "intended_uses", label: "Intended uses" },
  { key: "creator", label: "Creator" },
  { key: "funding", label: "Funding" },
];

function formatPositiveClass(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return null;
}

function formatHandoffCleanVersion(handoff: DataHandoffDocument | undefined): string | null {
  if (!handoff?.clean_version) return null;
  return versionLabel({
    number: handoff.clean_version.number,
    branch: handoff.clean_version.branch,
  });
}

function buildReadiness(
  handoff: DataHandoffDocument | undefined,
  sessionReadiness: Readiness | null | undefined,
): PackageReadinessSummary | null {
  const raw = handoff?.readiness ?? sessionReadiness ?? null;
  if (!raw) return null;
  const view = deriveReadinessView(raw);
  const source: DataSourceScope = handoff?.readiness ? "handoff" : "session";
  const levels = view.levels.map((lvl) => {
    const conditions = lvl.conditions ?? [];
    const metCount = conditions.filter((c) => c.holds).length;
    return {
      level: lvl.level,
      reached: lvl.reached,
      metCount,
      totalCount: conditions.length,
      conditions,
    };
  });
  const unmet: ReadinessConditionGap[] = levels.flatMap((lvl) =>
    lvl.conditions
      .filter((c) => !c.holds)
      .map((c) => ({
        tier: lvl.level,
        name: c.name,
        why: c.why,
      })),
  );
  return {
    source,
    level: view.status,
    levels,
    unmet,
    scoped: raw.scoped ?? [],
  };
}

function buildOpportunities(handoff: DataHandoffDocument | undefined): PackageOpportunity[] {
  const candidates: readonly CandidateQuestion[] = handoff?.candidate_questions ?? [];
  const version = formatHandoffCleanVersion(handoff);
  return candidates.map((q, idx) => ({
    id: `${q.source}:${q.run}:${q.text}:${idx}`,
    text: q.text,
    source: q.source,
    run: q.run,
    claim: q.claim,
    label: q.label,
    runs: q.runs,
    looks: q.looks,
    version,
  }));
}

function buildLimitations(
  sheet: DataSheetWorkspaceController,
  readiness: PackageReadinessSummary | null,
): PackageLimitation[] {
  const items: PackageLimitation[] = [];
  const handoff = sheet.handoff;
  const verification = handoff?.verification ?? sheet.progress.verification ?? null;
  const verificationSource: DataSourceScope = handoff?.verification ? "handoff" : "session";

  if (verification?.limitations?.length) {
    for (const lim of viewLimitations(verification.limitations)) {
      items.push({
        id: `verify:${lim.key}`,
        source: verificationSource,
        category: "verification",
        title: lim.title,
        detail: lim.detail,
      });
    }
  }

  if (readiness?.scoped.length) {
    for (const scoped of readiness.scoped) {
      const scopeTarget = scoped.columns.length > 0 ? scoped.columns.join(", ") : scoped.limitation;
      items.push({
        id: `scoped:${scoped.limitation}:${scopeTarget}`,
        source: readiness.source,
        category: "scope",
        title: `${scopeTarget} held at ${scoped.level}`,
        detail: scoped.why.trim() ? scoped.why : null,
      });
    }
  }

  for (const note of sheet.progress.critique_limitations ?? []) {
    const trimmed = note.trim();
    if (!trimmed) continue;
    items.push({
      id: `critique:${trimmed}`,
      source: "session",
      category: "critique",
      title: "Independent critique limitation",
      detail: trimmed,
    });
  }

  for (const q of handoff?.open_questions ?? []) {
    items.push({
      id: `timing:${q.id}`,
      source: "handoff",
      category: "timing",
      title: `Timing open for ${q.column}`,
      detail: q.question,
    });
  }

  return items;
}

function buildProvenanceFields(
  handoff: DataHandoffDocument | undefined,
  sheet: DataSheetWorkspaceController,
): PackageProvenanceField[] {
  const fields: PackageProvenanceField[] = [];
  if (handoff) {
    if (handoff.schema_version) {
      fields.push({ label: "Handoff schema", value: `${handoff.schema} v${handoff.schema_version}`, mono: true });
    }
    if (handoff.suite_version) {
      fields.push({ label: "Check suite", value: handoff.suite_version, mono: true });
    }
    if (handoff.dataset_version.source) {
      fields.push({ label: "Dataset source", value: handoff.dataset_version.source });
    }
    if (handoff.dataset_version.raw_sha256) {
      fields.push({
        label: "Original SHA-256",
        value: shortHash(handoff.dataset_version.raw_sha256, 12),
        mono: true,
        fullValue: handoff.dataset_version.raw_sha256,
      });
    }
    if (handoff.dataset_version.tier1_sha256) {
      fields.push({
        label: "Tier 1 SHA-256",
        value: shortHash(handoff.dataset_version.tier1_sha256, 12),
        mono: true,
        fullValue: handoff.dataset_version.tier1_sha256,
      });
    }
    if (handoff.clean_version.tier2_sha256) {
      fields.push({
        label: "Clean Tier 2 SHA-256",
        value: shortHash(handoff.clean_version.tier2_sha256, 12),
        mono: true,
        fullValue: handoff.clean_version.tier2_sha256,
      });
    }
    if (handoff.clean_version.recipe_sha256) {
      fields.push({
        label: "Recipe SHA-256",
        value: shortHash(handoff.clean_version.recipe_sha256, 12),
        mono: true,
        fullValue: handoff.clean_version.recipe_sha256,
      });
    }
  } else if (sheet.headVersion) {
    if (sheet.headVersion.suite_version) {
      fields.push({ label: "Check suite (session)", value: sheet.headVersion.suite_version, mono: true });
    }
    if (sheet.headVersion.recipe_sha256) {
      fields.push({
        label: "Recipe SHA-256 (session)",
        value: shortHash(sheet.headVersion.recipe_sha256, 12),
        mono: true,
        fullValue: sheet.headVersion.recipe_sha256,
      });
    }
    if (sheet.headVersion.tier2_sha256) {
      fields.push({
        label: "Clean Tier 2 SHA-256 (session)",
        value: shortHash(sheet.headVersion.tier2_sha256, 12),
        mono: true,
        fullValue: sheet.headVersion.tier2_sha256,
      });
    }
  }
  return fields;
}

function resolveSessionCleanVersionLabel(sheet: DataSheetWorkspaceController): string | null {
  if (sheet.headVersion) return versionLabel(sheet.headVersion);
  if (sheet.progress.clean_version) return shortHash(sheet.progress.clean_version, 12);
  return null;
}

function resolveSessionColumnCount(sheet: DataSheetWorkspaceController): number {
  if (sheet.columns.length > 0) return sheet.columns.length;
  if (sheet.schema?.column_count) return sheet.schema.column_count;
  if (sheet.datasetInfo?.columns) return sheet.datasetInfo.columns;
  return 0;
}

function resolveOptionalCount(liveCount: number, hasLiveItems: boolean, phaseCount: unknown): number | null {
  if (hasLiveItems) return liveCount;
  if (typeof phaseCount === "number") return phaseCount;
  return null;
}

export function buildDatasetResearchPackageModel({
  sheet,
  items,
  version,
}: {
  sheet: DataSheetWorkspaceController;
  items: readonly TimelineItem[];
  version?: string;
}): DatasetResearchPackageModel {
  const handoff = sheet.handoff;
  const phases = sheet.progress.phases ?? [];
  const understandPhase = phases.find((p) => p.key === "understand");
  const surveyPhase = phases.find((p) => p.key === "survey");
  const diagnosePhase = phases.find((p) => p.key === "diagnose");
  const treatPhase = phases.find((p) => p.key === "treat");
  const handoffPhase = phases.find((p) => p.key === "handoff");

  const sessionCleanVersionId = sheet.headVersion?.id ?? sheet.progress.clean_version ?? null;
  const sessionCleanVersionLabel = resolveSessionCleanVersionLabel(sheet);

  const snapshotCleanVersionId = handoff?.clean_version?.id ?? null;
  const snapshotCleanVersionLabel = formatHandoffCleanVersion(handoff);
  const versionMismatch = Boolean(
    sessionCleanVersionId && snapshotCleanVersionId && sessionCleanVersionId !== snapshotCleanVersionId,
  );

  const readiness = buildReadiness(handoff, sheet.progress.readiness);

  const rawVerification = handoff?.verification ?? sheet.progress.verification ?? null;
  const verificationSource: DataSourceScope = handoff?.verification ? "handoff" : "session";
  const verification = rawVerification
    ? {
        source: verificationSource,
        clean: rawVerification.clean,
        label: englishVerdict(rawVerification.label) ?? rawVerification.label,
      }
    : null;

  const rawConstraints = handoff?.constraints ?? sheet.progress.constraints ?? sheet.constraints ?? [];
  const constraintSource: DataSourceScope = handoff?.constraints ? "handoff" : "session";
  const { binding, informational, forbiddenColumns } = partitionConstraints(rawConstraints);

  const datasheet = sheet.context?.datasheet ?? {};
  const datasheetEntries = DATASHEET_LABELS.flatMap(({ key, label }) => {
    const raw = datasheet[key as keyof typeof datasheet];
    const value = typeof raw === "string" ? raw.trim() : "";
    return value ? [{ key, label, value }] : [];
  });

  const dictionaryCols = sheet.dictionary?.columns;
  const documentedColumns = resolveOptionalCount(
    dictionaryCols?.length ?? 0,
    Boolean(dictionaryCols),
    understandPhase?.columns,
  );
  const confirmedColumns = dictionaryCols ? dictionaryCols.filter((c) => Boolean(c.confirmed_by)).length : null;
  const sourceDocumentsCount = sheet.dictionary ? sheet.dictionary.documents.length : null;

  const coverage = sheet.coverage ?? sheet.progress.coverage ?? null;
  const coverageChecked = coverage ? coverage.entries.filter((e) => e.state === "checked").length : null;
  const coverageTotal = coverage ? coverage.entries.length : null;

  const findingsCount = resolveOptionalCount(
    sheet.allFindings.length,
    sheet.allFindings.length > 0,
    surveyPhase?.findings,
  );
  const problemCount = resolveOptionalCount(
    sheet.activeProblemFindings.length,
    sheet.activeProblemFindings.length > 0,
    diagnosePhase?.problems,
  );
  const unclassifiedCount = resolveOptionalCount(
    sheet.unclassifiedFindings.length,
    sheet.activeProblemFindings.length > 0,
    diagnosePhase?.unclassified,
  );

  const reportEntries = items.filter(
    (i) => i.kind === "critic_card" || i.kind === "agent_message" || i.kind === "decision_note",
  );
  const analysesCount = reportEntries.filter((i) => i.kind === "agent_message" && i.actor !== "critic").length;
  const criticCount = reportEntries.filter((i) => i.kind === "critic_card" || i.actor === "critic").length;
  const milestonesCount = reportEntries.filter((i) => i.kind === "decision_note").length;

  const edaChartsCount = (sheet.edaStory?.items.length ?? 0) + (sheet.edaStory?.more.length ?? 0);
  const prediction = sheet.outcomeView?.prediction ?? null;
  const hasPrediction = Boolean(
    prediction && !isExploratoryLook(prediction) && (prediction.expected.length > 0 || prediction.note?.trim()),
  );

  return {
    title: version ?? sheet.activeDatasetName ?? sheet.datasetInfo?.datasetName ?? "Dataset",
    published: handoffPhase?.published === true,
    session: {
      rows: sheet.totalRows,
      columns: resolveSessionColumnCount(sheet),
      outcome: sheet.declaredOutcome,
      sealed: sheet.sealed,
      exploratoryOnly: Boolean(sheet.exploratoryOnly),
      cleanVersionId: sessionCleanVersionId,
      cleanVersionLabel: sessionCleanVersionLabel,
      recordedLooks: sheet.recordedLooksCount,
      donePhases: phases.filter((p) => p.state === "done").length,
      totalPhases: phases.length,
      activePhase: sheet.activePhase,
    },
    snapshot: {
      available: Boolean(handoff),
      loading: sheet.handoffLoading,
      rows: handoff?.clean_version.rows ?? handoff?.dataset_version.rows ?? null,
      columns: handoff?.clean_version.columns ?? handoff?.dataset_version.columns ?? null,
      steps: handoff?.clean_version.steps ?? null,
      outcome: handoff?.outcome ?? null,
      positiveClass: formatPositiveClass(handoff?.positive_class),
      cleanVersionId: snapshotCleanVersionId,
      cleanVersionLabel: snapshotCleanVersionLabel,
      schemaVersion: handoff?.schema_version ?? null,
      suiteVersion: handoff?.suite_version ?? null,
      source: handoff?.dataset_version.source ?? null,
    },
    versionMismatch,
    readiness,
    verification,
    limitations: buildLimitations(sheet, readiness),
    openTimingQuestions: handoff?.open_questions ?? [],
    opportunities: buildOpportunities(handoff),
    constraints: {
      source: constraintSource,
      binding,
      advisory: informational,
      forbiddenColumns: forbiddenColumns.length > 0 ? forbiddenColumns : sheet.forbiddenColumns,
    },
    views: handoff?.views ?? [],
    understanding: {
      domain: sheet.context?.domain ?? null,
      certainty: sheet.context?.certainty ?? null,
      datasheetEntries,
      documentedColumns,
      confirmedColumns,
      sourceDocumentsCount,
    },
    ida: {
      findingsCount,
      problemCount,
      unclassifiedCount,
      coverageChecked,
      coverageTotal,
    },
    cleaning: {
      loadedStepsCount: sheet.sortedSteps.length,
      approvedStepsCount: sheet.sortedSteps.filter((s) => s.state === "approved").length,
      phaseStepsCount: typeof treatPhase?.steps === "number" ? treatPhase.steps : null,
      phasePendingCount: typeof treatPhase?.pending === "number" ? treatPhase.pending : null,
      cleanVersionsCount: typeof treatPhase?.clean_versions === "number" ? treatPhase.clean_versions : null,
    },
    edaAndReport: {
      edaChartsCount,
      outcomeUnlocked: sheet.outcomeUnlocked,
      hasPrediction,
      predictionNote: prediction?.note?.trim() || null,
      analysesCount,
      criticCount,
      milestonesCount,
      critiqueState: sheet.progress.critique ?? null,
    },
    provenanceFields: buildProvenanceFields(handoff, sheet),
  };
}
