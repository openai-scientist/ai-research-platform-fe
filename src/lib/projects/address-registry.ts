/**
 * What the page at a path is about, in ids. A short address names a run by number, so code outside
 * React (the API client) reads the ids the page was given rather than the address. Browser only.
 */
export interface AddressScope {
  projectId: string;
  /** Null on a design page, which names a run but no Workspace. */
  workspaceId: string | null;
  /** Undefined: the address says it in `?runId=`. */
  runId?: string;
}

const scopes = new Map<string, AddressScope>();

export function registerAddressScope(pathname: string, scope: AddressScope): void {
  if (typeof window !== "undefined") scopes.set(pathname, scope);
}

export const addressScopeAt = (pathname: string): AddressScope | undefined => scopes.get(pathname);
