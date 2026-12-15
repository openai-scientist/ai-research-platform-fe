"use client";

import { useRef, useState } from "react";

import { BookOpen, Download, Eye, MoreVertical, RotateCcw, Trash2 } from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useDeleteProjectFileMutation, useDownloadProjectFileMutation } from "@/hooks/use-project-files-query";
import type { PaperIndexItem } from "@/lib/api/services/fetch-papers";
import type { ProjectFileItem } from "@/lib/api/services/fetch-project-files";

import { type DocumentPaperStatusState, getDocumentPaperStatusMeta } from "./document-paper-profile-status";
import {
  documentIndexingAvailability,
  isTableReference,
  TABLE_INDEX_FAILURE_GUIDANCE,
} from "./project-document-library";
import { saveProjectFile } from "./project-file-download";
import { perform } from "./workspace-ui";

function getRetryMenuLabel(state: DocumentPaperStatusState): string {
  if (state === "profile-failed") return "Retry profile";
  if (state === "awaiting") return "Queue indexing";
  return "Retry indexing";
}

export function ProjectFileActions({
  projectId,
  file,
  canWrite,
  paper = null,
  papersEnabled = true,
  papersLoading = false,
  reindexing = false,
  onPreview,
  onOpenProfile,
  onRetryIndexing,
}: {
  projectId: string;
  file: ProjectFileItem;
  canWrite: boolean;
  paper?: PaperIndexItem | null;
  papersEnabled?: boolean;
  papersLoading?: boolean;
  reindexing?: boolean;
  onPreview: (trigger: HTMLElement | null) => void;
  onOpenProfile?: (trigger: HTMLElement | null) => void;
  onRetryIndexing?: () => Promise<void> | void;
}) {
  const download = useDownloadProjectFileMutation(projectId);
  const remove = useDeleteProjectFileMutation(projectId);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const previewRequested = useRef(false);
  const isConfirmedPaper = file.classification?.confirmed_type === "paper";
  const paperStatusMeta = getDocumentPaperStatusMeta({
    confirmedType: file.classification?.confirmed_type,
    paper,
    papersEnabled,
    papersLoading,
  });
  const indexError = documentIndexingAvailability(file);
  const tabular = isTableReference(file.filename);
  const indexable = !indexError;
  const canRetry = Boolean(
    canWrite &&
      papersEnabled &&
      onRetryIndexing &&
      indexable &&
      (!paper || (paperStatusMeta?.canRetry ?? false) || paper.status === "failed"),
  );
  const retryDisabled = reindexing ? true : remove.isPending;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={triggerRef}
            variant="ghost"
            size="icon-sm"
            aria-label={`Actions for ${file.filename}`}
            title={`Actions for ${file.filename}`}
            disabled={download.isPending || remove.isPending}
            aria-busy={download.isPending || remove.isPending}
          >
            <MoreVertical />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="min-w-44"
          onCloseAutoFocus={(event) => {
            if (confirmOpen || previewRequested.current) event.preventDefault();
            previewRequested.current = false;
          }}
        >
          <DropdownMenuGroup>
            <DropdownMenuItem
              className="whitespace-nowrap"
              onSelect={() => {
                previewRequested.current = true;
                onPreview(triggerRef.current);
              }}
            >
              <Eye />
              Preview
            </DropdownMenuItem>
            {isConfirmedPaper && onOpenProfile && (
              <DropdownMenuItem
                className="whitespace-nowrap"
                onSelect={() => {
                  previewRequested.current = true;
                  onOpenProfile(triggerRef.current);
                }}
              >
                <BookOpen />
                Research profile
              </DropdownMenuItem>
            )}
            {canWrite && papersEnabled && !paper && !indexable && (
              <DropdownMenuItem disabled>
                {tabular ? "Table too large; use a Dataset" : "File type cannot be indexed"}
              </DropdownMenuItem>
            )}
            {tabular && paper?.status === "failed" && (
              <DropdownMenuItem disabled className="max-w-72 whitespace-normal">
                {TABLE_INDEX_FAILURE_GUIDANCE}
              </DropdownMenuItem>
            )}
            {canRetry && (
              <DropdownMenuItem
                className="whitespace-nowrap"
                disabled={retryDisabled}
                onSelect={() => void onRetryIndexing?.()}
              >
                <RotateCcw />
                {paper
                  ? paperStatusMeta
                    ? getRetryMenuLabel(paperStatusMeta.state)
                    : "Retry indexing"
                  : "Index document"}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              className="whitespace-nowrap"
              disabled={download.isPending || remove.isPending}
              onSelect={async () => {
                const result = await perform(() => download.mutateAsync(file.id));
                if (!result) return;
                saveProjectFile(result, file.filename);
              }}
            >
              <Download />
              Download
            </DropdownMenuItem>
            {canWrite && (
              <DropdownMenuItem
                className="whitespace-nowrap"
                variant="destructive"
                onSelect={() => setConfirmOpen(true)}
              >
                <Trash2 />
                Delete document
              </DropdownMenuItem>
            )}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {canWrite && (
        <AlertDialog
          open={confirmOpen}
          onOpenChange={(open) => {
            if (!remove.isPending) setConfirmOpen(open);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete document?</AlertDialogTitle>
              <AlertDialogDescription className="break-words">
                Delete “{file.filename}” for everyone in this project? This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                disabled={remove.isPending}
                aria-busy={remove.isPending}
                onClick={async (event) => {
                  event.preventDefault();
                  if (!canWrite || remove.isPending) return;
                  const result = await perform(() => remove.mutateAsync(file.id), {
                    title: "Document deleted",
                    description: file.filename,
                  });
                  if (result) setConfirmOpen(false);
                }}
              >
                {remove.isPending ? "Deleting…" : "Delete document"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  );
}
