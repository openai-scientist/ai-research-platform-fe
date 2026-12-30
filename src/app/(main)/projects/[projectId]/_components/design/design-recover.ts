import { ApiError } from "@/types/api";

/** Whether the answer was lost on the way, so the backend may still be doing the work. */
export function answerLost(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.code === "TIMEOUT" || error.code === "NETWORK_ERROR") return true;
  // the rewrite proxy answers with a bare 5xx when it loses the backend
  return error.code === "HTTP_ERROR" && error.status >= 500;
}

/**
 * A long call whose result the backend saves whether or not its answer arrives: after a lost answer
 * the saved state is read until it shows the result, or until `windowMs` from the start has passed.
 * The caller stays busy all that time, so the work is not started twice.
 */
export async function savedDespiteLoss<T>({
  call,
  read,
  saved,
  onLost,
  windowMs,
  everyMs = 5000,
  wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  now = Date.now,
}: {
  call: () => Promise<T>;
  read: () => Promise<T>;
  saved: (state: T) => boolean;
  onLost?: () => void;
  windowMs: number;
  everyMs?: number;
  wait?: (ms: number) => Promise<void>;
  now?: () => number;
}): Promise<T> {
  const deadline = now() + windowMs;
  try {
    return await call();
  } catch (error) {
    if (!answerLost(error)) throw error;
    onLost?.();
    for (;;) {
      try {
        const state = await read();
        if (saved(state)) return state;
      } catch {
        // still unreachable: try again while there is time
      }
      if (now() >= deadline) throw error;
      await wait(everyMs);
    }
  }
}
