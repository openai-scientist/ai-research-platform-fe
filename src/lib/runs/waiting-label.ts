/**
 * The one name, on every screen, of an open run nothing works in: it waits for the person who started it,
 * whether the agent asked something or simply stopped.
 */
export function waitingLabel(mine: boolean, starter?: string | null): string {
  if (mine) return "Waiting for you";
  return starter ? `Waiting for ${starter}` : "Waiting";
}
