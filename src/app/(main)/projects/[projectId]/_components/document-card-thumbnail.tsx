"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "cn";
import { FileCode2, FileSpreadsheet, FileText } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import { getProjectFileContentUrl } from "@/lib/api/services/fetch-papers";
import { fetchProjectFiles, type ProjectFileItem, type ProjectFileKind } from "@/lib/api/services/fetch-project-files";

import { previewRows } from "./csv-preview";
import { formatSize } from "./dataset-format";

const MAX_TEXT_THUMBNAIL_BYTES = 256 * 1024;
const MAX_PDF_THUMBNAIL_BYTES = 25 * 1024 * 1024;
const MAX_CONCURRENT_THUMBNAILS = 2;
const MAX_CACHE_ENTRIES = 60;

type ThumbnailPayload =
  | { kind: "image"; dataUrl: string }
  | { kind: "text"; lines: string[] }
  | { kind: "table"; headers: string[]; rows: string[][] }
  | { kind: "fallback" };

const thumbnailCache = new Map<string, ThumbnailPayload>();
let activeThumbnailJobs = 0;
const waitingThumbnailJobs: Array<() => void> = [];

function cacheThumbnail(key: string, value: ThumbnailPayload) {
  if (thumbnailCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = thumbnailCache.keys().next().value;
    if (oldest !== undefined) thumbnailCache.delete(oldest);
  }
  thumbnailCache.set(key, value);
}

function acquireThumbnailSlot(signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  if (activeThumbnailJobs < MAX_CONCURRENT_THUMBNAILS) {
    activeThumbnailJobs += 1;
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const run = () => {
      if (signal.aborted) {
        resolve(false);
        return;
      }
      activeThumbnailJobs += 1;
      resolve(true);
    };
    const onAbort = () => {
      const idx = waitingThumbnailJobs.indexOf(run);
      if (idx >= 0) waitingThumbnailJobs.splice(idx, 1);
      resolve(false);
    };
    signal.addEventListener("abort", onAbort, { once: true });
    waitingThumbnailJobs.push(() => {
      signal.removeEventListener("abort", onAbort);
      run();
    });
  });
}

function releaseThumbnailSlot() {
  activeThumbnailJobs = Math.max(0, activeThumbnailJobs - 1);
  const next = waitingThumbnailJobs.shift();
  if (next) next();
}

