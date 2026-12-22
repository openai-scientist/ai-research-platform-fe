"use client";

import { cn } from "cn";
import { AlertCircle, BookOpen, Check, Clock, CloudOff } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import type { PaperIndexItem } from "@/lib/api/services/fetch-papers";
import type { DocumentClassificationType } from "@/lib/api/services/fetch-project-files";

import { formatPaperProgress } from "../explore/_components/explore-papers";

export type DocumentPaperStatusState =
  | "offline"
  | "loading"
  | "awaiting"
  | "queued"
  | "parsing"
  | "embedding"
  | "searchable"
  | "profiling"
  | "profile-failed"
  | "ready"
  | "failed"
  | "deleting";

export type DocumentPaperStatusTone = "ready" | "working" | "pending" | "warn" | "error" | "muted";

export interface DocumentPaperStatusMeta {
  state: DocumentPaperStatusState;
  tone: DocumentPaperStatusTone;
  badgeLabel: string;
  inProgress: boolean;
  canRetry: boolean;
  canEditProfile: boolean;
  detailHeading: string | null;
  detailMessage: string | null;
}

function otherDocumentStatus(
  document: Pick<PaperIndexItem, "status" | "progress" | "error"> | null | undefined,
): DocumentPaperStatusMeta | null {
  if (!document || document.status === "deleting") return null;
  const base = { inProgress: false, canRetry: false, canEditProfile: false };
  if (document.status === "failed") {
    return {
      ...base,
      state: "failed",
      tone: "error",
      badgeLabel: "Index failed",
      canRetry: true,
      detailHeading: "Indexing failed",
      detailMessage: document.error?.trim() || "The document could not be indexed. Retry indexing to try again.",
    };
  }
  if (document.status === "queued" || document.status === "parsing" || document.status === "embedding") {
    return {
      ...base,
      state: document.status as "queued" | "parsing" | "embedding",
      tone: document.status === "queued" ? "muted" : "working",
      badgeLabel: document.status === "queued" ? "Queued" : "Indexing…",
      inProgress: true,
      detailHeading: "Indexing document",
      detailMessage: "The document is being prepared for search.",
    };
  }
  return {
    ...base,
    state: "searchable",
    tone: "ready",
    badgeLabel: "Searchable",
    detailHeading: "Document is indexed",
    detailMessage: "Explore can search this document.",
  };
}

/**
 * Derives truthful Document-side paper indexing and Research Profile status for a confirmed paper.
 * Returns `null` when the document is unconfirmed. A document confirmed as `"other"` has no research profile, so
 * only its search index is reported: a failed one with its reason, or that it can be searched.
 */
