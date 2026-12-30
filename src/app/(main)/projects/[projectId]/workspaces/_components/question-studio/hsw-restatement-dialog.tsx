"use client";

import { useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { RunAnswerNotice, useRunAnswerGate } from "@/components/run-answer-gate";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { invalidateHswWorkspace } from "@/hooks/use-hsw-workflow";
import { stageRuns } from "@/lib/api/services/stage-runs";

import { handedOnSays } from "../data-studio/handoff-next";

/**
 * Complete a Hypothesis run whose review rounds are spent: the work changed after the last
 * review, so the researcher states what was repaired; the backend accepts it only once the agent
 * has rechecked at least one finding as fixed, with its evidence (REPAIRS_REQUIRED otherwise).
 */
export function RestatementDialog({
  open,
  onOpenChange,
  projectId,
  workspaceId,
  runId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  workspaceId: string;
  runId: string;
}) {
  const gate = useRunAnswerGate();
  const queryClient = useQueryClient();
  const [restatement, setRestatement] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (submitting || !restatement.trim()) return;
    if (!(await gate.confirm("your restatement, which completes the run and hands it off"))) return;
    setSubmitting(true);
    try {
      const done = await stageRuns.finish(projectId, workspaceId, runId, "completed", undefined, {
        handoff: true,
        handOn: true,
        restatement: restatement.trim(),
      });
      toast.success("Hypothesis run completed", {
        description: handedOnSays(done.data.handed_on) ?? "The handoff records your restatement of the repairs.",
      });
      setRestatement("");
      onOpenChange(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["stage-history", projectId] }),
        queryClient.invalidateQueries({ queryKey: ["project-links", projectId] }),
        invalidateHswWorkspace(queryClient, projectId, workspaceId),
      ]);
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Could not complete the run.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Complete with a summary of fixes</DialogTitle>
          <DialogDescription>
            The work changed after the last review and no review round is left. Say what you repaired; it is published
            with the handoff so the next stage knows what the review did not see.
          </DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="hsw-restatement">What you fixed, and what is still limited</FieldLabel>
          <FieldDescription>One or two sentences per repaired finding.</FieldDescription>
          <Textarea
            id="hsw-restatement"
            rows={4}
            value={restatement}
            onChange={(e) => setRestatement(e.target.value)}
            placeholder="e.g., Added H2 as a rival equivalence hypothesis with its reasoning, answering the review's point that the set had one hypothesis."
            className="text-sm"
          />
        </Field>
        <RunAnswerNotice />
        <DialogFooter>
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" size="sm" disabled={submitting || !restatement.trim()} onClick={() => void submit()}>
            {submitting && <Spinner data-icon="inline-start" />}
            Complete run
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
