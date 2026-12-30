import type { ApiResult } from "@/types/api";

import apiService from "../../core";
import { projectPath } from "../../request";
import { workspacePath } from "../fetch-workspaces";

export * from "./studio-summary";

export const questionWorkspacePath = (projectId: string, workspaceId: string) =>
  `${workspacePath(projectId, workspaceId)}/question`;

export type QuestionPhaseKey =
  | "context"
  | "question"
  | "literature"
  | "synthesis"
  | "hypothesis"
  | "critique"
  | "handoff";

export interface QuestionPhaseExit {
  key: string;
  output: string;
  description: string;
  guidance?: string;
  met: boolean;
  minimum?: boolean;
  integrity?: boolean;
  why?: string;
}

export interface QuestionPhaseOutput {
  key: string;
  name: string;
  description: string;
  made: boolean;
}

export interface QuestionPhaseItem {
  phase: number;
  key: QuestionPhaseKey;
  name: string;
  why?: string;
  state: "done" | "in_progress" | "not_started" | "not_applicable";
  current: boolean;
  ready: boolean;
  outputs: QuestionPhaseOutput[];
  exit: QuestionPhaseExit[];
}

export interface QuestionPhasesResponse {
  phases: QuestionPhaseItem[];
  current: QuestionPhaseKey;
  summaries: Array<{
    id?: string;
    phase: string;
    summary?: string;
    text?: string;
    by?: string;
    at?: string;
    open?: string[];
  }>;
  limitations: Array<string | Record<string, unknown>>;
}

export interface ResearchQuestionItem {
  id: string;
  text: string;
  source?: string;
  why_it_matters?: string;
  kind: string;
  family: string;
  unit?: string;
  population?: string;
  targets?: Record<string, string[]>;
  done_when?: string;
  refs?: string[];
  ceiling?: string;
  ceiling_reasons?: string[];
  chosen?: boolean;
  chosen_by?: string | null;
  chosen_reason?: string;
  threats?: string[];
  rivals?: string[];
}

export interface HypothesisItem {
  id: string;
  question_id?: string;
  question?: string;
  form: string;
  statement: string;
  refuted_if?: string | null;
  rival?: boolean;
  rival_prediction?: string;
  reasoning?: string[];
  chain?: { theory?: string; theory_grounds?: string[]; mechanism?: string; secondary?: string[] } | null;
  columns?: Record<string, string[]>;
  grounds?: string[];
  limits?: string[];
  prediction?: Record<string, unknown> | string | null;
  sesoi?: { value?: number; metric?: string; source?: string; [key: string]: unknown } | null;
  test?: {
    quantity?: string;
    unit?: string;
    rows?: string;
    supports?: string;
    refutes?: string;
    undecided?: string;
    decision?: string;
    direction?: string;
  } | null;
}

export interface QuestionProgressResponse {
  questions: ResearchQuestionItem[];
  hypotheses: HypothesisItem[];
  hypothesis_candidates?: Record<string, unknown>;
  blockers?: Array<Record<string, unknown>>;
  open_blockers?: Array<Record<string, unknown>>;
  data?: {
    workspace_id: string | null;
    version?: string | null;
    domain?: string | null;
    domain_known?: boolean;
    roles?: Record<string, unknown>;
    readiness?: string | null;
    pin_status?: string | null;
    pin_reason?: string | null;
    handoff?: Record<string, unknown> | null;
    held_out?: {
      rows?: number | null;
      late_seal?: boolean | null;
      rows_seen?: number | null;
      unseen?: number | null;
    };
  };
}

export interface QuestionCanvasResponse {
  stage?: string;
  nodes?: Array<Record<string, unknown>>;
  edges?: Array<Record<string, unknown>>;
  pieces?: Array<Record<string, unknown>> | Record<string, unknown>;
  intake?: {
    problem?: string;
    scope?: string;
    documents?: string[];
    papers?: string[];
  } | null;
  research_intake?: {
    problem?: string;
    scope?: string;
    documents?: string[];
    papers?: string[];
  } | null;
  purpose?: QuestionHandoffResponse["purpose"];
  ethics?: QuestionHandoffResponse["ethics"];
  gaps?: NonNullable<QuestionHandoffResponse["evidence"]>["gaps"];
  evidence_matrix?: NonNullable<QuestionHandoffResponse["evidence"]>["matrix"];
  critique?: QuestionHandoffResponse["critique"];
}

