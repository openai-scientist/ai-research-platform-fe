"use client";

import { useEffect, useState } from "react";

import Link from "next/link";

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
import { Field, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useApiMutation } from "@/hooks/use-api";
import { TOKEN_LIMIT_EVENT } from "@/lib/api/core";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { fetchWorkspaceSettings } from "@/lib/api/services/fetch-workspace-settings";
import { projectUrl } from "@/lib/projects/project-url";
import { ProjectRole } from "@/types/enums";

/** Opens when the monthly token limit refuses an action, with the way on for whoever was refused. */
export function TokenLimitDialog({ project }: { project: ProjectItem }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const manager = project.my_role === ProjectRole.ProjectManager;
  const ask = useApiMutation((text: string) => fetchWorkspaceSettings.requestTokens(project.id, text));

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(TOKEN_LIMIT_EVENT, show);
    return () => window.removeEventListener(TOKEN_LIMIT_EVENT, show);
  }, []);

  return (
    <Dialog open={open} onOpenChange={(next) => !ask.isPending && setOpen(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>This month's tokens are used up</DialogTitle>
          <DialogDescription>
            The agents of this project stop until next month, or until the limit is raised. Everything done so far is
            kept.
            {!manager && " Only a Project Manager can raise the limit."}
          </DialogDescription>
        </DialogHeader>
        {!manager && (
          <Field>
            <FieldLabel htmlFor="token-request">
              What do you still need to do? <span className="font-normal text-muted-foreground">(optional)</span>
            </FieldLabel>
            <Textarea
              id="token-request"
              rows={3}
              maxLength={300}
              className="resize-none"
              placeholder="e.g. Two designs still have to be run this month."
              value={message}
              disabled={ask.isPending}
              onChange={(event) => setMessage(event.target.value)}
            />
          </Field>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" disabled={ask.isPending}>
              Not now
            </Button>
          </DialogClose>
          {manager ? (
            <Button asChild onClick={() => setOpen(false)}>
              <Link href={projectUrl(project, "/settings?tab=spending")}>Change the limit</Link>
            </Button>
          ) : (
            <Button
              disabled={ask.isPending}
              onClick={() =>
                ask.mutate(message.trim(), {
                  onSuccess: () => {
                    toast.success("Request for more tokens sent", {
                      description: "The Project Manager gets a notification.",
                    });
                    setMessage("");
                    setOpen(false);
                  },
                })
              }
            >
              {ask.isPending && <Spinner data-icon="inline-start" />}
              Ask the Project Manager
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
