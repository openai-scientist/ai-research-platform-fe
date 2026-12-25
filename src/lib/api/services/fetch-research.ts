import type { ApiResult } from "@/types/api";

import apiService from "../core";
import { projectPath } from "../request";
import type { Limitation } from "./fetch-execution";
import type { WorkspaceKind } from "./fetch-workspaces";

/* What the four stages of a project made, joined by the backend and read as one study. */

export interface ResearchAnswer {
  hypothesis: string;
  member: string;
  answer: string;
  level: string | null;
  results: { key: string; estimate: number | null; low: number | null; high: number | null }[];
}

export interface ResearchStage {
  kind: WorkspaceKind;
  name: string;
  made: boolean;
  what_it_is: string | null;
  usable_for: string | null;
}

export interface ResearchBreak {
  kind: string;
  stage: WorkspaceKind | null;
  text: string;
  why: string | null;
  importance: number;
}

export interface HandoverRow {
  kind: string;
  what: string;
  given: unknown;
  received: unknown;
  state: string;
  why: string | null;
}

export interface ResearchHandover {
  from: WorkspaceKind;
  to: WorkspaceKind;
  joined: boolean;
  rows: HandoverRow[];
}

export interface ResearchColumn {
  column: string;
  meaning: string | null;
  outcome: boolean;
  forbidden: string | null;
  in_plan_as: string | null;
  entered_the_model: boolean;
}

export interface ReportSection {
  title: string;
  stage: WorkspaceKind | null;
  sentences: { text: string; unsourced: boolean }[];
}

export interface ResearchReport {
  /** A stage is still making its results: read again in a moment. */
  working: boolean;
  stages_made: WorkspaceKind[];
  first_screen: {
    question: string | null;
    decides: { use: string | null; if_it_holds: string | null; if_not: string | null } | null;
    answer: ResearchAnswer[];
    not_usable_for: string[];
    stages: ResearchStage[];
  };
  breaks: ResearchBreak[];
  handovers: ResearchHandover[];
  columns: { rows: ResearchColumn[] };
  limitations: { rows: (Limitation & { theme: string })[] };
  report: { sections: Record<"introduction" | "methods" | "results" | "discussion", ReportSection[]> };
}

const path = (projectId: string) => `${projectPath(projectId)}/research`;

export const fetchResearch = {
  /** The server may read the four stages for up to 45 seconds. */
  read: async (projectId: string, signal?: AbortSignal) =>
    (await apiService.get<ApiResult<ResearchReport>>(path(projectId), undefined, { signal, timeout: 90_000 })).data
      .data,
  file: async (projectId: string, name: string) =>
    (
      await apiService.get<Blob>(`${path(projectId)}/files/${encodeURIComponent(name)}`, undefined, {
        responseType: "blob",
        timeout: 120_000,
      })
    ).data,
};