export interface QuestionLiteratureResponse {
  protocol?: {
    include?: string[];
    exclude?: string[];
    queries?: string[];
    reason?: string;
    kind?: string;
    review?: string;
    stopping_rule?: string;
  } | null;
  searches?: Array<Record<string, unknown>>;
  source_proposals?: Array<Record<string, unknown>>;
  screening?: Record<string, unknown>;
  reports?: Array<{
    id?: string;
    title?: string;
    doi?: string | null;
    year?: number | null;
    venue?: string | null;
    authors?: string[];
    included?: boolean;
    stance?: string;
    quote?: string;
    reason?: string;
    verified?: boolean;
    risk_of_bias?: string;
  }>;
  flow?: Record<string, number>;
  scope?: Record<string, unknown> | null;
}

export interface EvidenceSourceObject {
  kind?: string;
  title?: string;
  doi?: string | null;
  [key: string]: unknown;
}

export interface QuestionEvidenceResponse {
  entries?: Array<{
    id?: string;
    type?: string;
    title?: string;
    claim?: string;
    text?: string;
    source?: string | EvidenceSourceObject | null;
    method?: string | null;
    verification?: string;
    limitation?: string | null;
    stale?: boolean;
  }>;
  counts?: Record<string, number>;
  limitations?: Array<string | Record<string, unknown>>;
}

export interface WorkspaceRunRecord {
  id: string;
  workspace_id: string;
  number: number;
  title: string;
  purpose?: string | null;
  trigger?: string;
  status: "running" | "completed" | "failed" | "stopped" | "abandoned" | string;
  started_at?: string | null;
  started_by?: string | null;
  finished_at?: string | null;
  finished_by?: string | null;
  reason?: string | null;
  outputs?: {
    products?: Array<Record<string, unknown>>;
    [key: string]: unknown;
  } | null;
  metrics?: Record<string, unknown> | null;
  seq?: { from: number; to: number | null };
  /** What completing it with `hand_on` did: the handoff to the next stage, or null when it was not handed on. */
  handed_on?: WorkspaceLinkRecord | null;
}

export interface QuestionConsideredItem {
  id: string;
  kind: "question" | "hypothesis" | string;
  text: string;
  kept: boolean;
  family?: string | null;
  form?: string | null;
  refs?: string[];
  why_not?: string;
}

export interface QuestionRequestBackItem {
  asked: string;
  reason: string;
  by?: string;
}

export interface QuestionHandoffResponse {
  schema_version?: string;
  outcome?: "handed" | "stopped" | string;
  question?: ResearchQuestionItem | null;
  hypotheses?: HypothesisItem[];
  considered?: QuestionConsideredItem[];
  requests_back?: QuestionRequestBackItem[];
  limitations?: Array<string | Record<string, unknown>>;
  readiness?: string | Record<string, unknown>;
  ready_for_design?: boolean;
  not_ready?: string[];
  handed?: boolean;
  intake?: {
    problem?: string;
    scope?: string;
    documents?: string[];
    papers?: string[];
  } | null;
  purpose?: {
    use?: string;
    users?: string;
    if_a?: string;
    if_b?: string;
    same_action?: boolean;
  } | null;
  ethics?: {
    items?: Array<{
      key?: string;
      question?: string;
      system?: string;
      answered?: boolean;
      known?: boolean;
      answer?: string;
      choice?: string;
      reason?: string;
    }>;
    review?: { decision?: string; answer?: string; known?: boolean } | null;
    warnings?: string[];
  } | null;
  evidence?: {
    gaps?: Array<{
      id?: string;
      kind?: string;
      text?: string;
      scope?: string;
      cards?: string[];
      justification?: {
        known?: string;
        open_problem?: string;
        contribution?: string;
      } | null;
    }>;
    matrix?: {
      comparisons?: Array<{
        id?: string;
        focus?: string;
        relationship?: string;
        differences?: string;
        limits?: string;
        next_step?: string;
      }>;
    };
  } | null;
  critique?: {
    state?: string;
    model?: string;
    objections?: Array<{
      subject?: string;
      check?: string;
      text?: string;
      clear_when?: string;
      rejected_why?: string | null;
      severity?: string;
      blocking?: boolean;
      answer?: {
        outcome?: string;
        why?: string;
        by?: string;
      } | null;
    }>;
  } | null;
  [key: string]: unknown;
}

