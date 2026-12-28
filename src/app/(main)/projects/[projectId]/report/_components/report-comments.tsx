"use client";

import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";

import { cn } from "cn";
import { ArrowUp, ChevronDown, LoaderCircle, MessageCircle, Pencil, Trash2 } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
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

import { timeAgo } from "../../_components/dataset-format";

const time = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** Enter sends and Shift + Enter breaks the line; a key that ends a composed letter ("ệ") does neither. */
const sends = (event: KeyboardEvent) => event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing;

const FACE = ["bg-violet-600", "bg-emerald-700", "bg-orange-700", "bg-sky-700", "bg-pink-700"];

/** The same person has the same colour in every report. */
function faceOf(id: string) {
  let sum = 0;
  for (const letter of id) sum = (sum * 31 + letter.charCodeAt(0)) % 9973;
  return FACE[sum % FACE.length];
}

function Face({ comment, className }: { comment: ReportComment; className?: string }) {
  return (
    <Avatar className={cn("size-7 shrink-0 after:hidden", className)}>
      <AvatarImage src={resolveAvatarUrl(comment.author_avatar_url)} alt="" crossOrigin="use-credentials" />
      <AvatarFallback className={cn("font-semibold text-[10px] text-white", faceOf(comment.author_user_id))}>
        {getInitials(comment.author_name)}
      </AvatarFallback>
    </Avatar>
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
  /** The words while they are being changed. */
  const [draft, setDraft] = useState<string | null>(null);
  const save = () => {
    const body = draft?.trim();
    if (!body || edit.isPending) return;
    if (body === comment.body) return setDraft(null);
    edit.mutate(
      { id: comment.id, body },
      {
        onSuccess: () => {
          setDraft(null);
          toast.success("Comment saved");
        },
      },
    );
  };
  return (
    <li className="group/comment flex min-w-0 gap-3">
      <Face comment={comment} className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <div className="flex h-6 items-center justify-between gap-2">
          <p className="min-w-0 truncate text-sm">
            <span className="font-semibold">{mine ? "You" : comment.author_name}</span>{" "}
            <time
              dateTime={comment.created_at}
              title={time.format(new Date(comment.created_at))}
              className="text-muted-foreground text-xs"
            >
              {timeAgo(comment.created_at)}
              {comment.edited_at && " · edited"}
            </time>
          </p>
          {draft === null && (canEdit || canDelete) && (
            <div className="flex shrink-0 text-muted-foreground pointer-fine:opacity-0 transition-opacity focus-within:opacity-100 group-hover/comment:opacity-100">
              {canEdit && (
                <Button variant="ghost" size="icon-xs" aria-label="Edit comment" onClick={() => setDraft(comment.body)}>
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
                    <Button variant="ghost" size="icon-xs" aria-label="Delete comment" disabled={remove.isPending}>
                      <Trash2 />
                    </Button>
                  }
                />
              )}
            </div>
          )}
        </div>
        {draft === null ? (
          <p className="whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">{comment.body}</p>
        ) : (
          <div className="flex flex-col gap-2 pt-1">
            <textarea
              aria-label="Edit comment"
              value={draft}
              maxLength={COMMENT_LENGTH}
              disabled={edit.isPending}
              // focus follows the person who chose Edit
              // biome-ignore lint/a11y/noAutofocus: the field replaces the button that was pressed
              autoFocus
              className="field-sizing-content max-h-40 w-full resize-none border-foreground/30 border-b bg-transparent pb-1.5 text-base leading-relaxed outline-none focus:border-foreground md:text-sm"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  // closes the field, not the whole conversation
                  event.stopPropagation();
                  setDraft(null);
                } else if (sends(event)) {
                  event.preventDefault();
                  save();
                }
              }}
            />
            <div className="flex justify-end gap-1.5">
              <Button variant="ghost" size="xs" disabled={edit.isPending} onClick={() => setDraft(null)}>
                Cancel
              </Button>
              <Button size="xs" className="rounded-full" disabled={!draft.trim() || edit.isPending} onClick={save}>
                {edit.isPending ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </li>
  );
}

const FACES = 3;

/**
 * What the members say about the results and the report of a study: a pill that floats over the foot of the paper.
 * Writing in it, or pressing the count, opens the conversation above it.
 */
