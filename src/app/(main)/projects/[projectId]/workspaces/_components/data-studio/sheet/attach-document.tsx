"use client";

import { useRef, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { FileText, FolderOpen, Upload } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { isDataRunMismatch, useDataRunScope } from "@/hooks/use-data-run-scope";
import { invalidateDswWorkspace } from "@/hooks/use-dsw-workflow";
import { useProjectPapersQuery } from "@/hooks/use-papers";
import { useProjectDocumentsQuery } from "@/hooks/use-project-files-query";
import { dswDictionaryContextDocuments, type SourceDocumentItem } from "@/lib/api/services/dsw";
import { fetchProjectFiles, type ProjectFileItem } from "@/lib/api/services/fetch-project-files";

import { describeDswError } from "../workflow/workflow-errors";

const ACCEPTED = ".txt,.md,.markdown,.html,.htm,.pdf";
const READABLE = /\.(txt|md|markdown|html?|pdf)$/i;

/** The two ways to give the run a document about its data: a file, or one the project already has. */
export function AttachDocumentButtons({
  projectId,
  workspaceId,
  datasetId,
  attached,
}: {
  projectId: string;
  workspaceId: string;
  datasetId: string | null | undefined;
  attached: readonly SourceDocumentItem[];
}) {
  const getDataRunId = useDataRunScope();
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  // Documents already in the project, so a data dictionary uploaded there is not uploaded again.
  const projectDocuments = useProjectDocumentsQuery(projectId);
  const hashes = new Set(attached.map((doc) => doc.file_sha256));
  // one the platform could not open has no text to give the run
  const papers = useProjectPapersQuery(projectId);
  const unreadable = new Set(
    (papers.data?.items ?? []).filter((paper) => paper.status === "failed").map((paper) => paper.project_file_id),
  );
  const offered = (projectDocuments.data ?? []).filter(
    (file) => READABLE.test(file.filename) && !hashes.has(file.sha256) && !unreadable.has(file.id),
  );

  const attach = async (load: () => File | Promise<File>) => {
    if (uploading) return;
    setUploading(true);
    try {
      const file = await load();
      const runId = getDataRunId(projectId, workspaceId);
      const res = await dswDictionaryContextDocuments.uploadDocument(projectId, workspaceId, file, undefined, runId);
      toast.success("Document attached", { description: res.data.name });
      await invalidateDswWorkspace(queryClient, projectId, workspaceId);
    } catch (err) {
      if (isDataRunMismatch(err)) return;
      const { title, message } = describeDswError(err, { area: "documents", projectId, datasetId });
      toast.error(title, { description: message });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const attachFromProject = (document: ProjectFileItem) =>
    void attach(async () => {
      const { blob } = await fetchProjectFiles.download(projectId, document.id);
      return new File([blob], document.filename, { type: document.content_type });
    });

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        ref={fileRef}
        type="file"
        accept={ACCEPTED}
        aria-label="Codebook or description file"
        tabIndex={-1}
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void attach(() => file);
        }}
      />
      {offered.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" size="xs" variant="outline" disabled={uploading}>
              <FolderOpen data-icon="inline-start" />
              Choose from project documents
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-72 w-72 max-w-[calc(100vw-2rem)]">
            <DropdownMenuLabel>Project documents</DropdownMenuLabel>
            {offered.map((document) => (
              <DropdownMenuItem key={document.id} onSelect={() => attachFromProject(document)}>
                <FileText aria-hidden="true" />
                <span className="truncate" title={document.filename}>
                  {document.filename}
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <Button type="button" size="xs" variant="outline" disabled={uploading} onClick={() => fileRef.current?.click()}>
        {uploading ? <Spinner data-icon="inline-start" /> : <Upload data-icon="inline-start" />}
        {uploading ? "Attaching…" : "Upload a file"}
      </Button>
    </div>
  );
}

/** Beside a question of the agent about a description of the data: the place to give it one. */
export function AttachDocumentRow(props: {
  projectId: string;
  workspaceId: string;
  datasetId: string | null | undefined;
  attached: readonly SourceDocumentItem[];
}) {
  return (
    <section aria-label="Attach a description" className="flex flex-col gap-2 rounded-xl border bg-card px-3.5 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 text-sm">
          <span className="font-medium">Have one? Attach it before you answer.</span>{" "}
          <span className="text-muted-foreground text-xs">PDF, Markdown, text or HTML</span>
        </p>
        <AttachDocumentButtons {...props} />
      </div>
      {props.attached.length > 0 && (
        <ul className="flex flex-col gap-1 text-xs">
          {props.attached.map((doc) => (
            <li key={doc.sha256} className="flex min-w-0 items-center gap-1.5">
              <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="truncate" title={doc.name}>
                {doc.name}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