const withRunId = (path: string, runId?: string | null) =>
  runId ? `${path}?${new URLSearchParams({ run_id: runId })}` : path;

export const hswApi = {
  getPhases: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<QuestionPhasesResponse>> => {
    const res = await apiService.get<ApiResult<QuestionPhasesResponse>>(
      withRunId(`${workspacePath(projectId, workspaceId)}/phases`, runId),
      undefined,
      { signal },
    );
    return res.data;
  },

  getProgress: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<QuestionProgressResponse>> => {
    const res = await apiService.get<ApiResult<QuestionProgressResponse>>(
      withRunId(`${questionWorkspacePath(projectId, workspaceId)}/progress`, runId),
      undefined,
      { signal },
    );
    return res.data;
  },

  getCanvas: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<QuestionCanvasResponse>> => {
    const res = await apiService.get<ApiResult<QuestionCanvasResponse>>(
      withRunId(`${questionWorkspacePath(projectId, workspaceId)}/canvas`, runId),
      undefined,
      { signal },
    );
    return res.data;
  },

  getLiterature: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<QuestionLiteratureResponse>> => {
    const res = await apiService.get<ApiResult<QuestionLiteratureResponse>>(
      withRunId(`${questionWorkspacePath(projectId, workspaceId)}/literature`, runId),
      undefined,
      { signal },
    );
    return res.data;
  },

  getEvidence: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<QuestionEvidenceResponse>> => {
    const res = await apiService.get<ApiResult<QuestionEvidenceResponse>>(
      withRunId(`${questionWorkspacePath(projectId, workspaceId)}/evidence`, runId),
      undefined,
      { signal },
    );
    return res.data;
  },

  getHandoff: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
    runId?: string | null,
  ): Promise<ApiResult<QuestionHandoffResponse>> => {
    const res = await apiService.get<ApiResult<QuestionHandoffResponse>>(
      withRunId(`${questionWorkspacePath(projectId, workspaceId)}/handoff`, runId),
      undefined,
      { signal },
    );
    return res.data;
  },

  saveIntake: async (
    projectId: string,
    workspaceId: string,
    body: { problem: string; scope?: string; documents?: string[]; papers?: string[] },
    runId?: string | null,
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const res = await apiService.post<ApiResult<Record<string, unknown>>>(
      withRunId(`${questionWorkspacePath(projectId, workspaceId)}/intake`, runId),
      body,
    );
    return res.data;
  },

  savePurpose: async (
    projectId: string,
    workspaceId: string,
    body: { use: string; users?: string; if_a: string; if_b: string; same_action?: boolean },
    runId?: string | null,
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const res = await apiService.post<ApiResult<Record<string, unknown>>>(
      withRunId(`${questionWorkspacePath(projectId, workspaceId)}/purpose`, runId),
      body,
    );
    return res.data;
  },

  proposeQuestion: async (
    projectId: string,
    workspaceId: string,
    body: {
      text: string;
      kind: string;
      family: string;
      why_it_matters?: string;
      unit?: string;
      population?: string;
      targets?: Record<string, string[]>;
      done_when?: string;
    },
    runId?: string | null,
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const res = await apiService.post<ApiResult<Record<string, unknown>>>(
      withRunId(`${questionWorkspacePath(projectId, workspaceId)}/questions`, runId),
      body,
    );
    return res.data;
  },

  chooseQuestion: async (
    projectId: string,
    workspaceId: string,
    questionId: string,
    reason: string,
    runId?: string | null,
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const res = await apiService.post<ApiResult<Record<string, unknown>>>(
      withRunId(
        `${questionWorkspacePath(projectId, workspaceId)}/questions/${encodeURIComponent(questionId)}/choose`,
        runId,
      ),
      { reason },
    );
    return res.data;
  },

  writeHypothesis: async (
    projectId: string,
    workspaceId: string,
    body: {
      question_id: string;
      form: string;
      statement: string;
      refuted_if?: string | null;
      rival?: boolean;
      rival_prediction?: string;
      /** The reasoning the hypothesis is the last link of: theory (with kept, quote-checked cards) and mechanism. */
      chain?: { theory: string; theory_grounds: string[]; mechanism: string; secondary?: string[] } | null;
      reasoning?: string[];
      /** The current hypothesis this one is a new version of. */
      replaces?: string;
    },
    runId?: string | null,
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const res = await apiService.post<ApiResult<Record<string, unknown>>>(
      withRunId(`${questionWorkspacePath(projectId, workspaceId)}/hypotheses`, runId),
      body,
    );
    return res.data;
  },

  withdrawHypothesis: async (
    projectId: string,
    workspaceId: string,
    hypothesisId: string,
    reason: string,
    runId?: string | null,
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const res = await apiService.post<ApiResult<Record<string, unknown>>>(
      withRunId(
        `${questionWorkspacePath(projectId, workspaceId)}/hypotheses/${encodeURIComponent(hypothesisId)}/withdraw`,
        runId,
      ),
      { reason },
    );
    return res.data;
  },

  runCritique: async (
    projectId: string,
    workspaceId: string,
    runId?: string | null,
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const res = await apiService.post<ApiResult<Record<string, unknown>>>(
      withRunId(`${questionWorkspacePath(projectId, workspaceId)}/critique`, runId),
      {},
      { timeout: 230_000 },
    );
    return res.data;
  },

  startTurn: async (
    projectId: string,
    workspaceId: string,
    text: string,
    runId?: string | null,
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const res = await apiService.post<ApiResult<Record<string, unknown>>>(
      withRunId(`${workspacePath(projectId, workspaceId)}/turns`, runId),
      { text },
    );
    return res.data;
  },

  askTutor: async (
    projectId: string,
    workspaceId: string,
    text: string,
    runId?: string | null,
  ): Promise<ApiResult<Record<string, unknown>>> => {
    const res = await apiService.post<ApiResult<Record<string, unknown>>>(
      withRunId(`${workspacePath(projectId, workspaceId)}/ask`, runId),
      { text },
    );
    return res.data;
  },

  listRuns: async (
    projectId: string,
    workspaceId: string,
    signal?: AbortSignal,
  ): Promise<ApiResult<WorkspaceRunRecord[]>> => {
    const res = await apiService.get<ApiResult<WorkspaceRunRecord[]>>(
      `${workspacePath(projectId, workspaceId)}/runs`,
      undefined,
      { signal },
    );
    return res.data;
  },

  startRun: async (
    projectId: string,
    workspaceId: string,
    body: {
      title: string;
      purpose?: string | null;
      mode?: "guided" | "together" | "auto";
    },
  ): Promise<ApiResult<WorkspaceRunRecord>> => {
    const res = await apiService.post<ApiResult<WorkspaceRunRecord>>(
      `${workspacePath(projectId, workspaceId)}/runs`,
      body,
    );
    return res.data;
  },

  finishRun: async (
    projectId: string,
    workspaceId: string,
    runId: string,
    body: {
      status: "completed" | "stopped" | "abandoned" | "failed";
      reason?: string | null;
    },
  ): Promise<ApiResult<WorkspaceRunRecord>> => {
    const res = await apiService.post<ApiResult<WorkspaceRunRecord>>(
      `${workspacePath(projectId, workspaceId)}/runs/${encodeURIComponent(runId)}/finish`,
      body,
    );
    return res.data;
  },
};

