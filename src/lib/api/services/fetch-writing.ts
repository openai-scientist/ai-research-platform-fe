import type { ApiResult } from "@/types/api";

import apiService from "../core";
import { projectPath, requestDownload } from "../request";

/** The Writing Workspace: a paper written from the research package Execution froze. */

export interface WritingStep {
  step: string;
  title: string;
  line: string;
  ms: number;
  seq: number;
  at: string;
  points?: ReviewPoint[];
  remaining?: CheckFailure[];
}

export interface ToulminCard {
  id: string;
  hypothesis: string | null;
  claim: { conclusion: string | null; text: string | null; prepared: string | null };
  grounds: { results: string[]; papers: string[] };
  warrant: string | null;
  qualifier: string[];
  rebuttals: { kind: string; id?: string; text: string }[];
}

export interface Outline {
  status: "waiting" | "accepted";
  title: string;
  sections: Record<string, string[]>;
  cards: ToulminCard[];
}

export interface ReviewPoint {
  section: string;
  problem: string;
  fix: string;
}

export interface CheckFailure {
  check: string;
  section: string;
  sentence: string;
  why: string;
}

export interface Paper {
  object_id: string;
  version: number;
  title: string;
  sections: Record<string, string>;
  markdown: string;
  figures: { id: string; file: string; title: string }[];
  checks: CheckFailure[];
  review: ReviewPoint[];
  minutes: number;
  has_pdf: boolean;
  pdf_errors: string[];
}

export interface WritingState {
  package: { title: string; version: number; results: number; figures: number } | null;
  started: { at: number; package: { title: string } } | null;
  steps: WritingStep[];
  outline: Outline | null;
  review: { points: ReviewPoint[] } | null;
  failed: { message: string } | null;
  paper: Paper | null;
  running: boolean;
  /** The writing run of this workspace: the writing studio follows it. */
  manuscript: {
    run_id: string;
    package: { version: number } | null;
    /** The studies the paper is written from, when it is written from several. */
    studies?: StudiesChoice;
  } | null;
}

/** "German Credit, Adult Income and COIL 2000": the studies of a paper written from several, else null. */
export function studiesOf(state: WritingState | null | undefined): string | null {
  const names = state?.manuscript?.studies?.studies.map((s) => s.name) ?? [];
  return names.length > 0 ? new Intl.ListFormat("en-US", { type: "conjunction" }).format(names) : null;
}

/** One version of a study's research package. */
export interface StudyRef {
  object_id: string;
  version: number;
}

/** A study approved for writing: what it compares, never what it found. */
export interface ApprovedStudy extends StudyRef {
  title: string;
  project: { id: string; name: string; own: boolean };
  approved_at: string;
  locked_at: string | null;
  /** The name offered for it in the paper: that of its data. */
  name: string;
  data: string | null;
  rows: number | null;
  question: string | null;
  purpose: string | null;
  compares: string[];
  /** Why no paper can be written from it; null when one can. */
  problem: string | null;
}

export type NamedStudy = StudyRef & { name: string };

export interface StudiesCheck {
  /** Why the studies chosen make no single paper; empty when they do. */
  problems: string[];
  shared: { compares: string; studies: string[] }[];
  /** Approved studies of the same comparison that were not chosen: each needs a reason. */
  left_out: (NamedStudy & { title: string; project: string })[];
}

export interface StudiesChoice {
  studies: NamedStudy[];
  question: string;
  purpose: string;
  reason: string;
  left_out: (StudyRef & { reason: string })[];
}

const base = (projectId: string, workspaceId: string) =>
  `${projectPath(projectId)}/workspaces/${encodeURIComponent(workspaceId)}/writing`;

async function data<T>(promise: Promise<{ data: ApiResult<T> }>): Promise<T> {
  return (await promise).data.data;
}

export const fetchWriting = {
  state: (projectId: string, workspaceId: string, signal?: AbortSignal) =>
    data<WritingState>(apiService.get<ApiResult<WritingState>>(base(projectId, workspaceId), undefined, { signal })),
  /** Start the writing: on the workspace's own package, or on the approved studies `choice` names. */
  manuscript: (projectId: string, workspaceId: string, choice?: StudiesChoice) =>
    data<WritingState>(apiService.post<ApiResult<WritingState>>(`${base(projectId, workspaceId)}/manuscript`, choice)),
  studies: (projectId: string, workspaceId: string, signal?: AbortSignal) =>
    data<ApprovedStudy[]>(
      apiService.get<ApiResult<ApprovedStudy[]>>(`${base(projectId, workspaceId)}/studies`, undefined, { signal }),
    ),
  checkStudies: (projectId: string, workspaceId: string, studies: NamedStudy[], signal?: AbortSignal) =>
    data<StudiesCheck>(
      apiService.post<ApiResult<StudiesCheck>>(
        `${base(projectId, workspaceId)}/studies/check`,
        { studies },
        { signal },
      ),
    ),
  start: (projectId: string, workspaceId: string) =>
    data<WritingState>(apiService.post<ApiResult<WritingState>>(`${base(projectId, workspaceId)}/start`, {})),
  accept: (
    projectId: string,
    workspaceId: string,
    body: { title?: string; warrants?: Record<string, string>; sections?: Record<string, string[]> },
  ) => data<WritingState>(apiService.post<ApiResult<WritingState>>(`${base(projectId, workspaceId)}/outline`, body)),
  feedback: (projectId: string, workspaceId: string, body: { section: string; text: string }) =>
    data<WritingState>(apiService.post<ApiResult<WritingState>>(`${base(projectId, workspaceId)}/feedback`, body)),
  file: (projectId: string, workspaceId: string, format: "pdf" | "md" | "tex") =>
    requestDownload(`${base(projectId, workspaceId)}/paper.${format}`),
};
