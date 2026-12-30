"use client";

import { type FormEvent, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { CircleStop } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { useApiMutation } from "@/hooks/use-api";
import { dswRootKey } from "@/hooks/use-dsw-workflow";
import { hswRootKey } from "@/hooks/use-hsw-workflow";
import { stageRuns } from "@/lib/api/services/stage-runs";

export interface EndableRun {
  id: string;
  number: number;
  title?: string | null;
}

/** Ends an open run before its last step: asks why, and says what is kept. */
export function EndRunButton({
  projectId,
  workspaceId,
  run,
  className,
}: {
  projectId: string;
  workspaceId: string;
  run: EndableRun;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const queryClient = useQueryClient();
  const name = `Run #${String(run.number).padStart(3, "0")}`;
  const end = useApiMutation<unknown, string>(
    (why) => stageRuns.finish(projectId, workspaceId, run.id, "stopped", why),
    [
      ["stage-history", projectId],
      ["stage-run-detail", projectId, workspaceId, run.id],
      ["workspace-sessions", projectId],
      dswRootKey(projectId, workspaceId),
      hswRootKey(projectId, workspaceId),
    ],
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!reason.trim()) {
      toast.error("Say in a few words why the run ends here.");
      return;
    }
    // the button leaves the page with the run, so what follows is tied to the request, not to the button
    end.mutateAsync(reason.trim()).then(
      () => {
        toast.success(`${name} ended.`, run.title ? { description: run.title } : undefined);
        setOpen(false);
      },
      // it may have ended or gone on since the page was read
      () => void queryClient.invalidateQueries({ queryKey: ["stage-history", projectId] }),
    );
  }

  return (
    <>
      <Button
        type="button"
        size="xs"
        variant="ghost"
        className={cn("h-6.5 whitespace-nowrap text-muted-foreground hover:text-foreground", className)}
        onClick={() => setOpen(true)}
      >
        <CircleStop data-icon="inline-start" className="size-3" />
        End run
      </Button>
      <Dialog open={open} onOpenChange={(next) => !end.isPending && setOpen(next)}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={submit} noValidate className="flex min-w-0 flex-col gap-4">
            <DialogHeader>
              <DialogTitle>End {name}?</DialogTitle>
              <DialogDescription>
                The agent stops and its open question is closed. What was done stays readable, but the run cannot be
                continued: to go on, start a new one.
              </DialogDescription>
            </DialogHeader>
            <Field className="gap-1.5">
              <FieldLabel htmlFor={`end-run-${run.id}`}>Why does it end here?</FieldLabel>
              <Textarea
                id={`end-run-${run.id}`}
                rows={3}
                maxLength={2000}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Started with the wrong dataset."
              />
              <FieldDescription>Kept with the run.</FieldDescription>
            </Field>
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline" disabled={end.isPending}>
                  Cancel
                </Button>
              </DialogClose>
              <Button type="submit" variant="destructive" disabled={end.isPending}>
                {end.isPending ? "Ending..." : "End run"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