export function getDocumentPaperStatusMeta(input: {
  confirmedType: DocumentClassificationType | null | undefined;
  paper: Pick<PaperIndexItem, "status" | "progress" | "error" | "profile_error" | "chunk_count"> | null | undefined;
  papersEnabled: boolean;
  papersLoading?: boolean;
}): DocumentPaperStatusMeta | null {
  if (input.confirmedType === "other") return otherDocumentStatus(input.paper);
  if (input.confirmedType !== "paper") return null;

  if (!input.papersEnabled) {
    return {
      state: "offline",
      tone: "muted",
      badgeLabel: "Indexing offline",
      inProgress: false,
      canRetry: false,
      canEditProfile: false,
      detailHeading: "Paper indexing is offline",
      detailMessage:
        "This document is confirmed as a research paper. Indexing and research profile generation will start automatically when the Papers service is back online.",
    };
  }

  const { paper, papersLoading = false } = input;
  if (!paper) {
    if (papersLoading) {
      return {
        state: "loading",
        tone: "muted",
        badgeLabel: "Checking index…",
        inProgress: true,
        canRetry: false,
        canEditProfile: false,
        detailHeading: "Checking indexing status",
        detailMessage: "Loading paper indexing and research profile status for this document.",
      };
    }
    return {
      state: "awaiting",
      tone: "muted",
      badgeLabel: "Queued for index",
      inProgress: false,
      canRetry: true,
      canEditProfile: false,
      detailHeading: "Waiting for indexing job",
      detailMessage:
        "This document is confirmed as a research paper, but no indexing status has been reported yet. You can read the document or queue indexing now.",
    };
  }

  const profileError = paper.profile_error?.trim() || null;
  const indexError = paper.error?.trim() || null;

  switch (paper.status) {
    case "ready":
      return {
        state: "ready",
        tone: "ready",
        badgeLabel: "Research profile",
        inProgress: false,
        canRetry: Boolean(profileError),
        canEditProfile: true,
        detailHeading: null,
        detailMessage: null,
      };
    case "profiling":
      return {
        state: "profiling",
        tone: "working",
        badgeLabel: "Profiling…",
        inProgress: true,
        canRetry: false,
        canEditProfile: true,
        detailHeading: "Generating research profile",
        detailMessage:
          "This paper is indexed and already searchable in Explore. Its structured research profile is being generated.",
      };
    case "searchable":
      if (profileError) {
        return {
          state: "profile-failed",
          tone: "warn",
          badgeLabel: "Profile failed",
          inProgress: false,
          canRetry: true,
          canEditProfile: true,
          detailHeading: "Profile generation failed",
          detailMessage: `Profile generation failed: ${profileError}. The paper remains searchable in Explore.`,
        };
      }
      return {
        state: "searchable",
        tone: "pending",
        badgeLabel: "Profile pending",
        inProgress: true,
        canRetry: false,
        canEditProfile: true,
        detailHeading: "Profile pending",
        detailMessage:
          "This paper is indexed and already searchable in Explore. Its structured research profile is queued.",
      };
    case "queued":
      return {
        state: "queued",
        tone: "muted",
        badgeLabel: "Queued",
        inProgress: true,
        canRetry: false,
        canEditProfile: false,
        detailHeading: "Queued for indexing",
        detailMessage: "Waiting for the indexing worker to parse this paper and build its research profile.",
      };
    case "parsing": {
      const pct = formatPaperProgress(paper.progress);
      return {
        state: "parsing",
        tone: "working",
        badgeLabel: indexError ? "Parsing · retrying" : pct !== null ? `Parsing ${pct}%` : "Parsing…",
        inProgress: true,
        canRetry: false,
        canEditProfile: false,
        detailHeading: pct !== null ? `Parsing paper (${pct}%)` : "Parsing paper",
        detailMessage: indexError
          ? "The indexing service reported an issue and will retry. Check back for an updated status."
          : "Extracting document structure and text before generating embeddings and the research profile.",
      };
    }
    case "embedding": {
      const pct = formatPaperProgress(paper.progress);
      return {
        state: "embedding",
        tone: "working",
        badgeLabel: indexError ? "Embedding · retrying" : pct !== null ? `Embedding ${pct}%` : "Embedding…",
        inProgress: true,
        canRetry: false,
        canEditProfile: false,
        detailHeading: pct !== null ? `Embedding paper (${pct}%)` : "Embedding paper",
        detailMessage: indexError
          ? "The indexing service reported an issue and will retry. Check back for an updated status."
          : "Building search vectors for this paper. Research profile generation starts after indexing.",
      };
    }
    case "failed":
      return {
        state: "failed",
        tone: "error",
        badgeLabel: "Index failed",
        inProgress: false,
        canRetry: true,
        canEditProfile: false,
        detailHeading: "Paper indexing failed",
        detailMessage:
          indexError ??
          "Indexing could not finish for this research paper. Retry indexing to parse the document and build its profile.",
      };
    case "deleting":
      return {
        state: "deleting",
        tone: "muted",
        badgeLabel: "Removing index",
        inProgress: false,
        canRetry: false,
        canEditProfile: false,
        detailHeading: "Removing paper index",
        detailMessage: "The search index is being removed while keeping the underlying document in Documents.",
      };
    default:
      return {
        state: "queued",
        tone: "muted",
        badgeLabel: String(paper.status || "Queued"),
        inProgress: false,
        canRetry: false,
        canEditProfile: false,
        detailHeading: `Paper status: ${String(paper.status || "Queued")}`,
        detailMessage: "Check back shortly or open the document directly.",
      };
  }
}

