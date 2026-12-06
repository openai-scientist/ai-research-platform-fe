"use client";

import { type ReactNode, useState } from "react";

import { cn } from "cn";
import { Check, Hourglass, ShieldX, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { useDecideDatasetMutation } from "@/hooks/use-datasets-query";
import { type DatasetItem, datasetApproval } from "@/lib/api/services/fetch-datasets";

import { MemberByline } from "./member-byline";
import { WorkspaceFormDialog } from "./workspace-form-dialog";
import { perform } from "./workspace-ui";

const WAITING = "border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200";
const REFUSED = "border-rose-500/40 bg-rose-500/10 text-rose-800 dark:text-rose-300";

/** A small label for a dataset that cannot be used yet; nothing for an approved one. */
export function ApprovalBadge({ dataset, className }: { dataset: DatasetItem; className?: string }) {
  const { status } = datasetApproval(dataset);
  if (status === "approved") return null;
  return (
    <Badge
      variant="outline"
      className={cn("shrink-0 font-normal", status === "pending" ? WAITING : REFUSED, className)}
    >
      {status === "pending" ? "Waiting for approval" : "Not approved"}
    </Badge>
  );
}

/**
 * A dataset a member uploaded is used by the project once a Project Manager approves it. Until then a bar under the
 * heading says where it stands, and gives the manager the two buttons. Nothing shows for an approved dataset.
 */
export function useDatasetApproval({
  dataset,
  projectId,
  isManager,
  canWrite,
}: {
  /** Undefined while the dataset loads. */
  dataset: DatasetItem | undefined;
  projectId: string;
  isManager: boolean;
  canWrite: boolean;
}): { banner: ReactNode; dialogs: ReactNode } {
  const decide = useDecideDatasetMutation(projectId, dataset?.id ?? "");
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  if (!dataset) return { banner: null, dialogs: null };
  const approval = datasetApproval(dataset);
  if (approval.status === "approved") return { banner: null, dialogs: null };

  const waiting = approval.status === "pending";
  const approve = () =>
    void perform(() => decide.mutateAsync({ decision: "approve" }), {
      title: "Dataset approved",
      description: dataset.name,
    });

  let text: ReactNode;
  if (waiting) {
    text = isManager ? (
      <>
        <MemberByline projectId={projectId} userId={dataset.created_by_user_id} quiet /> uploaded this dataset. It can
        be used in a run once you approve it.
      </>
    ) : (
      "A Project Manager has to approve this dataset before it can be used in a run."
    );
  } else {
    text = (
      <>
        Not approved{approval.decided_by ? ` by ${approval.decided_by.display_name}` : ""}
        {approval.note ? `: ${approval.note}` : "."}
        {!isManager && canWrite && " Upload a corrected version and it will be reviewed again."}
      </>
    );
  }

  const banner = (
    <div
      role="status"
      className={cn(
        "flex flex-col gap-3 rounded-lg border px-4 py-3 text-sm sm:flex-row sm:items-center",
        waiting ? WAITING : REFUSED,
      )}
    >
      {waiting ? (
        <Hourglass className="size-4 shrink-0" aria-hidden="true" />
      ) : (
        <ShieldX className="size-4 shrink-0" aria-hidden="true" />
      )}
      <p className="min-w-0 flex-1 break-words">
        <span className="font-medium">{waiting ? "Waiting for approval. " : ""}</span>
        {text}
      </p>
      {isManager && (
        <div className="flex shrink-0 gap-2">
          {waiting && (
            <Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => setRejecting(true)}>
              <X data-icon="inline-start" />
              Reject
            </Button>
          )}
          <Button size="sm" disabled={decide.isPending} onClick={approve}>
            <Check data-icon="inline-start" />
            Approve
          </Button>
        </div>
      )}
    </div>
  );

  const dialogs = (
    <WorkspaceFormDialog
      title="Reject this dataset?"
      description={`The person who uploaded ${dataset.name} sees your reason and can upload a corrected version.`}
      submitLabel="Reject dataset"
      showTrigger={false}
      open={rejecting}
      onOpenChange={setRejecting}
      pending={decide.isPending}
      onSubmit={async (event) => {
        event.preventDefault();
        const done = await perform(() => decide.mutateAsync({ decision: "reject", note: note.trim() || undefined }), {
          title: "Dataset rejected",
          description: dataset.name,
        });
        if (done) {
          setNote("");
          return true;
        }
      }}
    >
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="dataset-reject-note">Reason</FieldLabel>
          <Textarea
            id="dataset-reject-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={1000}
            rows={4}
            placeholder="For example: the file has no consent for this use, or a column is missing."
          />
          <FieldDescription>Optional, but it saves the uploader a question.</FieldDescription>
        </Field>
      </FieldGroup>
    </WorkspaceFormDialog>
  );

  return { banner, dialogs };
}
