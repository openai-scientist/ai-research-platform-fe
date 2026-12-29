"use client";

import { useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { CircleDollarSign } from "lucide-react";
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
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useApiMutation, useApiQuery } from "@/hooks/use-api";
import { useCurrentUserQuery } from "@/hooks/use-auth-query";
import { useProjectDetailQuery } from "@/hooks/use-projects-query";
import { inboxKeys, projectKeys, workspaceKeys } from "@/lib/api/query-keys";
import {
  fetchWorkspaceSettings,
  type TokenRequest,
  type TokenRequestDecision,
} from "@/lib/api/services/fetch-workspace-settings";
import { getProjectAccess } from "@/lib/auth/project-access";
import { groupedDigits, typedDigits, wholeNumber } from "@/lib/number-text";

import { timeAgo } from "./dataset-format";
import { higherLimits } from "./token-request-model";
import { usageBarClass } from "./usage-tone";

const full = new Intl.NumberFormat("en-US");

export function useTokenRequests(projectId: string, enabled = true) {
  return useApiQuery(
    workspaceKeys.tokenRequests(projectId),
    (signal) => fetchWorkspaceSettings.tokenRequests(projectId, signal),
    { enabled },
  );
}

/** What this month used, with the limit the request is about. */
function MonthUsage({ used, limit, percent }: { used: number | null; limit: number; percent: number | null }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
        <span className="font-medium">Used this month</span>
        <span className="text-muted-foreground tabular-nums">
          {used === null ? "Not fully counted" : `${full.format(used)} of ${full.format(limit)} tokens`}
        </span>
      </div>
      {percent !== null && (
        <div
          className="h-2 overflow-hidden rounded-full bg-muted"
          role="img"
          aria-label={`${Math.round(percent)}% of the monthly limit used`}
        >
          <div
            className={cn("h-full rounded-full", usageBarClass(percent))}
            style={{ width: `${Math.min(100, Math.max(percent > 0 ? 1.5 : 0, percent))}%` }}
          />
        </div>
      )}
    </div>
  );
}

/** How a request was answered, in one sentence. */
function answerOf(request: TokenRequest) {
  const who = request.decided_by ?? "A Project Manager";
  if (request.status === "rejected") return `${who} turned it down: ${request.reason}`;
  if (request.token_limit === null) return `${who} agreed: the work goes on past the limit.`;
  return `${who} raised the limit to ${full.format(request.token_limit)} tokens a month.`;
}

function Decide({
  projectId,
  request,
  limit,
  ceiling,
  onClose,
}: {
  projectId: string;
  request: TokenRequest;
  limit: number;
  /** The most the limit can be. */
  ceiling: number;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const choices = higherLimits(limit, ceiling);
  const [value, setValue] = useState(String(choices[0]?.value ?? ""));
  const [reason, setReason] = useState("");
  const [turningDown, setTurningDown] = useState(false);
  const decide = useApiMutation((body: TokenRequestDecision) =>
    fetchWorkspaceSettings.decideTokenRequest(projectId, request.id, body),
  );
  const next = wholeNumber(value) ?? Number.NaN;

  const send = (body: TokenRequestDecision) =>
    decide.mutate(body, {
      onSuccess: () => {
        if (body.decision === "approve")
          toast.success("Monthly limit raised", { description: `${full.format(body.token_limit)} tokens a month` });
        else toast.success("Request turned down", { description: request.requested_by });
        onClose();
      },
      // also after a refusal: someone else may have answered it
      onSettled: () => {
        for (const queryKey of [
          inboxKeys.all,
          workspaceKeys.spending(projectId),
          workspaceKeys.activity(projectId),
          [...projectKeys.detail(projectId), "settings"],
        ])
          void client.invalidateQueries({ queryKey });
      },
    });
  const raise = () => {
    if (!Number.isInteger(next) || next <= limit) {
      toast.error(`Enter a limit above the current ${full.format(limit)} tokens.`);
      return;
    }
    if (next > ceiling) {
      toast.error(`The highest limit is ${full.format(ceiling)} tokens. Only an administrator can raise that.`);
      return;
    }
    send({ decision: "approve", token_limit: next });
  };
  const turnDown = () => {
    if (!reason.trim()) {
      toast.error("Write a reason first.");
      return;
    }
    send({ decision: "reject", reason: reason.trim() });
  };

  if (turningDown)
    return (
      <>
        <Field>
          <FieldLabel htmlFor="token-reason">Why are you turning it down?</FieldLabel>
          <Textarea
            id="token-reason"
            rows={3}
            maxLength={1000}
            value={reason}
            disabled={decide.isPending}
            onChange={(event) => setReason(event.target.value)}
          />
          <FieldDescription>{request.requested_by} reads this.</FieldDescription>
        </Field>
        <DialogFooter>
          <Button variant="outline" disabled={decide.isPending} onClick={() => setTurningDown(false)}>
            Back
          </Button>
          <Button variant="destructive" disabled={decide.isPending} onClick={turnDown}>
            {decide.isPending && <Spinner data-icon="inline-start" />}
            Turn down
          </Button>
        </DialogFooter>
      </>
    );

  if (limit >= ceiling)
    return (
      <>
        <p className="text-muted-foreground text-sm">
          The limit is already at the project's ceiling. Ask an administrator of the platform to raise the ceiling, then
          come back to this request.
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={() => setTurningDown(true)}>
            Turn down
          </Button>
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
      </>
    );

  return (
    <>
      <Field>
        <FieldLabel htmlFor="token-new-limit">New monthly limit</FieldLabel>
        {choices.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {choices.map((choice) => (
              <Button
                key={choice.label}
                type="button"
                size="sm"
                variant="outline"
                className={cn(next === choice.value && "border-foreground/60 bg-muted dark:border-foreground/60")}
                aria-pressed={next === choice.value}
                disabled={decide.isPending}
                onClick={() => setValue(String(choice.value))}
              >
                {choice.label}
              </Button>
            ))}
          </div>
        )}
        <InputGroup>
          <InputGroupInput
            id="token-new-limit"
            inputMode="numeric"
            // read with its commas, kept without them
            value={groupedDigits(value)}
            disabled={decide.isPending}
            onChange={(event) => setValue(typedDigits(event.target.value))}
          />
          <InputGroupAddon align="inline-end">
            <InputGroupText>tokens a month</InputGroupText>
          </InputGroupAddon>
        </InputGroup>
        <FieldDescription>{`At most ${full.format(ceiling)}. It stays for the coming months, until someone changes it in Settings.`}</FieldDescription>
      </Field>
      <DialogFooter>
        <Button variant="outline" disabled={decide.isPending} onClick={() => setTurningDown(true)}>
          Turn down
        </Button>
        <Button disabled={decide.isPending} onClick={raise}>
          {decide.isPending && <Spinner data-icon="inline-start" />}
          Raise the limit
        </Button>
      </DialogFooter>
    </>
  );
}

