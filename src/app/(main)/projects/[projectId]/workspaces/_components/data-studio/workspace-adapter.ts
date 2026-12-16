"use client";

import { useSyncExternalStore } from "react";

import type { AgentMode } from "@/lib/api/services/dsw";

import { WORKFLOW_PHASES } from "./workflow/phase-status";
import { isRunPhase } from "./workspace-model";

/**
 * Typed adapter for what the backend cannot yet tell the Data workspace UI. Everything here is MOCK and kept in
 * this browser (localStorage) until the API grows the matching endpoint:
 *
 * - run queue: no endpoint queues a run behind an active one.
 * - handoff approvals: a handoff is published without a project-manager approval step.
 * - run plan: no planning API; the stops come from the review mode and the estimate is a placeholder.
 * - inherited seal: seals belong to a run record, not to a workspace or a dataset.
 */

const EVENT = "dsw-adapter";
const cache = new Map<string, { raw: string | null; value: unknown }>();

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    const hit = cache.get(key);
    if (hit && hit.raw === raw) return hit.value as T;
    const value = raw ? (JSON.parse(raw) as T) : fallback;
    cache.set(key, { raw, value });
    return value;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Storage is optional. */
  }
  window.dispatchEvent(new Event(EVENT));
}
function useStored<T>(key: string, fallback: T): T {
  return useSyncExternalStore(
    (notify) => {
      window.addEventListener(EVENT, notify);
      window.addEventListener("storage", notify);
      return () => {
        window.removeEventListener(EVENT, notify);
        window.removeEventListener("storage", notify);
      };
    },
    () => read(key, fallback),
    () => fallback,
  );
}

// ---- Run queue (MOCK) -------------------------------------------------------------------------------------------

