"use client";

import { cn } from "cn";
import { format } from "date-fns";
import { FileCode2, FileSpreadsheet, FileText } from "lucide-react";

import { FileCardsSkeleton } from "@/app/(main)/_components/content-skeletons";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useMembersQuery } from "@/hooks/use-members-query";
import type { PaperIndexItem } from "@/lib/api/services/fetch-papers";
import {
  isClassifiableDocumentKind,
  type ProjectFileItem,
  type ProjectFileKind,
} from "@/lib/api/services/fetch-project-files";
import { resolveAvatarUrl } from "@/lib/auth/avatar";
import { getInitials } from "@/lib/utils";

import { formatPaperProgress } from "../explore/_components/explore-papers";
import { DocumentCardThumbnail } from "./document-card-thumbnail";
import { DocumentClassificationPopover } from "./document-classification-control";
import { DocumentPaperStatusButton, getDocumentPaperStatusMeta } from "./document-paper-profile-status";
import { RoleBadge } from "./member-badges";
import { documentDisplayName, duplicateFileIds, uploadedName } from "./project-document-library";
import { ProjectFileActions } from "./project-file-actions";

const FILE_TYPES = {
  pdf: {
    label: "PDF",
    icon: FileText,
    iconClassName: "text-red-600 dark:text-red-400",
    chipClassName: "bg-red-500/10",
  },
  docx: {
    label: "Word",
    icon: FileText,
    iconClassName: "text-indigo-600 dark:text-indigo-400",
    chipClassName: "bg-indigo-500/10",
  },
  text: {
    label: "Text",
    icon: FileCode2,
    iconClassName: "text-amber-600 dark:text-amber-400",
    chipClassName: "bg-amber-500/10",
  },
  csv: {
    label: "CSV",
    icon: FileSpreadsheet,
    iconClassName: "text-blue-600 dark:text-blue-400",
    chipClassName: "bg-blue-500/10",
  },
  excel: {
    label: "Excel",
    icon: FileSpreadsheet,
    iconClassName: "text-green-600 dark:text-green-400",
    chipClassName: "bg-green-500/10",
  },
} satisfies Record<
  ProjectFileKind,
  { label: string; icon: typeof FileText; iconClassName: string; chipClassName: string }
>;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const megabytes = bytes >= 1024 * 1024;
  const value = bytes / (megabytes ? 1024 * 1024 : 1024);
  return `${value.toLocaleString("en-US", { maximumFractionDigits: 1 })} ${megabytes ? "MiB" : "KiB"}`;
}

