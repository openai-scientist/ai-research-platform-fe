"use client";

import { type ReactNode, useState } from "react";

import Link from "next/link";

import { useMutation, useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowUpRight, BookOpenText, ChevronDown, Download, LoaderCircle, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { shouldRetryApiQuery, showApiError, useApiErrorToast, useApiQuery } from "@/hooks/use-api";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { fetchResearch, type ResearchReport, type ResearchStage } from "@/lib/api/services/fetch-research";
import type { WorkspaceKind } from "@/lib/api/services/fetch-workspaces";
import { stageRuns } from "@/lib/api/services/stage-runs";
import { stageUrl } from "@/lib/projects/project-url";

import { answerMeta, worthOf } from "../../_components/execution/evidence";
import { signed } from "../../_components/execution/execution-model";
import { Chip, Note, Panel } from "../../_components/execution/step-parts";
import { saveProjectFile } from "../../_components/project-file-download";
import {
  changes,
  draftLines,
  limitsByTheme,
  once,
  openStages,
  roleOf,
  type Said,
  STAGE_NAME,
  say,
  stageUse,
  warnings,
} from "./report-model";

const FILES = [
  { name: "report.md", label: "Report", what: "The full draft with its sources" },
  { name: "research.zip", label: "Everything", what: "Every stage, to check or run again" },
  { name: "limitations.csv", label: "Limits", what: "As a table" },
  { name: "columns.csv", label: "Columns", what: "From the data to the model" },
  { name: "handovers.csv", label: "Between stages", what: "What was kept, changed or dropped" },
];

const trigger =
  "cursor-pointer rounded-sm outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

const Tag = ({ children }: { children: ReactNode }) => (
  <span className="mr-1.5 inline-block rounded-md bg-foreground px-1.5 py-0.5 align-[1px] font-mono font-semibold text-[11px] text-background leading-none">
    {children}
  </span>
);

/** The first few of a long list, the rest on demand. */
function Shortened<T>({
  items,
  first,
  children,
}: {
  items: readonly T[];
  first: number;
  children(items: readonly T[]): ReactNode;
}) {
  const [all, setAll] = useState(false);
  return (
    <>
      {children(all ? items : items.slice(0, first))}
      {items.length > first && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className={cn("inline-flex items-center gap-1.5 self-start text-muted-foreground text-sm", trigger)}
        >
          {all ? "Show fewer" : `Show ${items.length - first} more`}
          <ChevronDown className={cn("size-4 transition-transform", all && "rotate-180")} aria-hidden />
        </button>
      )}
    </>
  );
}

