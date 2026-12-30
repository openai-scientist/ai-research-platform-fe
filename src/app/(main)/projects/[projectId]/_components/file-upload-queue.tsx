"use client";

import { cn } from "cn";
import {
  AlertCircle,
  Check,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Package,
  RotateCw,
  Sheet,
  Square,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { displayFilename } from "@/lib/display-filename";

import { formatSize } from "./dataset-format";

export type FileUploadQueueStatus = "ready" | "queued" | "uploading" | "processing" | "done" | "failed" | "cancelled";

export interface FileUploadQueueItem {
  id: string;
  name: string;
  size: number;
  status: FileUploadQueueStatus;
  /** Measured upload percentage `0..100` from XHR progress, or `null` when indeterminate. */
  progress: number | null;
  /** Optional short detail (e.g. `"Added as Sales"` or backend error message). */
  detail?: string | null;
  /** True only when a real cancellation path (e.g. `AbortController` or queue removal) exists for this row. */
  cancellable?: boolean;
  /** Visual icon family. */
  kind?: "table" | "archive" | "pdf" | "doc" | "text" | "spreadsheet";
}

function inferQueueItemKind(name: string): NonNullable<FileUploadQueueItem["kind"]> {
  const lower = name.trim().toLowerCase();
  if (lower.endsWith(".zip")) return "archive";
  if (lower.endsWith(".pdf")) return "pdf";
  if (lower.endsWith(".docx") || lower.endsWith(".doc")) return "doc";
  if (
    lower.endsWith(".txt") ||
    lower.endsWith(".md") ||
    lower.endsWith(".markdown") ||
    lower.endsWith(".json") ||
    lower.endsWith(".yaml") ||
    lower.endsWith(".yml")
  ) {
    return "text";
  }
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) return "spreadsheet";
  return "table";
}

function QueueFileIcon({ kind }: { kind: NonNullable<FileUploadQueueItem["kind"]> }) {
  switch (kind) {
    case "archive":
      return <Package className="size-4 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />;
    case "pdf":
      return <FileText className="size-4 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />;
    case "doc":
      return <FileText className="size-4 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />;
    case "text":
      return <FileCode2 className="size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />;
    case "spreadsheet":
      return <FileSpreadsheet className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />;
    default:
      return <Sheet className="size-4 shrink-0 text-foreground/80" strokeWidth={1.75} aria-hidden="true" />;
  }
}

const RING_RADIUS = 10;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/**
 * Circular progress ring inspired by clean upload queues:
 * - Shows exact arc progress ONLY when `progress` is a measured `0..100` number.
 * - Shows a quiet indeterminate rotating arc when `progress === null` (e.g. server processing or single-multipart batch).
 * - Renders a Stop/Cancel control inside the ring ONLY when `onCancel` is genuinely wired.
 */
export function CircularUploadIndicator({
  progress,
  filename,
  tone = "active",
  onCancel,
}: {
  progress: number | null;
  filename: string;
  tone?: "active" | "queued";
  onCancel?: () => void;
}) {
  const measured =
    typeof progress === "number" && Number.isFinite(progress) ? Math.max(0, Math.min(100, Math.round(progress))) : null;
  const dashOffset = measured !== null ? RING_CIRCUMFERENCE * (1 - measured / 100) : RING_CIRCUMFERENCE * 0.72;
  const ringColor =
    tone === "queued"
      ? "stroke-muted-foreground/40"
      : measured !== null && measured > 0
        ? "stroke-amber-500 dark:stroke-amber-400"
        : "stroke-primary";

  const svg = (
    <svg
      viewBox="0 0 24 24"
      className={cn(
        "size-6 -rotate-90",
        measured === null && tone === "active" && "animate-spin motion-reduce:animate-none",
      )}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r={RING_RADIUS} fill="none" strokeWidth="1.75" className="stroke-border" />
      <circle
        cx="12"
        cy="12"
        r={RING_RADIUS}
        fill="none"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeDasharray={RING_CIRCUMFERENCE}
        strokeDashoffset={dashOffset}
        className={cn("transition-[stroke-dashoffset] duration-150 ease-out motion-reduce:transition-none", ringColor)}
      />
    </svg>
  );

  if (onCancel) {
    return (
      <button
        type="button"
        onClick={onCancel}
        aria-label={measured !== null ? `Cancel upload of ${filename} (${measured}%)` : `Cancel upload of ${filename}`}
        title={measured !== null ? `Cancel upload (${measured}%)` : "Cancel upload"}
        data-upload-cancel="true"
        className="relative grid size-7 shrink-0 cursor-pointer place-items-center rounded-full text-foreground/80 outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
      >
        {svg}
        <Square className="absolute size-2 fill-current" aria-hidden="true" />
      </button>
    );
  }

  return (
    <span
      role="status"
      aria-label={measured !== null ? `Uploading ${filename}: ${measured}%` : `Processing ${filename}`}
      data-upload-indeterminate={measured === null ? "true" : "false"}
      className="relative grid size-7 shrink-0 place-items-center"
    >
      {svg}
    </span>
  );
}

