"use client";

import type { ReactNode } from "react";

import Link from "next/link";

import { useMutation, useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowLeft, BookOpenText, Download, LoaderCircle, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { shouldRetryApiQuery, showApiError, useApiErrorToast } from "@/hooks/use-api";
import { useMembersQuery } from "@/hooks/use-members-query";
import { useReportApprovals } from "@/hooks/use-report-feedback";
import { studyKeys } from "@/lib/api/query-keys";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { fetchResearch, type Study, type StudyChoice, type StudyLine } from "@/lib/api/services/fetch-research";
import { getProjectAccess } from "@/lib/auth/project-access";
import { projectUrl, stageRunUrl } from "@/lib/projects/project-url";

import { Note } from "../../_components/execution/step-parts";
import { saveProjectFile } from "../../_components/project-file-download";
import { focusRing } from "./paper-parts";
import { ReportApprovalBar } from "./report-approval";
import { ReportComments } from "./report-comments";
import { findLine, findStudy, rootOf, studySegment } from "./study-model";
import { type PaperProps, StudyMargin, StudyPaper } from "./study-paper";
import { useTests } from "./use-tests";

/** Made here, from what the page shows; the server makes the others. */
const PDF = "report.pdf";
const FILES = [
  { name: PDF, label: "Report as PDF", what: "To read, print or hand in" },
  { name: "report.md", label: "Report as text", what: "Markdown, with the source of each line" },
  { name: "research.zip", label: "Everything", what: "Every stage, to check or run again" },
  { name: "limitations.csv", label: "Limits", what: "As a table" },
  { name: "columns.csv", label: "Columns", what: "From the data to the model" },
  { name: "handovers.csv", label: "Between stages", what: "What was kept, changed or dropped" },
];

/** The paper, and beside it what helps to read it; one under the other where there is no room. */
const sheet = "grid min-w-0 gap-8 @5xl:grid-cols-[minmax(0,52rem)_12rem] @5xl:justify-center @5xl:gap-12";

function Loading() {
  return (
    <div className="flex min-w-0 flex-col gap-8 rounded-lg bg-card px-5 py-8 ring-1 ring-foreground/8 sm:px-12 sm:py-14">
      <p className="flex items-center gap-2.5 text-muted-foreground text-sm" role="status">
        <LoaderCircle className="size-4 shrink-0 animate-spin" aria-hidden />
        Writing the report from the stages of this study. The first time can take up to a minute.
      </p>
      <div className="flex flex-col gap-3" aria-hidden>
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-2/3" />
      </div>
      {["a", "b"].map((k) => (
        <div key={k} className="flex flex-col gap-3" aria-hidden>
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/4" />
        </div>
      ))}
    </div>
  );
}

function DownloadMenu({ project, choice, study, line, report, tests }: PaperProps & { choice: StudyChoice }) {
  const approvals = useReportApprovals(project.id);
  const members = useMembersQuery(project.id, { limit: 100, status: "active" });
  // the numbers of the results are read run by run: a file made before them would miss them
  const reading = [...tests.values()].some((test) => test.pending) || approvals.isPending || members.isPending;
  const paper = async () => {
    const { reportPdf } = await import("./report-pdf");
    const starter = rootOf(study)?.started_by;
    // a paper never says "not approved" only because the approvals could not be read
    const approved = approvals.data ?? (await approvals.refetch({ throwOnError: true })).data;
    return reportPdf({
      project: project.name,
      study,
      line,
      report,
      tests,
      author: members.data?.data.find((member) => member.user_id === starter)?.display_name?.trim() || null,
      approval: approved?.find((a) => a.study_id === study.id && a.line_id === line?.id),
    });
  };
  const file = useMutation({
    mutationFn: async (name: string) => ({
      // the files of two studies are told apart once saved
      name: name.replace(/(\.\w+)$/, `-study-${studySegment(study).slice(0, 8)}$1`),
      blob: await (name === PDF ? paper() : fetchResearch.file(project.id, choice, name)),
    }),
    onSuccess: ({ name, blob }) => saveProjectFile({ blob, filename: name, contentType: blob.type }, name),
    onError: showApiError,
  });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" disabled={file.isPending}>
          {file.isPending ? (
            <LoaderCircle data-icon="inline-start" className="animate-spin" />
          ) : (
            <Download data-icon="inline-start" />
          )}
          {file.isPending ? "Preparing the file…" : "Download"}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {FILES.map((f) => (
          <DropdownMenuItem key={f.name} disabled={f.name === PDF && reading} onSelect={() => file.mutate(f.name)}>
            <span className="flex min-w-0 flex-col">
              <span className="font-medium">{f.label}</span>
              <span className="truncate text-muted-foreground text-xs">{f.what}</span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Missing({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <Empty className="border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <BookOpenText />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{text}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>{children}</EmptyContent>
    </Empty>
  );
}

const Bar = ({ back, children }: { back: string; children?: ReactNode }) => (
  <div className="flex min-h-7 items-center justify-between gap-3">
    <Link
      href={back}
      className={cn("inline-flex items-center gap-1.5 text-muted-foreground text-sm hover:text-foreground", focusRing)}
    >
      <ArrowLeft className="size-4" aria-hidden /> All studies
    </Link>
    {children}
  </div>
);

function StudyReport({
  project,
  study,
  line,
  back,
}: {
  project: ProjectItem;
  study: Study;
  line: StudyLine | null;
  back: string;
}) {
  const choice: StudyChoice = { study: study.id, ...(line ? { line: line.id } : {}) };
  const key = studyKeys.report(project.id, study.id, line?.id ?? "");
  const research = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => fetchResearch.read(project.id, choice, signal),
    retry: shouldRetryApiQuery,
    staleTime: 60_000,
    // a run may have finished since: what was read before is shown, and read again
    refetchOnMount: "always",
    refetchInterval: (query) => (query.state.data?.working ? 6000 : false),
  });
  useApiErrorToast(key, research.error);
  const tests = useTests(
    project.id,
    study.lines.flatMap((l) => l.execution ?? []),
    true,
  );
  const root = rootOf(study);
  const report = research.data;
  const written = Boolean(report?.stages_made.length);
  const access = getProjectAccess(project.my_role, project.status);

  return (
    <div className={sheet}>
      <div className="flex min-w-0 flex-col gap-4">
        <Bar back={back}>
          {report && written && (
            <DownloadMenu project={project} choice={choice} study={study} line={line} report={report} tests={tests} />
          )}
        </Bar>
        {research.isPending && <Loading />}
        {research.isError && !report && (
          <Missing title="The report is not loaded" text="Nothing is lost. Load it again.">
            <Button variant="outline" disabled={research.isFetching} onClick={() => void research.refetch()}>
              <RefreshCw data-icon="inline-start" /> Load it again
            </Button>
          </Missing>
        )}
        {report?.working && <Note tone="info">A stage is still making its results. This page updates by itself.</Note>}
        {report && !written && !report.working && root && (
          <Missing title="Nothing to report yet" text="The report writes itself as the stages of this study finish.">
            <Button asChild>
              <Link href={stageRunUrl(project, root)}>Open the run</Link>
            </Button>
          </Missing>
        )}
        {report && written && (
          <>
            <ReportApprovalBar projectId={project.id} study={study} line={line} canManage={access.canManage} />
            <StudyPaper project={project} study={study} line={line} report={report} tests={tests} />
          </>
        )}
        {/* it floats at the foot of the screen, which a page still loading does not reach */}
        {!research.isPending && (
          <ReportComments
            projectId={project.id}
            study={study.id}
            canWrite={access.canWrite}
            canManage={access.canManage}
          />
        )}
      </div>
      {report && written && <StudyMargin project={project} study={study} line={line} report={report} />}
    </div>
  );
}

/** One study of the project, set as a paper: read from top to bottom. */
export function StudyReportPage({
  project,
  segment,
  result,
}: {
  project: ProjectItem;
  segment: string;
  result: string | null;
}) {
  const key = studyKeys.list(project.id);
  const found = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => fetchResearch.studies(project.id, signal),
    retry: shouldRetryApiQuery,
    refetchOnMount: "always",
  });
  useApiErrorToast(key, found.error);
  const study = found.data ? findStudy(found.data.studies, segment) : undefined;
  const back = projectUrl(project, "/report");

  return (
    <div className="@container w-full min-w-0">
      {study ? (
        <StudyReport key={study.id} project={project} study={study} line={findLine(study, result)} back={back} />
      ) : (
        <div className={sheet}>
          <div className="flex min-w-0 flex-col gap-4">
            <Bar back={back} />
            {found.isPending && <Loading />}
            {found.isError && !found.data && (
              <Missing title="The report is not loaded" text="Nothing is lost. Load it again.">
                <Button variant="outline" disabled={found.isFetching} onClick={() => void found.refetch()}>
                  <RefreshCw data-icon="inline-start" /> Load it again
                </Button>
              </Missing>
            )}
            {found.data && (
              <Missing title="This study is not in the project" text="Its address may be mistyped.">
                <Button asChild>
                  <Link href={back}>See all studies</Link>
                </Button>
              </Missing>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
