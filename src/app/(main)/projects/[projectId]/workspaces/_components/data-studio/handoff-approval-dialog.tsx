"use client";

import { useState } from "react";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

import { dswTone } from "./studio-tone";
import { decideHandoff } from "./workspace-adapter";

/** Approve or reject a handoff to the next module. The decision is kept in the adapter until the API has approvals. */
export function HandoffApprovalDialog({
  projectId,
  runId,
  title,
  detail,
  canWrite,
  open,
  onOpenChange,
}: {
  projectId: string;
  runId: string;
  title: string;
  detail: string;
  canWrite: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [note, setNote] = useState("");
  const decide = (state: "approved" | "rejected") => {
    decideHandoff(projectId, runId, state, note);
    toast.success(state === "approved" ? "Handoff approved" : "Handoff rejected", { description: title });
    setNote("");
    onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{detail}</DialogDescription>
        </DialogHeader>
        <p className={`rounded-lg border p-3 text-sm ${dswTone.attention}`}>
          Approving makes the published version available to the Question module. Rejecting keeps it in this workspace.
        </p>
        <Textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          aria-label="Note for the decision"
          placeholder="Add a note (optional)"
          disabled={!canWrite}
        />
        <DialogFooter>
          <Button variant="outline" disabled={!canWrite} onClick={() => decide("rejected")}>
            Reject
          </Button>
          <Button disabled={!canWrite} onClick={() => decide("approved")}>
            Approve handoff
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
