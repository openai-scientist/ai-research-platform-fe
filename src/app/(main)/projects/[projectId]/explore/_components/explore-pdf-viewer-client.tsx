"use client";

import { type FormEvent, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import {
  BookmarkCheck,
  BookmarkPlus,
  ChevronLeft,
  ChevronRight,
  FileText,
  LocateFixed,
  RefreshCw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Document, Page, pdfjs } from "react-pdf";
import type { PageCallback } from "react-pdf/dist/shared/types.js";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { getProjectFileContentUrl } from "@/lib/api/services/fetch-papers";

import {
  type ActivePaperCitationTarget,
  filterBboxesForPage,
  getCitationPositionedBboxes,
  type PdfViewportMetrics,
  scalePdfBboxes,
} from "./explore-papers";
import { pdfLoadFailure } from "./explore-pdf-error";

import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

if (typeof window !== "undefined") {
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.25;
const DEFAULT_CONTAINER_WIDTH = 480;
const RESIZE_DEBOUNCE_MS = 160;
const RESIZE_MIN_DELTA_PX = 4;
const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

interface LoadedPdfPageMetrics extends PdfViewportMetrics {
  /** Identifies `${projectFileId}:${pageNumber}` so metrics stay valid across re-renders on the same page. */
  pageKey: string;
}

export interface ExplorePdfViewerProps {
  projectId: string;
  target: ActivePaperCitationTarget | null;
  canAsk: boolean;
  confirming?: boolean;
  onConfirmCitation?: (target: ActivePaperCitationTarget) => Promise<void> | void;
}

function ExplorePdfViewerClientInner({
  projectId,
  target,
  canAsk,
  confirming = false,
  onConfirmCitation,
}: ExplorePdfViewerProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const highlightRef = useRef<HTMLDivElement>(null);
  const lastScrolledKeyRef = useRef<string | null>(null);

  const [containerWidth, setContainerWidth] = useState<number>(DEFAULT_CONTAINER_WIDTH);
  const [numPages, setNumPages] = useState<number | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(target?.page ?? 1);
  const [pageInput, setPageInput] = useState<string>(String(target?.page ?? 1));
  const [zoom, setZoom] = useState<number>(1);
  const [pageMetrics, setPageMetrics] = useState<LoadedPdfPageMetrics | null>(null);
  const [loadFailed, setLoadFailed] = useState<"unavailable" | "failed" | null>(null);
  const [reloadToken, setReloadToken] = useState<number>(0);

  const targetProjectFileId = target?.projectFileId ?? null;
  const targetPage = target?.page ?? 1;
  const targetCitationN = target?.n ?? null;
  const targetStepId = target?.stepId ?? null;

  const targetSyncKey = targetProjectFileId
    ? `${targetProjectFileId}:${targetPage}:${targetCitationN ?? ""}:${targetStepId ?? ""}`
    : null;

  // Sync page only when the actual citation/document identity changes; never wipe loaded page metrics for the same page.
  useEffect(() => {
    if (!targetSyncKey) return;
    const nextPage = Math.max(1, targetPage);
    setCurrentPage(nextPage);
    setPageInput(String(nextPage));
    setLoadFailed(null);
    lastScrolledKeyRef.current = null;
  }, [targetSyncKey, targetPage]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset page count only when the file changes.
  useEffect(() => {
    setNumPages(null);
  }, [targetProjectFileId]);

  // Observe available scroll area width with debounce so panel resizing does not re-rasterize PDF.js every pixel.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const initialWidth = Math.round(el.clientWidth);
    if (initialWidth > 0) setContainerWidth(initialWidth);

    const observer = new ResizeObserver((entries) => {
      const nextWidth = Math.round(entries[0]?.contentRect.width ?? el.clientWidth);
      if (nextWidth <= 0) return;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        setContainerWidth((prev) => (Math.abs(prev - nextWidth) >= RESIZE_MIN_DELTA_PX ? nextWidth : prev));
      }, RESIZE_DEBOUNCE_MS);
    });
    observer.observe(el);
    return () => {
      if (timer !== null) clearTimeout(timer);
      observer.disconnect();
    };
  }, []);

  const documentOptions = useMemo(() => ({ withCredentials: true }), []);

  const contentUrl = useMemo(() => {
    if (!targetProjectFileId) return null;
    const base = getProjectFileContentUrl(projectId, targetProjectFileId);
    return reloadToken > 0 ? `${base}?r=${reloadToken}` : base;
  }, [projectId, reloadToken, targetProjectFileId]);

  const baseFitWidth = Math.max(240, containerWidth - 32);
  const renderedWidth = Math.round(baseFitWidth * zoom);

  const activePageKey = targetProjectFileId ? `${targetProjectFileId}:${currentPage}` : null;
  const activePageMetrics = pageMetrics && activePageKey && pageMetrics.pageKey === activePageKey ? pageMetrics : null;

  const updatePageMetrics = useCallback(
    (page: PageCallback) => {
      if (!targetProjectFileId) return;
      const originalWidth = page.originalWidth;
      const originalHeight = page.originalHeight;
      const width = page.width;
      const height = page.height;
      if (
        !Number.isFinite(originalWidth) ||
        !Number.isFinite(originalHeight) ||
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        originalWidth <= 0 ||
        originalHeight <= 0 ||
        width <= 0 ||
        height <= 0
      ) {
        return;
      }
      const scale = width / originalWidth;
      const viewport = typeof page.getViewport === "function" ? page.getViewport({ scale }) : null;
      const viewBox =
        Array.isArray(page.view) && page.view.length === 4
          ? ([page.view[0], page.view[1], page.view[2], page.view[3]] as [number, number, number, number])
          : undefined;
      const nextKey = `${targetProjectFileId}:${page.pageNumber}`;
      const nextRotation = typeof page.rotate === "number" ? page.rotate : 0;
      setPageMetrics((prev) => {
        if (
          prev &&
          prev.pageKey === nextKey &&
          Math.abs(prev.pageWidthPt - originalWidth) < 0.01 &&
          Math.abs(prev.pageHeightPt - originalHeight) < 0.01 &&
          Math.abs(prev.renderedWidth - width) < 0.5 &&
          Math.abs(prev.renderedHeight - height) < 0.5 &&
          prev.rotation === nextRotation
        ) {
          return prev;
        }
        return {
          pageKey: nextKey,
          pageWidthPt: originalWidth,
          pageHeightPt: originalHeight,
          renderedWidth: width,
          renderedHeight: height,
          rotation: nextRotation,
          viewBox,
          convertToViewportRectangle: viewport
            ? ([x0, yBottom, x1, yTop]) => {
                const p1 = viewport.convertToViewportPoint(x0, yBottom);
                const p2 = viewport.convertToViewportPoint(x1, yTop);
                return [Number(p1[0]), Number(p1[1]), Number(p2[0]), Number(p2[1])];
              }
            : undefined,
        };
      });
    },
    [targetProjectFileId],
  );

  const pageBboxes = useMemo(() => {
    if (!target) return [];
    const positioned = getCitationPositionedBboxes({
      page: target.page,
      bbox: target.bbox,
      bboxes: target.bboxes,
      positioned_bboxes: target.positionedBboxes,
    });
    if (positioned.length === 0) return [];
    return filterBboxesForPage(positioned, currentPage, target.page);
  }, [currentPage, target]);

  const highlightRects = useMemo(() => {
    if (pageBboxes.length === 0 || !target || !activePageMetrics) return [];
    return scalePdfBboxes(pageBboxes, activePageMetrics, {
      pageWidthPt: target.pageWidthPt,
      pageHeightPt: target.pageHeightPt,
    });
  }, [activePageMetrics, pageBboxes, target]);

  // Center the first highlight rectangle once per citation/page arrival (not repeatedly on zoom/resize).
  const scrollKey =
    targetProjectFileId && highlightRects.length > 0
      ? `${targetProjectFileId}:${targetStepId ?? ""}:${targetCitationN ?? ""}:${currentPage}`
      : null;

  useEffect(() => {
    if (!scrollKey || !highlightRef.current || lastScrolledKeyRef.current === scrollKey) return;
    lastScrolledKeyRef.current = scrollKey;
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    highlightRef.current.scrollIntoView({
      behavior: prefersReducedMotion ? "auto" : "smooth",
      block: "center",
      inline: "nearest",
    });
  }, [scrollKey]);

  const goToPage = useCallback(
    (next: number) => {
      const upper = numPages ?? Math.max(1, next);
      const clamped = Math.max(1, Math.min(upper, Math.trunc(next)));
      setCurrentPage(clamped);
      setPageInput(String(clamped));
    },
    [numPages],
  );

  const handleDocumentLoadSuccess = useCallback(({ numPages: count }: { numPages: number }) => {
    setNumPages(count);
    setLoadFailed(null);
    setCurrentPage((prev) => {
      if (prev > count) {
        const clamped = Math.max(1, count);
        setPageInput(String(clamped));
        return clamped;
      }
      return prev;
    });
  }, []);

  const handleDocumentLoadError = useCallback((error: Error) => {
    const failure = pdfLoadFailure(error);
    setLoadFailed(failure);
    setNumPages(null);
    toast.error(failure === "unavailable" ? "This PDF is unavailable." : "Could not load the PDF document.");
  }, []);

  const handlePageRenderError = useCallback((error: Error) => {
    toast.error(error.message || "Could not render this PDF page.");
  }, []);

  const handlePageSubmit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = Number.parseInt(pageInput, 10);
    if (Number.isFinite(parsed)) {
      goToPage(parsed);
    } else {
      setPageInput(String(currentPage));
    }
  };

  if (!target || !contentUrl) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center p-6">
        <Empty className="border-0 bg-transparent">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileText />
            </EmptyMedia>
            <EmptyTitle>No paper selected</EmptyTitle>
            <EmptyDescription>
              Click any citation chip in an answer or select a ready paper in Sources to inspect its PDF pages and
              highlighted passages.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    );
  }

  const hasCitation = target.n !== null;
  const offCitedPage = hasCitation && currentPage !== target.page;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {/* Compact toolbar: file title + page nav + zoom controls */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b bg-background px-3 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 truncate font-medium text-foreground text-xs" title={target.title}>
            {target.title}
          </span>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-0.5 rounded-md bg-muted/50 px-1 py-0.5 ring-1 ring-border/70">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={currentPage <= 1}
              aria-label="Previous page"
              onClick={() => goToPage(currentPage - 1)}
              className="size-6"
            >
              <ChevronLeft />
            </Button>
            <form onSubmit={handlePageSubmit} className="flex items-center gap-1 px-0.5">
              <input
                type="text"
                inputMode="numeric"
                aria-label="Page number"
                value={pageInput}
                onChange={(event) => setPageInput(event.target.value)}
                onBlur={() => {
                  const parsed = Number.parseInt(pageInput, 10);
                  if (Number.isFinite(parsed)) goToPage(parsed);
                  else setPageInput(String(currentPage));
                }}
                className={cn(
                  "h-5 w-9 rounded bg-background px-1 text-center font-mono text-[11px] text-foreground tabular-nums ring-1 ring-border/80",
                  FOCUS,
                )}
              />
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">/ {numPages ?? "–"}</span>
            </form>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={numPages !== null && currentPage >= numPages}
              aria-label="Next page"
              onClick={() => goToPage(currentPage + 1)}
              className="size-6"
            >
              <ChevronRight />
            </Button>
          </div>

          <div className="flex items-center gap-0.5 rounded-md bg-muted/50 px-1 py-0.5 ring-1 ring-border/70">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={zoom <= MIN_ZOOM}
              aria-label="Zoom out"
              onClick={() => setZoom((z) => Math.max(MIN_ZOOM, Number((z - ZOOM_STEP).toFixed(2))))}
              className="size-6"
            >
              <ZoomOut />
            </Button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              title="Reset zoom to fit width"
              aria-label="Reset zoom"
              className={cn(
                "h-6 cursor-pointer rounded px-1.5 font-mono text-[11px] text-muted-foreground tabular-nums transition-colors hover:text-foreground",
                FOCUS,
              )}
            >
              {Math.round(zoom * 100)}%
            </button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={zoom >= MAX_ZOOM}
              aria-label="Zoom in"
              onClick={() => setZoom((z) => Math.min(MAX_ZOOM, Number((z + ZOOM_STEP).toFixed(2))))}
              className="size-6"
            >
              <ZoomIn />
            </Button>
          </div>
        </div>
      </div>

      {/* Citation context + Evidence confirmation bar */}
      {hasCitation && (
        <div className="flex shrink-0 flex-col gap-2 border-b bg-muted/30 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-1 items-start gap-2">
            <Badge variant="secondary" className="mt-0.5 h-5 shrink-0 px-1.5 font-mono text-[11px]">
              [{target.n}]
            </Badge>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground text-xs">
                <span className="font-mono tabular-nums">Page {target.page}</span>
                {target.support === "weak" && (
                  <Badge
                    variant="outline"
                    className="h-4 border-amber-500/40 px-1.5 font-normal text-[10px] text-amber-700 dark:text-amber-400"
                  >
                    weak support
                  </Badge>
                )}
                {offCitedPage && (
                  <button
                    type="button"
                    onClick={() => goToPage(target.page)}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-1 rounded px-1 py-px font-medium text-[11px] text-primary hover:underline",
                      FOCUS,
                    )}
                  >
                    <LocateFixed className="size-3" aria-hidden="true" />
                    Jump to citation
                  </button>
                )}
              </div>
              {target.quote.trim() && (
                <p className="line-clamp-2 text-foreground/85 text-xs italic leading-snug">
                  &ldquo;{target.quote.trim()}&rdquo;
                </p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-end">
            {target.confirmed ? (
              <Badge
                variant="secondary"
                className="h-7 gap-1 whitespace-nowrap bg-emerald-500/10 px-2 font-medium text-emerald-700 text-xs dark:text-emerald-400"
              >
                <BookmarkCheck className="size-3.5" aria-hidden="true" />
                In evidence
              </Badge>
            ) : (
              canAsk &&
              onConfirmCitation && (
                <Button
                  type="button"
                  size="xs"
                  variant="default"
                  disabled={confirming}
                  onClick={() => void onConfirmCitation(target)}
                  className="h-7 whitespace-nowrap text-xs"
                >
                  {confirming ? <Spinner data-icon="inline-start" /> : <BookmarkPlus data-icon="inline-start" />}
                  {confirming ? "Adding…" : "Add to evidence"}
                </Button>
              )
            )}
          </div>
        </div>
      )}

      {/* Scrollable PDF canvas + highlight overlay */}
      <div
        ref={viewportRef}
        className="flex min-h-0 min-w-0 flex-1 justify-center overflow-auto overscroll-contain bg-muted/25 p-4 [contain:layout_paint]"
      >
        {loadFailed ? (
          <Empty className="my-auto border-0 bg-transparent">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <FileText />
              </EmptyMedia>
              <EmptyTitle>{loadFailed === "unavailable" ? "PDF unavailable" : "Could not load PDF"}</EmptyTitle>
              <EmptyDescription>
                {loadFailed === "unavailable"
                  ? "This document may no longer be available, or you may not have access. Select a paper from Sources or try again."
                  : "The document could not be rendered right now. Try reloading it or check that the file is a valid PDF."}
              </EmptyDescription>
            </EmptyHeader>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setLoadFailed(null);
                setReloadToken((n) => n + 1);
              }}
            >
              <RefreshCw data-icon="inline-start" />
              Reload PDF
            </Button>
          </Empty>
        ) : (
          <div className="mx-auto w-fit">
            <Document
              key={contentUrl}
              file={contentUrl}
              options={documentOptions}
              suspense={false}
              error={null}
              onLoadSuccess={handleDocumentLoadSuccess}
              onLoadError={handleDocumentLoadError}
              onSourceError={handleDocumentLoadError}
              loading={
                <div role="status" aria-label="Loading PDF" className="flex flex-col items-center gap-3 py-8">
                  <Skeleton className="h-[520px] w-[360px] max-w-full rounded-lg" />
                </div>
              }
            >
              <div className="relative overflow-hidden rounded-md bg-white shadow-sm ring-1 ring-border">
                <Page
                  pageNumber={currentPage}
                  width={renderedWidth}
                  renderTextLayer
                  renderAnnotationLayer
                  suspense={false}
                  onLoadError={handlePageRenderError}
                  onLoadSuccess={updatePageMetrics}
                  onRenderSuccess={updatePageMetrics}
                  onRenderError={handlePageRenderError}
                  loading={
                    <div role="status" aria-label="Rendering page" className="p-4">
                      <Skeleton className="h-[480px] w-[340px] max-w-full rounded" />
                    </div>
                  }
                />

                {highlightRects.map((rect, idx) => (
                  <div
                    // biome-ignore lint/suspicious/noArrayIndexKey: static scaled bbox list per page
                    key={`${rect.leftPct.toFixed(2)}-${rect.topPct.toFixed(2)}-${idx}`}
                    ref={idx === 0 ? highlightRef : undefined}
                    role="note"
                    data-testid="pdf-bbox-highlight"
                    data-page={currentPage}
                    aria-label={
                      target.n !== null
                        ? `Highlighted citation ${target.n} on page ${currentPage}`
                        : `Highlighted passage on page ${currentPage}`
                    }
                    style={{
                      left: `${rect.leftPct}%`,
                      top: `${rect.topPct}%`,
                      width: `${rect.widthPct}%`,
                      height: `${rect.heightPct}%`,
                    }}
                    className="pointer-events-none absolute z-10 rounded-xs bg-amber-400/35 ring-2 ring-amber-500/90 transition-[left,top,width,height] duration-150 ease-out motion-reduce:transition-none dark:bg-amber-300/30 dark:ring-amber-400/95"
                  >
                    {idx === 0 && target.n !== null && (
                      <span
                        className={cn(
                          "absolute left-0 rounded bg-amber-500 px-1 py-px font-mono font-semibold text-[10px] text-white shadow-xs",
                          rect.topPct < 4 ? "top-0.5" : "-top-5",
                        )}
                      >
                        [{target.n}]
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </Document>
          </div>
        )}
      </div>
    </div>
  );
}

function arePdfViewerPropsEqual(prev: ExplorePdfViewerProps, next: ExplorePdfViewerProps): boolean {
  if (prev.projectId !== next.projectId) return false;
  if (prev.canAsk !== next.canAsk) return false;
  if (Boolean(prev.confirming) !== Boolean(next.confirming)) return false;
  const a = prev.target;
  const b = next.target;
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.projectFileId === b.projectFileId &&
    a.page === b.page &&
    a.n === b.n &&
    a.stepId === b.stepId &&
    a.confirmed === b.confirmed &&
    a.title === b.title &&
    a.quote === b.quote &&
    a.support === b.support &&
    a.bbox === b.bbox &&
    a.bboxes === b.bboxes &&
    a.positionedBboxes === b.positionedBboxes &&
    a.pageWidthPt === b.pageWidthPt &&
    a.pageHeightPt === b.pageHeightPt
  );
}

export const ExplorePdfViewerClient = memo(ExplorePdfViewerClientInner, arePdfViewerPropsEqual);
