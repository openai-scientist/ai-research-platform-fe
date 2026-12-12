"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { FileText, Grid2X2, List, Search, SearchX, Upload, X } from "lucide-react";
import { toast } from "sonner";

import { PageNav, useFitPageSize, useServerPages } from "@/components/page-nav";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { usePaperContentNames } from "@/hooks/use-paper-content-names";
import { usePapersStatusPolling, useProjectPapersQuery, useReindexPaperMutation } from "@/hooks/use-papers";
import { projectKeys } from "@/lib/api/query-keys";
import { fetchProjectFiles, type ProjectFileItem, type ProjectFileKind } from "@/lib/api/services/fetch-project-files";

import { hasInProgressPapers, isPapersFeatureEnabled } from "../explore/_components/explore-papers";
import { FileUploadQueue } from "./file-upload-queue";
import { type DocumentStatusFilter, matchesDocumentStatus } from "./project-document-library";
import ProjectFilePreview from "./project-file-preview";
import { ProjectFilesView } from "./project-files-view";
import { useDocumentReviewQueue } from "./use-document-review-queue";
import { PROJECT_FILE_ACCEPT, useProjectFileUpload } from "./use-project-file-upload";
import type { WorkspaceProps } from "./workspace-ui";

// What a page spends height on besides its rows: the search bar above and the page bar below (plus the table
// header in the list). The grid is 1, 2 or 4 cards wide, like its `sm:grid-cols-2 xl:grid-cols-4`.
const LIST_ROW = 57;
const LIST_CHROME = 56 + 41 + 70;
const GRID_ROW = 216;
const GRID_CHROME = 56 + 70;
const gridColumns = () =>
  window.matchMedia("(min-width: 1280px)").matches ? 4 : window.matchMedia("(min-width: 640px)").matches ? 2 : 1;