const PAPER_STATUS_TONE_CLASS: Record<DocumentPaperStatusTone, string> = {
  ready:
    "border-violet-500/35 bg-violet-500/10 text-violet-700 hover:bg-violet-500/15 dark:border-violet-400/35 dark:bg-violet-500/15 dark:text-violet-300 dark:hover:bg-violet-500/20",
  working:
    "border-sky-500/35 bg-sky-500/10 text-sky-700 hover:bg-sky-500/15 dark:border-sky-400/35 dark:bg-sky-500/15 dark:text-sky-300 dark:hover:bg-sky-500/20",
  pending:
    "border-violet-500/30 bg-violet-500/8 text-violet-700 hover:bg-violet-500/14 dark:border-violet-400/30 dark:bg-violet-500/12 dark:text-violet-300 dark:hover:bg-violet-500/18",
  warn: "border-amber-500/40 bg-amber-500/10 text-amber-800 hover:bg-amber-500/15 dark:text-amber-300 dark:hover:bg-amber-500/20",
  error:
    "border-destructive/40 bg-destructive/10 text-destructive hover:bg-destructive/15 dark:border-destructive/50 dark:bg-destructive/15",
  muted: "border-border/80 bg-muted/45 text-muted-foreground hover:bg-muted hover:text-foreground",
};

function PaperStatusIcon({ meta }: { meta: DocumentPaperStatusMeta }) {
  if (meta.state === "offline") {
    return <CloudOff className="size-2.5 shrink-0" aria-hidden="true" />;
  }
  if (meta.inProgress) {
    return <Spinner className="size-2.5 shrink-0" aria-hidden="true" />;
  }
  if (meta.tone === "ready") {
    return <BookOpen className="size-2.5 shrink-0" aria-hidden="true" />;
  }
  if (meta.tone === "warn" || meta.tone === "error") {
    return <AlertCircle className="size-2.5 shrink-0" aria-hidden="true" />;
  }
  return <Clock className="size-2.5 shrink-0" aria-hidden="true" />;
}

export type PaperPipelineStageState = "done" | "active" | "pending" | "failed";

export interface PaperPipelineStageItem {
  id: "parse" | "embed" | "profile" | "ready";
  label: string;
  state: PaperPipelineStageState;
}

/**
 * Maps real backend `PaperIndexItem.status` and `profile_error` onto the 4-stage indexing pipeline.
 * Never fabricates percentages or stages when the backend status is unknown or offline.
 */
export function getPaperPipelineStages(
  paper: Pick<PaperIndexItem, "status" | "profile_error"> | null | undefined,
): PaperPipelineStageItem[] | null {
  if (!paper) return null;
  const hasProfileError = Boolean(paper.profile_error?.trim());
  switch (paper.status) {
    case "queued":
      return [
        { id: "parse", label: "Parse", state: "pending" },
        { id: "embed", label: "Embed", state: "pending" },
        { id: "profile", label: "Profile", state: "pending" },
        { id: "ready", label: "Ready", state: "pending" },
      ];
    case "parsing":
      return [
        { id: "parse", label: "Parse", state: "active" },
        { id: "embed", label: "Embed", state: "pending" },
        { id: "profile", label: "Profile", state: "pending" },
        { id: "ready", label: "Ready", state: "pending" },
      ];
    case "embedding":
      return [
        { id: "parse", label: "Parse", state: "done" },
        { id: "embed", label: "Embed", state: "active" },
        { id: "profile", label: "Profile", state: "pending" },
        { id: "ready", label: "Ready", state: "pending" },
      ];
    case "searchable":
      return [
        { id: "parse", label: "Parse", state: "done" },
        { id: "embed", label: "Embed", state: "done" },
        { id: "profile", label: "Profile", state: hasProfileError ? "failed" : "active" },
        { id: "ready", label: "Ready", state: "pending" },
      ];
    case "profiling":
      return [
        { id: "parse", label: "Parse", state: "done" },
        { id: "embed", label: "Embed", state: "done" },
        { id: "profile", label: "Profile", state: "active" },
        { id: "ready", label: "Ready", state: "pending" },
      ];
    case "ready":
      return [
        { id: "parse", label: "Parse", state: "done" },
        { id: "embed", label: "Embed", state: "done" },
        { id: "profile", label: "Profile", state: hasProfileError ? "failed" : "done" },
        { id: "ready", label: "Ready", state: "done" },
      ];
    case "failed":
      return [
        { id: "parse", label: "Parse", state: "failed" },
        { id: "embed", label: "Embed", state: "pending" },
        { id: "profile", label: "Profile", state: "pending" },
        { id: "ready", label: "Ready", state: "pending" },
      ];
    default:
      return null;
  }
}

