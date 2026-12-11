"use client";

import { Database } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { ExploreSource } from "@/lib/api/services/fetch-explore";
import type { PaperIndexItem } from "@/lib/api/services/fetch-papers";
import type { DocumentClassificationType, ProjectFileItem } from "@/lib/api/services/fetch-project-files";

import type { StudioErrorAction, StudioInlineError } from "../../workspaces/_components/data-studio/data-studio-errors";
import { StudioErrorAlert } from "../../workspaces/_components/data-studio/studio-error-alert";
import type { ExploreIngestJob } from "./explore-ingest";
import { ExploreIngestList } from "./explore-ingest-list";
import { MAX_EXPLORE_TABLES } from "./explore-model";
import { ExploreSourcePicker } from "./explore-source-picker";

export interface ExploreSourcesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isMobile: boolean;
  projectId: string;
  papersEnabled: boolean;
  loadedTableCount: number;
  loadedPaperCount: number;
  sources: readonly ExploreSource[];
  sourcesLoading: boolean;
  loadedVersionIds: readonly string[];
  papers: readonly PaperIndexItem[];
  papersLoading: boolean;
  loadedPaperFileIds: readonly string[];
  projectDocuments?: readonly ProjectFileItem[];
  sourcesError: StudioInlineError | null;
  askError: StudioInlineError | null;
  ingestJobs: readonly ExploreIngestJob[];
  canAsk: boolean;
  busyVersionId: string | null;
  busyPaperId: string | null;
  uploadingPaper: boolean;
  busy: boolean;
  onErrorAction: (action: StudioErrorAction) => void;
  onRetryIngest: (job: ExploreIngestJob) => void;
  onDismissIngest: (jobId: string) => void;
  onLoadVersion: (source: ExploreSource) => Promise<void> | void;
  onRemoveVersion: (source: ExploreSource) => Promise<void> | void;
  onUploadFile?: () => void;
  onImportFromConnection?: () => void;
  onLoadPaper: (paper: PaperIndexItem) => Promise<void> | void;
  onRemovePaper: (paper: PaperIndexItem) => Promise<void> | void;
  onSelectAllPapers: (nextPaperFileIds: string[]) => Promise<void> | void;
  onUploadPaper?: () => void;
  onReindexPaper: (paper: PaperIndexItem) => Promise<void> | void;
  onRemovePaperFromIndex: (paper: PaperIndexItem) => Promise<void> | void;
  onOpenPaper: (paper: PaperIndexItem) => void;
  onConfirmDocumentClassification?: (
    fileId: string,
    type: DocumentClassificationType,
    filename: string,
  ) => Promise<void> | void;
  onRequestDocumentClassification?: (fileId: string, filename: string) => Promise<void> | void;
}

function formatSelectionSummary(loadedTableCount: number, loadedPaperCount: number, papersEnabled: boolean): string {
  const parts: string[] = [];
  if (loadedTableCount > 0) {
    parts.push(`${loadedTableCount} of ${MAX_EXPLORE_TABLES} tables`);
  }
  if (papersEnabled && loadedPaperCount > 0) {
    parts.push(`${loadedPaperCount} ${loadedPaperCount === 1 ? "document" : "documents"}`);
  }
  if (parts.length === 0) {
    return "No sources selected";
  }
  return `${parts.join(" · ")} selected`;
}

/**
 * On-demand Sources selector overlay replacing the persistent left Sources sidebar:
 * - Centered Dialog on desktop (`md+`)
 * - Bottom Sheet on mobile (`< md`)
 * Keeps the chat column wide while retaining search, dataset/paper selection, version switching,
 * paper indexing status, upload/connect actions, third-party notice, and keyboard accessibility.
 */