async function renderPdfFirstPageThumbnail(url: string, signal: AbortSignal): Promise<ThumbnailPayload> {
  if (typeof window === "undefined" || typeof document === "undefined") return { kind: "fallback" };
  const { pdfjs } = await import("react-pdf");
  if (signal.aborted) return { kind: "fallback" };
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  }

  const loadingTask = pdfjs.getDocument({
    url,
    withCredentials: true,
    disableAutoFetch: true,
    disableStream: false,
  });
  const onAbort = () => {
    void loadingTask.destroy().catch(() => undefined);
  };
  signal.addEventListener("abort", onAbort, { once: true });

  try {
    const pdf = await loadingTask.promise;
    if (signal.aborted) {
      await loadingTask.destroy();
      return { kind: "fallback" };
    }
    const page = await pdf.getPage(1);
    const baseViewport = page.getViewport({ scale: 1 });
    const targetWidth = 320;
    const scale = baseViewport.width > 0 ? Math.min(1.2, Math.max(0.25, targetWidth / baseViewport.width)) : 0.5;
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.min(Math.floor(viewport.height), 260));
    const context = canvas.getContext("2d");
    if (!context) {
      page.cleanup();
      await loadingTask.destroy();
      return { kind: "fallback" };
    }
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: context, viewport }).promise;
    const dataUrl = canvas.toDataURL("image/webp", 0.82);
    page.cleanup();
    await loadingTask.destroy();
    return signal.aborted ? { kind: "fallback" } : { kind: "image", dataUrl };
  } catch {
    void loadingTask.destroy().catch(() => undefined);
    return { kind: "fallback" };
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

async function loadDocumentThumbnail(
  projectId: string,
  file: Pick<ProjectFileItem, "id" | "filename" | "kind" | "size_bytes" | "sha256">,
  signal: AbortSignal,
): Promise<ThumbnailPayload> {
  if (file.kind === "pdf") {
    if (file.size_bytes > MAX_PDF_THUMBNAIL_BYTES) return { kind: "fallback" };
    return renderPdfFirstPageThumbnail(getProjectFileContentUrl(projectId, file.id), signal);
  }

  if ((file.kind === "text" || file.kind === "csv") && file.size_bytes <= MAX_TEXT_THUMBNAIL_BYTES) {
    try {
      const result = await fetchProjectFiles.download(projectId, file.id, signal);
      if (signal.aborted) return { kind: "fallback" };
      const snippet = await result.blob.slice(0, 4096).text();
      if (signal.aborted || !snippet.trim()) return { kind: "fallback" };

      if (file.kind === "csv") {
        const delimiter = file.filename.toLowerCase().endsWith(".tsv") ? "\t" : ",";
        const parsed = previewRows(snippet, delimiter, result.blob.size <= 4096);
        const headers = (parsed[0] ?? []).slice(0, 4).map((cell, idx) => cell.trim() || `Col ${idx + 1}`);
        const rows = parsed.slice(1, 4).map((row) => headers.map((_, idx) => (row[idx] ?? "").trim()));
        if (headers.length > 0) {
          return { kind: "table", headers, rows };
        }
        return { kind: "fallback" };
      }

      const lines = snippet
        .split(/\r?\n/)
        .map((line) => line.trimEnd())
        .filter((line) => line.trim().length > 0)
        .slice(0, 5);
      return lines.length > 0 ? { kind: "text", lines } : { kind: "fallback" };
    } catch {
      return { kind: "fallback" };
    }
  }

  return { kind: "fallback" };
}

const THUMB_META: Record<
  ProjectFileKind,
  { label: string; icon: typeof FileText; iconClassName: string; badgeClassName: string }
> = {
  pdf: {
    label: "PDF",
    icon: FileText,
    iconClassName: "text-rose-600 dark:text-rose-400",
    badgeClassName: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  },
  docx: {
    label: "DOCX",
    icon: FileText,
    iconClassName: "text-indigo-600 dark:text-indigo-400",
    badgeClassName: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
  },
  text: {
    label: "TEXT",
    icon: FileCode2,
    iconClassName: "text-amber-600 dark:text-amber-400",
    badgeClassName: "bg-amber-500/10 text-amber-800 dark:text-amber-300",
  },
  csv: {
    label: "CSV",
    icon: FileSpreadsheet,
    iconClassName: "text-sky-600 dark:text-sky-400",
    badgeClassName: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  },
  excel: {
    label: "XLSX",
    icon: FileSpreadsheet,
    iconClassName: "text-emerald-600 dark:text-emerald-400",
    badgeClassName: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
};

export function supportsRealThumbnail(file: Pick<ProjectFileItem, "kind" | "size_bytes">): boolean {
  if (file.kind === "pdf") return file.size_bytes <= MAX_PDF_THUMBNAIL_BYTES;
  if (file.kind === "text" || file.kind === "csv") return file.size_bytes <= MAX_TEXT_THUMBNAIL_BYTES;
  return false;
}

/**
 * Compact document preview surface used inside Document cards:
 * - Renders real PDF page-1 thumbnails, text excerpts, or mini CSV tables lazily via `IntersectionObserver`.
 * - Falls back cleanly to a quiet structural preview for Word, Excel, oversized files, or failed loads.
 * - Optionally displays an honest bottom hairline bar for active paper indexing (determinate only when measured).
 */
export function DocumentCardThumbnail({
  projectId,
  file,
  indexingInProgress = false,
  indexingProgressPct = null,
}: {
  projectId: string;
  file: Pick<ProjectFileItem, "id" | "filename" | "kind" | "size_bytes" | "sha256">;
  indexingInProgress?: boolean;
  indexingProgressPct?: number | null;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const cacheKey = `${projectId}:${file.id}:${file.sha256 || file.size_bytes}`;
  const canPreview = supportsRealThumbnail(file);
  const cached = thumbnailCache.get(cacheKey);
  const [visible, setVisible] = useState(false);
  const [payload, setPayload] = useState<ThumbnailPayload | null>(() => {
    if (cached) return cached;
    return canPreview ? null : { kind: "fallback" };
  });

  useEffect(() => {
    if (!canPreview || cached) return;
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "120px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [cached, canPreview]);

  useEffect(() => {
    if (!canPreview || !visible) return;
    const existing = thumbnailCache.get(cacheKey);
    if (existing) {
      setPayload(existing);
      return;
    }
    const controller = new AbortController();
    let acquired = false;
    void (async () => {
      acquired = await acquireThumbnailSlot(controller.signal);
      if (!acquired || controller.signal.aborted) return;
      try {
        const result = await loadDocumentThumbnail(projectId, file, controller.signal);
        if (!controller.signal.aborted) {
          cacheThumbnail(cacheKey, result);
          setPayload(result);
        }
      } finally {
        releaseThumbnailSlot();
        acquired = false;
      }
    })();
    return () => {
      controller.abort();
      if (acquired) releaseThumbnailSlot();
    };
  }, [cacheKey, canPreview, file, projectId, visible]);

  const meta = THUMB_META[file.kind] ?? THUMB_META.text;
  const Icon = meta.icon;

  return (
    <div
      ref={containerRef}
      data-slot="document-card-thumbnail"
      data-thumbnail-kind={payload?.kind ?? "loading"}
      className="relative flex h-28 w-full flex-col overflow-hidden border-border/60 border-b bg-muted/35"
    >
      {payload === null && (
        <div className="flex size-full flex-col gap-2 p-3" aria-hidden="true">
          <Skeleton className="h-3 w-2/3 motion-reduce:animate-none" />
          <Skeleton className="h-2.5 w-full motion-reduce:animate-none" />
          <Skeleton className="h-2.5 w-5/6 motion-reduce:animate-none" />
          <Skeleton className="h-2.5 w-3/4 motion-reduce:animate-none" />
        </div>
      )}

      {payload?.kind === "image" && (
        <div className="flex size-full items-start justify-center overflow-hidden bg-muted/45 px-3 pt-2">
          <img
            src={payload.dataUrl}
            alt=""
            aria-hidden="true"
            className="w-full max-w-[240px] rounded-t-sm border border-border/60 bg-white object-cover object-top shadow-2xs"
          />
        </div>
      )}

      {payload?.kind === "text" && (
        <div className="flex size-full flex-col overflow-hidden bg-background/70 px-3 pt-2.5 pb-6 text-left">
          <pre className="overflow-hidden whitespace-pre-wrap break-words font-mono text-[10px] text-foreground/80 leading-relaxed">
            {payload.lines.join("\n")}
          </pre>
        </div>
      )}

      {payload?.kind === "table" && (
        <div className="size-full overflow-hidden bg-background/70 px-2.5 pt-2 pb-6">
          <div className="overflow-hidden rounded border border-border/70 bg-card text-left text-[9.5px]">
            <div
              className="grid border-border/70 border-b bg-muted/60 font-medium text-foreground/85"
              style={{ gridTemplateColumns: `repeat(${payload.headers.length}, minmax(0, 1fr))` }}
            >
              {payload.headers.map((header, idx) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: fixed thumbnail column preview
                <span key={idx} className="truncate px-1.5 py-0.5">
                  {header}
                </span>
              ))}
            </div>
            {payload.rows.map((row, rIdx) => (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: fixed thumbnail row preview
                key={rIdx}
                className="grid border-border/40 border-b text-muted-foreground last:border-b-0"
                style={{ gridTemplateColumns: `repeat(${payload.headers.length}, minmax(0, 1fr))` }}
              >
                {row.map((cell, cIdx) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: fixed thumbnail cell preview
                  <span key={cIdx} className="truncate px-1.5 py-0.5">
                    {cell || "—"}
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      {payload?.kind === "fallback" && (
        <div className="flex size-full items-center justify-center px-4 pb-3">
          <div className="flex items-center gap-2.5 rounded-lg border border-border/70 bg-background/85 px-3 py-2 shadow-2xs">
            <Icon className={cn("size-5 shrink-0", meta.iconClassName)} aria-hidden="true" />
            <div className="flex flex-col text-left">
              <span className="font-medium text-foreground text-xs leading-tight">{meta.label}</span>
              <span className="text-[11px] text-muted-foreground tabular-nums leading-tight">
                {formatSize(file.size_bytes)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Compact type + size micro-strip overlaid cleanly at the bottom edge */}
      <div className="pointer-events-none absolute inset-x-2 bottom-1.5 flex items-center justify-between gap-2">
        <span
          className={cn(
            "rounded px-1.5 py-px font-medium font-mono text-[10px] tracking-tight backdrop-blur-xs",
            meta.badgeClassName,
          )}
        >
          {meta.label}
        </span>
        <span className="rounded bg-background/85 px-1.5 py-px text-[10px] text-muted-foreground tabular-nums ring-1 ring-border/50 backdrop-blur-xs">
          {formatSize(file.size_bytes)}
        </span>
      </div>

      {/* Honest hairline indexing bar ONLY while a confirmed paper is actively indexing/profiling */}
      {indexingInProgress && (
        <div
          aria-hidden="true"
          data-indexing-bar={indexingProgressPct !== null ? "determinate" : "indeterminate"}
          className="absolute inset-x-0 bottom-0 h-0.5 overflow-hidden bg-muted"
        >
          {indexingProgressPct !== null ? (
            <div
              className="h-full bg-sky-500 transition-[width] duration-200 ease-out motion-reduce:transition-none dark:bg-sky-400"
              style={{ width: `${Math.max(4, Math.min(100, indexingProgressPct))}%` }}
            />
          ) : (
            <div className="h-full w-1/3 animate-pulse bg-sky-500/80 motion-reduce:animate-none dark:bg-sky-400/80" />
          )}
        </div>
      )}
    </div>
  );
}
