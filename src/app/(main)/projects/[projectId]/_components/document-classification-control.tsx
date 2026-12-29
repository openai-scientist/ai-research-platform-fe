"use client";

import { useEffect, useState } from "react";

import { cn } from "cn";
import { AlertCircle, BookOpen, Check, CheckCircle2, FileText, HelpCircle, RotateCcw, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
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
import { displayFilename } from "@/lib/display-filename";

export interface DocumentUploadToastCopy {
  title: string;
  description?: string;
}

/** Why the check failed, unless all the server kept is the name of an error in its code. */
function checkError(error: string | null | undefined): string | null {
  const said = error?.trim();
  return said && !/^Classification failed \(/.test(said) ? said : null;
}

/**
 * Formats a truthful toast after uploading documents into the canonical Documents repository.
 * Never claims paper indexing started unless the backend explicitly reports confirmed paper status.
 */
export function formatDocumentUploadToast(
  uploaded: readonly Pick<ProjectFileItem, "filename" | "classification" | "uploadReused">[],
): DocumentUploadToastCopy {
  if (uploaded.length === 0) {
    return { title: "Uploaded to Documents" };
  }
  if (uploaded.length > 1) {
    const duplicates = uploaded.filter((item) => item.uploadReused).length;
    if (duplicates)
      return {
        title: `${uploaded.length - duplicates} documents uploaded.`,
        description: `${duplicates} existing ${duplicates === 1 ? "document was" : "documents were"} reused.`,
      };
    return {
      title: `${uploaded.length} documents uploaded to Documents.`,
      description: "Review document types and confirm research papers to index.",
    };
  }
  const [item] = uploaded;
  if (item.uploadReused)
    return { title: "Document already exists", description: `${item.filename} · Existing document reused` };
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

function DocumentClassificationDialogBody({
  projectId,
  fileId,
  filename,
  initialClassification,
  canWrite,
  papersEnabled,
  onClassificationChange,
  onClose,
}: {
  projectId: string;
  fileId: string;
  filename: string;
  initialClassification?: DocumentClassification | null;
  canWrite: boolean;
  papersEnabled: boolean;
  onClassificationChange: (next: DocumentClassification | null) => void;
  onClose: () => void;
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
  const suggestedType = activeClassification?.status === "suggested" ? activeClassification.suggestion : null;
  const legacyIndexed = Boolean(activeClassification?.legacy_indexed);

  const [selectedType, setSelectedType] = useState<DocumentClassificationType | null>(
    () => confirmedType ?? suggestedType ?? null,
  );
  const [userTouched, setUserTouched] = useState(false);

  // Sync default selection with live query response before the user manually chooses an option.
  useEffect(() => {
    if (userTouched) return;
    const defaultChoice = confirmedType ?? suggestedType ?? null;
    setSelectedType(defaultChoice);
  }, [confirmedType, suggestedType, userTouched]);

  const handleConfirm = async () => {
    if (!canWrite || busy || unsupported || !selectedType) return;
    try {
      const updated = await confirmMutation.mutateAsync({ fileId, type: selectedType, filename, papersEnabled });
      if (updated) onClassificationChange(updated);
      onClose();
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

  const isUnchanged = selectedType !== null && selectedType === confirmedType;
  const confirmLabel = confirmedType !== null ? "Save change" : "Confirm type";
  const pagesRead = activeClassification?.input_scope?.match(/first_(\d+)_pages/)?.[1];
  const provenanceLine = activeClassification?.input_scope
    ? `The AI read only the ${pagesRead ? `first ${pagesRead} pages` : "beginning"} to suggest this. You decide.`
    : null;

  const options: Array<{
    type: DocumentClassificationType;
    title: string;
    description: string;
    icon: typeof BookOpen;
  }> = [
    {
      type: "paper",
      title: "Research paper",
      description:
        "The AI reads all of it and sums up its question, method and findings, so you can ask about it in Explore.",
      icon: BookOpen,
    },
    {
      type: "other",
      title: "Other document",
      description:
        "Notes, a data dictionary, a policy. It stays here as a reference that Explore can look things up in.",
      icon: FileText,
    },
  ];

  return (
    <>
      <DialogHeader className="min-w-0 pr-8">
        <DialogTitle className="flex items-center gap-2">
          <span>Review document type</span>
          {query.isFetching && !query.data && <Spinner className="size-3.5 text-muted-foreground" aria-hidden="true" />}
        </DialogTitle>
        <DialogDescription className="truncate" title={filename}>
          {displayFilename(filename)}
        </DialogDescription>
      </DialogHeader>

      {unsupported ? (
        <p className="rounded-lg bg-muted/55 px-3.5 py-3 text-muted-foreground text-sm leading-relaxed">
          Document type confirmation is not available on this server yet.
        </p>
      ) : (
        <div className="flex min-w-0 flex-col gap-4">
          {/* AI suggestion & current status panel */}
          <div className="flex flex-col gap-2 rounded-xl border border-border/75 bg-muted/35 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-muted-foreground">AI suggestion</span>
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                {inProgress && <Spinner className="size-3 text-primary" aria-hidden="true" />}
                {!inProgress && activeClassification?.status === "suggested" && (
                  <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
                )}
                {!inProgress && activeClassification?.status === "uncertain" && (
                  <HelpCircle className="size-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                )}
                {!inProgress && activeClassification?.status === "failed" && (
                  <AlertCircle className="size-3.5 text-destructive" aria-hidden="true" />
                )}
                {meta.suggestionLabel}
              </span>
            </div>

            {activeClassification?.rationale && (
              <p className="text-foreground/90 text-xs leading-relaxed">{activeClassification.rationale}</p>
            )}

            {activeClassification?.status === "uncertain" && !activeClassification.rationale && (
              <p className="text-muted-foreground text-xs leading-relaxed">
                AI could not determine whether this file is a research paper. Choose the document type below.
              </p>
            )}

            {activeClassification?.status === "failed" && (
              <p className="text-destructive text-xs leading-relaxed">
                {checkError(activeClassification.error) ??
                  "The type of this file could not be checked. Try again, or choose it below."}
              </p>
            )}

            {provenanceLine && (
              <p className="font-mono text-[11px] text-muted-foreground leading-snug">{provenanceLine}</p>
            )}

            {legacyIndexed && confirmedType === null && (
              <div className="mt-1 rounded-lg bg-amber-500/10 px-2.5 py-2 text-amber-900 text-xs leading-snug ring-1 ring-amber-500/25 dark:text-amber-200">
                Previously indexed before confirmation was required. Confirm whether this document is a research paper.
              </div>
            )}
          </div>

          {/* Clear semantic radio choice cards */}
          <RadioGroup
            aria-label="Document type"
            value={selectedType ?? ""}
            onValueChange={(value) => {
              setUserTouched(true);
              setSelectedType(value as (typeof options)[number]["type"]);
            }}
            disabled={!canWrite || busy}
            className="gap-2.5"
          >
            {options.map((option) => {
              const Icon = option.icon;
              const selected = selectedType === option.type;
              const isSuggested = suggestedType === option.type;
              const isCurrent = confirmedType === option.type;
              return (
                <label
                  key={option.type}
                  htmlFor={`doc-type-${fileId}-${option.type}`}
                  className={cn(
                    "flex w-full cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-left transition-colors duration-150",
                    "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/60",
                    (!canWrite || busy) && "cursor-default opacity-75",
                    selected
                      ? "border-primary bg-primary/5 ring-1 ring-primary/25"
                      : "border-border bg-card hover:border-foreground/25 hover:bg-muted/40",
                  )}
                >
                  {/* the tick at the end of the card shows the choice */}
                  <RadioGroupItem
                    id={`doc-type-${fileId}-${option.type}`}
                    value={option.type}
                    className="pointer-events-none absolute opacity-0"
                  />
                  <span
                    className={cn(
                      "mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg",
                      selected ? "bg-primary/12 text-primary" : "bg-muted text-muted-foreground",
                    )}
                    aria-hidden="true"
                  >
                    <Icon className="size-4" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-foreground text-sm leading-tight">{option.title}</span>
                      {isSuggested && (
                        <Badge variant="secondary" className="h-4.5 px-1.5 font-normal text-[10.5px]">
                          AI suggestion
                        </Badge>
                      )}
                      {isCurrent && (
                        <Badge
                          variant="outline"
                          className="h-4.5 border-emerald-500/35 bg-emerald-500/10 px-1.5 font-normal text-[10.5px] text-emerald-700 dark:text-emerald-300"
                        >
                          Current
                        </Badge>
                      )}
                    </span>
                    <span className="text-muted-foreground text-xs leading-relaxed">{option.description}</span>
                  </span>
                  <span
                    className={cn(
                      "mt-1 grid size-4.5 shrink-0 place-items-center rounded-full border transition-colors",
                      selected ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background",
                    )}
                    aria-hidden="true"
                  >
                    {selected && <Check className="size-3" />}
                  </span>
                </label>
              );
            })}
          </RadioGroup>

          {!papersEnabled && selectedType === "paper" && confirmedType !== "paper" && (
            <p className="text-muted-foreground text-xs leading-relaxed">
              Paper indexing is currently offline. Confirming saves your choice and queues indexing automatically when
              the service is back online.
            </p>
          )}

          {(confirmedType === "paper" || legacyIndexed) && selectedType === "other" && (
            <p className="text-muted-foreground text-xs leading-relaxed">
              Switching to Other document keeps the file and existing saved evidence, but removes it from selectable
              Explore papers.
            </p>
          )}

          {!canWrite && (
            <p className="text-muted-foreground text-xs leading-relaxed">
              You need edit access to confirm or change document types.
            </p>
          )}
        </div>
      )}

      <DialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center">
          {canWrite && !unsupported && !inProgress && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => void handleSuggest()}
              className="whitespace-nowrap text-muted-foreground hover:text-foreground"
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
                : activeClassification.status === "failed"
                  ? "Retry AI check"
                  : "Re-run AI check"}
            </Button>
          )}
        </div>
        <div className="flex items-center justify-end gap-2">
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onClose}>
            {canWrite && !unsupported ? "Cancel" : "Close"}
          </Button>
          {canWrite && !unsupported && (
            <Button
              type="button"
              size="sm"
              disabled={busy || !selectedType || isUnchanged}
              onClick={() => void handleConfirm()}
              className="whitespace-nowrap"
            >
              {confirmMutation.isPending ? <Spinner data-icon="inline-start" /> : <Check data-icon="inline-start" />}
              {confirmMutation.isPending ? "Saving…" : confirmLabel}
            </Button>
          )}
        </div>
      </DialogFooter>
    </>
  );
}

/**
 * Clear confirmation dialog trigger shared across the canonical Documents library, Preview modal,
 * and Explore's Sources picker. Keeps human confirmation independent of AI suggestion state
 * and mounts its query/mutation hooks only while open.
 */
export function DocumentClassificationDialog({
  projectId,
  fileId,
  filename,
  classification: initialClassification,
  canWrite,
  papersEnabled = true,
  badgeClassName,
  triggerLabel,
  open: controlledOpen,
  onOpenChange,
  hideTrigger = false,
}: {
  projectId: string;
  fileId: string;
  filename: string;
  classification?: DocumentClassification | null;
  canWrite: boolean;
  papersEnabled?: boolean;
  align?: "start" | "center" | "end";
  badgeClassName?: string;
  /** Optional pill button label (e.g. `"Review"`) rendered in place of the default classification badge. */
  triggerLabel?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) setLocalOpen(next);
    onOpenChange?.(next);
  };
  const [override, setOverride] = useState<DocumentClassification | null>(null);
  const displayClassification = override ?? initialClassification ?? null;
  const meta = getDocumentClassificationMeta(displayClassification);

  return (
    <>
      {!hideTrigger && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            setOpen(true);
          }}
          aria-label={`Review document type for ${filename}: ${meta.badgeLabel}`}
          className={cn(
            triggerLabel
              ? "inline-flex h-7 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-full border border-border/85 bg-background px-3 font-medium text-foreground text-xs outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/60"
              : "inline-flex shrink-0 cursor-pointer items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
            badgeClassName,
          )}
        >
          {triggerLabel ? triggerLabel : <DocumentClassificationBadge classification={displayClassification} />}
        </button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg" onClick={(event) => event.stopPropagation()}>
          {open && (
            <DocumentClassificationDialogBody
              projectId={projectId}
              fileId={fileId}
              filename={filename}
              initialClassification={displayClassification}
              canWrite={canWrite}
              papersEnabled={papersEnabled}
              onClassificationChange={setOverride}
              onClose={() => setOpen(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Backwards-compatible alias opening the clear document classification confirmation dialog. */
export const DocumentClassificationPopover = DocumentClassificationDialog;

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
  compact = false,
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
  /** Compact single-row layout for the Explore Sources popover (title + status subtitle + pill Review trigger). */
  compact?: boolean;
  onConfirm?: (fileId: string, type: DocumentClassificationType, filename: string) => Promise<void> | void;
  onSuggest?: (fileId: string, filename: string) => Promise<void> | void;
}) {
  const meta = getDocumentClassificationMeta(classification);
  const confirmedType = classification?.confirmed_type ?? null;
  const inProgress = isClassificationInProgress(classification);

  if (compact) {
    let statusLine = `${meta.suggestionLabel} · Needs review`;
    if (confirmedType === "other") {
      statusLine = "Other document";
    } else if (confirmedType === "paper") {
      statusLine = meta.inProgress ? "Research paper · Indexing…" : "Research paper";
    } else if (classification?.status === "failed") {
      statusLine = "Check failed · Needs review";
    }

    return (
      <div
        data-document-review-row="true"
        data-doc-classification-status={classification?.status ?? "not_requested"}
        data-doc-confirmed-type={confirmedType ?? "none"}
        className="flex min-w-0 items-center justify-between gap-2.5 rounded-xl px-2 py-1.5 transition-colors duration-150 hover:bg-muted/45"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span
            className="grid size-7 shrink-0 place-items-center rounded-lg bg-muted/65 text-muted-foreground"
            aria-hidden="true"
          >
            <FileText className="size-3.5" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="min-w-0 truncate font-medium text-[13px] text-foreground leading-tight" title={filename}>
              {displayFilename(filename)}
            </span>
            <span
              className={cn(
                "truncate text-[11px] leading-snug",
                classification?.status === "failed" ? "text-destructive" : "text-muted-foreground",
              )}
            >
              {statusLine}
            </span>
          </div>
        </div>
        <DocumentClassificationPopover
          projectId={projectId}
          fileId={fileId}
          filename={filename}
          classification={classification}
          canWrite={canWrite}
          papersEnabled={papersEnabled}
          triggerLabel={confirmedType === null ? "Review" : "Change"}
          align="end"
        />
      </div>
    );
  }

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
          {displayFilename(filename)}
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
          {checkError(classification.error) ?? "The type of this file could not be checked. Try again, or choose it."}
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
