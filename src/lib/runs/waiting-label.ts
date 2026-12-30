/**
 * The one name, on every screen, of an open run nothing works in: it waits for the person who started it,
 * whether the agent asked something or simply stopped. `mayAct`: the reader may answer in a run of someone else.
 */
export function waitingLabel(mine: boolean, starter?: string | null, mayAct = false): string {
  if (mine) return "Waiting for you";
  if (mayAct) return starter ? `Waiting for ${starter} or you` : "Waiting for an answer";
  return starter ? `Waiting for ${starter}` : "Waiting";
}
