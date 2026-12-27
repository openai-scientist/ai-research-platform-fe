"use client";

import { type FormEvent, useEffect, useId, useRef, useState } from "react";

import { Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  useAddReportComment,
  useDeleteReportComment,
  useEditReportComment,
  useReportComments,
} from "@/hooks/use-report-feedback";
import { COMMENT_LENGTH, type ReportComment } from "@/lib/api/services/fetch-report-feedback";
import { resolveAvatarUrl } from "@/lib/auth/avatar";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectAuth } from "@/lib/redux/slices/auth-slice";
import { getInitials } from "@/lib/utils";
import { ApiError } from "@/types/api";

const time = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** The box a comment is written in. It keeps its words when they could not be saved. */
function CommentForm({
  label,
  action,
  initial = "",
  pending,
  onSave,
  onCancel,
}: {
  label: string;
  action: string;
  initial?: string;
  pending: boolean;
  onSave: (body: string, done: () => void) => void;
  onCancel?: () => void;
}) {
  const id = useId();
  const [body, setBody] = useState(initial);
  const text = body.trim();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (text && !pending) onSave(text, () => setBody(""));
  };
  return (
    <form className="flex min-w-0 flex-col gap-2" onSubmit={submit}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Textarea
        id={id}
        value={body}
        maxLength={COMMENT_LENGTH}
        placeholder={label}
        className="max-h-80"
        disabled={pending}
        // focus follows the person who chose Edit
        autoFocus={Boolean(onCancel)}
        onChange={(event) => setBody(event.target.value)}
      />
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" size="sm" disabled={!text || pending}>
          {pending ? "Saving…" : action}
        </Button>
      </div>
    </form>
  );
}

function Comment({
  projectId,
  comment,
  mine,
  canEdit,
  canDelete,
}: {
  projectId: string;
  comment: ReportComment;
  mine: boolean;
  canEdit: boolean;
  canDelete: boolean;
}) {
  const edit = useEditReportComment(projectId, comment.study_id);
  const remove = useDeleteReportComment(projectId, comment.study_id);
  const [editing, setEditing] = useState(false);
  const save = (body: string) => {
    if (body === comment.body) return setEditing(false);
    edit.mutate(
      { id: comment.id, body },
      {
        onSuccess: () => {
          setEditing(false);
          toast.success("Comment saved");
        },
      },
    );
  };
  return (
    <li className="flex min-w-0 gap-3 py-4 first:pt-0">
      <Avatar size="sm" className="mt-0.5">
        <AvatarImage src={resolveAvatarUrl(comment.author_avatar_url)} alt="" crossOrigin="use-credentials" />
        <AvatarFallback>{getInitials(comment.author_name)}</AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-h-7 items-center justify-between gap-2">
          <p className="min-w-0 text-sm">
            <span className="font-medium [overflow-wrap:anywhere]">{mine ? "You" : comment.author_name}</span>{" "}
            <span className="text-muted-foreground text-xs">
              <time dateTime={comment.created_at}>{time.format(new Date(comment.created_at))}</time>
              {comment.edited_at && " · edited"}
            </span>
          </p>
          {!editing && (canEdit || canDelete) && (
            <div className="flex shrink-0">
              {canEdit && (
                <Button variant="ghost" size="icon-sm" aria-label="Edit comment" onClick={() => setEditing(true)}>
                  <Pencil />
                </Button>
              )}
              {canDelete && (
                <ConfirmDialog
                  title="Delete this comment?"
                  description="It is removed for everyone in the project. This can't be undone."
                  confirmLabel="Delete comment"
                  destructive
                  onConfirm={() => remove.mutate(comment.id, { onSuccess: () => toast.success("Comment deleted") })}
                  trigger={
                    <Button variant="ghost" size="icon-sm" aria-label="Delete comment" disabled={remove.isPending}>
                      <Trash2 />
                    </Button>
                  }
                />
              )}
            </div>
          )}
        </div>
        {editing ? (
          <CommentForm
            label="Edit comment"
            action="Save"
            initial={comment.body}
            pending={edit.isPending}
            onSave={save}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <p className="whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">{comment.body}</p>
        )}
      </div>
    </li>
  );
}

/** What the members say about the results and the report of a study. */
export function ReportComments({
  projectId,
  study,
  canWrite,
  canManage,
  settled,
}: {
  projectId: string;
  study: string;
  canWrite: boolean;
  canManage: boolean;
  /** The report above has its full height. */
  settled: boolean;
}) {
  const me = useAppSelector(selectAuth).user?.id;
  const comments = useReportComments(projectId, study);
  const add = useAddReportComment(projectId, study);
  // A notice links straight to the comments, before there is anything to scroll past.
  const section = useRef<HTMLElement>(null);
  const ready = settled && !comments.isPending;
  useEffect(() => {
    if (ready && window.location.hash === "#comments") section.current?.scrollIntoView();
  }, [ready]);
  if (comments.error instanceof ApiError && comments.error.status === 404) return null;
  const list = comments.data ?? [];

  return (
    <section
      ref={section}
      id="comments"
      aria-labelledby="comments-title"
      className="flex min-w-0 scroll-mt-20 flex-col gap-4"
    >
      <h2 id="comments-title" className="font-semibold text-lg">
        Comments{list.length > 0 && <span className="font-normal text-muted-foreground"> {list.length}</span>}
      </h2>
      {comments.isPending && (
        <div className="flex flex-col gap-2" role="status" aria-label="Loading comments">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-4 w-full" />
        </div>
      )}
      {comments.isError && !comments.data && (
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          disabled={comments.isFetching}
          onClick={() => void comments.refetch()}
        >
          Load comments again
        </Button>
      )}
      {comments.data && list.length === 0 && (
        <p className="text-muted-foreground text-sm">
          {canWrite ? "No comments yet. Ask or say something about the results or the report." : "No comments."}
        </p>
      )}
      {list.length > 0 && (
        <ul className="divide-y divide-border/70">
          {list.map((comment) => {
            const mine = comment.author_user_id === me;
            return (
              <Comment
                key={comment.id}
                projectId={projectId}
                comment={comment}
                mine={mine}
                canEdit={canWrite && mine}
                canDelete={canWrite && (mine || canManage)}
              />
            );
          })}
        </ul>
      )}
      {comments.data && canWrite && (
        <CommentForm
          label="Write a comment"
          action="Comment"
          pending={add.isPending}
          onSave={(body, done) =>
            add.mutate(body, {
              onSuccess: () => {
                done();
                toast.success("Comment added");
              },
            })
          }
        />
      )}
    </section>
  );
}