function getRowStatusCopy(item: FileUploadQueueItem): string | null {
  switch (item.status) {
    case "ready":
      return item.detail ?? null;
    case "queued":
      return item.detail ?? "Waiting…";
    case "uploading":
      if (typeof item.progress === "number" && Number.isFinite(item.progress)) {
        return `${Math.max(0, Math.min(100, Math.round(item.progress)))}%`;
      }
      return item.detail ?? "Uploading…";
    case "processing":
      return item.detail ?? "Processing…";
    case "done":
      return item.detail ?? "Uploaded";
    case "cancelled":
      return item.detail ?? "Cancelled";
    case "failed":
      return item.detail ?? "Upload failed";
  }
}

/**
 * Clean per-file upload and staging queue list shared between Datasets and Documents.
 * Shows honest measured byte percentages when available, honest indeterminate states when not,
 * and cancellation controls only when backed by real abort/removal handlers.
 */
export function FileUploadQueue({
  title = "Files",
  items,
  onCancel,
  onRetry,
  onRemove,
  className,
}: {
  title?: string | null;
  items: readonly FileUploadQueueItem[];
  onCancel?: (id: string) => void;
  onRetry?: (id: string) => void;
  onRemove?: (id: string) => void;
  className?: string;
}) {
  if (items.length === 0) return null;

  return (
    <div data-slot="file-upload-queue" className={cn("flex min-w-0 flex-col", className)}>
      {title ? (
        <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-1.5">
          <span className="font-medium text-muted-foreground text-xs">{title}</span>
          <span className="text-muted-foreground text-xs tabular-nums">
            {items.length} {items.length === 1 ? "file" : "files"}
          </span>
        </div>
      ) : null}
      <ul className="flex flex-col divide-y divide-border/70 border-border/70 border-t" aria-label={title ?? "Uploads"}>
        {items.map((item) => {
          const kind = item.kind ?? inferQueueItemKind(item.name);
          const statusCopy = getRowStatusCopy(item);
          const isActive = item.status === "uploading" || item.status === "processing";
          const canCancelRow = Boolean(
            item.cancellable && onCancel && (item.status === "uploading" || item.status === "queued"),
          );
          const canRemoveRow = Boolean(
            onRemove &&
              (item.status === "ready" ||
                item.status === "done" ||
                item.status === "failed" ||
                item.status === "cancelled" ||
                (item.status === "queued" && !canCancelRow)),
          );
          const canRetryRow = Boolean(onRetry && (item.status === "failed" || item.status === "cancelled"));

          return (
            <li
              key={item.id}
              data-upload-status={item.status}
              className="flex min-w-0 items-center gap-3 px-4 py-2 text-sm transition-colors duration-150"
            >
              <QueueFileIcon kind={kind} />
              <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="max-w-full truncate font-medium text-foreground text-[13px]" title={item.name}>
                  {displayFilename(item.name)}
                </span>
                <span className="shrink-0 text-muted-foreground text-xs tabular-nums">({formatSize(item.size)})</span>
                {item.status === "failed" && statusCopy && (
                  <span className="shrink-0 text-destructive text-xs" title={statusCopy}>
                    Not uploaded
                  </span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {statusCopy && item.status !== "failed" && (
                  <span
                    className={cn(
                      "max-w-44 truncate text-xs tabular-nums",
                      item.status === "done" ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground",
                    )}
                    title={statusCopy}
                  >
                    {statusCopy}
                  </span>
                )}

                {item.status === "queued" && (
                  <CircularUploadIndicator
                    progress={0}
                    filename={item.name}
                    tone="queued"
                    onCancel={canCancelRow ? () => onCancel?.(item.id) : undefined}
                  />
                )}

                {isActive && (
                  <CircularUploadIndicator
                    progress={item.status === "uploading" ? item.progress : null}
                    filename={item.name}
                    tone="active"
                    onCancel={canCancelRow && item.status === "uploading" ? () => onCancel?.(item.id) : undefined}
                  />
                )}

                {item.status === "done" && (
                  <span
                    role="img"
                    className="grid size-6 shrink-0 place-items-center rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-400"
                    aria-label={`${item.name} uploaded`}
                  >
                    <Check className="size-3.5" aria-hidden="true" />
                  </span>
                )}

                {item.status === "failed" && (
                  <AlertCircle className="size-4 shrink-0 text-destructive" aria-hidden="true" />
                )}

                {canRetryRow && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="size-7 text-muted-foreground hover:text-foreground"
                    aria-label={`Retry ${item.name}`}
                    title={`Retry ${item.name}`}
                    onClick={() => onRetry?.(item.id)}
                  >
                    <RotateCw className="size-3.5" />
                  </Button>
                )}

                {canRemoveRow && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="size-7 text-muted-foreground hover:text-foreground"
                    aria-label={`Remove ${item.name}`}
                    title={`Remove ${item.name}`}
                    onClick={() => onRemove?.(item.id)}
                  >
                    <X className="size-3.5" />
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
