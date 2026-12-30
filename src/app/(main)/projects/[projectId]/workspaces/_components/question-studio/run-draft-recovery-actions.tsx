"use client";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

export function RunDraftRecoveryActions({
  disabled,
  runNumber,
  onInspect,
  onDiscard,
}: {
  disabled: boolean;
  runNumber?: number;
  onInspect?: () => void;
  onDiscard: () => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {onInspect && (
        <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={onInspect}>
          Open saved run {runNumber != null ? `#${String(runNumber).padStart(3, "0")}` : ""}
        </Button>
      )}
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button type="button" variant="outline" size="sm" disabled={disabled}>
            Discard local draft
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard this local setup draft?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes only the draft in this browser tab. It does not cancel pending server requests, delete saved
              runs, or stop an agent. Review Run history before starting again: a request with an unknown outcome may
              still finish.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep draft</AlertDialogCancel>
            <AlertDialogAction onClick={onDiscard}>Discard draft</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
