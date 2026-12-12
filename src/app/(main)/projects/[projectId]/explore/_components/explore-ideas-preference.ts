const STORAGE_KEY = "explore:show-suggested-questions";

export function readExploreIdeasPreference(storage?: Pick<Storage, "getItem">): boolean {
  try {
    const target = storage ?? (typeof window === "undefined" ? null : window.localStorage);
    return target?.getItem(STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function writeExploreIdeasPreference(open: boolean, storage?: Pick<Storage, "setItem">): void {
  try {
    const target = storage ?? (typeof window === "undefined" ? null : window.localStorage);
    target?.setItem(STORAGE_KEY, String(open));
  } catch {
    // Storage can be unavailable in private or restricted browsing contexts.
  }
}
