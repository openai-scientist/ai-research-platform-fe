"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type Mode = "data" | "papers";

export function requiresExploreModeConfirmation(mode: Mode, next: Mode, hasData: boolean, hasPapers: boolean): boolean {
  return next !== mode && (mode === "data" ? hasData : hasPapers);
}

export function useExploreModeConfirmation(mode: Mode, hasData: boolean, hasPapers: boolean) {
  const [target, setTarget] = useState<Mode | null>(null);
  const pending = useRef<((confirmed: boolean) => void) | null>(null);
  const settle = useCallback((confirmed: boolean) => {
    const resolve = pending.current;
    pending.current = null;
    setTarget(null);
    resolve?.(confirmed);
  }, []);
  useEffect(
    () => () => {
      pending.current?.(false);
      pending.current = null;
    },
    [],
  );
  const confirmMode = useCallback(
    (next: Mode): Promise<boolean> => {
      if (!requiresExploreModeConfirmation(mode, next, hasData, hasPapers)) return Promise.resolve(true);
      if (pending.current) return Promise.resolve(false);
      setTarget(next);
      return new Promise((resolve) => {
        pending.current = resolve;
      });
    },
    [hasData, hasPapers, mode],
  );
  const dialog = (
    <AlertDialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) settle(false);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Switch to {target === "papers" ? "Documents" : "Data"}?</AlertDialogTitle>
          <AlertDialogDescription>
            Only {target === "papers" ? "documents" : "datasets"} will be used for your questions. Your current sources
            remain saved so you can return to them.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => settle(false)}>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => settle(true)}>Switch mode</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return { confirmMode, dialog, confirmationOpen: target !== null, cancelConfirmation: () => settle(false) };
}
