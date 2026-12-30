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

/** What a stage says of itself in its first lines; each kind fills its own fields. */
export interface StageHeadline {
  domain?: string | null;
  row_is?: string | null;
  collected_by?: string | null;
  time_and_place?: string | null;
  not_known?: { what: string; implication: string | null }[];
  rows?: number | null;
  columns?: number | null;
  rows_kept_aside?: number | null;
  why_it_matters?: string | null;
  estimand?: {
    population?: string | null;
    unit?: string | null;
    summary?: string | null;
    falsification?: string | null;
  } | null;
  sesoi?: number | null;
}

/** One stage of the study: what it made, and what it concluded with why. */
export interface ResearchFlow {
  kind: WorkspaceKind;
  made: boolean;
  headline: StageHeadline | null;
  concluded: { text: string; why: string | null; importance: number }[];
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
  /** `born`: the stage that wrote it down first. */
  limitations: { rows: (Limitation & { born: WorkspaceKind | null })[] };
  flow: ResearchFlow[];
}

/** A run as the list of studies names it. */
export interface StudyRun {
  id: string;
  number: number;
  title: string | null;
  status: string;
  started_at: string;
  started_by: string | null;
  finished_at: string | null;
  workspace: { id: string; kind: WorkspaceKind; name: string | null; primary?: boolean };
}

/** One way the question was tested: a design, and its run of Execution when it has one. */
export interface StudyLine {
  id: string;
  design: StudyRun;
  execution: StudyRun | null;
}

export interface Study {
  id: string;
  /** The question as it was handed on; null before that. */
  question: string | null;
  data: StudyRun | null;
  /** Null when the study starts from a design made without a question of the project. */
  hypothesis: StudyRun | null;
  /** The one to read first in front. */
  lines: StudyLine[];
  last_started_at: string;
}

export interface Studies {
  /** The newest first. */
  studies: Study[];
  /** Data runs no question was asked of yet. */
  unused_data: StudyRun[];
}

/** Which study to read, and which of its lines (the first when left out). */
export interface StudyChoice {
  study: string;
  line?: string;
}

const path = (projectId: string) => `${projectPath(projectId)}/research`;

export const fetchResearch = {
  studies: async (projectId: string, signal?: AbortSignal) =>
    (await apiService.get<ApiResult<Studies>>(`${path(projectId)}/studies`, undefined, { signal })).data.data,
  /** The server may read the four stages for up to 45 seconds. */
  read: async (projectId: string, choice: StudyChoice, signal?: AbortSignal) =>
    (await apiService.get<ApiResult<ResearchReport>>(path(projectId), { ...choice }, { signal, timeout: 90_000 })).data
      .data,
  file: async (projectId: string, choice: StudyChoice, name: string) =>
    (
      await apiService.get<Blob>(
        `${path(projectId)}/files/${encodeURIComponent(name)}`,
        { ...choice },
        {
          responseType: "blob",
          timeout: 120_000,
        },
      )
    ).data,
};
