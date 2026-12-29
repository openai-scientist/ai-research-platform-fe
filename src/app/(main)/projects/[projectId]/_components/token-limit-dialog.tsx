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
import { useApiMutation, useApiQuery } from "@/hooks/use-api";
import { TOKEN_LIMIT_EVENT } from "@/lib/api/core";
import { workspaceKeys } from "@/lib/api/query-keys";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { fetchWorkspaceSettings } from "@/lib/api/services/fetch-workspace-settings";
import { projectUrl } from "@/lib/projects/project-url";
import { ProjectRole } from "@/types/enums";

import { timeAgo } from "./dataset-format";
import { useTokenRequests } from "./token-request-dialog";
import { askAgainAt } from "./token-request-model";

const clock = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Opens when the monthly token limit refuses an action, with the way on for whoever was refused. */
export function TokenLimitDialog({ project }: { project: ProjectItem }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const manager = project.my_role === ProjectRole.ProjectManager;
  const ask = useApiMutation((text: string) => fetchWorkspaceSettings.requestTokens(project.id, text));

  const requests = useTokenRequests(project.id, open && !manager);
  const allowance = useApiQuery(
    workspaceKeys.allowance(project.id),
    (signal) => fetchWorkspaceSettings.allowance(project.id, signal),
    { enabled: open && manager },
  ).data;
  const atCeiling = allowance !== undefined && allowance.token_limit >= allowance.token_ceiling;
  const last = requests.data?.[0];
  const againAt = askAgainAt(last);
  const asks = !manager && !requests.isLoading && !againAt;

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
            {atCeiling &&
              " The limit is already at the project's ceiling: ask an administrator of the platform to raise that first."}
          </DialogDescription>
        </DialogHeader>
        {!manager && last && last.status !== "approved" && (
          <div className="wrap-break-word rounded-lg bg-muted/50 p-3 text-sm">
            <p>
              {last.status === "open"
                ? `You asked for more ${timeAgo(last.asked_at)}. A Project Manager still has to answer.`
                : `${last.decided_by ?? "A Project Manager"} turned your last request down: ${last.reason}`}
            </p>
            {againAt && <p className="mt-1 text-muted-foreground">You can ask again from {clock.format(againAt)}.</p>}
          </div>
        )}
        {asks && (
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
              {manager || asks ? "Not now" : "Close"}
            </Button>
          </DialogClose>
          {manager ? (
            <Button asChild onClick={() => setOpen(false)}>
              <Link href={projectUrl(project, "/settings?tab=spending")}>
                {atCeiling ? "Open spending" : "Change the limit"}
              </Link>
            </Button>
          ) : asks ? (
            <Button
              disabled={ask.isPending}
              onClick={() =>
                ask.mutate(message.trim(), {
                  onSettled: () => void requests.refetch(),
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
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
