"use client";

import { useState } from "react";

import { cn } from "cn";
import { AlertCircle, Check, CheckCircle2, FileText, HelpCircle, RotateCcw, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import {
  useConfirmDocumentClassificationMutation,
  useDocumentClassificationQuery,
  useRequestDocumentClassificationMutation,
} from "@/hooks/use-project-files-query";
import {
  type DocumentClassification,
  type DocumentClassificationType,
  isClassificationInProgress,
  type ProjectFileItem,
} from "@/lib/api/services/fetch-project-files";

export interface DocumentUploadToastCopy {
  title: string;
  description?: string;
}

/**
 * Formats a truthful toast after uploading documents into the canonical Documents repository.
 * Never claims paper indexing started unless the backend explicitly reports confirmed paper status.
 */
export function formatDocumentUploadToast(
  uploaded: readonly Pick<ProjectFileItem, "filename" | "classification">[],
): DocumentUploadToastCopy {
  if (uploaded.length === 0) {
    return { title: "Uploaded to Documents" };
  }
  if (uploaded.length > 1) {
    return {
      title: `${uploaded.length} documents uploaded to Documents.`,
      description: "Review document types and confirm research papers to index.",
    };
  }
  const [item] = uploaded;
  const cls = item.classification;
  if (cls?.confirmed_type === "paper") {
    return {
      title: "Uploaded to Documents",
      description: `${item.filename} · Confirmed as research paper`,
    };
  }
  if (cls?.confirmed_type === "other") {
    return {
      title: "Uploaded to Documents",
      description: `${item.filename} · Marked as other document`,
    };
  }
  if (cls?.status === "suggested" && cls.suggestion === "paper") {
    return {
      title: "Uploaded to Documents",
      description: `${item.filename} · Suggested as paper — confirm to index`,
    };
  }
  if (cls?.status === "suggested" && cls.suggestion === "other") {
    return {
      title: "Uploaded to Documents",
      description: `${item.filename} · Suggested as other document (not indexed as paper)`,
    };
  }
  if (cls?.status === "uncertain") {
    return {
      title: "Uploaded to Documents",
      description: `${item.filename} · Type unclear — confirm in Documents or Sources`,
    };
  }
  if (cls?.status === "failed") {
    return {
      title: "Uploaded to Documents",
      description: `${item.filename} · Auto-check failed — confirm type manually`,
    };
  }
  return {
    title: "Uploaded to Documents",
    description: `${item.filename} · Checking document type — confirm as paper to index`,
  };
}

export type DocumentClassificationTone =
  | "confirmed-paper"
  | "confirmed-other"
  | "suggested"
  | "working"
  | "warn"
  | "error"
  | "muted";

export interface DocumentClassificationMeta {
  badgeLabel: string;
  tone: DocumentClassificationTone;
  inProgress: boolean;
  needsConfirmation: boolean;
  confirmedLabel: string;
  suggestionLabel: string;
}

export function getSuggestionStatusLabel(classification?: DocumentClassification | null): string {
  if (!classification) return "Not checked yet";
  switch (classification.status) {
    case "queued":
      return "AI check queued";
    case "running":
      return "Checking document…";
    case "suggested":
      if (classification.suggestion === "paper") return "AI suggests: Research paper";
      if (classification.suggestion === "other") return "AI suggests: Other document";
      return "AI check complete";
    case "uncertain":
      return "AI check: Type unclear";
    case "failed":
      return "AI check failed";
    default:
      return "Not checked yet";
  }
}

export function getDocumentClassificationMeta(
  classification?: DocumentClassification | null,
): DocumentClassificationMeta {
  const confirmedType = classification?.confirmed_type ?? null;
  const status = classification?.status ?? "not_requested";
  const suggestion = classification?.suggestion ?? null;
  const legacyIndexed = Boolean(classification?.legacy_indexed);
  const inProgress = isClassificationInProgress(classification);
  const suggestionLabel = getSuggestionStatusLabel(classification);

  if (confirmedType === "paper") {
    return {
      badgeLabel: "Research paper",
      tone: "confirmed-paper",
      inProgress,
      needsConfirmation: false,
      confirmedLabel: "Confirmed as research paper",
      suggestionLabel,
    };
  }

  if (confirmedType === "other") {
    return {
      badgeLabel: "Other document",
      tone: "confirmed-other",
      inProgress,
      needsConfirmation: false,
      confirmedLabel: "Confirmed as other document",
      suggestionLabel,
    };
  }

  if (inProgress) {
    return {
      badgeLabel: "Classifying…",
      tone: "working",
      inProgress: true,
      needsConfirmation: true,
      confirmedLabel: "Not confirmed yet",
      suggestionLabel,
    };
  }

  if (status === "suggested" && suggestion === "paper") {
    return {
      badgeLabel: "Suggested: Paper",
      tone: "suggested",
      inProgress: false,
      needsConfirmation: true,
      confirmedLabel: "Not confirmed yet",
      suggestionLabel,
    };
  }

  if (status === "suggested" && suggestion === "other") {
    return {
      badgeLabel: "Suggested: Other",
      tone: "muted",
      inProgress: false,
      needsConfirmation: true,
      confirmedLabel: "Not confirmed yet",
      suggestionLabel,
    };
  }

  if (status === "uncertain") {
    return {
      badgeLabel: "Type unclear",
      tone: "warn",
      inProgress: false,
      needsConfirmation: true,
      confirmedLabel: "Not confirmed yet",
      suggestionLabel,
    };
  }

  if (status === "failed") {
    return {
      badgeLabel: "Check failed",
      tone: "error",
      inProgress: false,
      needsConfirmation: true,
      confirmedLabel: "Not confirmed yet",
      suggestionLabel,
    };
  }

  return {
    badgeLabel: "Unconfirmed",
    tone: legacyIndexed ? "warn" : "muted",
    inProgress: false,
    needsConfirmation: true,
    confirmedLabel: legacyIndexed ? "Legacy index · unconfirmed" : "Not confirmed yet",
    suggestionLabel,
  };
}

const BADGE_TONE_CLASS: Record<DocumentClassificationTone, string> = {
  "confirmed-paper":
    "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300",
  "confirmed-other": "border-border/80 bg-muted/50 text-muted-foreground hover:bg-muted",
  suggested: "border-primary/35 bg-primary/10 text-primary hover:bg-primary/15",
  working: "border-primary/30 bg-primary/8 text-primary hover:bg-primary/12",
  warn: "border-amber-500/40 bg-amber-500/10 text-amber-800 hover:bg-amber-500/15 dark:text-amber-300",
  error: "border-destructive/40 bg-destructive/10 text-destructive hover:bg-destructive/15",
  muted: "border-border/75 bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground",
};

function ClassificationToneIcon({ meta }: { meta: DocumentClassificationMeta }) {
  if (meta.tone === "working") {
    return <Spinner className="size-2.5 shrink-0" aria-hidden="true" />;
  }
  if (meta.tone === "confirmed-paper") {
    return <CheckCircle2 className="size-2.5 shrink-0" aria-hidden="true" />;
  }
  if (meta.tone === "confirmed-other") {
    return <FileText className="size-2.5 shrink-0" aria-hidden="true" />;
  }
  if (meta.tone === "suggested") {
    return <Sparkles className="size-2.5 shrink-0" aria-hidden="true" />;
  }
  if (meta.tone === "warn") {
    return <HelpCircle className="size-2.5 shrink-0" aria-hidden="true" />;
  }
  if (meta.tone === "error") {
    return <AlertCircle className="size-2.5 shrink-0" aria-hidden="true" />;
  }
  return <FileText className="size-2.5 shrink-0 opacity-70" aria-hidden="true" />;
}

/** Static, accessible pill summarizing a document's confirmed type or pending AI suggestion. */
export function DocumentClassificationBadge({
  classification,
  className,
}: {
  classification?: DocumentClassification | null;
  className?: string;
}) {
  const meta = getDocumentClassificationMeta(classification);
  return (
    <Badge
      variant="outline"
      data-doc-classification-status={classification?.status ?? "not_requested"}
      data-doc-confirmed-type={classification?.confirmed_type ?? "none"}
      className={cn(
        "h-5 gap-1 whitespace-nowrap px-1.5 font-normal text-[10.5px] transition-colors",
        BADGE_TONE_CLASS[meta.tone],
        className,
      )}
    >
      <ClassificationToneIcon meta={meta} />
      <span>{meta.badgeLabel}</span>
    </Badge>
  );
}

function DocumentClassificationPopoverBody({
  projectId,
  fileId,
  filename,
  initialClassification,
  canWrite,
  papersEnabled,
  onClassificationChange,
}: {
  projectId: string;
  fileId: string;
  filename: string;
  initialClassification?: DocumentClassification | null;
  canWrite: boolean;
  papersEnabled: boolean;
  onClassificationChange: (next: DocumentClassification | null) => void;
}) {
  const query = useDocumentClassificationQuery(projectId, fileId, {
    enabled: true,
    initialClassification,
  });
  const suggestMutation = useRequestDocumentClassificationMutation(projectId);
  const confirmMutation = useConfirmDocumentClassificationMutation(projectId);

  const activeClassification = query.data?.classification ?? initialClassification ?? null;
  const unsupported = query.data?.unsupported === true;
  const meta = getDocumentClassificationMeta(activeClassification);
  const busy = suggestMutation.isPending || confirmMutation.isPending;
  const inProgress = isClassificationInProgress(activeClassification);
  const confirmedType = activeClassification?.confirmed_type ?? null;
  const legacyIndexed = Boolean(activeClassification?.legacy_indexed);

  const handleConfirm = async (type: DocumentClassificationType) => {
    if (!canWrite || busy || unsupported) return;
    try {
      const updated = await confirmMutation.mutateAsync({ fileId, type, filename, papersEnabled });
      if (updated) onClassificationChange(updated);
    } catch {
      // Error toast is already handled by useApiMutation.
    }
  };

  const handleSuggest = async () => {
    if (!canWrite || busy || unsupported) return;
    try {
      const updated = await suggestMutation.mutateAsync({ fileId, filename });
      if (updated) onClassificationChange(updated);
    } catch {
      // Error toast is already handled by useApiMutation.
    }
  };

  return (
    <>
      <PopoverHeader className="gap-1">
        <PopoverTitle className="flex items-center justify-between gap-2 text-xs">
          <span className="truncate font-medium text-foreground" title={filename}>
            Document type
          </span>
          {query.isFetching && !query.data && <Spinner className="size-3 text-muted-foreground" aria-hidden="true" />}
        </PopoverTitle>
        <PopoverDescription className="truncate text-[11px]" title={filename}>
          {filename}
        </PopoverDescription>
      </PopoverHeader>

      {unsupported ? (
        <p className="rounded-lg bg-muted/55 px-2.5 py-2 text-[11.5px] text-muted-foreground leading-relaxed">
          Document type confirmation is not available on this server yet.
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-1.5 rounded-lg bg-muted/45 px-2.5 py-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-muted-foreground">Confirmation</span>
              <span className="font-medium text-[11px] text-foreground">{meta.confirmedLabel}</span>
            </div>
            {legacyIndexed && confirmedType === null && (
              <p className="text-[11px] text-amber-800 leading-snug dark:text-amber-300">
                Previously indexed before confirmation was required. Confirm whether this is a research paper.
              </p>
            )}

            <Separator className="my-0.5 bg-border/60" />

            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-muted-foreground">AI suggestion</span>
              <span className="inline-flex items-center gap-1 font-medium text-[11px] text-foreground">
                {inProgress && <Spinner className="size-2.5 text-primary" aria-hidden="true" />}
                {meta.suggestionLabel}
              </span>
            </div>

            {activeClassification?.rationale && (
              <p className="text-[11px] text-muted-foreground leading-snug">{activeClassification.rationale}</p>
            )}

            {(activeClassification?.input_scope ?? activeClassification?.model) && (
              <p className="font-mono text-[10px] text-muted-foreground leading-snug">
                {[
                  activeClassification.input_scope ? `Scope: ${activeClassification.input_scope}` : null,
                  activeClassification.model,
                  activeClassification.prompt_version ? `v${activeClassification.prompt_version}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}

            {activeClassification?.status === "uncertain" && !activeClassification.rationale && (
              <p className="text-[11px] text-muted-foreground leading-snug">
                AI could not tell whether this document is a research paper. Choose manually below.
              </p>
            )}

            {activeClassification?.status === "failed" && (
              <p className="text-[11px] text-destructive leading-snug">
                {activeClassification.error?.trim() || "Automatic check failed. You can retry or choose manually."}
              </p>
            )}
          </div>

          {canWrite ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant={confirmedType === "paper" ? "secondary" : "default"}
                  disabled={busy || confirmedType === "paper"}
                  onClick={() => void handleConfirm("paper")}
                  className="h-7 flex-1 whitespace-nowrap text-[11px]"
                >
                  {confirmMutation.isPending && confirmMutation.variables?.type === "paper" ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <Check data-icon="inline-start" />
                  )}
                  {confirmedType === "paper" ? "Research paper" : "Confirm paper"}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant={confirmedType === "other" ? "secondary" : "outline"}
                  disabled={busy || confirmedType === "other"}
                  onClick={() => void handleConfirm("other")}
                  className="h-7 flex-1 whitespace-nowrap text-[11px]"
                >
                  {confirmMutation.isPending && confirmMutation.variables?.type === "other" ? (
                    <Spinner data-icon="inline-start" />
                  ) : null}
                  {confirmedType === "other" ? "Other document" : "Not a paper"}
                </Button>
              </div>

              {!inProgress && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void handleSuggest()}
                  className="h-6.5 w-full justify-center whitespace-nowrap text-[11px] text-muted-foreground hover:text-foreground"
                >
                  {suggestMutation.isPending && <Spinner data-icon="inline-start" />}
                  {!suggestMutation.isPending && activeClassification?.status === "failed" && (
                    <RotateCcw data-icon="inline-start" />
                  )}
                  {!suggestMutation.isPending && activeClassification?.status !== "failed" && (
                    <Sparkles data-icon="inline-start" />
                  )}
                  {activeClassification?.status === "not_requested" || !activeClassification
                    ? "Check type with AI"
                    : "Re-run AI check"}
                </Button>
              )}

              {!papersEnabled && confirmedType !== "paper" && (
                <p className="text-[10.5px] text-muted-foreground leading-snug">
                  Paper indexing is currently offline. Confirming a paper saves your choice and queues indexing when
                  available.
                </p>
              )}

              {(confirmedType === "paper" || legacyIndexed) && (
                <p className="text-[10.5px] text-muted-foreground leading-snug">
                  Switching to other keeps the file and saved evidence, but removes it from selectable Explore papers.
                </p>
              )}
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground leading-snug">
              You need edit access to confirm or change document types.
            </p>
          )}
        </>
      )}
    </>
  );
}

/**
 * Interactive classification review popover shared between the canonical Documents library
 * and Explore's Sources picker. Keeps human confirmation independent of AI suggestion state
 * and mounts its query/mutation hooks only while open.
 */
export function DocumentClassificationPopover({
  projectId,
  fileId,
  filename,
  classification: initialClassification,
  canWrite,
  papersEnabled = true,
  align = "start",
  badgeClassName,
}: {
  projectId: string;
  fileId: string;
  filename: string;
  classification?: DocumentClassification | null;
  canWrite: boolean;
  papersEnabled?: boolean;
  align?: "start" | "center" | "end";
  badgeClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [override, setOverride] = useState<DocumentClassification | null>(null);
  const displayClassification = override ?? initialClassification ?? null;
  const meta = getDocumentClassificationMeta(displayClassification);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={(event) => event.stopPropagation()}
          aria-label={`Document type for ${filename}: ${meta.badgeLabel}`}
          className={cn(
            "inline-flex shrink-0 cursor-pointer items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
            badgeClassName,
          )}
        >
          <DocumentClassificationBadge classification={displayClassification} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align={align}
        className="w-80 gap-3 rounded-xl p-3.5 text-xs"
        onClick={(event) => event.stopPropagation()}
      >
        {open && (
          <DocumentClassificationPopoverBody
            projectId={projectId}
            fileId={fileId}
            filename={filename}
            initialClassification={displayClassification}
            canWrite={canWrite}
            papersEnabled={papersEnabled}
            onClassificationChange={setOverride}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

/**
 * Compact inline review row used inside Explore's Sources picker for canonical project documents
 * that have not yet been confirmed as research papers (or were marked as other).
 */
export function DocumentClassificationRow({
  projectId,
  fileId,
  filename,
  classification,
  canWrite,
  papersEnabled,
  busy = false,
  onConfirm,
  onSuggest,
}: {
  projectId: string;
  fileId: string;
  filename: string;
  classification?: DocumentClassification | null;
  canWrite: boolean;
  papersEnabled: boolean;
  busy?: boolean;
  onConfirm?: (fileId: string, type: DocumentClassificationType, filename: string) => Promise<void> | void;
  onSuggest?: (fileId: string, filename: string) => Promise<void> | void;
}) {
  const meta = getDocumentClassificationMeta(classification);
  const confirmedType = classification?.confirmed_type ?? null;
  const inProgress = isClassificationInProgress(classification);

  return (
    <div
      data-document-review-row="true"
      data-doc-classification-status={classification?.status ?? "not_requested"}
      data-doc-confirmed-type={confirmedType ?? "none"}
      className="flex flex-col gap-1.5 rounded-xl px-2.5 py-2 transition-colors duration-150 hover:bg-muted/45"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          className="grid size-7 shrink-0 place-items-center rounded-lg bg-muted/70 text-muted-foreground"
          aria-hidden="true"
        >
          <FileText className="size-3.5" />
        </span>
        <span
          className="min-w-0 flex-1 truncate font-medium text-[13px] text-foreground leading-tight"
          title={filename}
        >
          {filename}
        </span>
        <DocumentClassificationPopover
          projectId={projectId}
          fileId={fileId}
          filename={filename}
          classification={classification}
          canWrite={canWrite}
          papersEnabled={papersEnabled}
          align="end"
        />
      </div>

      {classification?.rationale && confirmedType === null && (
        <p className="pl-9.5 text-[11px] text-muted-foreground leading-snug">{classification.rationale}</p>
      )}

      {classification?.status === "uncertain" && !classification.rationale && confirmedType === null && (
        <p className="pl-9.5 text-[11px] text-muted-foreground leading-snug">
          Could not tell if this is a research paper. Confirm below.
        </p>
      )}

      {classification?.status === "failed" && confirmedType === null && (
        <p className="pl-9.5 text-[11px] text-destructive leading-snug">
          {classification.error?.trim() || "Automatic check failed. Retry or confirm manually."}
        </p>
      )}

      {canWrite && confirmedType === null && (onConfirm ?? onSuggest) && (
        <div className="flex flex-wrap items-center gap-1.5 pl-9.5">
          {onConfirm && (
            <>
              <Button
                type="button"
                size="xs"
                variant={classification?.suggestion === "paper" ? "secondary" : "outline"}
                disabled={busy}
                onClick={() => void onConfirm(fileId, "paper", filename)}
                className="h-6 whitespace-nowrap px-2 text-[11px]"
              >
                <Check data-icon="inline-start" />
                Confirm paper
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={busy}
                onClick={() => void onConfirm(fileId, "other", filename)}
                className="h-6 whitespace-nowrap px-2 text-[11px] text-muted-foreground hover:text-foreground"
              >
                Not a paper
              </Button>
            </>
          )}
          {onSuggest &&
            !inProgress &&
            (classification?.status === "failed" || !classification || classification.status === "not_requested") && (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={busy}
                onClick={() => void onSuggest(fileId, filename)}
                className="h-6 whitespace-nowrap px-2 text-[11px] text-muted-foreground hover:text-foreground"
              >
                {classification?.status === "failed" ? (
                  <RotateCcw data-icon="inline-start" />
                ) : (
                  <Sparkles data-icon="inline-start" />
                )}
                {classification?.status === "failed" ? "Retry" : "Check type"}
              </Button>
            )}
        </div>
      )}

      {meta.inProgress && confirmedType === "paper" && (
        <p className="pl-5.5 text-[10.5px] text-muted-foreground leading-snug">
          Confirmed as paper · AI suggestion still running
        </p>
      )}
    </div>
  );
}
