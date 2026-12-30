import type { WorkspaceRunRecord } from "@/lib/api/services/hsw";
import { type RunStart, type StageRun, stageRuns } from "@/lib/api/services/stage-runs";
import { ApiError } from "@/types/api";

/** Journal confirmed and uncertain writes; the wizard persists this across unmounts. */
export interface QuestionRunSetup {
  run: WorkspaceRunRecord | null;
  saved: Record<string, string>;
  pending?: Record<string, string>;
  creation?: { request: RunStart; beforeIds: string[] };
}

export class RunSetupUncertainError extends Error {
  constructor(
    message: string,
    public readonly candidates: StageRun[] = [],
  ) {
    super(message);
  }
}

function wasRejected(error: unknown) {
  return error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408;
}

/** Compare submitted fields only; never infer that a missing read proves an in-flight write was rejected. */
export function matchesSavedFields(expected: unknown, actual: unknown): boolean {
  if (expected === "" && (actual === undefined || actual === null)) return true;
  if (Array.isArray(expected))
    return (
      Array.isArray(actual) &&
      expected.length === actual.length &&
      expected.every((value, i) => matchesSavedFields(value, actual[i]))
    );
  if (expected && typeof expected === "object") {
    if (!actual || typeof actual !== "object" || Array.isArray(actual)) return false;
    return Object.entries(expected).every(([key, value]) =>
      matchesSavedFields(value, (actual as Record<string, unknown>)[key]),
    );
  }
  return expected === actual;
}

export async function ensureQuestionRun(
  projectId: string,
  workspaceId: string,
  setup: QuestionRunSetup,
  request: RunStart,
  checkpoint: () => void,
  userId: string,
): Promise<WorkspaceRunRecord> {
  if (setup.run) return setup.run;
  const history = (await stageRuns.history(projectId)).data.filter((run) => run.workspace_id === workspaceId);
  if (setup.creation) {
    const pending = setup.creation;
    const candidates = history.filter(
      (run) =>
        !pending.beforeIds.includes(run.id) &&
        run.started_by === userId &&
        run.title === pending.request.title &&
        (run.purpose ?? "") === (pending.request.purpose ?? "") &&
        matchesRunSource(pending.request, run),
    );
    throw new RunSetupUncertainError(
      "The previous run creation has an unknown outcome. Check saved runs before continuing; another run will not be created.",
      candidates,
    );
  }
  setup.creation = { request, beforeIds: history.map((run) => run.id) };
  try {
    checkpoint();
  } catch (error) {
    delete setup.creation;
    throw error;
  }
  try {
    setup.run = (await stageRuns.start(projectId, workspaceId, request)).data;
    delete setup.creation;
    checkpoint();
    return setup.run;
  } catch (error) {
    if (wasRejected(error)) delete setup.creation;
    checkpoint();
    throw error;
  }
}

export function matchesRunSource(request: RunStart, run: StageRun): boolean {
  if (request.question_link_id)
    return run.question_intake?.mode === "dsw" && run.lineage?.link?.id === request.question_link_id;
  if (request.question_intake) return matchesSavedFields(request.question_intake, run.question_intake);
  return false;
}

export function recoveredRunSource(run: StageRun): string {
  if (run.question_intake?.mode === "literature_only")
    return `Literature only · ${run.question_intake.public_sources ?? "Search policy unavailable"}`;
  if (run.question_intake?.mode === "dsw") return `Data handoff · link ${run.lineage?.link?.id ?? "unavailable"}`;
  return "Source unavailable";
}

export async function saveQuestionRunStep(
  setup: QuestionRunSetup,
  step: string,
  payload: unknown,
  save: () => Promise<unknown>,
  reconcile?: () => Promise<boolean>,
  checkpoint: () => void = () => undefined,
) {
  const fingerprint = JSON.stringify(payload);
  if (setup.saved[step] === fingerprint) return;
  if (setup.pending?.[step]) {
    if (setup.pending[step] !== fingerprint || !reconcile || !(await reconcile())) {
      throw new RunSetupUncertainError(
        `The previous ${step} request has an unknown outcome. Check the saved run before retrying; no duplicate request was sent.`,
      );
    }
  } else {
    setup.pending ??= {};
    setup.pending[step] = fingerprint;
    try {
      checkpoint();
    } catch (error) {
      delete setup.pending[step];
      throw error;
    }
    try {
      await save();
    } catch (error) {
      if (wasRejected(error)) delete setup.pending[step];
      checkpoint();
      throw error;
    }
  }
  setup.saved[step] = fingerprint;
  delete setup.pending?.[step];
  checkpoint();
}
