"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { paperKeys } from "@/hooks/use-papers";
import { useUploadQueue } from "@/hooks/use-upload-queue";
import { projectKeys } from "@/lib/api/query-keys";
import { fetchProjectFiles, type ProjectFileItem } from "@/lib/api/services/fetch-project-files";
import { ApiError } from "@/types/api";

import { formatDocumentUploadToast } from "./document-classification-control";
import type { FileUploadQueueItem } from "./file-upload-queue";

export const PROJECT_FILE_ACCEPT = ".pdf,.docx,.txt,.md,.markdown,.json,.yaml,.yml,.csv,.tsv,.xlsx,.xls";

/** Every document that waits would meet the same answer. */
function stopsRest(error: unknown) {
  return (
    error instanceof ApiError && ["RATE_LIMITED", "UNAUTHORIZED", "FORBIDDEN", "PROJECT_ARCHIVED"].includes(error.code)
  );
}

/** Sends documents to the project. They keep going when the reader opens another page. */
export function useProjectFileUpload(
  projectId: string,
  canUpload: boolean,
  onUploaded?: (file: ProjectFileItem) => void,
) {
  const queryClient = useQueryClient();
  const [isDragging, setIsDragging] = useState(false);
  const dragDepth = useRef(0);
  const {
    entries: uploads,
    paused: rateLimited,
    add,
    cancel: cancelUpload,
    retry,
    remove: removeUpload,
  } = useUploadQueue<ProjectFileItem>(
    `documents:${projectId}`,
    () => ({
      send: async (file, onProgress, signal) =>
        (await fetchProjectFiles.upload(projectId, file, onProgress, signal)).data,
      onSent: () => {
        void queryClient.invalidateQueries({ queryKey: projectKeys.fileLists(projectId) });
        void queryClient.invalidateQueries({ queryKey: paperKeys.all(projectId) });
      },
      onFinished: (uploaded) => {
        const copy = formatDocumentUploadToast(uploaded);
        toast.success(copy.title, copy.description ? { description: copy.description } : undefined);
      },
      fallbackMessage: "Could not upload document. Please try again.",
      stopsRest,
      pauseFor: (error) =>
        error instanceof ApiError && error.code === "RATE_LIMITED" && error.retryAfter !== null
          ? error.retryAfter * 1000
          : null,
    }),
    onUploaded,
  );

  const uploadFiles = useCallback(
    async (files: readonly File[]) => {
      if (!files.length) return;
      if (!canUpload) {
        toast.error("You do not have permission to upload documents to this project.");
        return;
      }
      if (rateLimited) {
        toast.error("Please wait before uploading more documents.");
        return;
      }

      const valid: File[] = [];
      for (const file of files) {
        let error: string | null = null;
        if (!/\.(pdf|docx|txt|md|markdown|json|yaml|yml|csv|tsv|xlsx|xls)$/i.test(file.name)) {
          error =
            "Only PDF, Word (.docx), text/markdown (.txt, .md, .json, .yaml), CSV/TSV, and Excel (.xlsx, .xls) files are supported.";
        } else if (file.size === 0) {
          error = "The file is empty.";
        } else if (file.size > 50 * 1024 * 1024) {
          error = "The file must be no larger than 50 MiB.";
        }
        if (error) {
          toast.error(error, { description: file.name });
        } else {
          valid.push(file);
        }
      }
      add(valid);
    },
    [add, canUpload, rateLimited],
  );

  const retryUpload = useCallback(
    (id: string) => {
      if (rateLimited) {
        toast.error("Please wait before uploading more documents.");
        return;
      }
      retry(id);
    },
    [rateLimited, retry],
  );

  const uploading = uploads.some(
    (item) => item.status === "queued" || item.status === "uploading" || item.status === "processing",
  );

  const queueItems = useMemo<FileUploadQueueItem[]>(
    () =>
      uploads.map((item) => ({
        id: item.id,
        name: item.file.name,
        size: item.file.size,
        status: item.status,
        progress: item.progress,
        detail:
          item.status === "failed"
            ? (item.errorMessage ?? "Upload failed")
            : item.status === "processing"
              ? "Saving document…"
              : undefined,
        cancellable: item.status === "queued" || item.status === "uploading",
      })),
    [uploads],
  );

  useEffect(() => {
    const isFileDrag = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
    const reset = () => {
      dragDepth.current = 0;
      setIsDragging(false);
    };
    const enter = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      dragDepth.current++;
      if (canUpload && !rateLimited) setIsDragging(true);
    };
    const over = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = canUpload && !rateLimited ? "copy" : "none";
    };
    const leave = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (!dragDepth.current) setIsDragging(false);
    };
    const drop = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      event.preventDefault();
      const files = Array.from(event.dataTransfer?.files ?? []);
      reset();
      void uploadFiles(files);
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") reset();
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    window.addEventListener("dragend", reset);
    window.addEventListener("blur", reset);
    window.addEventListener("keydown", keydown);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
      window.removeEventListener("dragend", reset);
      window.removeEventListener("blur", reset);
      window.removeEventListener("keydown", keydown);
      dragDepth.current = 0;
    };
  }, [canUpload, rateLimited, uploadFiles]);

  return {
    isDragging,
    uploadFiles,
    uploading,
    queueItems,
    cancelUpload,
    retryUpload,
    removeUpload,
    disabled: rateLimited || !canUpload,
  };
}
