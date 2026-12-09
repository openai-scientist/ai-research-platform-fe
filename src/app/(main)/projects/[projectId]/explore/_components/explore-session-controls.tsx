"use client";

import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { Check, History, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { ExploreSession } from "@/lib/api/services/fetch-explore";

import {
  filterExploreSessions,
  formatSessionHeaderLabel,
  sessionLabel,
  sessionPopoverMeta,
  shouldShowSessionSearch,
} from "./explore-model";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

export interface ExploreSessionListProps {
  sessions: readonly ExploreSession[];
  currentSessionId: string | null;
  currentFirstQuestion?: string | null;
  canAsk: boolean;
  busy: boolean;
  editingSessionId: string | null;
  titleDraft: string;
  savingRename: boolean;
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  onSelectSession: (sessionId: string) => void;
  onStartRename: (session: ExploreSession) => void;
  onTitleDraftChange: (value: string) => void;
  onCommitRename: (session: ExploreSession) => Promise<void> | void;
  onCancelRename: () => void;
  onRequestDelete: (session: ExploreSession) => void;
}

/**
 * Popover body listing past sessions with optional search (> 8 sessions),
 * inline rename (Enter saves, Esc cancels), and delete action per row.
 */
export function ExploreSessionList({
  sessions,
  currentSessionId,
  currentFirstQuestion,
  canAsk,
  busy,
  editingSessionId,
  titleDraft,
  savingRename,
  searchQuery,
  onSearchQueryChange,
  onSelectSession,
  onStartRename,
  onTitleDraftChange,
  onCommitRename,
  onCancelRename,
  onRequestDelete,
}: ExploreSessionListProps) {
  const renameInputRef = useRef<HTMLInputElement>(null);
  const showSearch = shouldShowSessionSearch(sessions.length);

  const visibleSessions = useMemo(
    () => (showSearch ? filterExploreSessions(sessions, searchQuery) : sessions),
    [searchQuery, sessions, showSearch],
  );

  useEffect(() => {
    if (!editingSessionId) return;
    const input = renameInputRef.current;
    if (input) {
      input.focus();
      input.select();
    }
  }, [editingSessionId]);

  const handleRenameKeyDown = (event: KeyboardEvent<HTMLInputElement>, session: ExploreSession) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void onCommitRename(session);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onCancelRename();
    }
  };

  let listBody: ReactNode;
  if (sessions.length === 0) {
    listBody = <p className="px-2.5 py-4 text-center text-muted-foreground text-xs">No saved sessions yet.</p>;
  } else if (visibleSessions.length === 0) {
    listBody = <p className="px-2.5 py-4 text-center text-muted-foreground text-xs">No matching sessions.</p>;
  } else {
    listBody = (
      <ul className="flex flex-col gap-0.5">
        {visibleSessions.map((session) => {
          const active = session.id === currentSessionId;
          const isEditing = editingSessionId === session.id;
          const title = sessionLabel(session, active ? currentFirstQuestion : null);
          const meta = sessionPopoverMeta(session);

          if (isEditing) {
            return (
              <li key={session.id} className="flex items-center gap-1 rounded-md bg-accent/60 px-2 py-1.5">
                <Input
                  ref={renameInputRef}
                  value={titleDraft}
                  maxLength={200}
                  disabled={savingRename}
                  aria-label="Session title"
                  autoComplete="off"
                  onChange={(event) => onTitleDraftChange(event.target.value)}
                  onKeyDown={(event) => handleRenameKeyDown(event, session)}
                  className="h-7 min-w-0 flex-1 bg-background px-2 text-xs"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={savingRename || !titleDraft.trim()}
                  aria-label="Save session title"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => void onCommitRename(session)}
                  className="size-6 shrink-0 text-primary hover:bg-primary/10 hover:text-primary"
                >
                  <Check className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={savingRename}
                  aria-label="Cancel rename"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={onCancelRename}
                  className="size-6 shrink-0 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" />
                </Button>
              </li>
            );
          }

          return (
            <li
              key={session.id}
              className={cn(
                "group/session-row flex items-center gap-1 rounded-md px-1.5 py-1 transition-colors",
                active ? "bg-accent/70" : "hover:bg-accent/50",
              )}
            >
              <button
                type="button"
                aria-current={active ? "true" : undefined}
                onClick={() => onSelectSession(session.id)}
                className={cn(
                  "flex min-w-0 flex-1 cursor-pointer items-start gap-2 rounded-sm px-1 py-0.5 text-left",
                  FOCUS,
                )}
              >
                <Check
                  className={cn("mt-0.5 size-3.5 shrink-0 text-primary", active ? "opacity-100" : "opacity-0")}
                  aria-hidden="true"
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium text-foreground text-xs" title={title}>
                    {title}
                  </span>
                  <span className="truncate text-[11px] text-muted-foreground">{meta}</span>
                </span>
              </button>

              {canAsk && (
                <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-focus-within/session-row:opacity-100 group-hover/session-row:opacity-100">
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Rename ${title}`}
                    title="Rename session"
                    onClick={(event) => {
                      event.stopPropagation();
                      onStartRename(session);
                    }}
                    className={cn(
                      "inline-flex size-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-background hover:text-foreground disabled:pointer-events-none disabled:opacity-50",
                      FOCUS,
                    )}
                  >
                    <Pencil className="size-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Delete ${title}`}
                    title="Delete session"
                    onClick={(event) => {
                      event.stopPropagation();
                      onRequestDelete(session);
                    }}
                    className={cn(
                      "inline-flex size-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:pointer-events-none disabled:opacity-50",
                      FOCUS,
                    )}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="flex flex-col">
      {showSearch && (
        <div className="border-b p-2">
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={searchQuery}
              onChange={(event) => onSearchQueryChange(event.target.value)}
              placeholder="Search sessions…"
              aria-label="Search sessions"
              className="h-7 pl-8 text-xs"
            />
          </div>
        </div>
      )}

      <div className="max-h-80 overflow-y-auto p-1">{listBody}</div>
    </div>
  );
}

export interface ExploreSessionControlsProps {
  sessions: readonly ExploreSession[];
  currentSession: ExploreSession | null;
  currentFirstQuestion?: string | null;
  draftCreatedAt: string;
  canAsk: boolean;
  busy: boolean;
  /** Whether to render the truncated title inline beside the History/+ buttons. Defaults to true. */
  showTitle?: boolean;
  onSelectSession: (sessionId: string) => void;
  onNewSession: () => void;
  onRenameSession: (sessionId: string, title: string) => Promise<void>;
  onDeleteSession: (sessionId: string) => Promise<void>;
}

/**
 * Quiet corner session controls: truncated current session title (tooltip with its timestamp),
 * 'Sessions' popover icon button, and 'New session' (+) icon button.
 */
export function ExploreSessionControls({
  sessions,
  currentSession,
  currentFirstQuestion,
  draftCreatedAt,
  canAsk,
  busy,
  showTitle = true,
  onSelectSession,
  onNewSession,
  onRenameSession,
  onDeleteSession,
}: ExploreSessionControlsProps) {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
  const [savingRename, setSavingRename] = useState(false);
  const [deletingSession, setDeletingSession] = useState<ExploreSession | null>(null);

  const displayTitle = sessionLabel(currentSession, currentFirstQuestion);
  const titleTooltip = formatSessionHeaderLabel(currentSession, draftCreatedAt, undefined, currentFirstQuestion);

  const handlePopoverOpenChange = (nextOpen: boolean) => {
    setPopoverOpen(nextOpen);
    if (!nextOpen) {
      setSearchQuery("");
      setEditingSessionId(null);
      setTitleDraft("");
    }
  };

  const handleSelectSession = (sessionId: string) => {
    onSelectSession(sessionId);
    handlePopoverOpenChange(false);
  };

  const handleStartRename = (session: ExploreSession) => {
    setEditingSessionId(session.id);
    setTitleDraft(session.title.trim() || session.first_question?.trim() || "");
  };

  const handleCancelRename = () => {
    setEditingSessionId(null);
    setTitleDraft("");
  };

  const handleCommitRename = async (session: ExploreSession) => {
    const trimmed = titleDraft.trim();
    if (!trimmed) return;
    if (trimmed === session.title.trim()) {
      handleCancelRename();
      return;
    }
    setSavingRename(true);
    try {
      await onRenameSession(session.id, trimmed);
      setEditingSessionId(null);
      setTitleDraft("");
    } catch (error) {
      toast.error(
        error instanceof Error && error.message ? error.message : "Could not rename the session. Please try again.",
      );
    } finally {
      setSavingRename(false);
    }
  };

  const handleConfirmDelete = () => {
    if (!deletingSession) return;
    const targetId = deletingSession.id;
    setDeletingSession(null);
    void onDeleteSession(targetId);
  };

  const deletingTitle = deletingSession ? sessionLabel(deletingSession) : "this session";

  return (
    <TooltipProvider>
      <div className="flex min-w-0 items-center gap-1">
        {showTitle && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="min-w-0 max-w-[11rem] cursor-default truncate px-1 text-muted-foreground text-xs sm:max-w-[14rem]">
                {displayTitle}
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom">{titleTooltip}</TooltipContent>
          </Tooltip>
        )}

        <Popover open={popoverOpen} onOpenChange={handlePopoverOpenChange}>
          <Tooltip>
            <PopoverTrigger asChild>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Sessions"
                  disabled={busy || (sessions.length === 0 && !canAsk)}
                  className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
                >
                  <History />
                </Button>
              </TooltipTrigger>
            </PopoverTrigger>
            <TooltipContent side="bottom">Sessions</TooltipContent>
          </Tooltip>

          <PopoverContent
            align="end"
            sideOffset={6}
            className="w-80 max-w-[calc(100vw-2rem)] gap-0 p-0"
            onEscapeKeyDown={(event) => {
              if (editingSessionId !== null) {
                event.preventDefault();
                handleCancelRename();
              }
            }}
          >
            <ExploreSessionList
              sessions={sessions}
              currentSessionId={currentSession?.id ?? null}
              currentFirstQuestion={currentFirstQuestion}
              canAsk={canAsk}
              busy={busy}
              editingSessionId={editingSessionId}
              titleDraft={titleDraft}
              savingRename={savingRename}
              searchQuery={searchQuery}
              onSearchQueryChange={setSearchQuery}
              onSelectSession={handleSelectSession}
              onStartRename={handleStartRename}
              onTitleDraftChange={setTitleDraft}
              onCommitRename={handleCommitRename}
              onCancelRename={handleCancelRename}
              onRequestDelete={(session) => setDeletingSession(session)}
            />
          </PopoverContent>
        </Popover>

        {canAsk && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="New session"
                disabled={busy}
                onClick={onNewSession}
                className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
              >
                <Plus />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">New session</TooltipContent>
          </Tooltip>
        )}
      </div>

      <ConfirmDialog
        open={deletingSession !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingSession(null);
        }}
        title={`Delete "${deletingTitle}"?`}
        description="The session and all of its questions and results are removed. This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={handleConfirmDelete}
      />
    </TooltipProvider>
  );
}
