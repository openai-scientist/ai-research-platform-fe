"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { ArrowLeft, Grid2X2, List, Plug, Search, Upload, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { ExploreSource } from "@/lib/api/services/fetch-explore";
import type { PaperIndexItem } from "@/lib/api/services/fetch-papers";
import type { DocumentClassificationType, ProjectFileItem } from "@/lib/api/services/fetch-project-files";

import type { StudioErrorAction, StudioInlineError } from "../../workspaces/_components/data-studio/data-studio-errors";
import { StudioErrorAlert } from "../../workspaces/_components/data-studio/studio-error-alert";
import type { ExploreIngestJob } from "./explore-ingest";
import { ExploreIngestList } from "./explore-ingest-list";
import { filterExploreSourceGroups, groupExploreSources, MAX_EXPLORE_TABLES } from "./explore-model";
import { formatPaperProfilePreviewLine, getPaperDisplayTitle, isPaperSelectable } from "./explore-papers";
import { ExploreSourcePicker } from "./explore-source-picker";

export type ExploreSourcesTab = "datasets" | "documents";

export interface ExploreSourcesPickerSharedProps {
  projectId: string;
  papersEnabled: boolean;
  loadedTableCount: number;
  loadedPaperCount: number;
  sources: readonly ExploreSource[];
  sourcesLoading: boolean;
  loadedVersionIds: readonly string[];
  datasetResources?: Record<string, string[]>;
  defaultTab?: ExploreSourcesTab;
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
  onSelectDatasetResource?: (source: ExploreSource, resourceName: string) => Promise<void> | void;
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

export interface ExploreSourcesDialogProps extends ExploreSourcesPickerSharedProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isMobile: boolean;
  onNestedEscape?: () => void;
}

function formatSelectionSummary(loadedTableCount: number, loadedPaperCount: number, papersEnabled: boolean): string {
  const totalSelected = loadedTableCount + (papersEnabled ? loadedPaperCount : 0);
  if (totalSelected === 0) {
    return "No sources selected";
  }
  if (loadedTableCount > 0 && papersEnabled && loadedPaperCount > 0) {
    return `${totalSelected} selected · ${loadedTableCount}/${MAX_EXPLORE_TABLES} tables · ${loadedPaperCount} ${loadedPaperCount === 1 ? "doc" : "docs"}`;
  }
  if (loadedTableCount > 0) {
    return `${loadedTableCount} selected · ${loadedTableCount}/${MAX_EXPLORE_TABLES} tables`;
  }
  return `${loadedPaperCount} selected`;
}

/**
 * Shared body for the desktop dialog and mobile sheet:
 * - Borderless top search bar with clear & close controls
 * - Clean `Datasets` / `Documents` tabs with tab-contextual actions (`Upload`, `Connect`, `Select all`)
 * - Delegates all row/version/package/classification logic to `ExploreSourcePicker` (zero duplication)
 * - Slim footer showing real selection summary and a compact `Done` button
 */