export function ExploreSourcesDialog({
  open,
  onOpenChange,
  isMobile,
  projectId,
  papersEnabled,
  loadedTableCount,
  loadedPaperCount,
  sources,
  sourcesLoading,
  loadedVersionIds,
  papers,
  papersLoading,
  loadedPaperFileIds,
  projectDocuments = [],
  sourcesError,
  askError,
  ingestJobs,
  canAsk,
  busyVersionId,
  busyPaperId,
  uploadingPaper,
  busy,
  onErrorAction,
  onRetryIngest,
  onDismissIngest,
  onLoadVersion,
  onRemoveVersion,
  onUploadFile,
  onImportFromConnection,
  onLoadPaper,
  onRemovePaper,
  onSelectAllPapers,
  onUploadPaper,
  onReindexPaper,
  onRemovePaperFromIndex,
  onOpenPaper,
  onConfirmDocumentClassification,
  onRequestDocumentClassification,
}: ExploreSourcesDialogProps) {
  const totalSelected = loadedTableCount + loadedPaperCount;
  const description = papersEnabled
    ? "Choose datasets, dataset packages, or indexed documents for this Explore session."
    : "Choose datasets or dataset packages for this Explore session.";
  const summaryLabel = formatSelectionSummary(loadedTableCount, loadedPaperCount, papersEnabled);

  const pickerBody = (
    <div
      data-sources-overlay-body="true"
      className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-4 py-3.5"
    >
      <div className="flex min-w-0 flex-col gap-3">
        {sourcesError && <StudioErrorAlert error={sourcesError} onAction={onErrorAction} />}
        {askError && <StudioErrorAlert error={askError} onAction={onErrorAction} />}
        {ingestJobs.length > 0 && (
          <ExploreIngestList jobs={ingestJobs} onRetry={onRetryIngest} onDismiss={onDismissIngest} />
        )}
        <ExploreSourcePicker
          projectId={projectId}
          papersEnabled={papersEnabled}
          sources={sources}
          sourcesLoading={sourcesLoading}
          loadedVersionIds={loadedVersionIds}
          papers={papers}
          papersLoading={papersLoading}
          loadedPaperFileIds={loadedPaperFileIds}
          projectDocuments={projectDocuments}
          canAsk={canAsk}
          busyVersionId={busyVersionId}
          busyPaperId={busyPaperId}
          uploadingPaper={uploadingPaper}
          busy={busy}
          searchable
          onLoadVersion={onLoadVersion}
          onRemoveVersion={onRemoveVersion}
          onUploadFile={onUploadFile}
          onImportFromConnection={onImportFromConnection}
          onLoadPaper={onLoadPaper}
          onRemovePaper={onRemovePaper}
          onSelectAllPapers={onSelectAllPapers}
          onUploadPaper={onUploadPaper}
          onReindexPaper={onReindexPaper}
          onRemovePaperFromIndex={onRemovePaperFromIndex}
          onOpenPaper={onOpenPaper}
          onConfirmDocumentClassification={onConfirmDocumentClassification}
          onRequestDocumentClassification={onRequestDocumentClassification}
        />
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="bottom"
          data-sources-overlay="sheet"
          className="flex h-[85dvh] max-h-[85dvh] flex-col gap-0 overflow-hidden rounded-t-2xl p-0 motion-reduce:animate-none motion-reduce:transition-none"
        >
          <SheetHeader className="shrink-0 gap-1 border-border/60 border-b px-4 py-3.5 pr-12 text-left">
            <SheetTitle className="flex items-center gap-2 text-sm">
              <Database className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span>Sources</span>
              {totalSelected > 0 && (
                <Badge variant="secondary" className="h-5 px-1.5 font-mono text-[10.5px] tabular-nums">
                  {totalSelected}
                </Badge>
              )}
            </SheetTitle>
            <SheetDescription className="text-xs">{description}</SheetDescription>
          </SheetHeader>

          {pickerBody}

          <div className="flex shrink-0 items-center justify-between gap-2 border-border/60 border-t bg-muted/25 px-4 py-2.5">
            <span className="truncate text-muted-foreground text-xs tabular-nums">{summaryLabel}</span>
            <SheetClose asChild>
              <Button type="button" size="sm" variant="default" className="h-8 whitespace-nowrap rounded-lg px-3.5">
                Done
              </Button>
            </SheetClose>
          </div>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-sources-overlay="dialog"
        className="flex max-h-[min(82dvh,42rem)] w-full max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 duration-150 motion-reduce:animate-none motion-reduce:transition-none sm:max-w-lg"
      >
        <DialogHeader className="shrink-0 gap-1 border-border/60 border-b px-4 py-3.5 pr-12 text-left">
          <DialogTitle className="flex items-center gap-2 text-sm">
            <Database className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span>Sources</span>
            {totalSelected > 0 && (
              <Badge variant="secondary" className="h-5 px-1.5 font-mono text-[10.5px] tabular-nums">
                {totalSelected}
              </Badge>
            )}
          </DialogTitle>
          <DialogDescription className="text-xs">{description}</DialogDescription>
        </DialogHeader>

        {pickerBody}

        <div className="flex shrink-0 items-center justify-between gap-2 border-border/60 border-t bg-muted/25 px-4 py-2.5">
          <span className="truncate text-muted-foreground text-xs tabular-nums">{summaryLabel}</span>
          <DialogClose asChild>
            <Button type="button" size="sm" variant="default" className="h-8 whitespace-nowrap rounded-lg px-3.5">
              Done
            </Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}