/** One request for more tokens: what is asked and what is used, with the answer of a Project Manager. */
export function TokenRequestDialog({
  projectId,
  requestId,
  onClose,
}: {
  projectId: string;
  requestId: string;
  onClose: () => void;
}) {
  const requests = useTokenRequests(projectId);
  const allowance = useApiQuery(workspaceKeys.allowance(projectId), (signal) =>
    fetchWorkspaceSettings.allowance(projectId, signal),
  );
  const project = useProjectDetailQuery(projectId).data?.data;
  const userId = useCurrentUserQuery().data?.user.id;
  const request = requests.data?.find((item) => item.id === requestId);
  const spent = allowance.data;
  const open = request?.status === "open";
  const decides = open && Boolean(project && getProjectAccess(project.my_role, project.status).canManage);
  const own = request?.requested_by_user_id === userId;
  const loading = requests.isPending || allowance.isPending || !project;

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="wrap-break-word">
            {!request
              ? "Request for more tokens"
              : own
                ? "You asked for more tokens"
                : `${request.requested_by} asks for more tokens`}
          </DialogTitle>
          <DialogDescription>
            {request
              ? `Sent ${timeAgo(request.asked_at)}.`
              : loading
                ? "Loading the request…"
                : "This request is not waiting any more."}
          </DialogDescription>
        </DialogHeader>
        {loading ? (
          <Skeleton className="h-32 w-full" />
        ) : (
          request && (
            <>
              {request.message && (
                <blockquote className="wrap-break-word border-l-2 pl-3 text-sm">{request.message}</blockquote>
              )}
              {open && spent && (
                <MonthUsage used={spent.tokens_used} limit={spent.token_limit} percent={spent.used_percent} />
              )}
              {!open && <p className="wrap-break-word text-sm">{answerOf(request)}</p>}
              {open && !decides && (
                <p className="text-muted-foreground text-sm">A Project Manager still has to answer.</p>
              )}
            </>
          )
        )}
        {!loading && request && decides && spent ? (
          <Decide
            projectId={projectId}
            request={request}
            limit={spent.token_limit}
            ceiling={spent.token_ceiling}
            onClose={onClose}
          />
        ) : (
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The requests that wait, above the limit they are about: each opens its own dialog. */
export function OpenTokenRequests({ projectId }: { projectId: string }) {
  const requests = useTokenRequests(projectId);
  const [shown, setShown] = useState<string | null>(null);
  const waiting = (requests.data ?? []).filter((request) => request.status === "open");
  return (
    <>
      {waiting.length > 0 && (
        <ul aria-label="Requests for more tokens" className="flex flex-col divide-y rounded-xl border bg-card">
          {waiting.map((request) => (
            <li key={request.id} className="flex items-center gap-3 px-4 py-3">
              <CircleDollarSign aria-hidden className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="min-w-0 flex-1">
                <p className="wrap-break-word font-medium text-sm">{request.requested_by} asks for more tokens</p>
                <p className="wrap-break-word line-clamp-2 text-muted-foreground text-sm">
                  {request.message ?? `Sent ${timeAgo(request.asked_at)}`}
                </p>
              </div>
              <Button size="sm" onClick={() => setShown(request.id)}>
                Review
              </Button>
            </li>
          ))}
        </ul>
      )}
      {shown && <TokenRequestDialog projectId={projectId} requestId={shown} onClose={() => setShown(null)} />}
    </>
  );
}
