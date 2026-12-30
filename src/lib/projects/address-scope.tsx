"use client";

import { createContext, type ReactNode, useContext, useMemo } from "react";

import { usePathname, useSearchParams } from "next/navigation";

import { type AddressScope, registerAddressScope } from "./address-registry";

const AddressScopeContext = createContext<AddressScope | null>(null);

/** Put around a page that shows one run or one design: says which, whatever form its address takes. */
export function AddressScopeProvider({
  projectId,
  workspaceId,
  runId,
  children,
}: AddressScope & { children: ReactNode }) {
  const pathname = usePathname();
  const scope = useMemo(() => ({ projectId, workspaceId, runId }), [projectId, workspaceId, runId]);
  // during render, not in an effect: the page's own effects, which run first, already call the API
  registerAddressScope(pathname, scope);
  return <AddressScopeContext.Provider value={scope}>{children}</AddressScopeContext.Provider>;
}

export const useAddressScope = () => useContext(AddressScopeContext);

/** The run the address is about: named by the page (short address) or by `?runId=`. */
export function useAddressRunId(): string | null {
  const scope = useContext(AddressScopeContext);
  const query = useSearchParams().get("runId");
  return scope?.runId ?? query;
}
