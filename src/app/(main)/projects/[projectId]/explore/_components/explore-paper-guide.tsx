"use client";

import { type FormEvent, useEffect, useState } from "react";

import { cn } from "cn";
import { AlertCircle, BookOpen, Check, Clock, CloudOff, FileText, Pencil, RotateCcw, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import type {
  PaperIndexItem,
  PaperProfile,
  PaperProfileRecord,
  UpdatePaperProfileInput,
} from "@/lib/api/services/fetch-papers";

import {
  DocumentPaperPipelineStrip,
  type DocumentPaperStatusMeta,
  getDocumentPaperStatusMeta,
} from "../../_components/document-paper-profile-status";
import { getPaperStatusMeta } from "./explore-papers";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

function splitCommaList(raw: string): string[] {
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function splitLinesList(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function buildEffectiveProfile(
  profileRecord: PaperProfileRecord | null | undefined,
  paper: PaperIndexItem | null | undefined,
): PaperProfile | null {
  if (profileRecord?.profile) return profileRecord.profile;
  const preview = paper?.profile_preview;
  if (!preview) return null;
  const hasAnyPreviewField = Boolean(
    preview.title?.trim() ||
      preview.field?.trim() ||
      preview.paper_type?.trim() ||
      preview.summary?.trim() ||
      preview.topics.length > 0 ||
      preview.authors.length > 0 ||
      preview.year !== null,
  );
  if (!hasAnyPreviewField) return null;
  return {
    title: preview.title,
    authors: preview.authors,
    year: preview.year,
    field: preview.field,
    topics: preview.topics,
    paper_type: preview.paper_type,
    research_questions: [],
    methods: [],
    datasets: [],
    key_findings: [],
    limitations: [],
    style: null,
    summary: preview.summary,
    keywords: [],
  };
}

function hasAnyProfileContent(profile: PaperProfile | null): boolean {
  if (!profile) return false;
  return Boolean(
    profile.summary?.trim() ||
      profile.field?.trim() ||
      profile.paper_type?.trim() ||
      profile.year !== null ||
      profile.authors.length > 0 ||
      profile.topics.length > 0 ||
      profile.research_questions.length > 0 ||
      profile.methods.length > 0 ||
      profile.datasets.length > 0 ||
      profile.key_findings.length > 0 ||
      profile.limitations.length > 0 ||
      profile.keywords.length > 0,
  );
}

interface ProfileEditFormState {
  summary: string;
  field: string;
  paperType: string;
  year: string;
  topics: string;
  methods: string;
  datasets: string;
  limitations: string;
}

function profileToFormState(profile: PaperProfile | null): ProfileEditFormState {
  return {
    summary: profile?.summary ?? "",
    field: profile?.field ?? "",
    paperType: profile?.paper_type ?? "",
    year: profile?.year !== null && profile?.year !== undefined ? String(profile.year) : "",
    topics: (profile?.topics ?? []).join(", "),
    methods: (profile?.methods ?? []).join(", "),
    datasets: (profile?.datasets ?? []).join(", "),
    limitations: (profile?.limitations ?? []).join("\n"),
  };
}

function renderPreIndexStatusIcon(meta: DocumentPaperStatusMeta) {
  if (meta.state === "offline") {
    return <CloudOff className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
  }
  if (meta.inProgress) {
    return <Spinner className="mt-0.5 size-3.5 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />;
  }
  if (meta.tone === "error") {
    return <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />;
  }
  return <Clock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />;
}

function getPreIndexCardToneClass(tone: DocumentPaperStatusMeta["tone"]): string {
  if (tone === "error") return "bg-destructive/8 text-destructive ring-destructive/30";
  if (tone === "working") return "bg-sky-500/8 text-foreground ring-sky-500/25 dark:bg-sky-500/10";
  return "bg-muted/45 text-foreground ring-border/75";
}

function getRetryIndexingLabel(reindexing: boolean, state: DocumentPaperStatusMeta["state"]): string {
  if (reindexing) return "Queueing…";
  if (state === "awaiting") return "Queue indexing";
  return "Retry indexing";
}

/**
 * Source guide card rendered inside the Paper detail panel:
 * - Shows structured research profile (summary, field, paper type, topics, methods, datasets,
 *   key findings with clickable page links into the PDF viewer, limitations).
 * - Handles empty fields, pending profile (`searchable`/`profiling`), and `profile_error` gracefully.
 * - Supports inline profile editing (`PATCH /projects/{p}/papers/{project_file_id}/profile`).
 */
export function ExplorePaperGuide({
  paper,
  title,
  profileRecord,
  loading,
  saving = false,
  canEdit,
  openDocumentLabel = "Open PDF",
  emptyTitle = "No source guide yet",
  papersEnabled = true,
  papersLoading = false,
  reindexing = false,
  onOpenPage,
  onOpenPdf,
  onSaveProfile,
  onRetryIndexing,
}: {
  paper: PaperIndexItem | null;
  title: string;
  profileRecord: PaperProfileRecord | null | undefined;
  loading: boolean;
  saving?: boolean;
  canEdit: boolean;
  openDocumentLabel?: string;
  emptyTitle?: string;
  papersEnabled?: boolean;
  papersLoading?: boolean;
  reindexing?: boolean;
  onOpenPage: (page: number) => void;
  onOpenPdf: () => void;
  onSaveProfile?: (patch: UpdatePaperProfileInput) => Promise<void> | void;
  onRetryIndexing?: () => Promise<void> | void;
}) {
  const effectiveProfile = buildEffectiveProfile(profileRecord, paper);
  const statusMeta = paper ? getPaperStatusMeta(paper) : null;
  const profilePending = Boolean(statusMeta?.profilePending);
  const profileFailed = Boolean(statusMeta?.profileFailed);
  const docStatusMeta = getDocumentPaperStatusMeta({
    confirmedType: "paper",
    paper,
    papersEnabled,
    papersLoading,
  });
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<ProfileEditFormState>(() => profileToFormState(effectiveProfile));

  // Reset edit mode when switching to a different paper.
  const paperKey = paper?.project_file_id ?? title;
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset edit state only when active paper changes
  useEffect(() => {
    setEditing(false);
  }, [paperKey]);

  const startEditing = () => {
    setForm(profileToFormState(effectiveProfile));
    setEditing(true);
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (!onSaveProfile || saving) return;
    const trimmedYear = form.year.trim();
    const parsedYear = trimmedYear ? Number.parseInt(trimmedYear, 10) : null;
    const patch: UpdatePaperProfileInput = {
      summary: form.summary.trim() || null,
      field: form.field.trim() || null,
      paper_type: form.paperType.trim() || null,
      year: parsedYear !== null && Number.isFinite(parsedYear) ? parsedYear : null,
      topics: splitCommaList(form.topics),
      methods: splitCommaList(form.methods),
      datasets: splitCommaList(form.datasets),
      limitations: splitLinesList(form.limitations),
    };
    await onSaveProfile(patch);
    setEditing(false);
  };

  const hasContent = hasAnyProfileContent(effectiveProfile);
  const canEditProfile = Boolean(
    canEdit &&
      onSaveProfile &&
      !editing &&
      (hasContent || Boolean(profileRecord) || docStatusMeta?.canEditProfile === true),
  );
  const isPreIndexStatus = Boolean(
    docStatusMeta &&
      (docStatusMeta.state === "offline" ||
        docStatusMeta.state === "loading" ||
        docStatusMeta.state === "awaiting" ||
        docStatusMeta.state === "queued" ||
        docStatusMeta.state === "parsing" ||
        docStatusMeta.state === "embedding" ||
        docStatusMeta.state === "failed" ||
        docStatusMeta.state === "deleting"),
  );
  const displayTitle = effectiveProfile?.title?.trim() || title;
  const authorsLine =
    effectiveProfile && effectiveProfile.authors.length > 0 ? effectiveProfile.authors.join(", ") : null;

  const hasMetaBadges = Boolean(
    effectiveProfile?.field ?? effectiveProfile?.paper_type ?? effectiveProfile?.year ?? profileRecord?.edited_by,
  );

  return (
    <div
      data-paper-guide="true"
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden overscroll-contain p-4"
    >
      {/* Header */}
      <div className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h3 className="font-semibold text-foreground text-sm leading-snug">{displayTitle}</h3>
            {authorsLine && <p className="text-muted-foreground text-xs leading-snug">{authorsLine}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {canEditProfile && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={startEditing}
                className="h-7 whitespace-nowrap"
              >
                <Pencil data-icon="inline-start" />
                Edit
              </Button>
            )}
            <Button type="button" size="xs" variant="secondary" onClick={onOpenPdf} className="h-7 whitespace-nowrap">
              <FileText data-icon="inline-start" />
              {openDocumentLabel}
            </Button>
          </div>
        </div>

        {hasMetaBadges && (
          <div className="flex flex-wrap items-center gap-1.5">
            {effectiveProfile?.field && (
              <Badge variant="secondary" className="h-5 px-2 font-normal text-[11px]">
                {effectiveProfile.field}
              </Badge>
            )}
            {effectiveProfile?.paper_type && (
              <Badge variant="outline" className="h-5 px-2 font-normal text-[11px] capitalize">
                {effectiveProfile.paper_type}
              </Badge>
            )}
            {effectiveProfile?.year && (
              <Badge variant="outline" className="h-5 px-2 font-mono font-normal text-[11px] tabular-nums">
                {effectiveProfile.year}
              </Badge>
            )}
            {profileRecord?.edited_by && (
              <Badge variant="outline" className="h-5 px-2 font-normal text-[10.5px] text-muted-foreground">
                Edited
              </Badge>
            )}
          </div>
        )}
      </div>

      {/* Honest indexing / offline / failed status card before searchable/ready */}
      {isPreIndexStatus && docStatusMeta && !editing && (
        <div
          role="status"
          data-paper-guide-status={docStatusMeta.state}
          className={cn(
            "flex flex-col gap-2.5 rounded-xl px-3.5 py-3 text-xs ring-1",
            getPreIndexCardToneClass(docStatusMeta.tone),
          )}
        >
          <div className="flex items-start gap-2.5">
            {renderPreIndexStatusIcon(docStatusMeta)}
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              {docStatusMeta.detailHeading && (
                <span className="font-medium leading-snug">{docStatusMeta.detailHeading}</span>
              )}
              {docStatusMeta.detailMessage && (
                <p
                  className={cn(
                    "leading-relaxed",
                    docStatusMeta.tone === "error" ? "text-destructive/90" : "text-muted-foreground",
                  )}
                >
                  {docStatusMeta.detailMessage}
                </p>
              )}
              {typeof paper?.chunk_count === "number" && paper.chunk_count > 0 && (
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {paper.chunk_count} indexed {paper.chunk_count === 1 ? "chunk" : "chunks"}
                </span>
              )}
            </div>
          </div>

          {paper && <DocumentPaperPipelineStrip paper={paper} className="pl-6" />}

          {docStatusMeta.canRetry && papersEnabled && (
            <div className="flex flex-wrap items-center gap-2 pl-6">
              {canEdit && onRetryIndexing ? (
                <Button
                  type="button"
                  size="xs"
                  variant={docStatusMeta.tone === "error" ? "outline" : "secondary"}
                  disabled={reindexing}
                  onClick={() => void onRetryIndexing()}
                  className="h-7 whitespace-nowrap text-xs"
                >
                  {reindexing ? <Spinner data-icon="inline-start" /> : <RotateCcw data-icon="inline-start" />}
                  {getRetryIndexingLabel(reindexing, docStatusMeta.state)}
                </Button>
              ) : (
                <span className="text-[11px] text-muted-foreground">You need edit access to retry paper indexing.</span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Pending / profile-failed notices (Amendment F1) */}
      {!isPreIndexStatus && profilePending && !hasContent && !editing && (
        <div
          role="status"
          data-paper-guide-status={docStatusMeta?.state ?? "profiling"}
          className="flex flex-col gap-2 rounded-lg bg-muted/40 px-3 py-2.5 text-muted-foreground text-xs ring-1 ring-border/70"
        >
          <div className="flex items-center gap-2">
            <Spinner className="size-3.5 shrink-0" />
            <span>Profile pending — you can already search this paper in Explore or read the document.</span>
          </div>
          {paper && <DocumentPaperPipelineStrip paper={paper} />}
        </div>
      )}

      {!isPreIndexStatus && profileFailed && !editing && (
        <div
          role="note"
          data-paper-guide-status="profile-failed"
          className="flex flex-col gap-2 rounded-lg bg-amber-500/10 px-3 py-2.5 text-amber-800 text-xs ring-1 ring-amber-500/30 dark:text-amber-300"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>
              Profile generation failed{paper?.profile_error ? `: ${paper.profile_error}` : ""}. The paper remains
              searchable.
            </span>
          </div>
          {papersEnabled && (
            <div className="flex flex-wrap items-center gap-2 pl-5.5">
              {canEdit && onRetryIndexing ? (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={reindexing}
                  onClick={() => void onRetryIndexing()}
                  className="h-7 whitespace-nowrap border-amber-500/40 bg-background/80 text-xs hover:bg-background"
                >
                  {reindexing ? <Spinner data-icon="inline-start" /> : <RotateCcw data-icon="inline-start" />}
                  {reindexing ? "Queueing…" : "Retry profile"}
                </Button>
              ) : (
                <span className="text-[11px] opacity-85">You need edit access to retry profile generation.</span>
              )}
            </div>
          )}
        </div>
      )}

      {loading && !hasContent && !editing && !isPreIndexStatus && (
        <div role="status" aria-label="Loading source guide" className="flex flex-col gap-3">
          <Skeleton className="h-16 w-full rounded-lg" />
          <div className="flex flex-wrap gap-1.5">
            <Skeleton className="h-5 w-20 rounded-full" />
            <Skeleton className="h-5 w-24 rounded-full" />
            <Skeleton className="h-5 w-16 rounded-full" />
          </div>
          <Skeleton className="h-24 w-full rounded-lg" />
        </div>
      )}

      {editing && (
        <form onSubmit={(event) => void handleSave(event)} className="flex flex-col gap-4">
          <FieldGroup className="gap-3.5">
            <Field>
              <FieldLabel htmlFor="paper-guide-summary">Summary</FieldLabel>
              <Textarea
                id="paper-guide-summary"
                rows={4}
                value={form.summary}
                onChange={(event) => setForm((prev) => ({ ...prev, summary: event.target.value }))}
                placeholder="Short summary of the paper…"
                className="text-xs"
              />
            </Field>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field>
                <FieldLabel htmlFor="paper-guide-field">Field</FieldLabel>
                <Input
                  id="paper-guide-field"
                  value={form.field}
                  onChange={(event) => setForm((prev) => ({ ...prev, field: event.target.value }))}
                  placeholder="e.g. NLP"
                  className="h-8 text-xs"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="paper-guide-type">Paper type</FieldLabel>
                <Input
                  id="paper-guide-type"
                  value={form.paperType}
                  onChange={(event) => setForm((prev) => ({ ...prev, paperType: event.target.value }))}
                  placeholder="e.g. empirical"
                  className="h-8 text-xs"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="paper-guide-year">Year</FieldLabel>
                <Input
                  id="paper-guide-year"
                  inputMode="numeric"
                  value={form.year}
                  onChange={(event) => setForm((prev) => ({ ...prev, year: event.target.value }))}
                  placeholder="2020"
                  className="h-8 font-mono text-xs tabular-nums"
                />
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor="paper-guide-topics">Topics (comma-separated)</FieldLabel>
              <Input
                id="paper-guide-topics"
                value={form.topics}
                onChange={(event) => setForm((prev) => ({ ...prev, topics: event.target.value }))}
                placeholder="open-domain QA, dense retrieval"
                className="h-8 text-xs"
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="paper-guide-methods">Methods (comma-separated)</FieldLabel>
              <Input
                id="paper-guide-methods"
                value={form.methods}
                onChange={(event) => setForm((prev) => ({ ...prev, methods: event.target.value }))}
                placeholder="BERT dual encoder, in-batch negatives"
                className="h-8 text-xs"
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="paper-guide-datasets">Datasets (comma-separated)</FieldLabel>
              <Input
                id="paper-guide-datasets"
                value={form.datasets}
                onChange={(event) => setForm((prev) => ({ ...prev, datasets: event.target.value }))}
                placeholder="Natural Questions, TriviaQA"
                className="h-8 text-xs"
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="paper-guide-limitations">Limitations (one per line)</FieldLabel>
              <Textarea
                id="paper-guide-limitations"
                rows={3}
                value={form.limitations}
                onChange={(event) => setForm((prev) => ({ ...prev, limitations: event.target.value }))}
                placeholder="List limitations…"
                className="text-xs"
              />
            </Field>
          </FieldGroup>

          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={saving}
              onClick={() => setEditing(false)}
              className="h-8 text-xs"
            >
              <X data-icon="inline-start" />
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={saving} className="h-8 text-xs">
              {saving ? <Spinner data-icon="inline-start" /> : <Check data-icon="inline-start" />}
              {saving ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
      )}

      {!loading && !editing && !hasContent && !isPreIndexStatus && !profilePending && (
        <Empty className="border-0 bg-muted/25 py-8">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <BookOpen />
            </EmptyMedia>
            <EmptyTitle className="text-sm">{emptyTitle}</EmptyTitle>
            <EmptyDescription className="text-xs">
              {canEditProfile
                ? "A structured research profile has not been generated for this document yet. You can open the document or add notes manually."
                : "A structured research profile has not been generated for this document yet. You can still read the document."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {!editing && hasContent && (
        <div className="flex flex-col gap-4">
          {effectiveProfile?.summary?.trim() && (
            <section aria-label="Summary" className="flex flex-col gap-1.5">
              <h4 className="font-medium text-muted-foreground text-xs">Summary</h4>
              <p className="text-foreground/95 text-xs leading-relaxed">{effectiveProfile.summary.trim()}</p>
            </section>
          )}

          {effectiveProfile && effectiveProfile.topics.length > 0 && (
            <section aria-label="Topics" className="flex flex-col gap-1.5">
              <h4 className="font-medium text-muted-foreground text-xs">Topics</h4>
              <div className="flex flex-wrap gap-1.5">
                {effectiveProfile.topics.map((topic) => (
                  <Badge key={topic} variant="secondary" className="font-normal text-[11px]">
                    {topic}
                  </Badge>
                ))}
              </div>
            </section>
          )}

          {effectiveProfile && effectiveProfile.research_questions.length > 0 && (
            <section aria-label="Research questions" className="flex flex-col gap-1.5">
              <h4 className="font-medium text-muted-foreground text-xs">Research questions</h4>
              <ul className="flex list-disc flex-col gap-1 pl-4 text-foreground/90 text-xs leading-relaxed">
                {effectiveProfile.research_questions.map((question) => (
                  <li key={question}>{question}</li>
                ))}
              </ul>
            </section>
          )}

          {effectiveProfile && effectiveProfile.methods.length > 0 && (
            <section aria-label="Methods" className="flex flex-col gap-1.5">
              <h4 className="font-medium text-muted-foreground text-xs">Methods</h4>
              <div className="flex flex-wrap gap-1.5">
                {effectiveProfile.methods.map((method) => (
                  <Badge key={method} variant="outline" className="font-normal text-[11px]">
                    {method}
                  </Badge>
                ))}
              </div>
            </section>
          )}

          {effectiveProfile && effectiveProfile.datasets.length > 0 && (
            <section aria-label="Datasets" className="flex flex-col gap-1.5">
              <h4 className="font-medium text-muted-foreground text-xs">Datasets</h4>
              <div className="flex flex-wrap gap-1.5">
                {effectiveProfile.datasets.map((dataset) => (
                  <Badge key={dataset} variant="outline" className="font-normal text-[11px]">
                    {dataset}
                  </Badge>
                ))}
              </div>
            </section>
          )}

          {effectiveProfile && effectiveProfile.key_findings.length > 0 && (
            <section aria-label="Key findings" className="flex flex-col gap-1.5">
              <h4 className="font-medium text-muted-foreground text-xs">Key findings</h4>
              <ul className="flex flex-col gap-1.5">
                {effectiveProfile.key_findings.map((finding, idx) => (
                  <li
                    // biome-ignore lint/suspicious/noArrayIndexKey: static findings list
                    key={`${finding.text}-${idx}`}
                    className="flex items-start justify-between gap-2 rounded-xl border border-border/65 bg-background/85 px-3 py-2 text-xs"
                  >
                    <span className="min-w-0 flex-1 text-foreground/95 leading-relaxed">{finding.text}</span>
                    {finding.page !== null && (
                      <button
                        type="button"
                        onClick={() => onOpenPage(finding.page as number)}
                        className={cn(
                          "shrink-0 cursor-pointer rounded-md bg-primary/10 px-1.5 py-0.5 font-medium font-mono text-[10.5px] text-primary tabular-nums transition-colors hover:bg-primary/18",
                          FOCUS,
                        )}
                      >
                        p. {finding.page}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {effectiveProfile && effectiveProfile.limitations.length > 0 && (
            <>
              <Separator className="bg-border/55" />
              <section aria-label="Limitations" className="flex flex-col gap-1.5">
                <h4 className="font-medium text-muted-foreground text-xs">Limitations</h4>
                <ul className="flex list-disc flex-col gap-1 pl-4 text-muted-foreground text-xs leading-relaxed">
                  {effectiveProfile.limitations.map((limitation) => (
                    <li key={limitation}>{limitation}</li>
                  ))}
                </ul>
              </section>
            </>
          )}

          {effectiveProfile && effectiveProfile.keywords.length > 0 && (
            <section aria-label="Keywords" className="flex flex-wrap items-center gap-1 pt-1">
              {effectiveProfile.keywords.map((keyword) => (
                <span
                  key={keyword}
                  className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground"
                >
                  {keyword}
                </span>
              ))}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
