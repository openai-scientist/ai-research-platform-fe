"use client";

import { type FormEvent, useState } from "react";

import { cn } from "cn";
import { Check, ChevronDown, Download, PanelRight, Pencil, Plus, SquarePen, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { ExploreSession } from "@/lib/api/services/fetch-explore";

import { formatSessionHeaderLabel, sessionLabel, sessionMeta } from "./explore-model";

export interface ExploreHeaderProps {
  sessions: readonly ExploreSession[];
  currentSession: ExploreSession | null;
  draftCreatedAt: string;
  openTabCount: number;
  hasLoadedData: boolean;
  canAsk: boolean;
  busy: boolean;
  onSelectSession: (sessionId: string) => void;
  onNewSession: () => void;
  onRenameSession: (sessionId: string, title: string) => Promise<void>;
  onDeleteSession: (sessionId: string) => Promise<void>;
  onOpenMobileViewer: () => void;
  onExportSession?: () => void;
}

/**
 * Slim Data Formulator-style top bar inside the Project Explore route:
 * - Left: `Explore / Analysis session · 17:19 9 Dec ▾` switcher (past sessions, New, Rename, Delete)
 * - Right: mobile Workspace sheet trigger (below `lg:`) and Session export action when data is loaded.
 */
export function ExploreHeader({
  sessions,
  currentSession,
  draftCreatedAt,
  openTabCount,
  hasLoadedData,
  canAsk,
  busy,
  onSelectSession,
  onNewSession,
  onRenameSession,
  onDeleteSession,
  onOpenMobileViewer,
  onExportSession,
}: ExploreHeaderProps) {
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [deleting, setDeleting] = useState(false);

  const headerLabel = formatSessionHeaderLabel(currentSession, draftCreatedAt);

  const openRename = () => {
    if (!currentSession) return;
    setTitleDraft(currentSession.title);
    setRenaming(true);
  };

  const submitRename = async (event: FormEvent) => {
    event.preventDefault();
    if (!currentSession || !titleDraft.trim()) return;
    try {
      await onRenameSession(currentSession.id, titleDraft.trim());
      setRenaming(false);
    } catch (error) {
      toast.error(
        error instanceof Error && error.message ? error.message : "Could not rename the session. Please try again.",
      );
    }
  };

  return (
    <TooltipProvider>
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b bg-background px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0 font-semibold text-foreground text-xs tracking-tight">Explore</span>
          <span className="shrink-0 text-muted-foreground/60 text-xs" aria-hidden="true">
            /
          </span>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy || (sessions.length === 0 && !canAsk)}
                className="h-7 min-w-0 max-w-[min(22rem,60vw)] gap-1 px-2 font-normal text-xs"
              >
                <span className="min-w-0 truncate text-foreground">{headerLabel}</span>
                <ChevronDown data-icon="inline-end" className="text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-80 max-w-[calc(100vw-2rem)]">
              {canAsk && (
                <>
                  <DropdownMenuGroup>
                    <DropdownMenuItem onSelect={onNewSession}>
                      <SquarePen />
                      New session
                    </DropdownMenuItem>
                    {currentSession && (
                      <>
                        <DropdownMenuItem onSelect={openRename}>
                          <Pencil />
                          Rename session
                        </DropdownMenuItem>
                        <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(true)}>
                          <Trash2 />
                          Delete session
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuGroup>
                  <DropdownMenuSeparator />
                </>
              )}

              <DropdownMenuLabel>Past sessions</DropdownMenuLabel>
              <DropdownMenuGroup className="max-h-72 overflow-y-auto">
                {sessions.length === 0 ? (
                  <DropdownMenuItem disabled>No saved sessions yet</DropdownMenuItem>
                ) : (
                  sessions.map((session) => {
                    const active = session.id === currentSession?.id;
                    const meta = sessionMeta(session);
                    return (
                      <DropdownMenuItem key={session.id} onSelect={() => onSelectSession(session.id)}>
                        <Check className={cn("shrink-0", active ? "opacity-100" : "opacity-0")} />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate font-medium text-foreground text-xs">{sessionLabel(session)}</span>
                          {meta && <span className="truncate text-[11px] text-muted-foreground">{meta}</span>}
                        </span>
                      </DropdownMenuItem>
                    );
                  })
                )}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>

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

        <div className="flex shrink-0 items-center gap-1.5">
          {hasLoadedData && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onOpenMobileViewer}
              className="h-7 gap-1.5 whitespace-nowrap px-2 text-xs lg:hidden"
            >
              <PanelRight data-icon="inline-start" />
              <span>Viewer</span>
              {openTabCount > 0 && (
                <Badge variant="secondary" className="h-4 px-1 font-mono text-[10px] tabular-nums">
                  {openTabCount}
                </Badge>
              )}
            </Button>
          )}

          {hasLoadedData && onExportSession && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onExportSession}
              aria-label="Export session"
              className="h-7 whitespace-nowrap px-2 text-muted-foreground text-xs hover:text-foreground"
            >
              <Download data-icon="inline-start" />
              <span className="hidden sm:inline">Export</span>
            </Button>
          )}
        </div>
      </div>

      <Dialog open={renaming} onOpenChange={setRenaming}>
        <DialogContent className="sm:max-w-sm">
          <form onSubmit={submitRename} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Rename session</DialogTitle>
              <DialogDescription>Give this analysis session a clear name.</DialogDescription>
            </DialogHeader>
            <Input
              value={titleDraft}
              maxLength={200}
              aria-label="Session name"
              autoComplete="off"
              onChange={(event) => setTitleDraft(event.target.value)}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRenaming(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!titleDraft.trim() || busy}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title="Delete this session?"
        description="The session and all of its questions and results are removed. This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => currentSession && void onDeleteSession(currentSession.id)}
      />
    </TooltipProvider>
  );
}