export function ReportComments({
  projectId,
  study,
  canWrite,
  canManage,
}: {
  projectId: string;
  study: string;
  canWrite: boolean;
  canManage: boolean;
}) {
  const me = useAppSelector(selectAuth).user?.id;
  const comments = useReportComments(projectId, study);
  const add = useAddReportComment(projectId, study);
  const still = useReducedMotion();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState("");
  const root = useRef<HTMLElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  /** Also true for a press in a dialog opened from here: React hands it on, although it lies elsewhere in the page. */
  const pressed = useRef(false);

  // A notice links straight to the comments.
  useEffect(() => {
    const read = () => window.location.hash === "#comments" && setOpen(true);
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  useEffect(() => {
    if (!open) return;
    const away = () => {
      if (!pressed.current) setOpen(false);
      pressed.current = false;
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  // The newest is the last: the list opens on it, and follows when one is added.
  const scroller = useRef<HTMLDivElement>(null);
  const newest = comments.data?.at(-1)?.id;
  useEffect(() => {
    if (open && newest) scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [open, newest]);

  if (comments.error instanceof ApiError && comments.error.status === 404) return null;
  const list = comments.data ?? [];
  if (!canWrite && list.length === 0) return null;
  const people = [...new Map(list.toReversed().map((comment) => [comment.author_user_id, comment])).values()];
  const count = `${list.length} ${list.length === 1 ? "comment" : "comments"}`;
  const text = body.trim();
  const send = () => {
    if (!text || add.isPending) return;
    add.mutate(text, {
      onSuccess: () => {
        setBody("");
        setOpen(true);
        toast.success("Comment added");
      },
    });
  };

  return (
    <section
      ref={root}
      id="comments"
      aria-label="Comments"
      className="sticky bottom-4 z-20 mx-auto flex w-full flex-col items-center"
      onPointerDownCapture={() => {
        pressed.current = open;
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !root.current?.contains(event.target as Node)) return;
        setOpen(false);
        field.current?.blur();
      }}
    >
      <AnimatePresence>
        {open && (
          <motion.div
            key="conversation"
            initial={still ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={still ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
            className="absolute bottom-full mb-2.5 w-full max-w-xl origin-bottom overflow-hidden rounded-3xl bg-popover/90 text-popover-foreground shadow-2xl shadow-black/20 ring-1 ring-foreground/6 backdrop-blur-xl dark:bg-popover/95 dark:ring-foreground/12"
          >
            <div ref={scroller} className="max-h-[min(26rem,55dvh)] overflow-y-auto overscroll-contain px-5 py-5">
              {comments.isPending && (
                <p className="text-muted-foreground text-sm" role="status">
                  Loading comments…
                </p>
              )}
              {comments.isError && !comments.data && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={comments.isFetching}
                  onClick={() => void comments.refetch()}
                >
                  Load comments again
                </Button>
              )}
              {comments.data && list.length === 0 && (
                <p className="text-muted-foreground text-sm">
                  Ask about a result, or say what should change. Everyone in the project can read it.
                </p>
              )}
              {list.length > 0 && (
                <ul className="flex flex-col gap-5">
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
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div
        className={cn(
          "flex max-w-full items-end gap-1.5 rounded-[1.625rem] bg-(--pill) p-1.5 text-stone-800 shadow-stone-900/20 shadow-xl transition-[width] duration-300 ease-out [--pill:color-mix(in_oklab,var(--color-amber-50),var(--color-stone-100))] motion-reduce:transition-none dark:text-background dark:shadow-black/25 dark:[--pill:var(--foreground)]",
          !canWrite && "w-auto",
          canWrite && (open || text ? "w-[36rem]" : "w-[25rem]"),
        )}
      >
        {people.length > 0 ? (
          <span className="flex h-10 shrink-0 items-center pl-1.5" aria-hidden="true">
            {people.slice(0, FACES).map((comment, i) => (
              <Face
                key={comment.author_user_id}
                comment={comment}
                className={cn("ring-(--pill) ring-2", i > 0 && "-ml-2")}
              />
            ))}
          </span>
        ) : (
          <span className="grid size-10 shrink-0 place-items-center" aria-hidden="true">
            <MessageCircle className="size-4.5 opacity-70" />
          </span>
        )}
        {canWrite && (
          <>
            <label htmlFor={id} className="sr-only">
              Write a comment
            </label>
            <textarea
              ref={field}
              id={id}
              rows={1}
              value={body}
              maxLength={COMMENT_LENGTH}
              placeholder="Add a comment…"
              disabled={add.isPending}
              className="field-sizing-content max-h-32 min-h-10 min-w-0 flex-1 resize-none bg-transparent px-1.5 py-2 text-base leading-6 outline-none placeholder:text-current/65 disabled:opacity-60 md:text-sm md:leading-6"
              onFocus={() => setOpen(true)}
              // a press outside closes the conversation and can leave the focus here, so a press opens it again
              onClick={() => setOpen(true)}
              onChange={(event) => setBody(event.target.value)}
              onKeyDown={(event) => {
                if (!sends(event)) return;
                event.preventDefault();
                send();
              }}
            />
          </>
        )}
        {(list.length > 0 || open) && (
          <button
            type="button"
            aria-expanded={open}
            aria-label={open ? "Close the comments" : `Read ${count}`}
            className="flex h-10 shrink-0 items-center gap-1 rounded-full px-3 text-current/75 text-xs tabular-nums outline-none transition-colors hover:bg-current/10 hover:text-current focus-visible:ring-2 focus-visible:ring-current/60"
            onClick={() => setOpen(!open)}
          >
            {!open && <span className="whitespace-nowrap">{count}</span>}
            <ChevronDown
              className={cn("size-4 transition-transform motion-reduce:transition-none", !open && "rotate-180")}
              aria-hidden="true"
            />
          </button>
        )}
        {canWrite && (
          <button
            type="button"
            aria-label="Send comment"
            disabled={!text || add.isPending}
            className="grid size-10 shrink-0 place-items-center rounded-full bg-stone-600 text-white outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-current/60 disabled:opacity-40 dark:bg-background dark:text-foreground dark:disabled:opacity-30"
            onClick={send}
          >
            {add.isPending ? <LoaderCircle className="size-4.5 animate-spin" /> : <ArrowUp className="size-4.5" />}
          </button>
        )}
      </div>
    </section>
  );
}