/** The statuses of a link, as `management/workspace/links.py` writes them. */
export type WorkspaceLinkStatus =
  | "submitted"
  | "changes_requested"
  | "approved"
  | "rejected"
  | "withdrawn"
  | "accepted"
  | "declined";

export interface WorkspaceLinkDecision {
  decision: "approve" | "request_changes" | "reject";
  reason?: string | null;
  comments?: string | null;
  conditions?: string[];
  by?: string | null;
  at?: string | null;
  on_version?: number;
  self_approved?: boolean;
  /** Approved when the plan was locked: the request for Execution did not ask a second time. */
  with_lock?: boolean;
}

export interface WorkspaceLinkRecord {
  id: string;
  version: number;
  status: WorkspaceLinkStatus;
  status_text?: string;
  source?: {
    workspace_id?: string;
    workspace_name?: string;
    kind?: string;
    run_id?: string;
    run_number?: number;
  };
  target?: {
    workspace_id?: string;
    workspace_name?: string;
    kind?: string;
  };
  items?: Array<{
    object_id: string;
    version: number;
    kind?: string;
    /** Only on a single link read: `committed` until the publication is replaced. */
    current_status?: string | null;
    /** What a reviewer reads of the item; its fields depend on the kind. */
    preview?: { family_key?: string | null; [key: string]: unknown } | null;
  }>;
  message?: string;
  requested_by?: string;
  requested_at?: string;
  decision?: WorkspaceLinkDecision | null;
  /** On a request sent again: the decision that asked for changes. */
  previous_decision?: WorkspaceLinkDecision | null;
  response?: { note?: string | null; by?: string; at?: string } | null;
  withdrawn?: { reason?: string | null; by?: string; at?: string } | null;
  [key: string]: unknown;
}

