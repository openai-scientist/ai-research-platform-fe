"use client";

import { useState } from "react";

import { cn } from "cn";
import { Check, ShieldCheck, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  useAnswerUseRequestMutation,
  useRequestUseMutation,
  useUseGrantQuery,
  useUseRequestsQuery,
} from "@/hooks/use-datasets-query";
import type { DatasetItem, UseRequestItem } from "@/lib/api/services/fetch-datasets";

import { describeStanding, type StandingTone } from "./data-use";
import { timeAgo } from "./dataset-format";
import { WorkspaceFormDialog } from "./workspace-form-dialog";
import { perform } from "./workspace-ui";

const TONE: Record<StandingTone, string> = {
  neutral: "",
  waiting: "border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200",
  granted: "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  refused: "border-rose-500/40 bg-rose-500/10 text-rose-800 dark:text-rose-300",
};

const STATUS_LABEL: Record<UseRequestItem["status"], string> = {
  requested: "Waiting",
  approved: "Approved",
  rejected: "Rejected",
  cancelled: "Withdrawn",
};

function RequestRow({
  item,
  busy,
  onAnswer,
}: {
  item: UseRequestItem;
  busy: boolean;
  onAnswer: (answer: "approve" | "reject", note: string) => void;
}) {
  const [note, setNote] = useState("");
  return (
    <li className="flex min-w-0 flex-col gap-2 py-3">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="min-w-0 truncate font-medium text-sm">{item.requester.display_name}</span>
        <Badge variant="outline" className="font-normal">
          {STATUS_LABEL[item.status]}
        </Badge>
        <time dateTime={item.created_at} className="ml-auto text-muted-foreground text-xs">
          {timeAgo(item.created_at)}
        </time>
      </div>
      <p className="break-words text-muted-foreground text-sm">{item.purpose}</p>
      {item.status !== "requested" && item.decided_by && (
        <p className="text-muted-foreground text-xs">
          {STATUS_LABEL[item.status]} by {item.decided_by.display_name}
          {item.decision_note ? ` · ${item.decision_note}` : ""}
        </p>
      )}
      {item.can_decide && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={1000}
            rows={1}
            placeholder="Note (optional)"
            aria-label={`Note for ${item.requester.display_name}`}
            className="min-h-9 flex-1"
          />
          <div className="flex gap-2">
            <Button size="sm" disabled={busy} onClick={() => onAnswer("approve", note)}>
              <Check data-icon="inline-start" />
              Approve
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onAnswer("reject", note)}>
              <X data-icon="inline-start" />
              Reject
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * Who stewards the dataset and whether the signed-in member may use it. The Platform records the
 * answers; research runs are not held back by them.
 */
export function DatasetDataUse({
  dataset,
  projectId,
  canSeeAll,
  canAsk,
}: {
  dataset: DatasetItem;
  projectId: string;
  /** A Project Manager sees every request, not only their own. */
  canSeeAll: boolean;
  canAsk: boolean;
}) {
  const grant = useUseGrantQuery(projectId, dataset.id);
  const [listOpen, setListOpen] = useState(false);
  const [purpose, setPurpose] = useState("");
  const status = grant.data?.data;
  const decides = Boolean(status && (status.is_steward || canSeeAll || status.pending_for_you > 0));
  const requests = useUseRequestsQuery(projectId, dataset.id, listOpen);
  const ask = useRequestUseMutation(projectId, dataset.id);
  const answer = useAnswerUseRequestMutation(projectId, dataset.id);

  if (grant.isPending) return <Skeleton className="h-16 w-full rounded-xl" aria-label="Loading data use" />;
  if (!status) return null;
  const standing = describeStanding(status);
  const canRequest = canAsk && (status.status === "none" || status.status === "rejected");

  return (
    <section
      aria-label="Data use"
      className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex min-w-0 items-start gap-3">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-medium text-sm">Data use</h2>
            <Badge variant="outline" className={cn("font-normal", TONE[standing.tone])}>
              {standing.label}
            </Badge>
          </div>
          <p className="break-words text-muted-foreground text-xs">
            Steward: {status.steward?.display_name ?? "a former member"} · {standing.hint}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {status.request?.can_cancel && (
          <Button
            variant="outline"
            size="sm"
            disabled={answer.isPending}
            onClick={() =>
              void perform(
                () => answer.mutateAsync({ requestId: status.request?.id ?? "", answer: "cancel" }),
                "Request withdrawn.",
              )
            }
          >
            Withdraw request
          </Button>
        )}
        {decides && (
          <Button variant="outline" size="sm" onClick={() => setListOpen(true)}>
            {status.pending_for_you > 0 ? `Requests (${status.pending_for_you})` : "Requests"}
          </Button>
        )}
        {canRequest && (
          <WorkspaceFormDialog
            title="Request to use this dataset"
            description={`${status.steward?.display_name ?? "A Project Manager"} will see your purpose and answer.`}
            submitLabel="Send request"
            triggerLabel={status.status === "rejected" ? "Ask again" : "Request use"}
            triggerVariant="default"
            pending={ask.isPending}
            onSubmit={async (event) => {
              event.preventDefault();
              if (purpose.trim().length < 3) return;
              if (
                await perform(() => ask.mutateAsync(purpose.trim()), {
                  title: "Request sent",
                  description: dataset.name,
                })
              ) {
                setPurpose("");
                return true;
              }
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="data-use-purpose">What will you use it for?</FieldLabel>
                <Textarea
                  id="data-use-purpose"
                  value={purpose}
                  onChange={(event) => setPurpose(event.target.value)}
                  minLength={3}
                  maxLength={1000}
                  rows={4}
                  required
                />
                <FieldDescription>Say which question or analysis needs this data.</FieldDescription>
              </Field>
            </FieldGroup>
          </WorkspaceFormDialog>
        )}
      </div>
      <Dialog open={listOpen} onOpenChange={setListOpen}>
        <DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
          <DialogHeader className="border-b px-5 py-4 pr-12">
            <DialogTitle>Requests to use {dataset.name}</DialogTitle>
            <DialogDescription>
              The steward answers. When the steward is the one asking, a Project Manager does.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-5">
            {requests.isPending && <Skeleton className="my-4 h-20 w-full" />}
            {requests.isError && (
              <Button variant="outline" className="my-4" onClick={() => void requests.refetch()}>
                Reload requests
              </Button>
            )}
            {requests.data && requests.data.data.length === 0 && (
              <p className="py-6 text-center text-muted-foreground text-sm">Nobody has asked to use this dataset.</p>
            )}
            <ul className="divide-y">
              {(requests.data?.data ?? []).map((item) => (
                <RequestRow
                  key={item.id}
                  item={item}
                  busy={answer.isPending}
                  onAnswer={(verdict, note) =>
                    void perform(
                      () => answer.mutateAsync({ requestId: item.id, answer: verdict, note: note.trim() || undefined }),
                      {
                        title: verdict === "approve" ? "Request approved" : "Request rejected",
                        description: item.requester.display_name,
                      },
                    )
                  }
                />
              ))}
            </ul>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