function AnswerCard({ report }: { report: ResearchReport }) {
  const { question, decides, answer } = report.first_screen;
  const reasons = once(report.first_screen.not_usable_for.map((text) => ({ text })));
  return (
    <Panel>
      <div className="flex flex-col gap-1">
        <p className="text-muted-foreground text-xs">The question</p>
        <h2 className="font-(family-name:--font-lora) font-semibold text-xl leading-snug [overflow-wrap:anywhere]">
          {question ?? "No question has been handed on yet."}
        </h2>
      </div>
      {answer.length > 0 ? (
        <ul className="divide-y divide-border/70 border-border/70 border-y">
          {answer.map((a, i) => {
            const meta = answerMeta(a.answer);
            const worth = a.answer === "not_answerable" ? null : worthOf(a);
            const result = a.results.length === 1 ? a.results[0] : undefined;
            return (
              <li key={a.member} className="flex flex-col gap-2 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Chip tone={meta.tone}>{meta.label}</Chip>
                  {worth && <Chip tone={worth.tone}>{worth.label}</Chip>}
                </div>
                <p className="text-sm leading-relaxed [overflow-wrap:anywhere]">
                  {answer.length > 1 && <Tag>H{i + 1}</Tag>}
                  {a.hypothesis}
                </p>
                <p className="text-muted-foreground text-sm leading-relaxed">
                  {meta.text}
                  {result?.estimate != null &&
                    ` Difference found: ${signed(result.estimate)}${
                      result.low != null && result.high != null
                        ? ` (between ${signed(result.low)} and ${signed(result.high)})`
                        : ""
                    }.`}
                </p>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-muted-foreground text-sm">The answer shows here once Execution has finished a run.</p>
      )}
      {decides?.use && (
        <div className="flex flex-col gap-2 text-sm">
          <p className="font-medium">{say(decides.use)}</p>
          <dl className="grid gap-x-4 gap-y-1.5 text-muted-foreground sm:grid-cols-[auto_minmax(0,1fr)]">
            {decides.if_it_holds && (
              <>
                <dt className="font-medium text-foreground/80">If it holds</dt>
                <dd>{say(decides.if_it_holds)}</dd>
              </>
            )}
            {decides.if_not && (
              <>
                <dt className="font-medium text-foreground/80">If not</dt>
                <dd>{say(decides.if_not)}</dd>
              </>
            )}
          </dl>
        </div>
      )}
      {reasons.length > 0 && (
        <Note tone="warn">
          <p className="font-semibold">Do not present this as a confirmed result</p>
          <ul className="mt-1 flex list-disc flex-col gap-1 pl-4">
            {reasons.map((r) => (
              <li key={r.text}>{r.text.replace(/^A confirmed claim: (\w)/, (_, c: string) => c.toUpperCase())}</li>
            ))}
          </ul>
        </Note>
      )}
    </Panel>
  );
}

function stageText(stage: ResearchStage, open: boolean): string {
  // what Execution made is the answer itself, already said above the stages
  if (stage.what_it_is && stage.kind !== "execution") return say(stage.what_it_is);
  return open ? "Its answer so far is above." : "The run is finished and its answer is above.";
}

function Stages({
  project,
  report,
  open,
}: {
  project: ProjectItem;
  report: ResearchReport;
  open: ReadonlySet<string>;
}) {
  return (
    <ol className="grid @2xl:grid-cols-2 @5xl:grid-cols-4 grid-cols-1 gap-3">
      {report.first_screen.stages.map((stage, i) => {
        const use = stage.made ? stageUse(stage.kind, stage.usable_for, open.has(stage.kind)) : null;
        return (
          <li key={stage.kind}>
            <Link
              href={stageUrl(project, stage.kind)}
              className="group flex h-full flex-col gap-2 rounded-xl border border-border/80 bg-card p-4 outline-none transition-colors hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sm">
                  <span className="mr-1.5 font-mono font-normal text-muted-foreground">{i + 1}</span>
                  {STAGE_NAME[stage.kind]}
                </span>
                <ArrowUpRight className="size-4 text-muted-foreground group-hover:text-foreground" aria-hidden />
              </span>
              {stage.made ? (
                <>
                  <span className="line-clamp-4 text-muted-foreground text-xs leading-relaxed [overflow-wrap:anywhere]">
                    {stageText(stage, open.has(stage.kind))}
                  </span>
                  {use && (
                    <span className="mt-auto pt-1">
                      <Chip tone={use.tone}>{use.label}</Chip>
                    </span>
                  )}
                </>
              ) : (
                <span className="text-muted-foreground text-xs">
                  {open.has(stage.kind) ? "In progress, nothing to show yet" : "Not started"}
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

function Warnings({ items }: { items: Said[] }) {
  if (!items.length) return null;
  return (
    <Panel title="Check before you rely on it" note="What does not carry from one stage to the next.">
      <Shortened items={items} first={4}>
        {(shown) => (
          <ol className="divide-y divide-border/70 border-border/70 border-t">
            {shown.map((w) => (
              <li key={w.text} className="flex flex-col gap-1 py-3.5">
                <p className="text-sm leading-relaxed [overflow-wrap:anywhere]">
                  {w.tags.map((tag) => (
                    <Tag key={tag}>{tag}</Tag>
                  ))}
                  {w.text}
                </p>
                <p className="text-muted-foreground text-xs leading-relaxed">
                  {w.stage && <span className="font-medium">{STAGE_NAME[w.stage]}</span>}
                  {w.stage && w.why && " · "}
                  {w.why}
                </p>
              </li>
            ))}
          </ol>
        )}
      </Shortened>
    </Panel>
  );
}

const CHAPTERS = [
  { key: "introduction", title: "Introduction" },
  { key: "methods", title: "Methods" },
  { key: "results", title: "Results" },
  { key: "discussion", title: "Discussion" },
] as const;

/** The draft of the paper: facts in order, for a person to write from. */
function Draft({ report }: { report: ResearchReport }) {
  return (
    <div className="flex flex-col gap-3">
      <Note>
        Facts in the order of a paper, for you to write from. Repeated lines are left out here; the downloaded report
        keeps every line with its source.
      </Note>
      <div className="rounded-xl border bg-muted/40 px-2 py-4 sm:px-4 sm:py-8">
        <article className="font-(family-name:--font-lora) mx-auto flex w-full max-w-[52rem] flex-col gap-10 bg-background px-5 py-10 text-[15px] leading-[1.7] shadow-sm ring-1 ring-foreground/5 sm:px-9 sm:py-14">
          {CHAPTERS.map((chapter, i) => (
            <section key={chapter.key} className="flex min-w-0 flex-col gap-5">
              <h2 className="flex items-baseline gap-3 font-semibold text-[20px] text-sky-900 dark:text-sky-200">
                <span className="tabular-nums">{i + 1}</span>
                {chapter.title}
              </h2>
              {(report.report.sections[chapter.key] ?? []).map((section) => {
                const lines = draftLines(section);
                return (
                  <div key={section.title} className="flex min-w-0 flex-col gap-3">
                    <h3 className="font-semibold text-base leading-snug">{section.title}</h3>
                    {lines.length ? (
                      <Shortened items={lines} first={6}>
                        {(shown) => (
                          <ul className="flex list-disc flex-col gap-2.5 pl-5 [overflow-wrap:anywhere]">
                            {shown.map((s) => (
                              <li key={s.text}>
                                {s.tags.length > 0 && <strong className="font-semibold">{s.tags.join(", ")}: </strong>}
                                {s.text}
                                {s.unsourced && (
                                  <span className="ml-1.5 whitespace-nowrap font-sans text-amber-800 text-xs dark:text-amber-300">
                                    no source
                                  </span>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </Shortened>
                    ) : (
                      <p className="text-muted-foreground italic">Nothing to say yet.</p>
                    )}
                  </div>
                );
              })}
            </section>
          ))}
        </article>
      </div>
    </div>
  );
}

function Handovers({ report }: { report: ResearchReport }) {
  return report.handovers.map((h) => {
    const { kept, changed } = changes(h.rows);
    const open = changed.filter((c) => c.tone !== "muted").length;
    return (
      <Panel
        key={`${h.from}-${h.to}`}
        title={`${STAGE_NAME[h.from]} → ${STAGE_NAME[h.to]}`}
        note={h.joined ? "What the next stage did with what it was given." : "Nothing was handed on yet."}
        aside={
          h.joined && (
            <>
              <Chip tone="emerald">{kept} kept</Chip>
              {open > 0 && <Chip tone="amber">{open} to look at</Chip>}
            </>
          )
        }
        bodyClassName={h.joined ? undefined : "pb-0"}
      >
        {changed.length > 0 && (
          <Shortened items={changed} first={5}>
            {(shown) => (
              <ul className="divide-y divide-border/70 border-border/70 border-t">
                {shown.map((c) => (
                  <li key={`${c.label}-${c.what}`} className="flex flex-col gap-1.5 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="min-w-0 flex-1 basis-52 font-medium text-sm leading-snug [overflow-wrap:anywhere]">
                        {c.what}
                      </p>
                      <Chip tone={c.tone}>{c.label}</Chip>
                    </div>
                    {(c.given || c.received) && (
                      <dl className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-2 gap-y-1 text-xs leading-relaxed [overflow-wrap:anywhere]">
                        {c.given && (
                          <>
                            <dt className="text-muted-foreground">Given</dt>
                            <dd>{c.given}</dd>
                          </>
                        )}
                        {c.received && (
                          <>
                            <dt className="text-muted-foreground">Became</dt>
                            <dd>{c.received}</dd>
                          </>
                        )}
                      </dl>
                    )}
                    {c.why && <p className="text-muted-foreground text-xs leading-relaxed">{c.why}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Shortened>
        )}
      </Panel>
    );
  });
}

function Columns({ report }: { report: ResearchReport }) {
  const rows = report.columns.rows;
  if (!rows.length) return null;
  const meanings = rows.some((c) => c.meaning);
  return (
    <Panel title="The columns, from the data to the model" bodyClassName="px-0 pb-0">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Column</TableHead>
            {meanings && <TableHead className="max-sm:hidden">What it is</TableHead>}
            <TableHead>In the plan</TableHead>
            <TableHead className="pr-4">In the model</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((c) => (
            <TableRow key={c.column}>
              <TableCell className="whitespace-normal break-all pl-4 font-mono text-xs">{c.column}</TableCell>
              {meanings && (
                <TableCell className="min-w-52 whitespace-normal text-muted-foreground text-xs max-sm:hidden">
                  {c.meaning}
                </TableCell>
              )}
              <TableCell className="text-xs">{roleOf(c.in_plan_as)}</TableCell>
              <TableCell className="pr-4 text-xs">
                {c.entered_the_model ? (
                  <Chip tone="emerald">Yes</Chip>
                ) : (
                  <span className="text-muted-foreground">No</span>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Panel>
  );
}

function Limits({ report }: { report: ResearchReport }) {
  const themes = limitsByTheme(report);
  if (!themes.length)
    return (
      <Panel title="No limits recorded yet">
        <p className="text-muted-foreground text-sm">They are gathered as each stage finishes its work.</p>
      </Panel>
    );
  return (
    <Panel title="What limits this study" note="Each said once, from every stage." bodyClassName="p-0">
      <div className="divide-y divide-border/70 border-border/70 border-t">
        {themes.map((theme, i) => (
          <Collapsible key={theme.title} defaultOpen={i === 0} className="group">
            <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
              <span className="flex min-w-0 items-center gap-2 font-medium text-sm">
                {theme.title}
                <span className="rounded bg-secondary px-1.5 py-px font-mono font-normal text-[11px] text-muted-foreground tabular-nums">
                  {theme.items.length}
                </span>
              </span>
              <ChevronDown
                className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180"
                aria-hidden
              />
            </CollapsibleTrigger>
            <CollapsibleContent>
              <ul className="flex list-disc flex-col gap-2 pr-4 pb-4 pl-9 text-foreground/90 text-sm leading-relaxed [overflow-wrap:anywhere]">
                {theme.items.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </CollapsibleContent>
          </Collapsible>
        ))}
      </div>
    </Panel>
  );
}

function Loading() {
  return (
    <div className="flex flex-col gap-4">
      <p className="flex items-center gap-2.5 text-muted-foreground text-sm" role="status">
        <LoaderCircle className="size-4 shrink-0 animate-spin" aria-hidden />
        Reading the four stages. The first time can take up to a minute.
      </p>
      <div className="flex flex-col gap-4" aria-hidden>
        <Skeleton className="h-8 w-72 max-w-full rounded-lg" />
        <Skeleton className="h-64 w-full rounded-xl" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {["data", "question", "design", "execution"].map((k) => (
            <Skeleton key={k} className="h-32 rounded-xl" />
          ))}
        </div>
      </div>
    </div>
  );
}

function DownloadMenu({ projectId }: { projectId: string }) {
  const file = useMutation({
    mutationFn: async (name: string) => ({ name, blob: await fetchResearch.file(projectId, name) }),
    onSuccess: ({ name, blob }) => saveProjectFile({ blob, filename: name, contentType: blob.type }, name),
    onError: showApiError,
  });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" disabled={file.isPending}>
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
          <DropdownMenuItem key={f.name} onSelect={() => file.mutate(f.name)}>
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

/** The whole project read as one study: the answer, the draft, and what was lost between the stages. */
export function ResearchReportPage({ project }: { project: ProjectItem }) {
  const key = ["project-research", project.id];
  const research = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => fetchResearch.read(project.id, signal),
    retry: shouldRetryApiQuery,
    staleTime: 60_000,
    refetchInterval: (query) => (query.state.data?.working ? 6000 : false),
  });
  useApiErrorToast(key, research.error);
  const history = useApiQuery(["stage-history", project.id], (signal) => stageRuns.history(project.id, signal));
  const open = openStages(history.data?.data ?? []);
  const report = research.data;
  const made: WorkspaceKind[] = report?.stages_made ?? [];

  return (
    <div className="@container flex w-full min-w-0 flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="font-heading text-3xl tracking-tight">Research report</h1>
          <p className="max-w-3xl text-muted-foreground text-sm">
            The latest work of every stage, read as one study: the answer, how sure it is, and what to check.
          </p>
        </div>
        {made.length > 0 && <DownloadMenu projectId={project.id} />}
      </header>

      {research.isPending && <Loading />}
      {research.isError && !report && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <BookOpenText />
            </EmptyMedia>
            <EmptyTitle>The report is not loaded</EmptyTitle>
            <EmptyDescription>Nothing is lost. Load it again.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" disabled={research.isFetching} onClick={() => void research.refetch()}>
              <RefreshCw data-icon="inline-start" /> Load it again
            </Button>
          </EmptyContent>
        </Empty>
      )}
      {report?.working && <Note tone="info">A stage is still making its results. This page updates by itself.</Note>}
      {report && !made.length && !report.working && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <BookOpenText />
            </EmptyMedia>
            <EmptyTitle>Nothing to report yet</EmptyTitle>
            <EmptyDescription>
              The report writes itself as the stages finish their work. Data preparation comes first.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild>
              <Link href={stageUrl(project, "data")}>Go to Data preparation</Link>
            </Button>
          </EmptyContent>
        </Empty>
      )}
      {report && made.length > 0 && (
        <Tabs defaultValue="summary" className="min-w-0 gap-4">
          <div className="max-w-full overflow-x-auto overflow-y-hidden">
            <TabsList>
              <TabsTrigger value="summary">Summary</TabsTrigger>
              <TabsTrigger value="draft">Draft</TabsTrigger>
              <TabsTrigger value="between">Between stages</TabsTrigger>
              <TabsTrigger value="limits">Limits</TabsTrigger>
            </TabsList>
          </div>
          <TabsContent value="summary" className="flex min-w-0 flex-col gap-4">
            <AnswerCard report={report} />
            <Stages project={project} report={report} open={open} />
            <Warnings items={warnings(report)} />
          </TabsContent>
          <TabsContent value="draft" className="min-w-0">
            <Draft report={report} />
          </TabsContent>
          <TabsContent value="between" className="flex min-w-0 flex-col gap-4">
            <Handovers report={report} />
            <Columns report={report} />
          </TabsContent>
          <TabsContent value="limits" className="min-w-0">
            <Limits report={report} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
