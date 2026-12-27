"use client";

import { useEffect, useRef, useState } from "react";

import Link from "next/link";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { BookOpen, Download, FileSpreadsheet, FileText, Maximize2, Minimize2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { paperKeys, usePaperProfileQuery, useUpdatePaperProfileMutation } from "@/hooks/use-papers";
import { useDownloadProjectFileMutation } from "@/hooks/use-project-files-query";
import { requestContentName } from "@/lib/api/services/content-name-suggestion";
import type { PaperIndexItem } from "@/lib/api/services/fetch-papers";
import { isClassifiableDocumentKind, type ProjectFileItem } from "@/lib/api/services/fetch-project-files";
import { projectRefOf } from "@/lib/projects/project-ref";

import { ExplorePaperGuide } from "../explore/_components/explore-paper-guide";
import { explorePaperUrl } from "../explore/_components/explore-url";
import { formatSize } from "./dataset-format";
import { DocumentClassificationPopover } from "./document-classification-control";
import { getDocumentPaperStatusMeta } from "./document-paper-profile-status";
import { PdfPreview } from "./pdf-preview";
import { documentDisplayName, uploadedName } from "./project-document-library";
import { saveProjectFile } from "./project-file-download";
import { ProjectFilePreviewTable } from "./project-file-preview-table";
import { useProjectFilePreview } from "./use-project-file-preview";

/** What the AI made of the document's name, in words a reader can use. */
function nameNote({ status, name }: { status: string; name?: string | null }) {
  if (status === "pending" || status === "running") return "The AI is reading the document to suggest a name.";
  if (status === "suggested" && name) return `Name suggested by the AI: ${name}`;
  if (status === "uncertain") return "The AI found too little in the document to suggest a name.";
  return "The AI could not suggest a name this time.";
}

export default function ProjectFilePreview({
  projectId,
  file,
  canWrite = false,
  initialView = "overview",
  paper = null,
  papersEnabled = true,
  papersLoading = false,
  reindexing = false,
  onRetryIndexing,
  onClose,
  restoreFocus,
}: {
  projectId: string;
  file: ProjectFileItem;
  canWrite?: boolean;
  initialView?: "overview" | "preview" | "profile";
  paper?: PaperIndexItem | null;
  papersEnabled?: boolean;
  papersLoading?: boolean;
  reindexing?: boolean;
  onRetryIndexing?: (fileId: string) => Promise<void> | void;
  onClose: () => void;
  restoreFocus: () => void;
}) {
  const [fullScreen, setFullScreen] = useState(false);
  const [view, setView] = useState<"overview" | "preview" | "profile">(initialView);
  const [naming, setNaming] = useState(false);
  const queryClient = useQueryClient();
  const [pdfPage, setPdfPage] = useState<number | null>(null);
  const { preview, downloadFile, sheetPending, retryDisabled, retry, selectSheet, holdRateLimitedRetry } =
    useProjectFilePreview(projectId, file);
  const download = useDownloadProjectFileMutation(projectId);
  const table = preview.kind === "table" || preview.kind === "excel" ? preview.table : null;
  const classifiable = isClassifiableDocumentKind(file.kind);
  const isConfirmedPaper = file.classification?.confirmed_type === "paper";
  const effectiveView = !isConfirmedPaper && view === "profile" ? "overview" : view;
  const paperStatusMeta = getDocumentPaperStatusMeta({
    confirmedType: file.classification?.confirmed_type,
    paper,
    papersEnabled,
    papersLoading,
  });
  const canQueryProfile = Boolean(
    isConfirmedPaper &&
      papersEnabled &&
      effectiveView === "profile" &&
      paper &&
      (paper.status === "ready" || paper.status === "profiling" || paper.status === "searchable"),
  );
  const profileQuery = usePaperProfileQuery(projectId, isConfirmedPaper ? file.id : null, canQueryProfile);
  const updateProfile = useUpdatePaperProfileMutation(projectId, file.id);

  // Refresh the cached profile once when a paper finishes profiling while the Research Profile tab is open.
  const readySyncRef = useRef<string | null>(null);
  useEffect(() => {
    if (!canQueryProfile || paper?.status !== "ready") return;
    if (profileQuery.data || profileQuery.isFetching) return;
    const readyKey = `${paper.project_file_id}:${paper.updated_at ?? "ready"}`;
    if (readySyncRef.current === readyKey) return;
    readySyncRef.current = readyKey;
    void profileQuery.refetch();
  }, [canQueryProfile, paper?.project_file_id, paper?.status, paper?.updated_at, profileQuery]);

  const previewDescription =
    effectiveView === "overview"
      ? "Document overview"
      : effectiveView === "profile"
        ? "Research profile"
        : {
            pdf: "PDF preview",
            docx: "Word document",
            text: "Text document preview",
            csv: "Tabular preview",
            excel: "Excel preview",
          }[file.kind];

  const renderPreview = () => {
    if (preview.kind === "loading" || sheetPending) {
      return (
        <div role="status" aria-label="Loading document preview" className="flex min-h-0 flex-1 flex-col gap-3">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="min-h-0 w-full flex-1" />
          <span className="sr-only">Loading document preview…</span>
        </div>
      );
    }
    if (preview.kind === "failed") {
      return (
        <div className="flex flex-1 items-center justify-center">
          <Button variant="outline" onClick={retry} disabled={retryDisabled}>
            Retry preview
          </Button>
        </div>
      );
    }
    if (preview.kind === "too-large") {
      return (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileSpreadsheet />
            </EmptyMedia>
            <EmptyTitle>Download to view this workbook</EmptyTitle>
            <EmptyDescription>
              Excel preview supports files up to 10 MiB. Download the original to view all sheets.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      );
    }
    if (preview.kind === "unsupported-preview") {
      return (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileText />
            </EmptyMedia>
            <EmptyTitle>Download to view this Word document</EmptyTitle>
            <EmptyDescription>
              Word (.docx) files are read automatically by research runs. Download the file to inspect its full layout.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      );
    }
    if (preview.kind === "pdf") {
      return (
        <PdfPreview
          url={preview.url}
          filename={file.filename}
          page={pdfPage}
          className="min-h-0 flex-1 rounded-lg border"
        />
      );
    }
    if (preview.kind === "text") {
      return (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-muted/25">
          {preview.truncated && (
            <p className="border-b bg-muted/50 px-3.5 py-2 text-muted-foreground text-xs">
              Showing the first 512 KiB of this document. Download the original to read the complete file.
            </p>
          )}
          <pre className="min-h-0 flex-1 overflow-auto p-4 font-mono text-foreground text-xs leading-relaxed whitespace-pre-wrap break-words">
            {preview.content || "(Empty file)"}
          </pre>
        </div>
      );
    }
    if (table) {
      return (
        <ProjectFilePreviewTable
          table={table}
          label={
            preview.kind === "excel" ? `${preview.sheets[preview.index] ?? "Worksheet"} preview` : "CSV preview table"
          }
        />
      );
    }
    return null;
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className={cn(
          "flex h-[90dvh] min-w-0 flex-col overflow-hidden sm:max-w-6xl",
          fullScreen && "top-0 left-0 h-dvh max-w-none translate-x-0 translate-y-0 rounded-none sm:max-w-none",
        )}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          restoreFocus();
        }}
        onEscapeKeyDown={(event) => {
          if (fullScreen) {
            event.preventDefault();
            setFullScreen(false);
          }
        }}
      >
        <Button
          variant="ghost"
          size="icon-sm"
          className="absolute top-2 right-10"
          aria-label={fullScreen ? "Exit full screen" : "Enter full screen"}
          title={fullScreen ? "Exit full screen" : "Enter full screen"}
          aria-pressed={fullScreen}
          onClick={() => setFullScreen((current) => !current)}
        >
          {fullScreen ? <Minimize2 /> : <Maximize2 />}
        </Button>
        <DialogHeader className="min-w-0 shrink-0 pr-16">
          <DialogTitle className="truncate" title={file.filename}>
            {documentDisplayName(file, paper)}
          </DialogTitle>
          <DialogDescription className="break-words">
            {previewDescription} · {uploadedName(file)} · {formatSize(file.size_bytes)}
          </DialogDescription>
        </DialogHeader>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {
              <ToggleGroup
                type="single"
                size="sm"
                spacing={0}
                value={effectiveView}
                onValueChange={(value) => {
                  if (value === "overview" || value === "preview" || value === "profile") setView(value);
                }}
                aria-label="Document view mode"
                className="h-8 rounded-lg bg-muted/60 p-0.5"
              >
                <ToggleGroupItem value="overview">Overview</ToggleGroupItem>
                <ToggleGroupItem
                  value="preview"
                  className="h-7 gap-1.5 whitespace-nowrap rounded-md px-2.5 font-medium text-muted-foreground text-xs data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-2xs"
                >
                  <FileText className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{file.kind === "pdf" ? "PDF" : "Document"}</span>
                </ToggleGroupItem>
                {isConfirmedPaper && (
                  <ToggleGroupItem
                    value="profile"
                    className="h-7 gap-1.5 whitespace-nowrap rounded-md px-2.5 font-medium text-muted-foreground text-xs data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-2xs"
                  >
                    {paperStatusMeta?.inProgress ? (
                      <Spinner className="size-3 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                    ) : (
                      <BookOpen className="size-3.5 shrink-0 text-violet-600 dark:text-violet-400" aria-hidden="true" />
                    )}
                    <span>Research profile</span>
                  </ToggleGroupItem>
                )}
              </ToggleGroup>
            }
            {classifiable ? (
              <DocumentClassificationPopover
                projectId={projectId}
                fileId={file.id}
                filename={file.filename}
                classification={file.classification}
                canWrite={canWrite}
                papersEnabled={papersEnabled}
                align="start"
              />
            ) : null}
          </div>
          {paper &&
            (isConfirmedPaper || paper.document_type === "document") &&
            ["searchable", "profiling", "ready"].includes(paper.status) && (
              <Button variant="outline" asChild>
                <Link href={explorePaperUrl(projectRefOf(projectId), file.id)}>Open in Explore</Link>
              </Button>
            )}
          {effectiveView === "preview" && preview.kind === "excel" && preview.sheets.length > 0 ? (
            <Select
              value={String(preview.index)}
              onValueChange={(value) => selectSheet(Number(value))}
              disabled={sheetPending}
            >
              <SelectTrigger className="w-full sm:w-64" aria-label="Choose worksheet">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {preview.sheets.map((sheet, index) => (
                    <SelectItem key={sheet} value={String(index)}>
                      {sheet}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          ) : null}
          <Button
            variant="outline"
            className="ml-auto"
            disabled={download.isPending || preview.kind === "loading" || (!downloadFile && retryDisabled)}
            aria-busy={download.isPending}
            onClick={async () => {
              if (downloadFile) {
                saveProjectFile(downloadFile, file.filename);
                return;
              }
              try {
                saveProjectFile(await download.mutateAsync(file.id), file.filename);
              } catch (error) {
                // The mutation already displays the API error toast.
                holdRateLimitedRetry(error);
              }
            }}
          >
            <Download data-icon="inline-start" />
            {download.isPending ? "Downloading…" : "Download"}
          </Button>
        </div>
        {effectiveView === "overview" ? (
          <div className="min-h-0 flex-1 overflow-auto rounded-lg border bg-card p-4">
            <h3 className="font-medium">Overview</h3>
            <p className="mt-2 text-muted-foreground text-sm">
              {paper?.profile_preview?.summary ?? "No research summary is available yet."}
            </p>
            <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Original filename</dt>
                <dd className="break-all">{uploadedName(file)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">File type and size</dt>
                <dd>
                  {file.kind.toUpperCase()} · {formatSize(file.size_bytes)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Uploaded</dt>
                <dd>{new Date(file.created_at).toLocaleDateString("en-US", { dateStyle: "medium" })}</dd>
              </div>
              {paper?.profile_preview?.authors.length ? (
                <div>
                  <dt className="text-muted-foreground">Authors</dt>
                  <dd>{paper.profile_preview.authors.join(", ")}</dd>
                </div>
              ) : null}
              {paper?.profile_preview?.year ? (
                <div>
                  <dt className="text-muted-foreground">Year</dt>
                  <dd>{paper.profile_preview.year}</dd>
                </div>
              ) : null}
            </dl>
            {canWrite && isConfirmedPaper && paper && ["searchable", "profiling", "ready"].includes(paper.status) && (
              <Button
                variant="outline"
                className="mt-5"
                disabled={naming}
                onClick={async () => {
                  setNaming(true);
                  try {
                    const ok = await requestContentName(projectId, "paper", file.id, undefined, { refresh: true });
                    if (ok) {
                      await queryClient.invalidateQueries({ queryKey: paperKeys.all(projectId) });
                      toast.info("Name suggestion requested", { description: "Check back for the result." });
                    } else toast.error("Could not request a name suggestion.");
                  } finally {
                    setNaming(false);
                  }
                }}
              >
                {naming ? "Requesting…" : "Suggest another name"}
              </Button>
            )}
            {paper?.name_suggestion && (
              <p className="mt-2 text-muted-foreground text-xs" role="status">
                {nameNote(paper.name_suggestion)}
              </p>
            )}
          </div>
        ) : effectiveView === "profile" ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-card">
            <ExplorePaperGuide
              paper={paper}
              title={file.filename}
              profileRecord={profileQuery.data}
              loading={canQueryProfile && profileQuery.isLoading}
              saving={updateProfile.isPending}
              canEdit={canWrite}
              openDocumentLabel={file.kind === "pdf" ? "Open PDF" : "View document"}
              emptyTitle="No research profile yet"
              papersEnabled={papersEnabled}
              papersLoading={papersLoading}
              reindexing={reindexing}
              onOpenPdf={() => {
                setPdfPage(null);
                setView("preview");
              }}
              onOpenPage={(page) => {
                setPdfPage(page);
                setView("preview");
              }}
              onSaveProfile={
                canWrite
                  ? async (patch) => {
                      await updateProfile.mutateAsync(patch);
                    }
                  : undefined
              }
              onRetryIndexing={canWrite && onRetryIndexing ? () => onRetryIndexing(file.id) : undefined}
            />
          </div>
        ) : (
          renderPreview()
        )}
        {effectiveView === "preview" && table && (
          <p className="shrink-0 text-muted-foreground text-xs">
            Preview shows up to 100 rows and 50 columns{file.kind === "csv" ? " from the first 1 MiB" : " per sheet"}.{" "}
            Download the original for the complete file.
          </p>
        )}
        {effectiveView === "preview" && preview.kind === "pdf" && (
          <p className="shrink-0 text-muted-foreground text-xs">
            If your browser cannot display the PDF, download the original to view it.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
