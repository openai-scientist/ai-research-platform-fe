let viewed: string | null = null;

/** The studio on screen names its run here, so a notice about that run is not news. Returns the clean-up. */
export function viewRun(runId: string) {
  viewed = runId;
  return () => {
    if (viewed === runId) viewed = null;
  };
}

export const isRunOnScreen = (runId: string | null | undefined) =>
  Boolean(runId) && viewed === runId && document.visibilityState === "visible";