export const workspaceLinksApi = {
  listLinks: async (projectId: string, signal?: AbortSignal): Promise<ApiResult<WorkspaceLinkRecord[]>> => {
    const res = await apiService.get<ApiResult<WorkspaceLinkRecord[]>>(`${projectPath(projectId)}/links`, undefined, {
      signal,
    });
    return res.data;
  },

  requestLink: async (
    projectId: string,
    body: {
      source_workspace_id: string;
      target_workspace_id: string;
      run_id: string;
      items?: Array<{ object_id: string; version: number }>;
      message: string;
      question_intake?: {
        mode: "dsw" | "literature_only";
        objective?: string | null;
        documents?: Array<{ file_id: string; sha256?: string | null }>;
        public_sources?: "selected_only" | "search_allowed" | "propose_first";
      } | null;
    },
  ): Promise<ApiResult<WorkspaceLinkRecord>> => {
    const res = await apiService.post<ApiResult<WorkspaceLinkRecord>>(`${projectPath(projectId)}/links`, body);
    return res.data;
  },

  decideLink: async (
    projectId: string,
    linkId: string,
    body: {
      version: number;
      decision: "approve" | "request_changes" | "reject";
      reason?: string | null;
      comments?: string | null;
      approved?: Array<{ object_id: string; version: number }>;
      conditions?: string[];
      /** With an approval: the next stage receives it at once, without the requester accepting it first. */
      pass_on?: boolean;
    },
  ): Promise<ApiResult<WorkspaceLinkRecord>> => {
    const res = await apiService.post<ApiResult<WorkspaceLinkRecord>>(
      `${projectPath(projectId)}/links/${encodeURIComponent(linkId)}/decision`,
      body,
    );
    return res.data;
  },

  getLink: async (projectId: string, linkId: string, signal?: AbortSignal): Promise<ApiResult<WorkspaceLinkRecord>> => {
    const res = await apiService.get<ApiResult<WorkspaceLinkRecord>>(
      `${projectPath(projectId)}/links/${encodeURIComponent(linkId)}`,
      undefined,
      { signal },
    );
    return res.data;
  },

  reviseLink: async (
    projectId: string,
    linkId: string,
    body: { message?: string | null; run_id?: string | null; items?: Array<{ object_id: string; version: number }> },
  ): Promise<ApiResult<WorkspaceLinkRecord>> => {
    const res = await apiService.post<ApiResult<WorkspaceLinkRecord>>(
      `${projectPath(projectId)}/links/${encodeURIComponent(linkId)}/revise`,
      body,
    );
    return res.data;
  },

  withdrawLink: async (
    projectId: string,
    linkId: string,
    body: { reason?: string | null } = {},
  ): Promise<ApiResult<WorkspaceLinkRecord>> => {
    const res = await apiService.post<ApiResult<WorkspaceLinkRecord>>(
      `${projectPath(projectId)}/links/${encodeURIComponent(linkId)}/withdraw`,
      body,
    );
    return res.data;
  },

  respondLink: async (
    projectId: string,
    linkId: string,
    body: {
      accept: boolean;
      note?: string | null;
    },
  ): Promise<ApiResult<WorkspaceLinkRecord>> => {
    const res = await apiService.post<ApiResult<WorkspaceLinkRecord>>(
      `${projectPath(projectId)}/links/${encodeURIComponent(linkId)}/response`,
      body,
    );
    return res.data;
  },
};

