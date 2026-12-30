/**
 * The check before someone answers a gate of a run that another person started. It is asked once per
 * run until the page is reloaded; opening sealed rows cannot be taken back, so that asks every time.
 */
export interface AnswerRequest {
  runId: string;
  starterId: string | null | undefined;
  viewerId: string | undefined;
  sealed?: boolean;
}

/** A missing starter counts as the viewer's own run. */
export const isAnothersRun = (starterId: string | null | undefined, viewerId: string | undefined) =>
  Boolean(starterId && viewerId && starterId !== viewerId);

export function needsConfirmation(request: AnswerRequest, confirmed: ReadonlySet<string>) {
  if (!isAnothersRun(request.starterId, request.viewerId)) return false;
  return Boolean(request.sealed) || !confirmed.has(request.runId);
}

/** Runs one send and puts the typed text back when the person cancelled it. */
export async function sendKeepingDraft(send: () => unknown, restore: () => void): Promise<void> {
  if ((await send()) === false) restore();
}

/** Holds the one question on screen. `ask` answers false while another question is still open. */
export function createAnswerGate<Question>(confirmed: Set<string>, show: (question: Question | null) => void) {
  let settle: ((ok: boolean) => void) | null = null;
  let waitingRun = "";
  const answer = (ok: boolean) => {
    if (!settle) return;
    if (ok) confirmed.add(waitingRun);
    const done = settle;
    settle = null;
    show(null);
    done(ok);
  };
  return {
    ask(request: AnswerRequest, question: Question): Promise<boolean> {
      if (!needsConfirmation(request, confirmed)) return Promise.resolve(true);
      if (settle) return Promise.resolve(false);
      waitingRun = request.runId;
      show(question);
      return new Promise((resolve) => {
        settle = resolve;
      });
    },
    answer,
  };
}
