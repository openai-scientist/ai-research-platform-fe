/*
 * The writing frame a researcher picks for a run (logos spec 11, WB-101 to WB-108): what the writing bank offers,
 * read only, and the frame the run is written to. The management service takes the bank snapshot when the frame is
 * confirmed; the writing stage reads only that snapshot.
 */

import type { ApiResult } from "@/types/api";

import apiService from "../core";
import type {
  BankRelease,
  BankTechnique,
  Blueprint,
  ContextEntry,
  ContextSummary,
  JournalSummary,
  WritingBankDefault,
} from "./fetch-writing-bank";

interface Cached {
  release: BankRelease | null;
  stale: boolean;
}

/** An offered journal, with the research contexts an admin left on. */
export type OfferedJournal = Omit<JournalSummary, "contexts"> & { contexts: ContextSummary[] };

export interface OfferedJournalsData extends Cached {
  includes_drafts: boolean | null;
  items: OfferedJournal[];
  default: WritingBankDefault | null;
}

export interface OfferedContextData extends Cached {
  journal: JournalSummary;
  context: ContextEntry;
  blueprint: Blueprint;
  techniques: BankTechnique[];
}

/** One design the bank offers for a method the record does not fix (WB-453). */
export interface DesignOption {
  design: string;
  evidence_type: string | null;
  design_name: string | null;
  assignment: string | null;
  evidence_name: string | null;
}

export interface OpenMethod {
  method: string;
  options: DesignOption[];
}

/** What the run keeps of its frame (WB-105). */
export interface RunFrameView {
  artifact_id: string;
  journal_id: string;
  context_id: string;
  bank_release: string;
  bank_commit: string;
  content_hash: string;
  parity_cases: number;
  designs: Record<string, { design: string; evidence_type: string | null }>;
  captured_at: string;
  version: number;
}

export interface RunFrameState {
  /** Whether the writing waits for a frame on this Platform (a bank is configured). */
  required: boolean;
  /** Whether the run's writing stage is waiting for one now. */
  awaiting: boolean;
  frame: RunFrameView | null;
  open_methods: OpenMethod[];
  started_stage_run_id?: string | null;
}

export interface ConfirmFrameBody {
  journal_id: string;
  context_id: string;
  designs: Record<string, { design: string; evidence_type: string | null }>;
}

/** Error codes the service answers with; branch on these, never on the message. */
export const WRITING_FRAME_ERRORS = {
  locked: "WRITING_FRAME_LOCKED",
  unchecked: "WRITING_BANK_RELEASE_UNCHECKED",
  notEnabled: "WRITING_BANK_NOT_ENABLED",
} as const;

const runPath = (projectId: string, runId: string) =>
  `/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(runId)}/writing-frame`;

export const fetchWritingFrame = {
  getOffered: async (signal?: AbortSignal): Promise<ApiResult<OfferedJournalsData>> => {
    const response = await apiService.get<ApiResult<OfferedJournalsData>>("/writing-bank/journals", undefined, {
      signal,
    });
    return response.data;
  },
  getContext: async (
    journalId: string,
    contextId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<OfferedContextData>> => {
    const response = await apiService.get<ApiResult<OfferedContextData>>(
      `/writing-bank/journals/${encodeURIComponent(journalId)}/contexts/${encodeURIComponent(contextId)}`,
      undefined,
      { signal },
    );
    return response.data;
  },
  getRunFrame: async (projectId: string, runId: string, signal?: AbortSignal): Promise<ApiResult<RunFrameState>> => {
    const response = await apiService.get<ApiResult<RunFrameState>>(runPath(projectId, runId), undefined, { signal });
    return response.data;
  },
  confirm: async (projectId: string, runId: string, body: ConfirmFrameBody): Promise<ApiResult<RunFrameState>> => {
    const response = await apiService.put<ApiResult<RunFrameState>>(runPath(projectId, runId), body);
    return response.data;
  },
};
