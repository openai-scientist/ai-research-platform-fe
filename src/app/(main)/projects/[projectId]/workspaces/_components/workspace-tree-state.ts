import {
  isWorkspaceKind,
  type ProjectWorkspace,
  WORKSPACE_KIND_INFO,
  WORKSPACE_KINDS,
  type WorkspaceKind,
} from "@/lib/api/services/fetch-workspaces";

import { workspaceUrl } from "./workspace-links";

export type WorkspaceTreeOpenOverrides = Partial<Record<WorkspaceKind, boolean>>;

export function workspaceTreeStorageKey(projectId: string): string {
  return `project-sidebar:workspace-groups:${projectId}`;
}

export function groupWorkspacesByKind(
  workspaces: readonly ProjectWorkspace[],
): Record<WorkspaceKind, ProjectWorkspace[]> {
  const grouped: Record<WorkspaceKind, ProjectWorkspace[]> = {
    data: [],
    question: [],
    design: [],
    execution: [],
  };

  for (const workspace of workspaces) {
    if (isWorkspaceKind(workspace.kind)) {
      grouped[workspace.kind].push(workspace);
    }
  }

  return grouped;
}

export function countWorkspacesByKind(
  grouped: Record<WorkspaceKind, readonly ProjectWorkspace[]>,
): Record<WorkspaceKind, number> {
  return {
    data: grouped.data.length,
    question: grouped.question.length,
    design: grouped.design.length,
    execution: grouped.execution.length,
  };
}

/**
 * Groups with workspaces open by default; empty groups start closed.
 * Explicit user overrides from localStorage take precedence over defaults.
 */
export function resolveOpenGroups(
  grouped: Record<WorkspaceKind, readonly ProjectWorkspace[]>,
  overrides: WorkspaceTreeOpenOverrides,
): Record<WorkspaceKind, boolean> {
  return {
    data: overrides.data ?? grouped.data.length > 0,
    question: overrides.question ?? grouped.question.length > 0,
    design: overrides.design ?? grouped.design.length > 0,
    execution: overrides.execution ?? grouped.execution.length > 0,
  };
}

export function parseWorkspaceTreeOpenState(raw: string | null): WorkspaceTreeOpenOverrides {
  if (!raw) return {};

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }

    const record = parsed as Record<string, unknown>;
    const result: WorkspaceTreeOpenOverrides = {};

    for (const kind of WORKSPACE_KINDS) {
      if (typeof record[kind] === "boolean") {
        result[kind] = record[kind];
      }
    }

    return result;
  } catch {
    return {};
  }
}

function resolveStorage<T extends Pick<Storage, "getItem"> | Pick<Storage, "setItem">>(
  storage?: T | null,
): T | Storage | null {
  if (storage !== undefined) return storage;
  if (typeof window === "undefined") return null;
  return window.localStorage;
}

export function readWorkspaceTreeOpenState(
  projectId: string,
  storage?: Pick<Storage, "getItem"> | null,
): WorkspaceTreeOpenOverrides {
  try {
    const target = resolveStorage(storage);
    if (!target) return {};
    return parseWorkspaceTreeOpenState(target.getItem(workspaceTreeStorageKey(projectId)));
  } catch {
    return {};
  }
}

export function writeWorkspaceTreeOpenState(
  projectId: string,
  overrides: WorkspaceTreeOpenOverrides,
  storage?: Pick<Storage, "setItem"> | null,
): void {
  try {
    const target = resolveStorage(storage);
    if (!target) return;
    target.setItem(workspaceTreeStorageKey(projectId), JSON.stringify(overrides));
  } catch {
    // Ignore storage errors (private mode, quota exceeded, blocked storage).
  }
}

export function isWorkspacePathActive(pathname: string, projectId: string, workspaceId: string): boolean {
  const url = workspaceUrl(projectId, workspaceId);
  return pathname === url || pathname.startsWith(`${url}/`);
}

export function formatStageTooltip(kind: WorkspaceKind, stageIndex: number, count: number | null): string {
  const label = WORKSPACE_KIND_INFO[kind].label;
  const stageNumber = stageIndex + 1;
  return count === null ? `${stageNumber}. ${label}` : `${stageNumber}. ${label} (${count})`;
}