/** The project's documents as a table, the same shape as the dataset library. */
export function ProjectFilesView({
  projectId,
  files,
  view,
  canWrite,
  pending,
  papersByFileId,
  papersEnabled = true,
  papersLoading = false,
  reindexingFileId = null,
  onPreview,
  onOpenProfile,
  onRetryIndexing,
}: {
  projectId: string;
  files: readonly ProjectFileItem[];
  view: "grid" | "list";
  canWrite: boolean;
  pending: boolean;
  papersByFileId?: ReadonlyMap<string, PaperIndexItem>;
  papersEnabled?: boolean;
  papersLoading?: boolean;
  reindexingFileId?: string | null;
  onPreview: (file: ProjectFileItem, trigger: HTMLElement | null) => void;
  onOpenProfile?: (file: ProjectFileItem, trigger: HTMLElement | null) => void;
  onRetryIndexing?: (file: ProjectFileItem) => Promise<void> | void;
}) {
  const members = useMembersQuery(projectId);
  const duplicates = duplicateFileIds(files);
  const uploaderOf = (file: ProjectFileItem) =>
    members.data?.data.find((item) => item.user_id === file.created_by_user_id);

  if (view === "grid") {
    if (pending) {
      return (
        <div>
          <FileCardsSkeleton label="Loading documents" />
        </div>
      );
    }
    return (
      <div className="grid min-w-0 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {files.map((file) => {
          const member = uploaderOf(file);
          const name = member ? (member.display_name ?? member.email) : null;
          const classifiable = isClassifiableDocumentKind(file.kind);
          const paper = papersByFileId?.get(file.id) ?? null;
          const displayName = documentDisplayName(file, paper);
          const paperStatusMeta = getDocumentPaperStatusMeta({
            confirmedType: file.classification?.confirmed_type,
            paper,
            papersEnabled,
            papersLoading,
          });
          const measuredProgress =
            paper && (paper.status === "parsing" || paper.status === "embedding")
              ? formatPaperProgress(paper.progress)
              : null;
          const formattedDate = format(new Date(file.created_at), "MMM d, yyyy");
          const uploaderTitle = member && name ? `${name} · ${member.email}` : formattedDate;
          return (
            <article
              key={file.id}
              data-slot="document-card"
              className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border/80 bg-card transition-colors duration-150 hover:border-foreground/20"
            >
              <button
                type="button"
                className="block w-full cursor-pointer text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                aria-label={`Preview ${file.filename}`}
                title={`Preview ${file.filename}`}
                onClick={(event) => onPreview(file, event.currentTarget)}
              >
                <DocumentCardThumbnail
                  projectId={projectId}
                  file={file}
                  indexingInProgress={Boolean(paperStatusMeta?.inProgress)}
                  indexingProgressPct={measuredProgress}
                />
              </button>
              <div className="flex min-w-0 flex-1 flex-col gap-2 p-3">
                <div className="flex min-w-0 items-start gap-1.5">
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <button
                      type="button"
                      className="line-clamp-2 block w-full cursor-pointer text-left font-medium text-[13px] text-foreground leading-snug outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label={`Preview ${file.filename}`}
                      title={file.filename}
                      onClick={(event) => onPreview(file, event.currentTarget)}
                    >
                      {displayName}
                    </button>
                    {displayName !== uploadedName(file) && (
                      <span className="truncate text-muted-foreground text-xs" title={uploadedName(file)}>
                        {uploadedName(file)}
                      </span>
                    )}
                    {duplicates.has(file.id) && (
                      <span className="text-muted-foreground text-xs">Matching file detected</span>
                    )}
                    {paper?.profile_preview &&
                      (paper.profile_preview.authors.length > 0 || paper.profile_preview.year) && (
                        <span className="truncate text-muted-foreground text-xs">
                          {[paper.profile_preview.authors.join(", "), paper.profile_preview.year]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      )}
                  </div>
                  <div className="-mr-1 shrink-0">
                    <ProjectFileActions
                      projectId={projectId}
                      file={file}
                      canWrite={canWrite}
                      paper={paper}
                      papersEnabled={papersEnabled}
                      papersLoading={papersLoading}
                      reindexing={reindexingFileId === file.id}
                      onPreview={(trigger) => onPreview(file, trigger)}
                      onOpenProfile={onOpenProfile ? (trigger) => onOpenProfile(file, trigger) : undefined}
                      onRetryIndexing={onRetryIndexing ? () => onRetryIndexing(file) : undefined}
                    />
                  </div>
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <p
                    className="min-w-0 max-w-full flex-auto truncate text-muted-foreground text-xs"
                    title={uploaderTitle}
                  >
                    <span>{name ?? "Unknown member"}</span>
                    <span aria-hidden="true"> · </span>
                    <time dateTime={file.created_at}>{formattedDate}</time>
                  </p>
                  {classifiable && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <DocumentClassificationPopover
                        projectId={projectId}
                        fileId={file.id}
                        filename={file.filename}
                        classification={file.classification}
                        canWrite={canWrite}
                        papersEnabled={papersEnabled}
                        align="start"
                      />
                      {onOpenProfile && (
                        <DocumentPaperStatusButton
                          filename={file.filename}
                          confirmedType={file.classification?.confirmed_type}
                          paper={paper}
                          papersEnabled={papersEnabled}
                          papersLoading={papersLoading}
                          onOpenProfile={(trigger) => onOpenProfile(file, trigger)}
                        />
                      )}
                    </div>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    );
  }

  return (
    <Table className="[&_td]:px-3 [&_th]:px-3">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead className="pl-4">Name</TableHead>
          <TableHead className="hidden w-52 whitespace-nowrap md:table-cell">Type &amp; profile</TableHead>
          <TableHead className="hidden w-56 xl:table-cell">Uploaded by</TableHead>
          <TableHead className="hidden w-20 sm:table-cell">Type</TableHead>
          <TableHead className="hidden w-24 md:table-cell">Size</TableHead>
          <TableHead className="hidden w-32 md:table-cell">Uploaded</TableHead>
          <TableHead className="w-14 pr-4 text-right">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {pending &&
          [0, 1, 2, 3].map((i) => (
            <TableRow key={i} className="hover:bg-transparent">
              <TableCell colSpan={7}>
                <Skeleton className="h-8 w-full" />
              </TableCell>
            </TableRow>
          ))}
        {!pending &&
          files.map((file) => {
            const fileType = FILE_TYPES[file.kind] ?? FILE_TYPES.text;
            const FileIcon = fileType.icon;
            const member = uploaderOf(file);
            const name = member ? (member.display_name ?? member.email) : null;
            const classifiable = isClassifiableDocumentKind(file.kind);
            const paper = papersByFileId?.get(file.id) ?? null;
            const displayName = documentDisplayName(file, paper);
            return (
              <TableRow key={file.id}>
                <TableCell className="max-w-0 pl-4">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className={cn("grid size-8 shrink-0 place-items-center rounded-md", fileType.chipClassName)}>
                      <FileIcon className={cn("size-4", fileType.iconClassName)} aria-hidden="true" />
                    </span>
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <button
                        type="button"
                        className="line-clamp-2 cursor-pointer text-left font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                        title={file.filename}
                        aria-label={`Preview ${file.filename}`}
                        onClick={(event) => onPreview(file, event.currentTarget)}
                      >
                        {displayName}
                      </button>
                      {displayName !== uploadedName(file) && (
                        <span className="truncate text-muted-foreground text-xs" title={uploadedName(file)}>
                          {uploadedName(file)}
                        </span>
                      )}
                      {duplicates.has(file.id) && (
                        <span className="text-muted-foreground text-xs">Matching file detected</span>
                      )}
                      <span className="truncate text-muted-foreground text-xs md:hidden">
                        {fileType.label} · {formatFileSize(file.size_bytes)}
                        {name ? ` · by ${name}` : ""}
                      </span>
                      {classifiable && (
                        <span className="flex flex-wrap items-center gap-1.5 md:hidden">
                          <DocumentClassificationPopover
                            projectId={projectId}
                            fileId={file.id}
                            filename={file.filename}
                            classification={file.classification}
                            canWrite={canWrite}
                            papersEnabled={papersEnabled}
                            align="start"
                          />
                          {onOpenProfile && (
                            <DocumentPaperStatusButton
                              filename={file.filename}
                              confirmedType={file.classification?.confirmed_type}
                              paper={paper}
                              papersEnabled={papersEnabled}
                              papersLoading={papersLoading}
                              onOpenProfile={(trigger) => onOpenProfile(file, trigger)}
                            />
                          )}
                        </span>
                      )}
                      {name && (
                        <span className="hidden truncate text-muted-foreground text-xs md:block xl:hidden">
                          by {name}
                        </span>
                      )}
                    </div>
                  </div>
                </TableCell>
                <TableCell className="hidden md:table-cell">
                  {classifiable ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <DocumentClassificationPopover
                        projectId={projectId}
                        fileId={file.id}
                        filename={file.filename}
                        classification={file.classification}
                        canWrite={canWrite}
                        papersEnabled={papersEnabled}
                        align="start"
                      />
                      {onOpenProfile && (
                        <DocumentPaperStatusButton
                          filename={file.filename}
                          confirmedType={file.classification?.confirmed_type}
                          paper={paper}
                          papersEnabled={papersEnabled}
                          papersLoading={papersLoading}
                          onOpenProfile={(trigger) => onOpenProfile(file, trigger)}
                        />
                      )}
                    </div>
                  ) : (
                    <span className="text-muted-foreground text-xs">—</span>
                  )}
                </TableCell>
                <TableCell className="hidden xl:table-cell">
                  {member && name ? (
                    <div className="flex min-w-0 items-center gap-2.5" title={`${name} · ${member.email}`}>
                      <Avatar className="size-8 shrink-0">
                        <AvatarImage src={resolveAvatarUrl(member.avatar_url)} alt="" crossOrigin="use-credentials" />
                        <AvatarFallback className="text-[10px]">{getInitials(name)}</AvatarFallback>
                      </Avatar>
                      <div className="flex min-w-0 flex-col items-start gap-0.5">
                        <span className="max-w-full truncate text-sm">{name}</span>
                        <RoleBadge role={member.role} className="h-4 px-1.5 text-[10px]" />
                      </div>
                    </div>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className={cn("hidden sm:table-cell", fileType.iconClassName)}>{fileType.label}</TableCell>
                <TableCell className="hidden text-muted-foreground tabular-nums md:table-cell">
                  {formatFileSize(file.size_bytes)}
                </TableCell>
                <TableCell
                  className="hidden text-muted-foreground md:table-cell"
                  title={new Date(file.created_at).toLocaleString("en-US")}
                >
                  <time dateTime={file.created_at}>{format(new Date(file.created_at), "MMM d, yyyy")}</time>
                </TableCell>
                <TableCell className="pr-4">
                  <div className="flex justify-end">
                    <ProjectFileActions
                      projectId={projectId}
                      file={file}
                      canWrite={canWrite}
                      paper={paper}
                      papersEnabled={papersEnabled}
                      papersLoading={papersLoading}
                      reindexing={reindexingFileId === file.id}
                      onPreview={(trigger) => onPreview(file, trigger)}
                      onOpenProfile={onOpenProfile ? (trigger) => onOpenProfile(file, trigger) : undefined}
                      onRetryIndexing={onRetryIndexing ? () => onRetryIndexing(file) : undefined}
                    />
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
      </TableBody>
    </Table>
  );
}
