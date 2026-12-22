/** A draft that gives a setting back to the wider scope on save. */
export const UNSET_SENTINEL = Symbol("unset");
export type DraftValue = unknown;
export type ConfigDrafts = Record<string, DraftValue>;

export function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }
  return false;
}

/** The body of a save: what to choose at this scope and what to give back to the wider one. */
export function buildConfigChanges(dirtyKeys: readonly string[], drafts: ConfigDrafts) {
  const set: Record<string, unknown> = {};
  const unset: string[] = [];
  for (const key of dirtyKeys) {
    if (drafts[key] === UNSET_SENTINEL) unset.push(key);
    else set[key] = drafts[key];
  }
  return { set, unset };
}
