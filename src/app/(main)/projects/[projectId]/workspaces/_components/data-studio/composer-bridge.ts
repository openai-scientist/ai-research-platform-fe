"use client";
import { createContext, type MutableRefObject, useContext } from "react";

export type ComposerBridge = {
  submit: (text: string) => void;
  stop: () => void;
  canQueue: boolean;
  disabled: boolean;
};
export const ComposerBridgeContext = createContext<MutableRefObject<ComposerBridge | null> | null>(null);
export function useComposerBridge() {
  const value = useContext(ComposerBridgeContext);
  if (!value) throw new Error("StudioComposer requires a workspace thread runtime");
  return value;
}
