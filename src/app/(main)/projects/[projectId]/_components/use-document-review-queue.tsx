"use client";

import { useCallback, useState } from "react";

import { isClassifiableDocumentKind, type ProjectFileItem } from "@/lib/api/services/fetch-project-files";

import { DocumentClassificationDialog } from "./document-classification-control";

export function appendDocumentReview(queue: ProjectFileItem[], file: ProjectFileItem): ProjectFileItem[] {
  if (
    file.uploadReused ||
    !isClassifiableDocumentKind(file.kind) ||
    file.classification?.confirmed_type ||
    queue.some((item) => item.id === file.id)
  )
    return queue;
  return [...queue, file];
}

/** Opens one optional review at a time while later uploads continue in the background. */
export function useDocumentReviewQueue(projectId: string, canWrite: boolean, papersEnabled: boolean) {
  const [queue, setQueue] = useState<ProjectFileItem[]>([]);
  const enqueue = useCallback((file: ProjectFileItem) => {
    setQueue((current) => appendDocumentReview(current, file));
  }, []);
  const current = queue[0];
  const dialog = current ? (
    <DocumentClassificationDialog
      key={current.id}
      projectId={projectId}
      fileId={current.id}
      filename={current.filename}
      classification={current.classification}
      canWrite={canWrite}
      papersEnabled={papersEnabled}
      hideTrigger
      open
      onOpenChange={(open) => {
        if (!open) setQueue((items) => items.slice(1));
      }}
    />
  ) : null;
  return { enqueue, dialog };
}
