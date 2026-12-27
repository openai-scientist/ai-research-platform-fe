"use client";

import { useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { FileText, FolderOpen, Quote, Upload } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { useApiQuery } from "@/hooks/use-api";
import { isDataRunMismatch, useDataRunScope } from "@/hooks/use-data-run-scope";
import { dswCritiqueKey, invalidateDswWorkspace } from "@/hooks/use-dsw-workflow";
import { useProjectDocumentsQuery } from "@/hooks/use-project-files-query";
import {
  type CleanVersionItem,
  type CoverageCard,
  type DataContextItem,
  type DataHandoffDocument,
  type DataProgressResponse,
  type DictionaryResponse,
  dswDictionaryContextDocuments,
  dswFindingsCoverageCardsCritique,
  type EdaItem,
  type EdaStoryResult,
  type FindingItem,
  type OutcomeViewResponse,
} from "@/lib/api/services/dsw";
import { fetchProjectFiles, type ProjectFileItem } from "@/lib/api/services/fetch-project-files";

import { plainDomain } from "../../question-studio/plain-copy";
import type { StudioInlineError } from "../data-studio-errors";
import { StudioErrorAlert } from "../studio-error-alert";
import { dswTone } from "../studio-tone";
import { CoveragePanel } from "../workflow/phase-4-diagnose/coverage-panel";
import { CritiquePanel } from "../workflow/phase-4-diagnose/critique-panel";
import { formatFindingKind } from "../workflow/phase-4-diagnose/diagnose-model";
import { EdaChartRenderer } from "../workflow/phase-6-eda/eda-chart-renderer";
import { FeaturesPatternsPanel } from "../workflow/phase-6-eda/features-patterns-panel";
import { ComparePanel } from "../workflow/phase-7-verify/compare-panel";
import { describeDswError } from "../workflow/workflow-errors";
import { PublishVersionDialogBody } from "./publish-version-dialog-body";

export type ActiveSheetInspector =
  | { kind: "column_eda"; column: string }
  | { kind: "eda_features" }
  | { kind: "documents_context" }
  | { kind: "coverage_sorted" }
  | { kind: "verify_details" }
  | { kind: "compare_versions" }
  | { kind: "handoff_publish" }
  | null;

const ACCEPTED_DOC_TYPES = ".txt,.md,.markdown,.html,.htm,.pdf";
const READABLE_DOC = /\.(txt|md|markdown|html?|pdf)$/i;
const numFmt = new Intl.NumberFormat("en-US");

export function SheetInspectorDialog({
  inspector,
  onClose,
  projectId,
  workspaceId,
  datasetId,
  versionId,
  datasetName,
  canWrite,
  checked,
  progress,
  handoff,
  dictionary,
  context,
  findings,
  coverage,
  versions,
  edaStory,
  outcomeView,
  onRunEda,
  edaRunning,
}: {
  inspector: ActiveSheetInspector;
  onClose: () => void;
  projectId: string;
  workspaceId: string;
  datasetId: string | null | undefined;
  versionId: string | null | undefined;
  datasetName: string;
  canWrite: boolean;
  checked: boolean;
  progress: DataProgressResponse;
  handoff: DataHandoffDocument | undefined;
  dictionary: DictionaryResponse | undefined;
  context: DataContextItem | null | undefined;
  findings: readonly FindingItem[];
  coverage: CoverageCard | undefined;
  versions: readonly CleanVersionItem[];
  edaStory: EdaStoryResult | null;
  outcomeView: OutcomeViewResponse | null;
  onRunEda: () => void;
  edaRunning: boolean;
}) {
  const getDataRunId = useDataRunScope();
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<StudioInlineError | null>(null);

  const critiqueRun = getDataRunId(projectId, workspaceId);
  const critiqueQuery = useApiQuery(
    [...dswCritiqueKey(projectId, workspaceId), critiqueRun ?? "default"],
    async (signal) =>
      (await dswFindingsCoverageCardsCritique.getCritique(projectId, workspaceId, signal, critiqueRun)).data,
    {
      enabled: checked && inspector?.kind === "verify_details",
      silentErrorCodes: ["DATA_REFUSED", "NOT_SEALED", "DATASET_FILE_MISSING", "NOT_FOUND"],
      refetchOnWindowFocus: false,
    },
  );

  // Documents already in the project, so a data dictionary uploaded there is not uploaded again.
  const projectDocuments = useProjectDocumentsQuery(projectId, canWrite && inspector?.kind === "documents_context");
  const attachedHashes = new Set(dictionary?.documents.map((doc) => doc.file_sha256));
  const attachableDocuments = (projectDocuments.data ?? []).filter(
    (file) => READABLE_DOC.test(file.filename) && !attachedHashes.has(file.sha256),
  );

  const handleAttach = async (load: () => File | Promise<File>) => {
    if (!canWrite || uploading) return;
    setUploading(true);
    setUploadError(null);
    setUploadNotice(null);
    try {
      const file = await load();
      const res = await dswDictionaryContextDocuments.uploadDocument(
        projectId,
        workspaceId,
        file,
        undefined,
        getDataRunId(projectId, workspaceId),
      );
      setUploadNotice(`Attached "${res.data.name}" (${numFmt.format(res.data.characters)} characters indexed).`);
      await invalidateDswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      if (isDataRunMismatch(err)) return;
      setUploadError(describeDswError(err, { area: "documents", projectId, datasetId }));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const handleUploadDoc = (file: File | undefined) => {
    if (file) void handleAttach(() => file);
  };

  const handleAttachProjectDoc = (document: ProjectFileItem) =>
    void handleAttach(async () => {
      const { blob } = await fetchProjectFiles.download(projectId, document.id);
      return new File([blob], document.filename, { type: document.content_type });
    });

  if (!inspector) return null;

  let title = "";
  let description = "";
  if (inspector.kind === "column_eda") {
    title = `EDA · ${inspector.column}`;
    description = "Summary charts from the deterministic EDA engine. Never discloses raw source rows.";
  } else if (inspector.kind === "eda_features") {
    title = "Features & patterns";
    description = "Engineered features and exploration patterns recorded in the Study Record.";
  } else if (inspector.kind === "documents_context") {
    title = "Codebook & data context";
    description = "Source documents attached to this workspace and the settled data generation context.";
  } else if (inspector.kind === "coverage_sorted") {
    title = "Coverage & sorted findings";
    description = "What the check suite covered, what stayed unchecked, and findings already sorted.";
  } else if (inspector.kind === "verify_details") {
    title = "Independent critique & version comparison";
    description = "Compare clean versions side by side and resolve any independent critique disagreements.";
  } else if (inspector.kind === "compare_versions") {
    title = "Compare clean versions";
    description = "Diff cleaning steps, changed exploration cells, rationales, and approvals between any two versions.";
  } else if (inspector.kind === "handoff_publish") {
    title = "Publish clean dataset version";
    description = "Freeze this validated revision so downstream research stages can use it.";
  }

  const columnCharts: EdaItem[] =
    inspector.kind === "column_eda" && edaStory
      ? [...edaStory.items, ...edaStory.more].filter((item) => !item.gated && item.columns.includes(inspector.column))
      : [];

  const sortedFindings = findings.filter(
    (f) => f.source !== "rejected" && f.status !== "unknown" && f.kind !== "clear" && f.kind !== "skipped",
  );

  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent
        className={
          inspector.kind === "handoff_publish"
            ? "max-h-[85vh] overflow-y-auto sm:max-w-xl"
            : "max-h-[85vh] overflow-y-auto sm:max-w-3xl"
        }
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {inspector.kind === "column_eda" && (
          <div className="flex flex-col gap-4">
            {!edaStory && (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyTitle>EDA charts not generated yet</EmptyTitle>
                  <EmptyDescription>
                    Run the deterministic EDA engine to render summary distributions for {inspector.column}.
                  </EmptyDescription>
                </EmptyHeader>
                {canWrite && (
                  <Button type="button" size="sm" disabled={edaRunning} onClick={onRunEda}>
                    {edaRunning && <Spinner data-icon="inline-start" />}
                    Run EDA engine
                  </Button>
                )}
              </Empty>
            )}

            {edaStory && columnCharts.length === 0 && (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyTitle>No standalone chart for {inspector.column}</EmptyTitle>
                  <EmptyDescription>
                    The deterministic EDA story did not emit an individual chart for this column.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}

            {columnCharts.map((item) => (
              <div
                key={`${item.layer}:${item.kind}:${item.title}`}
                className="flex flex-col gap-2 rounded-xl border p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-foreground text-sm">{item.title}</span>
                  <Badge variant="secondary" className="font-mono text-[10px]">
                    {item.layer} · {item.kind}
                  </Badge>
                </div>
                <p className="text-muted-foreground text-xs leading-relaxed">{item.explanation.see}</p>
                {item.spec && <EdaChartRenderer spec={item.spec} />}
                <p className="text-muted-foreground text-xs">{item.explanation.why}</p>
              </div>
            ))}

            {outcomeView && (
              <div className="flex flex-col gap-2 rounded-xl border border-sky-500/30 bg-sky-500/[0.04] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-foreground text-sm">{outcomeView.item.title}</span>
                  <Badge variant="outline" className="font-mono text-[10px]">
                    Exploration · recorded look {outcomeView.look}
                  </Badge>
                </div>
                <EdaChartRenderer spec={outcomeView.item.spec} />
              </div>
            )}
          </div>
        )}

        {inspector.kind === "eda_features" && (
          <FeaturesPatternsPanel
            projectId={projectId}
            workspaceId={workspaceId}
            datasetId={datasetId}
            checked={checked}
          />
        )}

        {inspector.kind === "documents_context" && (
          <div className="flex flex-col gap-4 text-xs">
            <div className="flex flex-col gap-2.5 rounded-xl border p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-semibold text-foreground text-sm">
                  <FileText className="size-4 text-muted-foreground" aria-hidden="true" />
                  Source documents ({dictionary?.documents.length ?? 0})
                </span>
                {canWrite && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileRef}
                      type="file"
                      accept={ACCEPTED_DOC_TYPES}
                      className="sr-only"
                      onChange={(e) => handleUploadDoc(e.target.files?.[0])}
                    />
                    {attachableDocuments.length > 0 && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button type="button" size="xs" variant="outline" disabled={uploading}>
                            <FolderOpen data-icon="inline-start" />
                            Choose from project documents
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="max-h-72 w-72 max-w-[calc(100vw-2rem)]">
                          <DropdownMenuLabel>Project documents</DropdownMenuLabel>
                          {attachableDocuments.map((document) => (
                            <DropdownMenuItem key={document.id} onSelect={() => handleAttachProjectDoc(document)}>
                              <FileText aria-hidden="true" />
                              <span className="truncate">{document.filename}</span>
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={uploading}
                      onClick={() => fileRef.current?.click()}
                    >
                      {uploading ? <Spinner data-icon="inline-start" /> : <Upload data-icon="inline-start" />}
                      {uploading ? "Attaching…" : "Upload codebook / PDF"}
                    </Button>
                  </div>
                )}
              </div>

              {uploadNotice && <p className="text-emerald-700 dark:text-emerald-300">{uploadNotice}</p>}
              {uploadError && <StudioErrorAlert error={uploadError} />}

              {(dictionary?.documents.length ?? 0) === 0 ? (
                <p className="text-muted-foreground">
                  No codebook or paper attached yet (.txt, .md, .html, .pdf with extractable text).
                </p>
              ) : (
                <ul className="divide-y rounded-lg border">
                  {dictionary?.documents.map((doc) => (
                    <li key={doc.sha256} className="flex items-center justify-between gap-2 px-3 py-2">
                      <span className="truncate font-medium text-foreground">{doc.name}</span>
                      <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                        {numFmt.format(doc.characters)} chars
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {context && (
              <div className="flex flex-col gap-2 rounded-xl border p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-foreground text-sm">
                    Data context · {plainDomain(context.domain)}
                  </span>
                  <Badge variant="outline" className="capitalize">
                    {context.certainty}
                  </Badge>
                </div>
                <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {Object.entries(context.datasheet)
                    .filter(([, v]) => Boolean(v && v !== "unknown"))
                    .map(([k, v]) => (
                      <div key={k} className="rounded-md bg-teal-500/5 px-2.5 py-1.5">
                        <dt className={`text-[11px] capitalize ${dswTone.dataIcon}`}>{k.replaceAll("_", " ")}</dt>
                        <dd className="text-foreground">{v}</dd>
                      </div>
                    ))}
                </dl>
              </div>
            )}

            {(dictionary?.extracts.length ?? 0) > 0 && (
              <div className="flex flex-col gap-2 rounded-xl border p-3.5">
                <span className="font-semibold text-foreground text-sm">
                  Verified extracts ({dictionary?.extracts.length})
                </span>
                <ul className="flex flex-col gap-2">
                  {dictionary?.extracts.slice(0, 8).map((ext) => (
                    <li key={ext.id} className="flex items-start gap-2 rounded-lg bg-muted/30 p-2">
                      <Quote className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="text-foreground">{ext.content}</p>
                        {ext.columns.length > 0 && (
                          <span className="font-mono text-[10.5px] text-muted-foreground">
                            {ext.columns.join(", ")}
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {inspector.kind === "coverage_sorted" && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2 rounded-xl border p-3.5">
              <span className="font-semibold text-foreground text-sm">Sorted findings ({sortedFindings.length})</span>
              {sortedFindings.length === 0 ? (
                <p className="text-muted-foreground text-xs">No findings have been classified yet.</p>
              ) : (
                <ul className="divide-y text-xs">
                  {sortedFindings.map((f) => (
                    <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <div className="min-w-0">
                        <span className="font-mono text-foreground">{f.columns.join(", ") || "table"}</span>
                        <span className="ml-2 text-muted-foreground">{formatFindingKind(f.kind)}</span>
                      </div>
                      <Badge
                        variant="outline"
                        className={
                          f.status === "error"
                            ? "border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                            : "border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                        }
                      >
                        {f.status}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <CoveragePanel
              coverage={coverage}
              isLoading={false}
              isError={false}
              error={null}
              projectId={projectId}
              datasetId={datasetId}
              onErrorAction={() => undefined}
            />
          </div>
        )}

        {inspector.kind === "verify_details" && (
          <div className="flex flex-col gap-4">
            <CritiquePanel
              critique={critiqueQuery.data}
              isLoading={critiqueQuery.isPending}
              isError={critiqueQuery.isError}
              error={critiqueQuery.error}
              projectId={projectId}
              workspaceId={workspaceId}
              datasetId={datasetId}
              canWrite={canWrite}
              onErrorAction={() => void critiqueQuery.refetch()}
            />
            <ComparePanel projectId={projectId} workspaceId={workspaceId} versions={[...versions]} />
          </div>
        )}

        {inspector.kind === "compare_versions" && (
          <ComparePanel embedded projectId={projectId} workspaceId={workspaceId} versions={[...versions]} />
        )}

        {inspector.kind === "handoff_publish" && (
          <PublishVersionDialogBody
            projectId={projectId}
            workspaceId={workspaceId}
            datasetId={datasetId}
            versionId={versionId}
            datasetName={datasetName}
            canWrite={canWrite}
            checked={checked}
            published={progress.phases?.find((p) => p.key === "handoff")?.published === true}
            progress={progress}
            handoff={handoff}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
