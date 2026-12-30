import type { ApiResult } from "@/types/api";

import apiService from "../core";
import { projectPath, requestDownload } from "../request";
import type { ExecutionRun } from "./fetch-execution";

/** The Writing Workspace: papers written from the research package Execution handed on, one Run each. */

/** What the server does: it plans the outline, writes the paper, or changes one section of it. */
export type WritingWork = "outline" | "paper" | "feedback";

export interface WritingJob {
  job_id: string;
  attempt_id: string;
  work: WritingWork;
  /** The section a person asked to change. */
  section?: string;
}

export interface CheckFailure {
  /** `reading`: the independent reader found it; else a check by code. */
  check: string;
  section: string;
  sentence: string;
  why: string;
}

export interface WritingStep {
  step: string;
  title: string;
  line: string;
  ms: number;
  seq: number;
  at: string;
  words?: Record<string, number>;
  remaining?: CheckFailure[];
}

/** One hypothesis argued: what is claimed, on what, why it follows, and what speaks against it. */
export interface ArgumentCard {
  id: string;
  hypothesis: string | null;
  claim: { conclusion: string | null; text: string | null };
  grounds: { results: string[]; papers: string[] };
  warrant: string | null;
  qualifier: string[];
  rebuttals: { kind: string; id?: string; text: string }[];
}

/** The package something was written from. */
export interface PackageRef {
  object_id: string;
  version: number;
  title: string | null;
  /** Columns marked as personal: no model was sent what tells their values. */
  withheld?: string[];
}

export interface WritingOutline {
  attempt_id: string;
  status: "waiting" | "accepted";
  title: string;
  thesis?: string;
  sections: Record<string, string[]>;
  /** The figures and tables the paper will speak of, with their captions. */
  exhibits?: Record<string, string>;
  cards: ArgumentCard[];
  package: PackageRef;
}

export interface ReviewPoint {
  section: string;
  problem: string;
  fix: string;
}

export interface WritingReview {
  state: "done" | "not_independent" | "failed";
  model?: string | null;
  why: string | null;
  points: ReviewPoint[];
  /** What the paper says of a review that did not take place. */
  limitation: string | null;
}

export interface WritingPaper {
  object_id: string;
  version: number;
  from_version: number | null;
  attempt_id: string;
  at: string;
  title: string;
  sections: Record<string, string>;
  /** What still fails after one fix. */
  checks: CheckFailure[];
  review: WritingReview & { changed_since?: string[] };
  reading: { state: WritingReview["state"]; why: string | null; changed_since?: string[] };
  conditions: string[];
  minutes: number;
  package: PackageRef;
}

export interface WritingState {
  running: WritingJob | null;
  failed: { message: string; code: string | null; work?: WritingWork } | null;
  attempt_id: string | null;
  /** Of the latest attempt, in the order they ended. */
  steps: WritingStep[];
  outline: WritingOutline | null;
  review: WritingReview | null;
  paper: WritingPaper | null;
  versions: number[];
  /** Why the package cannot be read now. */
  package_problem: string | null;
  /** The outline or the paper rests on a package another has replaced here. */
  source_changed: boolean;
  package:
    | (PackageRef & {
        withdrawn: string | null;
        personal: string[];
        /** The products it rests on that were replaced by corrected ones. */
        replaced: string[];
        newer_version: number | null;
        results: number;
      })
    | null;
}

export type PaperFormat = "md" | "tex" | "pdf";

export interface OutlineEdits {
  title?: string;
  warrants?: Record<string, string>;
  sections?: Record<string, string[]>;
}

const base = (projectId: string, workspaceId: string) =>
  `${projectPath(projectId)}/workspaces/${encodeURIComponent(workspaceId)}`;
const scoped = (projectId: string, workspaceId: string, path: string, runId: string) =>
  `${base(projectId, workspaceId)}${path}?run_id=${encodeURIComponent(runId)}`;

const data = async <T>(request: Promise<{ data: ApiResult<T> }>): Promise<T> => (await request).data.data;

export const fetchWriting = {
  /** Starts a Writing Run on the package the accepted link handed on. It plans nothing yet: `plan` does. */
  startRun: (projectId: string, workspaceId: string, body: { title: string; handoff_link_id: string }) =>
    data<ExecutionRun>(
      apiService.post<ApiResult<ExecutionRun>>(`${base(projectId, workspaceId)}/runs`, body, { timeout: 120_000 }),
    ),
  state: (projectId: string, workspaceId: string, runId: string, signal?: AbortSignal) =>
    data<WritingState>(
      apiService.get<ApiResult<WritingState>>(scoped(projectId, workspaceId, "/writing", runId), undefined, { signal }),
    ),
  /** Plans the paper; the outline then waits for a person. */
  plan: (projectId: string, workspaceId: string, runId: string) =>
    data<WritingState>(
      apiService.post<ApiResult<WritingState>>(scoped(projectId, workspaceId, "/writing/start", runId), {}),
    ),
  /** Accepts the outline of `attemptId` as it was read, with the person's edits: the paper is written. */
  accept: (projectId: string, workspaceId: string, runId: string, attemptId: string, edits: OutlineEdits = {}) =>
    data<WritingState>(
      apiService.post<ApiResult<WritingState>>(scoped(projectId, workspaceId, "/writing/outline", runId), {
        attempt_id: attemptId,
        ...edits,
      }),
    ),
  /** Changes one section of the version the person read: it makes the next version. */
  change: (
    projectId: string,
    workspaceId: string,
    runId: string,
    body: { version: number; section: string; text: string },
  ) =>
    data<WritingState>(
      apiService.post<ApiResult<WritingState>>(scoped(projectId, workspaceId, "/writing/feedback", runId), body),
    ),
  file: (
    projectId: string,
    workspaceId: string,
    runId: string,
    format: PaperFormat,
    version: number,
    signal?: AbortSignal,
  ) =>
    requestDownload(`${scoped(projectId, workspaceId, `/writing/paper.${format}`, runId)}&version=${version}`, signal),
  streamUrl: (projectId: string, workspaceId: string, runId: string) =>
    scoped(projectId, workspaceId, "/events", runId),
};
