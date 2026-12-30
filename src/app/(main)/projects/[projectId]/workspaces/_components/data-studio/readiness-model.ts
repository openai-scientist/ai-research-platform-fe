import type {
  DataHandoffDocument,
  Readiness,
  ReadinessCondition,
  ReadinessLevel,
  ReadinessLevelState,
  ScopedReadinessLevel,
} from "@/lib/api/services/dsw";

import { findingWords } from "../../../_components/finding-words";
import { stripInternalIdsFromCopy } from "./timeline-reducer";

export const READINESS_TIERS = [
  { key: "exploration", label: "Exploration" },
  { key: "analysis", label: "Analysis" },
  { key: "confirmation", label: "Confirmation" },
] as const satisfies readonly { key: ReadinessLevel; label: string }[];

export type ReadinessStatus = "not_assessed" | "preparing" | ReadinessLevel;

export interface ReadinessTierView {
  level: ReadinessLevel;
  label: string;
  assessed: boolean;
  reached: boolean;
  conditions: ReadinessCondition[];
}

export interface ReadinessConditionRow extends ReadinessCondition {
  tier: ReadinessLevel;
  tierLabel: string;
}

export interface ReadinessView {
  status: ReadinessStatus;
  label: string;
  filledTiers: number;
  levels: ReadinessTierView[];
  conditions: ReadinessConditionRow[];
  metCount: number;
  scoped: ScopedReadinessLevel[];
  primaryReason: string | null;
}

const STATUS_LABELS: Record<ReadinessStatus, string> = {
  not_assessed: "Not assessed",
  preparing: "Preparing",
  exploration: "Ready — Exploration",
  analysis: "Ready — Analysis",
  confirmation: "Ready — Confirmation",
};

export function deriveReadinessView(readiness: Readiness | null | undefined): ReadinessView {
  const byLevel = new Map<ReadinessLevel, ReadinessLevelState>();
  for (const entry of readiness?.levels ?? []) {
    if (!byLevel.has(entry.level)) byLevel.set(entry.level, entry);
  }

  const declaredIdx = READINESS_TIERS.findIndex((t) => t.key === readiness?.level);
  let chainHolds = true;
  let ladderIdx = -1;
  const levels: ReadinessTierView[] = READINESS_TIERS.map((tier, idx) => {
    const raw = byLevel.get(tier.key);
    const conditions = raw?.conditions ?? [];
    const assessed = conditions.length > 0;
    // an unmet condition may only be stated beside the level: the server says which ones lower it
    const reached = idx <= declaredIdx && chainHolds && assessed && raw?.reached === true;
    if (reached) {
      ladderIdx = idx;
    } else {
      chainHolds = false;
    }
    return { level: tier.key, label: tier.label, assessed, reached, conditions };
  });

  const conditions: ReadinessConditionRow[] = levels.flatMap((lvl) =>
    lvl.conditions.map((cond) => ({ ...cond, tier: lvl.level, tierLabel: lvl.label })),
  );
  const metCount = conditions.filter((c) => c.holds).length;
  const scoped = readiness?.scoped ?? [];

  if (!readiness || conditions.length === 0) {
    return {
      status: "not_assessed",
      label: STATUS_LABELS.not_assessed,
      filledTiers: 0,
      levels,
      conditions,
      metCount,
      scoped,
      primaryReason: null,
    };
  }

  const status: ReadinessStatus = ladderIdx >= 0 ? READINESS_TIERS[ladderIdx].key : "preparing";

  const nextTier = READINESS_TIERS[ladderIdx + 1]?.key;
  const nextBlocker = nextTier
    ? conditions.find((c) => c.tier === nextTier && !c.holds && c.why.trim().length > 0)
    : undefined;
  const anyUnmet = conditions.find((c) => !c.holds && c.why.trim().length > 0);
  const primaryReason = nextBlocker?.why.trim() ?? anyUnmet?.why.trim() ?? scoped[0]?.why.trim() ?? null;

  return {
    status,
    label: STATUS_LABELS[status],
    filledTiers: ladderIdx + 1,
    levels,
    conditions,
    metCount,
    scoped,
    primaryReason,
  };
}

/** Why a readiness check is not met, in a sentence without the platform's notation. */
export function openReason(why: string): string {
  const said = findingWords(stripInternalIdsFromCopy(why));
  return said.charAt(0).toUpperCase() + said.slice(1);
}

export function formatLimitationRecord(record: Record<string, unknown>): {
  id: string;
  code: string | null;
  text: string;
} | null {
  const codeField = record.code ?? record.kind;
  const code = typeof codeField === "string" && codeField.trim() ? codeField.trim() : null;
  const textCandidates = [record.text, record.statement, record.reason, record.detail, record.summary, record.message];
  let text = "";
  for (const candidate of textCandidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      text = candidate.trim();
      break;
    }
  }
  if (!text && code) text = code.replace(/_/g, " ");
  if (!text) return null;
  const id = typeof record.id === "string" && record.id.trim() ? record.id.trim() : `${code ?? "lim"}:${text}`;
  return { id, code, text };
}

export function currentHandoffForVersion(
  snapshot: DataHandoffDocument | undefined,
  version: string | null | undefined,
) {
  return snapshot && version && snapshot.clean_version?.id === version ? snapshot : undefined;
}