export function ExploreSourcesPanelBody({
  open,
  onClose,
  scrollClassName,
  projectId,
  papersEnabled,
  loadedTableCount,
  loadedPaperCount,
  sources,
  sourcesLoading,
  loadedVersionIds,
  datasetResources,
  defaultTab = "datasets",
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
  onSelectDatasetResource,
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
}: ExploreSourcesPickerSharedProps & {
  open: boolean;
  onClose: () => void;
  scrollClassName: string;
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState<ExploreSourcesTab>(defaultTab);
  const [preview, setPreview] = useState<
    { kind: "dataset"; source: ExploreSource } | { kind: "paper"; paper: PaperIndexItem } | null
  >(null);
  const [mobilePreview, setMobilePreview] = useState(false);
  const [libraryFilter, setLibraryFilter] = useState<"all" | "selected" | "review">("all");
  const [showAll, setShowAll] = useState(false);
  const [viewPreference, setViewPreference] = useState<"grid" | "list" | null>(null);
  const previewTrigger = useRef<HTMLElement | null>(null);
  useEffect(() => {
    try {
      const saved = localStorage.getItem("explore-source-library-view");
      if (saved === "grid" || saved === "list") setViewPreference(saved);
    } catch {
      // Storage may be unavailable.
    }
  }, []);
  const setView = (view: "grid" | "list") => {
    setViewPreference(view);
    try {
      localStorage.setItem("explore-source-library-view", view);
    } catch {
      // Retain the preference for this session.
    }
  };
  const closePreview = () => {
    setPreview(null);
    setMobilePreview(false);
    requestAnimationFrame(() => previewTrigger.current?.focus());
  };
  useEffect(() => {
    if (!preview) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setPreview(null);
      setMobilePreview(false);
      requestAnimationFrame(() => previewTrigger.current?.focus());
    };
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [preview]);
  const datasetLabel = preview?.kind === "dataset" && preview.source.layout === "package" ? "Data package" : "Dataset";
  const browserRef = useRef<HTMLDivElement>(null);

  const hasDocumentsTab = papersEnabled || projectDocuments.length > 0;
  const effectiveTab: ExploreSourcesTab = hasDocumentsTab ? activeTab : "datasets";

  useEffect(() => {
    if (!open) {
      setSearchQuery("");
      setLibraryFilter("all");
      setShowAll(false);
      setPreview(null);
      setMobilePreview(false);
      return;
    }
    setActiveTab(defaultTab);
  }, [defaultTab, open]);

  const datasetGroups = useMemo(() => groupExploreSources(sources), [sources]);
  const projectDocumentsById = useMemo(() => new Map(projectDocuments.map((doc) => [doc.id, doc])), [projectDocuments]);
  const visiblePapers = useMemo(
    () =>
      papers.filter((paper) => {
        const cls = paper.classification ?? projectDocumentsById.get(paper.project_file_id)?.classification;
        return cls?.confirmed_type !== "other";
      }),
    [papers, projectDocumentsById],
  );

  const documentCount = useMemo(
    () => new Set([...papers.map((paper) => paper.project_file_id), ...projectDocuments.map((doc) => doc.id)]).size,
    [papers, projectDocuments],
  );

  const checkablePaperFileIds = useMemo(
    () => visiblePapers.filter((paper) => isPaperSelectable(paper)).map((paper) => paper.project_file_id),
    [visiblePapers],
  );
  const checkedCheckableCount = useMemo(
    () => checkablePaperFileIds.filter((id) => loadedPaperFileIds.includes(id)).length,
    [checkablePaperFileIds, loadedPaperFileIds],
  );
  let selectAllState: boolean | "indeterminate" = false;
  if (checkablePaperFileIds.length > 0 && checkedCheckableCount === checkablePaperFileIds.length) {
    selectAllState = true;
  } else if (checkedCheckableCount > 0) {
    selectAllState = "indeterminate";
  }

  // Cross-tab match counts so searching on one tab never feels stuck when matches exist in the other tab.
  const trimmedQuery = searchQuery.trim();
  const matchingDatasetsCount = useMemo(() => {
    if (!trimmedQuery) return datasetGroups.length;
    return filterExploreSourceGroups(datasetGroups, trimmedQuery).length;
  }, [datasetGroups, trimmedQuery]);

  const matchingDocumentsCount = useMemo(() => {
    if (!hasDocumentsTab) return 0;
    const needle = trimmedQuery.toLowerCase();
    if (!needle) return visiblePapers.length + projectDocuments.length;
    const matchedIds = new Set<string>();
    for (const paper of visiblePapers) {
      const title = getPaperDisplayTitle(paper).toLowerCase();
      const filename = paper.filename?.toLowerCase() ?? "";
      const preview = formatPaperProfilePreviewLine(paper)?.toLowerCase() ?? "";
      if (title.includes(needle) || filename.includes(needle) || preview.includes(needle)) {
        matchedIds.add(paper.project_file_id);
      }
    }
    for (const doc of projectDocuments) {
      if (doc.filename.toLowerCase().includes(needle)) {
        matchedIds.add(doc.id);
      }
    }
    return matchedIds.size;
  }, [hasDocumentsTab, projectDocuments, trimmedQuery, visiblePapers]);

  const searchPlaceholder = hasDocumentsTab ? "Search sources…" : "Search datasets…";
  const viewMode = viewPreference ?? (datasetGroups.length + documentCount <= 9 ? "grid" : "list");
  const selectedSources = sources.filter((source) => loadedVersionIds.includes(source.version_id));
  const selectedPapers = visiblePapers.filter(
    (paper, index, items) =>
      loadedPaperFileIds.includes(paper.project_file_id) &&
      items.findIndex((item) => item.project_file_id === paper.project_file_id) === index,
  );
  const reviewCount = new Set(
    projectDocuments
      .filter(
        (doc) =>
          !visiblePapers.some((paper) => paper.project_file_id === doc.id) &&
          doc.classification?.confirmed_type !== "other",
      )
      .map((doc) => doc.id),
  ).size;
  const summaryLabel = formatSelectionSummary(loadedTableCount, loadedPaperCount, papersEnabled);

  const handleSelectAllChange = (next: boolean | "indeterminate") => {
    if (!canAsk || busy || checkablePaperFileIds.length === 0) return;
    void onSelectAllPapers(next === true ? checkablePaperFileIds : []);
  };

  const renderActions = (tab: ExploreSourcesTab): ReactNode => {
    let tabActions: ReactNode = null;
    if (tab === "datasets") {
      if (canAsk && (onUploadFile ?? onImportFromConnection)) {
        tabActions = (
          <div className="flex shrink-0 items-center gap-0.5">
            {onUploadFile && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    disabled={busy}
                    aria-label="Upload dataset files"
                    onClick={onUploadFile}
                    className="size-7 rounded-full text-foreground/75 hover:bg-muted hover:text-foreground dark:text-muted-foreground dark:hover:text-foreground"
                  >
                    <Upload className="size-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top">Upload dataset</TooltipContent>
              </Tooltip>
            )}
            {onImportFromConnection && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    disabled={busy}
                    aria-label="Import from data connection"
                    onClick={onImportFromConnection}
                    className="size-7 rounded-full text-foreground/75 hover:bg-muted hover:text-foreground dark:text-muted-foreground dark:hover:text-foreground"
                  >
                    <Plug className="size-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top">Import from connection</TooltipContent>
              </Tooltip>
            )}
          </div>
        );
      }
    } else {
      tabActions = (
        <div className="flex shrink-0 items-center gap-1">
          {canAsk && papersEnabled && libraryFilter === "all" && !trimmedQuery && checkablePaperFileIds.length > 0 && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={busy}
              aria-pressed={selectAllState === true}
              aria-label="Select all indexed documents"
              onClick={() => handleSelectAllChange(selectAllState !== true)}
              className="h-7 whitespace-nowrap rounded-full px-2 font-medium text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              {selectAllState === true ? "Clear all" : "Select all"}
            </Button>
          )}
          {canAsk && papersEnabled && onUploadPaper && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  disabled={busy ? true : uploadingPaper}
                  aria-label="Upload document to Documents"
                  onClick={onUploadPaper}
                  className="size-7 rounded-full text-foreground/75 hover:bg-muted hover:text-foreground dark:text-muted-foreground dark:hover:text-foreground"
                >
                  {uploadingPaper ? <Spinner className="size-3.5" /> : <Upload className="size-3.5" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">{uploadingPaper ? "Uploading document…" : "Upload document"}</TooltipContent>
            </Tooltip>
          )}
        </div>
      );
    }
    return tabActions;
  };

  return (
    <TooltipProvider>
      <div
        className="flex min-h-0 min-w-0 flex-1 flex-col"
        onKeyDownCapture={(event) => {
          if (event.key === "Escape" && preview) {
            event.preventDefault();
            event.stopPropagation();
            closePreview();
          }
        }}
      >
        {/* Compact pill search bar + close button */}
        <div className="flex shrink-0 items-center gap-2 px-3 pt-2.5 pb-1.5">
          <div className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-full bg-muted/65 px-3 ring-1 ring-transparent transition-colors focus-within:bg-background focus-within:ring-border">
            <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="min-w-0 flex-1 bg-transparent text-foreground text-xs outline-none placeholder:text-muted-foreground sm:text-[13px]"
            />
            {searchQuery && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Clear search"
                onClick={() => setSearchQuery("")}
                className="size-5 shrink-0 rounded-full text-muted-foreground hover:text-foreground"
              >
                <X className="size-3" />
              </Button>
            )}
          </div>
          <fieldset aria-label="Source layout" className="flex gap-1">
            <Button
              type="button"
              size="icon-sm"
              variant={viewMode === "grid" ? "secondary" : "ghost"}
              aria-label="Grid view"
              aria-pressed={viewMode === "grid"}
              onClick={() => setView("grid")}
            >
              <Grid2X2 />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant={viewMode === "list" ? "secondary" : "ghost"}
              aria-label="List view"
              aria-pressed={viewMode === "list"}
              onClick={() => setView("list")}
            >
              <List />
            </Button>
          </fieldset>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Close sources"
            onClick={onClose}
            className="size-7 shrink-0 rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-3.5" />
          </Button>
        </div>

        {/* Source list and independent details preview */}
        <div ref={browserRef} className="flex min-h-0 min-w-0 flex-1 flex-col border-t md:flex-row">
          {!mobilePreview && (
            <nav
              aria-label="Source library filters"
              className="flex shrink-0 flex-wrap gap-1 border-b bg-muted/30 p-2 md:w-44 md:flex-col md:flex-nowrap md:border-r md:border-b-0"
            >
              {[
                {
                  label: "All sources",
                  count: datasetGroups.length + documentCount,
                  tab: "datasets" as const,
                  filter: "all" as const,
                  all: true,
                },
                {
                  label: "Datasets",
                  count: datasetGroups.length,
                  tab: "datasets" as const,
                  filter: "all" as const,
                  all: false,
                },
                ...(hasDocumentsTab
                  ? [
                      {
                        label: "Documents",
                        count: documentCount,
                        tab: "documents" as const,
                        filter: "all" as const,
                        all: false,
                      },
                    ]
                  : []),
                {
                  label: "Selected",
                  count: new Set(loadedVersionIds).size + new Set(loadedPaperFileIds).size,
                  tab: "datasets" as const,
                  filter: "selected" as const,
                  all: true,
                },
                ...(hasDocumentsTab
                  ? [
                      {
                        label: "Needs review",
                        count: reviewCount,
                        tab: "documents" as const,
                        filter: "review" as const,
                        all: false,
                      },
                    ]
                  : []),
              ].map((item) => (
                <Button
                  key={item.label}
                  type="button"
                  size="sm"
                  variant={
                    libraryFilter === item.filter && showAll === item.all && (item.all || effectiveTab === item.tab)
                      ? "secondary"
                      : "ghost"
                  }
                  className="justify-start whitespace-nowrap"
                  onClick={() => {
                    setLibraryFilter(item.filter);
                    setShowAll(item.all);
                    setActiveTab(item.tab);
                  }}
                >
                  <span className="flex-1 text-left">{item.label}</span>
                  <span className="text-muted-foreground tabular-nums">{item.count}</span>
                </Button>
              ))}
            </nav>
          )}
          <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", mobilePreview && "hidden")}>
            <div data-sources-overlay-body="true" className={scrollClassName}>
              <div className="flex min-w-0 flex-col gap-2.5">
                {sourcesError && <StudioErrorAlert error={sourcesError} onAction={onErrorAction} />}
                {askError && <StudioErrorAlert error={askError} onAction={onErrorAction} />}
                {ingestJobs.length > 0 && (
                  <ExploreIngestList jobs={ingestJobs} onRetry={onRetryIngest} onDismiss={onDismissIngest} />
                )}

                {(showAll || effectiveTab === "datasets") && (
                  <div className="mt-0 flex min-w-0 flex-col gap-2 outline-none">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-medium text-sm">Datasets</h3>
                      {renderActions("datasets")}
                    </div>
                    <ExploreSourcePicker
                      projectId={projectId}
                      papersEnabled={papersEnabled}
                      sources={sources}
                      sourcesLoading={sourcesLoading}
                      loadedVersionIds={loadedVersionIds}
                      datasetResources={datasetResources}
                      papers={papers}
                      papersLoading={papersLoading}
                      loadedPaperFileIds={loadedPaperFileIds}
                      projectDocuments={projectDocuments}
                      canAsk={canAsk}
                      busyVersionId={busyVersionId}
                      busyPaperId={busyPaperId}
                      uploadingPaper={uploadingPaper}
                      busy={busy}
                      searchable={false}
                      externalQuery={searchQuery}
                      viewMode={viewMode}
                      libraryFilter={libraryFilter}
                      section="datasets"
                      hideSectionHeader
                      onPreviewDataset={(source) => {
                        previewTrigger.current =
                          document.activeElement instanceof HTMLElement ? document.activeElement : null;
                        setPreview({ kind: "dataset", source });
                        setMobilePreview(true);
                      }}
                      onPreviewPaper={(paper) => {
                        previewTrigger.current =
                          document.activeElement instanceof HTMLElement ? document.activeElement : null;
                        setPreview({ kind: "paper", paper });
                        setMobilePreview(true);
                      }}
                      onLoadVersion={onLoadVersion}
                      onRemoveVersion={onRemoveVersion}
                      onSelectDatasetResource={onSelectDatasetResource}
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
                    {!showAll &&
                      trimmedQuery &&
                      matchingDatasetsCount === 0 &&
                      hasDocumentsTab &&
                      matchingDocumentsCount > 0 && (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => {
                            setActiveTab("documents");
                            setShowAll(false);
                            setLibraryFilter("all");
                          }}
                          className="mx-auto h-7 text-xs"
                        >
                          Show {matchingDocumentsCount} matching{" "}
                          {matchingDocumentsCount === 1 ? "document" : "documents"}
                        </Button>
                      )}
                  </div>
                )}

                {hasDocumentsTab && (showAll || effectiveTab === "documents") && (
                  <div className="mt-0 flex min-w-0 flex-col gap-2 outline-none">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-medium text-sm">Documents</h3>
                      {renderActions("documents")}
                    </div>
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
                      searchable={false}
                      externalQuery={searchQuery}
                      viewMode={viewMode}
                      libraryFilter={libraryFilter}
                      section="documents"
                      hideSectionHeader
                      onPreviewPaper={(paper) => {
                        previewTrigger.current =
                          document.activeElement instanceof HTMLElement ? document.activeElement : null;
                        setPreview({ kind: "paper", paper });
                        setMobilePreview(true);
                      }}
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
                    {!showAll &&
                      libraryFilter === "all" &&
                      trimmedQuery &&
                      matchingDocumentsCount === 0 &&
                      matchingDatasetsCount > 0 && (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => {
                            setActiveTab("datasets");
                            setShowAll(false);
                            setLibraryFilter("all");
                          }}
                          className="mx-auto h-7 text-xs"
                        >
                          Show {matchingDatasetsCount} matching {matchingDatasetsCount === 1 ? "dataset" : "datasets"}
                        </Button>
                      )}
                  </div>
                )}
              </div>
            </div>
          </div>
          <aside
            aria-label="Source details"
            className={cn("min-h-0 w-full flex-1 overflow-y-auto bg-muted/25 px-5 py-4", !mobilePreview && "hidden")}
          >
            <Button type="button" size="xs" variant="ghost" className="mb-3" onClick={closePreview}>
              <ArrowLeft data-icon="inline-start" /> Back to sources
            </Button>
            {preview ? (
              <div className="flex flex-col gap-3">
                <p className="font-medium text-sky-800 text-xs uppercase tracking-wide dark:text-sky-300">
                  {preview.kind === "dataset" ? datasetLabel : "Document"}
                </p>
                <h3 className="break-words font-semibold text-base">
                  {preview.kind === "dataset" ? preview.source.dataset_name : getPaperDisplayTitle(preview.paper)}
                </h3>
                {preview.kind === "dataset" ? (
                  <div className="flex flex-col gap-2 text-muted-foreground text-sm">
                    <p className="flex items-center justify-between gap-2">
                      <span className="break-all">Version {preview.source.version_label}</span>
                      <span className="capitalize">{preview.source.source_kind}</span>
                    </p>
                    <dl className="flex divide-x rounded-xl border bg-background py-3">
                      {preview.source.rows !== null && (
                        <div className="flex-1 px-4">
                          <dt className="text-xs">Rows</dt>
                          <dd className="font-semibold text-foreground text-lg tabular-nums">
                            {preview.source.rows.toLocaleString()}
                          </dd>
                        </div>
                      )}
                      <div className="flex-1 px-4">
                        <dt className="text-xs">Columns</dt>
                        <dd className="font-semibold text-foreground text-lg tabular-nums">
                          {preview.source.columns.toLocaleString()}
                        </dd>
                      </div>
                    </dl>
                    {preview.source.sealed_in.length > 0 && (
                      <div>
                        <p className="font-medium text-foreground">Sealed in</p>
                        {preview.source.sealed_in.map((workspace) => (
                          <p className="break-words" key={workspace.workspace_id}>
                            {workspace.workspace_name}
                          </p>
                        ))}
                      </div>
                    )}
                    {preview.source.resources && preview.source.resources.length > 0 && (
                      <div>
                        <p className="font-medium text-foreground">Resources</p>
                        <ul className="mt-1 flex list-disc flex-col gap-1 pl-4">
                          {preview.source.resources.map((resource) => (
                            <li key={resource.name} className="break-words">
                              {resource.name}
                              {resource.row_count !== null ? ` · ${resource.row_count.toLocaleString()} rows` : ""}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col gap-3 text-muted-foreground text-sm">
                    {preview.paper.filename && preview.paper.filename !== getPaperDisplayTitle(preview.paper) && (
                      <p className="break-all">{preview.paper.filename}</p>
                    )}
                    {preview.paper.doi && <p className="break-all">DOI {preview.paper.doi}</p>}
                    <p className="capitalize">{preview.paper.status}</p>
                    {preview.paper.profile_preview?.field && <p>{preview.paper.profile_preview.field}</p>}
                    {Boolean(preview.paper.profile_preview?.topics.length) && (
                      <p>{preview.paper.profile_preview?.topics.join(" · ")}</p>
                    )}
                    {preview.paper.profile_preview?.summary && (
                      <div>
                        <p className="mb-1 font-medium text-foreground">Summary</p>
                        <p className="whitespace-pre-wrap break-words leading-relaxed">
                          {preview.paper.profile_preview.summary}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-muted-foreground text-sm">Choose Details on a source to preview it.</p>
            )}
          </aside>
        </div>

        {/* Slim footer */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-border/60 border-t px-3.5 py-2.5">
          <div className="flex max-h-24 min-w-0 flex-1 flex-wrap items-center gap-1 overflow-y-auto overscroll-contain">
            <span className="mr-1 text-muted-foreground text-xs">{summaryLabel}</span>
            {selectedSources.map((source) => (
              <Button
                key={source.version_id}
                type="button"
                size="xs"
                variant="secondary"
                disabled={!canAsk || busy || busyVersionId !== null}
                aria-label={`Remove ${source.dataset_name} version ${source.version_label}`}
                onClick={() => void onRemoveVersion(source)}
              >
                <span className="max-w-28 truncate">
                  {source.dataset_name} · {source.version_label}
                </span>
                <X />
              </Button>
            ))}
            {selectedPapers.map((paper) => (
              <Button
                key={paper.project_file_id}
                type="button"
                size="xs"
                variant="secondary"
                disabled={!canAsk || busy || busyPaperId !== null}
                aria-label={`Remove ${getPaperDisplayTitle(paper)}`}
                onClick={() => void onRemovePaper(paper)}
              >
                <span className="max-w-28 truncate">{getPaperDisplayTitle(paper)}</span>
                <X />
              </Button>
            ))}
          </div>
          <Button
            type="button"
            size="xs"
            variant="default"
            onClick={onClose}
            className="h-7.5 whitespace-nowrap rounded-full px-4 font-medium text-xs"
          >
            Done
          </Button>
        </div>
      </div>
    </TooltipProvider>
  );
}

export function ExploreSourcesDialog({
  open,
  onOpenChange,
  isMobile,
  onNestedEscape,
  ...sharedProps
}: ExploreSourcesDialogProps) {
  const accessibleDescription = sharedProps.papersEnabled
    ? "Choose datasets, dataset packages, or confirmed project documents for this Explore session."
    : "Choose datasets or dataset packages for this Explore session.";

  if (isMobile) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="bottom"
          showCloseButton={false}
          data-sources-overlay="sheet"
          className="flex max-h-[min(82dvh,38rem)] min-h-0 flex-col gap-0 overflow-hidden rounded-t-2xl bg-popover p-0 motion-reduce:animate-none motion-reduce:transition-none"
        >
          <SheetTitle className="sr-only">Sources</SheetTitle>
          <SheetDescription className="sr-only">{accessibleDescription}</SheetDescription>
          <SheetClose className="sr-only">Close</SheetClose>
          {open && (
            <ExploreSourcesPanelBody
              {...sharedProps}
              open={open}
              onClose={() => onOpenChange(false)}
              scrollClassName="min-h-0 max-h-[55dvh] overflow-y-auto overflow-x-hidden overscroll-contain px-3 py-2.5"
            />
          )}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        data-sources-overlay="dialog"
        onEscapeKeyDown={(event) => {
          if (onNestedEscape) {
            event.preventDefault();
            onNestedEscape();
          }
        }}
        className="flex max-h-[min(78dvh,42rem)] min-h-0 w-full max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden rounded-2xl border border-border/85 bg-popover p-0 shadow-xl duration-150 motion-reduce:animate-none motion-reduce:transition-none sm:max-w-[920px]"
      >
        <DialogTitle className="px-4 pt-4 font-semibold text-base">Choose sources</DialogTitle>
        <DialogDescription className="sr-only">{accessibleDescription}</DialogDescription>
        <DialogClose className="sr-only">Close</DialogClose>
        {open && (
          <ExploreSourcesPanelBody
            {...sharedProps}
            open={open}
            onClose={() => onOpenChange(false)}
            scrollClassName="min-h-0 max-h-[55dvh] overflow-y-auto overflow-x-hidden overscroll-contain px-3 py-2.5"
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