export interface QueuedRun {
  id: string;
  workspaceId: string;
  goal: string;
  mode: AgentMode;
  /** Dataset version id the run reads, or null for the workspace's latest. */
  versionId: string | null;
  versionLabel: string;
  createdAt: string;
}
const EMPTY_QUEUE: QueuedRun[] = [];
const queueKey = (projectId: string) => `dsw-queue:${projectId}`;
export const useRunQueue = (projectId: string) => useStored<QueuedRun[]>(queueKey(projectId), EMPTY_QUEUE);
export function enqueueRun(projectId: string, run: Omit<QueuedRun, "id" | "createdAt">) {
  const next: QueuedRun = { ...run, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
  write(queueKey(projectId), [...read(queueKey(projectId), EMPTY_QUEUE), next]);
  return next;
}
export function dequeueRun(projectId: string, id: string) {
  write(
    queueKey(projectId),
    read(queueKey(projectId), EMPTY_QUEUE).filter((item) => item.id !== id),
  );
}

// ---- Handoff approvals (MOCK) -----------------------------------------------------------------------------------

export type ApprovalState = "pending" | "approved" | "rejected";
const EMPTY_APPROVALS: Record<string, { state: ApprovalState; at: string }> = {};
const approvalKey = (projectId: string) => `dsw-handoff-approvals:${projectId}`;
export type HandoffApprovalRecord = { state: ApprovalState; at: string; note?: string };
export const useHandoffApprovals = (projectId: string) =>
  useStored<Record<string, HandoffApprovalRecord>>(approvalKey(projectId), EMPTY_APPROVALS);
export function decideHandoff(
  projectId: string,
  runId: string,
  state: Exclude<ApprovalState, "pending">,
  note?: string,
) {
  const trimmed = note?.trim();
  write(approvalKey(projectId), {
    ...read(approvalKey(projectId), EMPTY_APPROVALS),
    [runId]: { state, at: new Date().toISOString(), ...(trimmed ? { note: trimmed } : {}) },
  });
}
export function resetHandoffDecision(projectId: string, runId: string) {
  const current = { ...read(approvalKey(projectId), EMPTY_APPROVALS) };
  delete current[runId];
  write(approvalKey(projectId), current);
}

// ---- Run plan (MOCK) --------------------------------------------------------------------------------------------

export interface PlanStep {
  key: string;
  title: string;
  purpose: string;
  stop: boolean;
  risky: boolean;
}
export interface RunPlan {
  steps: PlanStep[];
  estimate: string;
  risky: string[];
  output: string;
}
const STOPS: Record<AgentMode, readonly string[]> = {
  guided: WORKFLOW_PHASES.filter((p) => isRunPhase(p.key)).map((p) => p.key),
  together: ["understand", "treat", "handoff"],
  auto: [],
};
const RISKY: Record<string, string> = {
  treat: "Treat changes rows and columns; every cleaning step is logged with its reason.",
  handoff: "Handoff publishes a new dataset version for the next module.",
};

/** The seven phases with the stops of the chosen review mode. Placeholder estimate until a planning API exists. */
export function planRun(mode: AgentMode, nextVersion: string): RunPlan {
  const steps = WORKFLOW_PHASES.filter((p) => isRunPhase(p.key)).map((p) => ({
    key: p.key,
    title: p.title,
    purpose: p.purpose,
    stop: STOPS[mode].includes(p.key),
    risky: p.key in RISKY,
  }));
  return {
    steps,
    estimate: mode === "auto" ? "$0.10–0.30 · about 12 min" : "$0.10–0.40 · about 20 min plus your reviews",
    risky: steps.filter((s) => s.risky).map((s) => RISKY[s.key]),
    output: nextVersion,
  };
}

// ---- Inherited seal and purpose (MOCK) --------------------------------------------------------------------------
// Backend gap: a seal belongs to one run record. When a dataset is already sealed by another workspace, the new
// workspace records that it inherits it here instead of creating a second partition.

export interface InheritedSeal {
  fromWorkspaceId: string;
  fromName: string;
  at: string;
}
const EMPTY_INHERITED: Record<string, InheritedSeal> = {};
const inheritedKey = (projectId: string) => `dsw-inherited-seals:${projectId}`;
export const useInheritedSeals = (projectId: string) =>
  useStored<Record<string, InheritedSeal>>(inheritedKey(projectId), EMPTY_INHERITED);
export function inheritSeal(projectId: string, workspaceId: string, from: { id: string; name: string }) {
  write(inheritedKey(projectId), {
    ...read(inheritedKey(projectId), EMPTY_INHERITED),
    [workspaceId]: { fromWorkspaceId: from.id, fromName: from.name, at: new Date().toISOString() },
  });
}

/**
 * Setup decisions the API does not return: the purpose text and the seal parameters. Kept with the workspace so the
 * identity card and Settings can show them.
 */
export interface SetupNote {
  purpose: string;
  outcome: string | null;
  method: string | null;
  /** Holdout share, 0 to 1. */
  fraction: number | null;
  /** Rules locked at setup, such as "duration: not a predictor". */
  locks?: string[];
  /** Column the split keeps whole (a group) or orders by (time). */
  splitColumn?: string | null;
  lockedAt?: string;
}
const EMPTY_NOTES: Record<string, SetupNote> = {};
const notesKey = (projectId: string) => `dsw-setup-notes:${projectId}`;
export const useSetupNotes = (projectId: string) =>
  useStored<Record<string, SetupNote>>(notesKey(projectId), EMPTY_NOTES);
export function saveSetupNote(projectId: string, workspaceId: string, note: SetupNote) {
  write(notesKey(projectId), { ...read(notesKey(projectId), EMPTY_NOTES), [workspaceId]: note });
}

type SealCounts = { exploration: number; confirmation: number };
const countsKey = (project: string, workspace: string, version: string) =>
  ["dsw-seal-counts", project, workspace, version].join(":");

function validCounts(counts: SealCounts | null): counts is SealCounts {
  return Boolean(counts && [counts.exploration, counts.confirmation].every((n) => Number.isSafeInteger(n) && n >= 0));
}

export function readSealCounts(seal: unknown): SealCounts | null {
  if (
    !seal ||
    typeof seal !== "object" ||
    !("confirmation_rows" in seal) ||
    !("exploration_rows" in seal) ||
    typeof seal.exploration_rows !== "number" ||
    typeof seal.confirmation_rows !== "number"
  )
    return null;
  const counts = { exploration: seal.exploration_rows, confirmation: seal.confirmation_rows };
  if (!validCounts(counts)) return null;
  if ("rows" in seal && seal.rows !== counts.exploration + counts.confirmation) return null;
  return counts;
}

// Only retain aggregate counts from the completed job, never the seed or row digests.
export function rememberSeal(
  project: string,
  workspace: string,
  platformVersion: string | null | undefined,
  result: unknown,
) {
  // The job's dataset_version is a core ID. Workspace lookups use the platform version passed to checks.
  if (!platformVersion || !result || typeof result !== "object" || !("seal" in result)) return;
  const counts = readSealCounts(result.seal);
  if (counts) write(countsKey(project, workspace, platformVersion), counts);
}

export function useSealCounts(project: string, workspace: string, version?: string | null) {
  const counts = useStored<SealCounts | null>(countsKey(project, workspace, version ?? ""), null);
  return version && validCounts(counts) ? counts : null;
}