export interface LinkAndPinResult {
  pinned: boolean;
  pendingApproval: boolean;
  reason?: string;
}

const PINNABLE: readonly WorkspaceLinkStatus[] = ["submitted", "changes_requested", "approved", "accepted"];

const notPinned = (reason: string, pendingApproval = false): LinkAndPinResult => ({
  pinned: false,
  pendingApproval,
  reason,
});

/**
 * Hands a finished Data run's `data.handoff` to a Hypothesis workspace through the link lifecycle
 * (`request -> approve -> accept`). It never finishes a run, approves only for a Project Manager and only the
 * caller's own request, and accepts only the caller's own request.
 */
export async function linkAndPinDataWorkspace({
  projectId,
  sourceWorkspaceId,
  targetWorkspaceId,
  objective,
  userId,
  canManage,
}: {
  projectId: string;
  sourceWorkspaceId: string;
  targetWorkspaceId: string;
  objective?: string | null;
  userId: string | null;
  canManage: boolean;
}): Promise<LinkAndPinResult> {
  const sourceRuns = (await hswApi.listRuns(projectId, sourceWorkspaceId)).data ?? [];
  const hasProducts = (run: WorkspaceRunRecord) => ((run.outputs?.products?.length ?? 0) > 0 ? 1 : 0);
  const completed = sourceRuns
    .filter((run) => run.status === "completed")
    .sort((a, b) => hasProducts(b) - hasProducts(a) || b.number - a.number);
  if (completed.length === 0) {
    return notPinned("Finish the Data run first. Only a finished run can be handed off.");
  }

  const findLink = async (runId: string) =>
    ((await workspaceLinksApi.listLinks(projectId)).data ?? []).find(
      (item) =>
        item.source?.run_id === runId &&
        item.target?.workspace_id === targetWorkspaceId &&
        PINNABLE.includes(item.status),
    );

  let link: WorkspaceLinkRecord | undefined;
  let lastError: unknown = null;
  for (const run of completed) {
    link = await findLink(run.id);
    if (link) break;
    try {
      link = (
        await workspaceLinksApi.requestLink(projectId, {
          source_workspace_id: sourceWorkspaceId,
          target_workspace_id: targetWorkspaceId,
          run_id: run.id,
          items: [],
          message: objective?.trim() || "Link published Data Card for hypothesis formulation.",
          question_intake: {
            mode: "dsw",
            objective: objective?.trim() || null,
            documents: [],
            public_sources: "propose_first",
          },
        })
      ).data;
      break;
    } catch (error) {
      lastError = error;
    }
  }

  if (!link) {
    return notPinned(
      lastError instanceof Error && lastError.message
        ? lastError.message
        : "No published Data Card found in the selected Data workspace.",
    );
  }
  if (link.status === "accepted") return { pinned: true, pendingApproval: false };

  const mine = Boolean(userId) && link.requested_by === userId;
  if (link.status === "changes_requested") {
    return notPinned("A Project Manager asked for changes to this handoff. Open Handoffs to answer.");
  }
  if (link.status === "submitted") {
    if (!mine) return notPinned("Another member already requested this handoff. Review it in Handoffs.", true);
    if (!canManage) return notPinned("Handoff requested. Waiting for a Project Manager to approve it.", true);
    link = (
      await workspaceLinksApi.decideLink(projectId, link.id, {
        version: link.version,
        decision: "approve",
        approved: [],
      })
    ).data;
  } else if (!mine) {
    return notPinned("This handoff is approved and waits for the member who requested it to accept.", true);
  }

  // Accepting a link only pins its approved inputs; it never starts or stops a Data run.
  await workspaceLinksApi.respondLink(projectId, link.id, { accept: true });
  return { pinned: true, pendingApproval: false };
}