/** Compact honest pipeline strip showing actual backend paper indexing/embedding stages and measured % only when present. */
export function DocumentPaperPipelineStrip({
  paper,
  className,
}: {
  paper: Pick<PaperIndexItem, "status" | "progress" | "profile_error" | "chunk_count"> | null | undefined;
  className?: string;
}) {
  const stages = getPaperPipelineStages(paper);
  if (!stages) return null;
  const measuredPct =
    paper && (paper.status === "parsing" || paper.status === "embedding") ? formatPaperProgress(paper.progress) : null;
  const isActiveStage = stages.some((stage) => stage.state === "active");

  return (
    <div data-slot="paper-pipeline-strip" className={cn("flex flex-col gap-2", className)}>
      <ol className="flex flex-wrap items-center gap-1.5" aria-label="Paper indexing stages">
        {stages.map((stage) => (
          <li
            key={stage.id}
            data-pipeline-stage={stage.id}
            data-pipeline-state={stage.state}
            className={cn(
              "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px]",
              stage.state === "done" &&
                "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
              stage.state === "active" && "border-sky-500/35 bg-sky-500/10 font-medium text-sky-700 dark:text-sky-300",
              stage.state === "failed" && "border-destructive/35 bg-destructive/10 text-destructive",
              stage.state === "pending" && "border-border/70 bg-background/60 text-muted-foreground",
            )}
          >
            {stage.state === "done" && <Check className="size-2.5 shrink-0" aria-hidden="true" />}
            {stage.state === "active" && <Spinner className="size-2.5 shrink-0" aria-hidden="true" />}
            {stage.state === "failed" && <AlertCircle className="size-2.5 shrink-0" aria-hidden="true" />}
            <span>{stage.label}</span>
          </li>
        ))}
      </ol>

      {isActiveStage && (
        <div
          data-pipeline-progress={measuredPct !== null ? "determinate" : "indeterminate"}
          className="h-1 w-full overflow-hidden rounded-full bg-muted"
        >
          {measuredPct !== null ? (
            <div
              className="h-full rounded-full bg-sky-500 transition-[width] duration-200 ease-out motion-reduce:transition-none dark:bg-sky-400"
              style={{ width: `${Math.min(100, measuredPct)}%` }}
            />
          ) : (
            <div className="h-full w-1/3 animate-pulse rounded-full bg-sky-500/75 motion-reduce:animate-none dark:bg-sky-400/75" />
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Compact clickable pill shown beside the classification badge on confirmed research papers in Documents.
 * Clearly separates indexing/profile lifecycle from document type confirmation and opens the Research Profile view.
 */
export function DocumentPaperStatusButton({
  filename,
  confirmedType,
  paper,
  papersEnabled,
  papersLoading = false,
  onOpenProfile,
  className,
}: {
  filename: string;
  confirmedType: DocumentClassificationType | null | undefined;
  paper: PaperIndexItem | null | undefined;
  papersEnabled: boolean;
  papersLoading?: boolean;
  onOpenProfile: (trigger: HTMLElement | null) => void;
  className?: string;
}) {
  const meta = getDocumentPaperStatusMeta({ confirmedType, paper, papersEnabled, papersLoading });
  if (!meta) return null;

  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onOpenProfile(event.currentTarget);
      }}
      aria-label={`Open ${confirmedType === "paper" ? "research profile for " : ""}${filename}: ${meta.badgeLabel}`}
      title={
        confirmedType === "paper"
          ? (meta.detailHeading ?? "Open research profile")
          : [meta.detailHeading, meta.detailMessage].filter(Boolean).join(": ")
      }
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
        className,
      )}
    >
      <Badge
        variant="outline"
        data-doc-paper-status={meta.state}
        className={cn(
          "h-5 gap-1 whitespace-nowrap px-1.5 font-normal text-[10.5px] transition-colors",
          PAPER_STATUS_TONE_CLASS[meta.tone],
        )}
      >
        <PaperStatusIcon meta={meta} />
        <span>{meta.badgeLabel}</span>
      </Badge>
    </button>
  );
}
