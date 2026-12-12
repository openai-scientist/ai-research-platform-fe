"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { toast } from "sonner";

import { projectKeys } from "@/lib/api/query-keys";
import { fetchProjectFiles, type ProjectFileItem } from "@/lib/api/services/fetch-project-files";
import { ApiError } from "@/types/api";

import { formatDocumentUploadToast } from "./document-classification-control";
import type { FileUploadQueueItem } from "./file-upload-queue";

export const PROJECT_FILE_ACCEPT = ".pdf,.docx,.txt,.md,.markdown,.json,.yaml,.yml,.csv,.tsv,.xlsx,.xls";

type QueuedDocumentUpload = {
  id: string;
  file: File;
  status: "queued" | "uploading" | "processing" | "done" | "failed" | "cancelled";
  progress: number | null;
  errorMessage?: string;
};

export function useProjectFileUpload(
  projectId: string,
  canUpload: boolean,
  onUploaded?: (file: ProjectFileItem) => void,
) {
  const queryClient = useQueryClient();
  const [isDragging, setIsDragging] = useState(false);
  const [uploads, setUploads] = useState<QueuedDocumentUpload[]>([]);
  const [rateLimited, setRateLimited] = useState(false);
  const running = useRef(false);
  const activeUploadRef = useRef<{ id: string; controller: AbortController } | null>(null);
  const batchUploadedRef = useRef<ProjectFileItem[]>([]);
  const dragDepth = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (retryTimer.current !== null) clearTimeout(retryTimer.current);
      activeUploadRef.current?.controller.abort();
    },
    [],
  );

  const patch = useCallback(
    (id: string, change: Partial<QueuedDocumentUpload>) =>
      setUploads((list) => list.map((item) => (item.id === id ? { ...item, ...change } : item))),
    [],
  );

  // Process queued document uploads sequentially with real byte progress and AbortController cancellation.
  useEffect(() => {
    if (running.current || rateLimited) return;
    const next = uploads.find((item) => item.status === "queued");
    if (!next) {
      if (!uploads.some((item) => item.status === "uploading" || item.status === "processing")) {
        const uploaded = batchUploadedRef.current;
        if (uploaded.length > 0) {
          const copy = formatDocumentUploadToast(uploaded);
          toast.success(copy.title, copy.description ? { description: copy.description } : undefined);
          batchUploadedRef.current = [];
        }
      }
      return;
    }

    running.current = true;
    const controller = new AbortController();
    activeUploadRef.current = { id: next.id, controller };
    patch(next.id, { status: "uploading", progress: null, errorMessage: undefined });

    void (async () => {
      try {
        const res = await fetchProjectFiles.upload(
          projectId,
          next.file,
          (progress) => {
            if (controller.signal.aborted) return;
            patch(
              next.id,
              progress >= 100 ? { status: "processing", progress: 100 } : { status: "uploading", progress },
            );
          },
          controller.signal,
        );
        if (res.data) {
          batchUploadedRef.current = [...batchUploadedRef.current, res.data];
          onUploaded?.(res.data);
        }
        patch(next.id, { status: "done", progress: 100 });
        await queryClient.invalidateQueries({ queryKey: projectKeys.fileLists(projectId) });
        setTimeout(() => setUploads((list) => list.filter((item) => item.id !== next.id)), 2500);
      } catch (error) {
        if (controller.signal.aborted || axios.isCancel(error)) {
          patch(next.id, { status: "cancelled", progress: null });
        } else {
          const message = error instanceof Error ? error.message : "Could not upload document. Please try again.";
          patch(next.id, { status: "failed", errorMessage: message });
          toast.error(message, { description: next.file.name });
          if (error instanceof ApiError && error.code === "RATE_LIMITED") {
            if (error.retryAfter !== null) {
              setRateLimited(true);
              retryTimer.current = setTimeout(() => setRateLimited(false), error.retryAfter * 1000);
            }
            setUploads((list) =>
              list.map((item) => (item.status === "queued" ? { ...item, status: "cancelled", progress: null } : item)),
            );
          } else if (
            error instanceof ApiError &&
            ["UNAUTHORIZED", "FORBIDDEN", "PROJECT_ARCHIVED"].includes(error.code)
          ) {
            setUploads((list) =>
              list.map((item) => (item.status === "queued" ? { ...item, status: "cancelled", progress: null } : item)),
            );
          }
        }
      } finally {
        if (activeUploadRef.current?.id === next.id) {
          activeUploadRef.current = null;
        }
        running.current = false;
        setUploads((list) => [...list]);
      }
    })();
  }, [onUploaded, patch, projectId, queryClient, rateLimited, uploads]);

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

      const valid: QueuedDocumentUpload[] = [];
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
          valid.push({ id: crypto.randomUUID(), file, status: "queued", progress: null });
        }
      }
      if (!valid.length) return;
      setUploads((list) => [...list, ...valid]);
    },
    [canUpload, rateLimited],
  );

  const cancelUpload = useCallback((id: string) => {
    if (activeUploadRef.current?.id === id) {
      activeUploadRef.current.controller.abort();
      return;
    }
    setUploads((list) => list.filter((item) => item.id !== id));
  }, []);

  const retryUpload = useCallback(
    (id: string) => {
      if (rateLimited) {
        toast.error("Please wait before uploading more documents.");
        return;
      }
      patch(id, { status: "queued", progress: null, errorMessage: undefined });
    },
    [patch, rateLimited],
  );

  const removeUpload = useCallback((id: string) => {
    setUploads((list) => list.filter((item) => item.id !== id));
  }, []);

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