export function ProjectFilesSection({ project, canWrite, header }: WorkspaceProps & { header?: ReactNode }) {
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [status, setStatus] = useState<DocumentStatusFilter>("all");
  const [previewModal, setPreviewModal] = useState<{
    file: ProjectFileItem;
    initialView: "overview" | "profile";
  } | null>(null);
  const [reindexingFileId, setReindexingFileId] = useState<string | null>(null);
  const previewTriggerRef = useRef<HTMLElement | null>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const [filters, setFilters] = useState({ q: "", kind: "all" as "all" | ProjectFileKind });
  const fileInput = useRef<HTMLInputElement>(null);
  const papersQuery = useProjectPapersQuery(project.id);
  const reindexPaper = useReindexPaperMutation(project.id);
  const papersEnabled = isPapersFeatureEnabled({
    papersEnabled: papersQuery.data?.enabled,
    papersQueryError: papersQuery.error,
  });
  const reviewQueue = useDocumentReviewQueue(project.id, canWrite, papersEnabled);
  const upload = useProjectFileUpload(project.id, canWrite, reviewQueue.enqueue);
  const papers = papersQuery.data?.items ?? [];
  usePaperContentNames(project.id, papers, canWrite && papersEnabled && papersQuery.isSuccess);
  const papersByFileId = useMemo(() => new Map(papers.map((item) => [item.project_file_id, item])), [papers]);

  usePapersStatusPolling({
    projectId: project.id,
    enabled: papersEnabled && hasInProgressPapers(papers),
  });

  const handleRetryIndexing = async (file: ProjectFileItem) => {
    if (!canWrite || !papersEnabled || reindexPaper.isPending) return;
    setReindexingFileId(file.id);
    try {
      await reindexPaper.mutateAsync(file.id);
      toast.success("Paper indexing queued", { description: file.filename });
    } catch {
      // Error toast is already handled by useApiMutation.
    } finally {
      setReindexingFileId((current) => (current === file.id ? null : current));
    }
  };

  useEffect(() => {
    const q = search.trim();
    if (q === filters.q) return;
    const timer = window.setTimeout(() => setFilters((current) => ({ ...current, q })), 350);
    return () => window.clearTimeout(timer);
  }, [search, filters.q]);

  const fit = useFitPageSize(
    view === "grid"
      ? { rowHeight: GRID_ROW, chrome: GRID_CHROME, columns: gridColumns, min: 1 }
      : { rowHeight: LIST_ROW, chrome: LIST_CHROME },
  );
  const kind = filters.kind === "all" ? undefined : filters.kind;
  const { paged, query } = useServerPages<ProjectFileItem>({
    queryKey: [...projectKeys.fileLists(project.id), { q: filters.q, kind }],
    fetchPage: (page, signal) =>
      fetchProjectFiles.getList(project.id, { ...page, q: filters.q || undefined, kind }, signal),
    pageSize: fit.size,
    resetKey: `${filters.q}|${filters.kind}`,
  });
  const filtered = Boolean(filters.q || filters.kind !== "all");
  const visibleRows = paged.rows.filter((file) => matchesDocumentStatus(file, papersByFileId.get(file.id), status));
  const showReload = query.isError && !query.data;
  const showEmpty = !showReload && query.isSuccess && (paged.total ?? 0) === 0;
  const defaultEmptyDescription = canWrite
    ? "Upload or drop files here to add reference documents."
    : "Reference documents shared with this project will appear here.";
  const emptyDescription = filtered ? "Try a different filename or clear the filters." : defaultEmptyDescription;

  const clearFilters = () => {
    setSearch("");
    setFilters({ q: "", kind: "all" });
    setStatus("all");
  };

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      className="relative flex min-h-96 min-w-0 flex-col gap-6 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label="Project documents"
    >
      {reviewQueue.dialog}
      {header && <div className="flex min-w-0 flex-wrap items-start justify-between gap-4">{header}</div>}
      {canWrite && (
        <div className="flex flex-col gap-3">
          <input
            ref={fileInput}
            type="file"
            multiple
            accept={PROJECT_FILE_ACCEPT}
            className="hidden"
            tabIndex={-1}
            aria-hidden="true"
            disabled={upload.disabled}
            onChange={(event) => {
              const selected = Array.from(event.target.files ?? []);
              event.target.value = "";
              void upload.uploadFiles(selected);
            }}
          />
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={upload.disabled} onClick={() => fileInput.current?.click()}>
              <Upload data-icon="inline-start" />
              Upload documents
            </Button>
            <span className="text-muted-foreground text-xs">Or drop files on this page · up to 50 MiB per file</span>
          </div>
          {upload.queueItems.length > 0 && (
            <FileUploadQueue
              title="Files"
              items={upload.queueItems}
              onCancel={upload.cancelUpload}
              onRetry={upload.retryUpload}
              onRemove={upload.removeUpload}
              className="rounded-lg border bg-card"
            />
          )}
        </div>
      )}
      {showReload ? (
        <Button
          variant="outline"
          className="self-start"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          Reload documents
        </Button>
      ) : (
        <div ref={fit.ref} className="flex min-w-0 flex-col">
          <div className="flex flex-wrap items-center gap-2 pb-4">
            <InputGroup className="min-w-48 flex-1">
              <InputGroupAddon align="inline-start">
                <Search aria-hidden="true" />
              </InputGroupAddon>
              <InputGroupInput
                type="search"
                placeholder="Search titles or filenames"
                aria-label="Search documents by title or filename"
                maxLength={120}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              {search && (
                <InputGroupAddon align="inline-end">
                  <Button variant="ghost" size="icon-xs" aria-label="Clear search" onClick={() => setSearch("")}>
                    <X />
                  </Button>
                </InputGroupAddon>
              )}
            </InputGroup>
            <Select
              value={filters.kind}
              onValueChange={(kind) => setFilters((current) => ({ ...current, kind: kind as "all" | ProjectFileKind }))}
            >
              <SelectTrigger aria-label="Filter documents by file type" className="w-full sm:w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="all">All file types</SelectItem>
                  <SelectItem value="pdf">PDF</SelectItem>
                  <SelectItem value="docx">Word (.docx)</SelectItem>
                  <SelectItem value="text">Text &amp; Markdown</SelectItem>
                  <SelectItem value="csv">CSV / TSV</SelectItem>
                  <SelectItem value="excel">Excel</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
            <Select value={status} onValueChange={(value) => setStatus(value as DocumentStatusFilter)}>
              <SelectTrigger aria-label="Filter documents on this page by status" className="w-full sm:w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="review">Needs review</SelectItem>
                  <SelectItem value="processing">Processing</SelectItem>
                  <SelectItem value="ready">Ready</SelectItem>
                  <SelectItem value="failed">Failed</SelectItem>
                  <SelectItem value="other">Other documents</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
            {(filtered || status !== "all") && (
              <Button variant="ghost" onClick={clearFilters}>
                Clear filters
              </Button>
            )}
            <ToggleGroup
              className="ml-auto shrink-0"
              type="single"
              variant="outline"
              size="sm"
              spacing={0}
              value={view}
              onValueChange={(value) => {
                if (value === "grid" || value === "list") setView(value);
              }}
              aria-label="Document view"
            >
              <ToggleGroupItem value="grid">
                <Grid2X2 />
                Grid View
              </ToggleGroupItem>
              <ToggleGroupItem value="list">
                <List />
                List View
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
          {status !== "all" && (
            <p role="status" className="pb-3 text-muted-foreground text-xs">
              {visibleRows.length} of {paged.rows.length} documents on this page match. Change pages to see more.
            </p>
          )}
          <div
            className={cn(
              "flex min-w-0 flex-col",
              view === "list" && !showEmpty && "overflow-hidden rounded-xl border bg-card",
            )}
          >
            {showEmpty ? (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyMedia variant="icon">{filtered ? <SearchX /> : <FileText />}</EmptyMedia>
                  <EmptyTitle>{filtered ? "No matching documents" : "No documents yet"}</EmptyTitle>
                  <EmptyDescription>{emptyDescription}</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <ProjectFilesView
                projectId={project.id}
                files={visibleRows}
                view={view}
                canWrite={canWrite}
                pending={query.isPending || fit.size === null}
                papersByFileId={papersByFileId}
                papersEnabled={papersEnabled}
                papersLoading={papersQuery.isLoading}
                reindexingFileId={reindexingFileId}
                onPreview={(file, trigger) => {
                  previewTriggerRef.current = trigger;
                  setPreviewModal({ file, initialView: "overview" });
                }}
                onOpenProfile={(file, trigger) => {
                  previewTriggerRef.current = trigger;
                  setPreviewModal({ file, initialView: "profile" });
                }}
                onRetryIndexing={handleRetryIndexing}
              />
            )}
          </div>
          <PageNav paged={paged} noun="documents" className="pt-4" />
        </div>
      )}
      {previewModal && (
        <ProjectFilePreview
          key={`${previewModal.file.id}:${previewModal.initialView}`}
          projectId={project.id}
          file={paged.rows.find((item) => item.id === previewModal.file.id) ?? previewModal.file}
          canWrite={canWrite}
          initialView={previewModal.initialView}
          paper={papersByFileId.get(previewModal.file.id) ?? null}
          papersEnabled={papersEnabled}
          papersLoading={papersQuery.isLoading}
          reindexing={reindexingFileId === previewModal.file.id}
          onRetryIndexing={async () => {
            const liveFile = paged.rows.find((item) => item.id === previewModal.file.id) ?? previewModal.file;
            await handleRetryIndexing(liveFile);
          }}
          onClose={() => setPreviewModal(null)}
          restoreFocus={() => {
            const trigger = previewTriggerRef.current;
            if (trigger?.isConnected) trigger.focus();
            else sectionRef.current?.focus();
          }}
        />
      )}
      {canWrite && upload.isDragging && (
        <Empty
          className="pointer-events-none absolute inset-0 z-20 border-2 border-primary bg-background/95"
          role="status"
        >
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Upload />
            </EmptyMedia>
            <EmptyTitle>Drop files to upload</EmptyTitle>
            <EmptyDescription>
              PDF, Word (.docx), Text/Markdown (.txt, .md, .json, .yaml), CSV/TSV or Excel · Up to 50 MiB per file.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </section>
  );
}
