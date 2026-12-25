"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { BookOpen, ChevronDown, Download, RefreshCw } from "lucide-react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import type { ExecutionContents, ExecutionFigure, ExecutionMember } from "@/lib/api/services/fetch-execution";

import { saveProjectFile } from "../project-file-download";
import { wholeFigure } from "./curves";
import { figureOfFile } from "./curves-model";
import { hypothesisTag, metricOf } from "./execution-model";
import { BareFigures } from "./figures";
import { IntervalPlot, type IntervalRow } from "./interval-plot";
import {
  cellOf,
  FILE_GROUPS,
  type NamedFile,
  namedFiles,
  type PackageFile,
  parseCsv,
  promisedNames,
  readableReport,
  readableTable,
  reportSections,
  splitTable,
  textOf,
} from "./package-files";

const serif = "font-(family-name:--font-lora)";
const MAX_ROWS = 200;

const cellClass = "min-w-20 break-words py-1.5 pr-4 align-top";

/** The report on the page: the tables and headings of the analysis plan of Design. */
const REPORT: Components = {
  h3: ({ children }) => <h3 className="pt-2 font-semibold text-base leading-snug">{children}</h3>,
  ul: ({ children }) => <ul className="flex list-disc flex-col gap-1.5 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="flex list-decimal flex-col gap-1.5 pl-5">{children}</ol>,
  code: ({ children }) => <code className="break-words font-mono text-[0.82em]">{children}</code>,
  a: ({ children, href }) => (
    <a href={href} target="_blank" rel="noreferrer" className="underline underline-offset-2">
      {children}
    </a>
  ),
  table: ({ children }) => (
    <div className="overflow-x-auto">
      <table className="w-full border-foreground/70 border-y-[1.5px] text-[13px] leading-snug">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="border-foreground/40 border-b">{children}</thead>,
  th: ({ children }) => <th className={cn(cellClass, "text-left font-semibold")}>{children}</th>,
  // a sentence in a wide table gets the room to be read
  td: ({ children }) => (
    <td className={cn(cellClass, typeof children === "string" && children.length > 40 && "min-w-60")}>{children}</td>
  ),
};

function download(file: PackageFile, bytes: Uint8Array<ArrayBuffer>) {
  const filename = file.path.split("/").at(-1) ?? "file";
  saveProjectFile({ blob: new Blob([bytes]), filename, contentType: "" }, filename);
}

/** The intervals of a file that holds differences with their limits. */
function intervals(head: string[], lines: string[][], name: (result: string) => string): IntervalRow[] {
  const [label, estimate, low, high, part] = ["result", "estimate", "low", "high", "part"].map((h) => head.indexOf(h));
  if ([label, estimate, low, high].some((at) => at < 0)) return [];
  const parts = new Set(lines.map((l) => l[part]));
  return lines
    .filter((l) => l[estimate] !== "")
    .map((l) => ({
      label: `${name(l[label])}${parts.size > 1 ? `, ${l[part] === "development" ? "development rows" : "rows kept aside"}` : ""}`,
      estimate: Number(l[estimate]),
      low: l[low] === "" ? null : Number(l[low]),
      high: l[high] === "" ? null : Number(l[high]),
    }));
}

function DataTable({ file, design }: { file: string[][]; design: ExecutionContents["designs"][number] | undefined }) {
  const { head, rows, columns } = readableTable(file, design);
  const wide = (c: number) => ["label", "result", "not_carried_out"].includes(columns[c]);
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a wide table is scrolled with the keyboard
    <section className="overflow-x-auto" tabIndex={0} aria-label="Rows of the file">
      <table className="w-full border-foreground/70 border-y-[1.5px] text-[13px] leading-snug">
        <thead className="border-foreground/40 border-b">
          <tr>
            {head.map((h, c) => (
              <th
                key={columns[c]}
                scope="col"
                className={cn(cellClass, "text-left font-semibold first-letter:uppercase")}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {rows.slice(0, MAX_ROWS).map((line, r) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows of a file, in order
            <tr key={r}>
              {line.map((cell, c) => (
                <td
                  // biome-ignore lint/suspicious/noArrayIndexKey: cells of one row, in order
                  key={c}
                  className={cn(cellClass, "tabular-nums", wide(c) && "min-w-56")}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function CsvView({
  text,
  design,
  figure,
}: {
  text: string;
  design: ExecutionContents["designs"][number] | undefined;
  /** What the plan says of the figure this file holds; undefined for a table. */
  figure: ExecutionFigure | undefined;
}) {
  const file = parseCsv(text);
  const drawing = figure && wholeFigure(figureOfFile(figure, file), design);
  // the checks beside the main result are read in their table, not in the plot of the main one
  const isMain = !file[0]?.includes("analysis");
  const plot = isMain && !drawing ? intervals(file[0] ?? [], file.slice(1), (id) => cellOf("result", id, design)) : [];
  const numbers = (
    <>
      {splitTable(file).map((part, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one file, in order
        <DataTable key={i} file={part} design={design} />
      ))}
      <p className="text-muted-foreground text-xs">
        {file.length - 1 > MAX_ROWS && `Only the first ${MAX_ROWS} rows are shown. `}
        Numbers are rounded here; the downloaded file keeps every digit.
      </p>
    </>
  );
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {plot.length > 0 && (
        <IntervalPlot
          rows={plot}
          margin={design?.rule.smallest_difference}
          unit={metricOf(design?.metric ?? "").short}
          higherIsBetter={design?.rule.higher_is_better}
        />
      )}
      {drawing && (
        <BareFigures>
          <div className="flex min-w-0 flex-col gap-8">{drawing}</div>
        </BareFigures>
      )}
      {drawing || (figure && plot.length > 0) ? (
        <Collapsible className="group flex min-w-0 flex-col gap-4 border-t pt-4">
          <CollapsibleTrigger className="inline-flex cursor-pointer items-center gap-1.5 self-start rounded-sm text-muted-foreground text-sm outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            The numbers behind the figure
            <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180" aria-hidden />
          </CollapsibleTrigger>
          <CollapsibleContent className="flex min-w-0 flex-col gap-4">{numbers}</CollapsibleContent>
        </Collapsible>
      ) : (
        numbers
      )}
    </div>
  );
}

function PageSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true">
      <Skeleton className="h-7 w-1/2" />
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

function FilePage({
  named,
  packageId,
  contents,
}: {
  named: NamedFile;
  packageId: string;
  contents: ExecutionContents | undefined;
}) {
  const { file, label, tag } = named;
  const body = useQuery({
    queryKey: ["execution-package-file", packageId, file.path],
    queryFn: async () => {
      const bytes = await file.bytes();
      return { bytes, text: new TextDecoder().decode(bytes) };
    },
    staleTime: 60_000,
    gcTime: 60_000,
  });
  const design = contents?.designs.find((d) => file.path.includes(d.design));
  const shown = contents?.figures.find(
    (f) => design && f.design === design.design && file.path.endsWith(`/${f.id}.csv`),
  );
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-60">
          <h3 className="font-semibold text-lg leading-snug">
            {tag && <span className="text-muted-foreground">{tag} · </span>}
            {label}
          </h3>
          {shown && <p className="mt-1 text-muted-foreground text-sm leading-relaxed">{shown.shows}</p>}
        </div>
        <Button
          size="sm"
          variant="outline"
          disabled={!body.data}
          onClick={() => body.data && download(file, body.data.bytes)}
        >
          <Download data-icon="inline-start" /> Download file
        </Button>
      </header>
      {body.isPending && <PageSkeleton />}
      {body.isError && (
        <p className="text-muted-foreground text-sm">This file cannot be shown here. It is in the ZIP.</p>
      )}
      {body.data && <CsvView text={body.data.text} design={design} figure={shown} />}
    </div>
  );
}

const navItem = (on: boolean) =>
  cn(
    "w-full rounded-md px-2 py-1.5 text-left text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
    on ? "bg-foreground text-background" : "hover:bg-muted",
  );

function NavGroup({ label, open, children }: { label: string; open: boolean; children: ReactNode }) {
  return (
    <Collapsible defaultOpen={open}>
      <CollapsibleTrigger className="group flex w-full items-center justify-between rounded-md px-2 py-1.5 font-medium text-[13px] outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
        {label}
        <ChevronDown
          className="size-3.5 text-muted-foreground transition-transform group-data-[state=open]:rotate-180"
          aria-hidden
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="pb-1">{children}</CollapsibleContent>
    </Collapsible>
  );
}

/** The research package, read on the page: its report as a document, and every file behind it. */
export function PackageReader({
  packageId,
  title,
  version,
  files,
  failed,
  onRetry,
  members,
  contents,
}: {
  /** One version of one package: what was read of it is kept under this. */
  packageId: string;
  title: string;
  version: number;
  /** Undefined while the package is fetched. */
  files: PackageFile[] | undefined;
  failed: boolean;
  onRetry(): void;
  members: readonly ExecutionMember[];
  contents: ExecutionContents | undefined;
}) {
  // the path of the file on the page; null shows the report
  const [picked, setPicked] = useState<string | null>(null);
  const [active, setActive] = useState("report-1");
  const box = useRef<HTMLElement>(null);
  const goTo = useRef<string | null>(null);
  // a section just chosen stays marked while the page moves to it
  const heldUntil = useRef(0);

  const read = useQuery({
    queryKey: ["execution-package-report", packageId],
    queryFn: async () => {
      const text = async (path: string) => {
        const file = files?.find((f) => f.path === path);
        return file ? await textOf(file) : "";
      };
      return { report: await text("report.md"), promises: await text("promises.csv") };
    },
    enabled: Boolean(files),
    staleTime: Number.POSITIVE_INFINITY,
  });

  const page = useMemo(() => {
    if (!files || !read.data) return null;
    const tagOf = (design: string) => hypothesisTag(design, members, contents);
    const known = members.map((m) => ({ id: m.member, design: m.design_id, tag: tagOf(m.design_id) }));
    return {
      sections: reportSections(readableReport(read.data.report, known, contents?.designs ?? [])),
      named: namedFiles(files, promisedNames(read.data.promises), tagOf),
    };
  }, [files, read.data, members, contents]);

  const file = page?.named.find((n) => n.file.path === picked);
  const onReport = !file;

  useEffect(() => {
    const root = box.current;
    if (!root || !page || !onReport) return;
    // a section chosen while a file was on the page
    if (goTo.current) root.querySelector(`#${goTo.current}`)?.scrollIntoView({ block: "start" });
    goTo.current = null;
    const follow = () => {
      if (Date.now() < heldUntil.current) return;
      // the last sections are too short to reach the top: they are read once the end is on screen
      const line = root.getBoundingClientRect().bottom <= window.innerHeight ? 0.9 : 0.3;
      const passed = [...root.querySelectorAll("section[id]")].filter(
        (el) => el.getBoundingClientRect().top <= window.innerHeight * line,
      );
      setActive(passed.at(-1)?.id ?? "report-1");
    };
    // the page scrolls inside the studio, not the window: its events are only seen on the way down
    document.addEventListener("scroll", follow, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", follow, { capture: true });
  }, [page, onReport]);

  function open(value: string) {
    if (!value.startsWith("report-")) {
      setPicked(value);
      box.current?.scrollIntoView({ block: "start" });
      return;
    }
    setActive(value);
    heldUntil.current = Date.now() + 1200;
    if (onReport)
      return box.current?.querySelector(`#${value}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    goTo.current = value;
    setPicked(null);
  }

  const sections = page?.sections.filter((s) => s.title) ?? [];
  const groups = FILE_GROUPS.map((g) => ({ ...g, files: page?.named.filter((n) => n.group === g.key) ?? [] })).filter(
    (g) => g.files.length,
  );
  const others = page && files ? files.length - page.named.length - 1 : 0;
  const nameOf = (n: NamedFile) => (n.tag ? `${n.tag} · ${n.label}` : n.label);

  return (
    <section
      ref={box}
      aria-label="Research package"
      className="@container scroll-mt-3 rounded-xl border border-border/80 bg-card"
    >
      <header className="flex items-center gap-3 border-b px-4 py-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-foreground text-background">
          <BookOpen className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-sm">Read the package</h3>
          <p className="text-muted-foreground text-xs">
            The report with its tables and figures.
            {others > 0 && ` The ZIP has ${others} more files, to check the study or run it again.`}
          </p>
        </div>
      </header>

      {!page ? (
        <div className="p-6">
          {failed || read.isError ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-muted-foreground text-sm">The package is not loaded.</p>
              <Button size="sm" variant="outline" onClick={onRetry}>
                <RefreshCw data-icon="inline-start" /> Load it again
              </Button>
            </div>
          ) : (
            <PageSkeleton />
          )}
        </div>
      ) : (
        <>
          <div className="@3xl:hidden border-b p-3">
            <Select value={file ? file.file.path : active} onValueChange={open}>
              <SelectTrigger aria-label="Part of the package" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectLabel>Report</SelectLabel>
                  {sections.map((s, i) => (
                    <SelectItem key={s.id} value={s.id}>
                      {i + 1}. {s.title}
                    </SelectItem>
                  ))}
                </SelectGroup>
                {groups.map((g) => (
                  <SelectGroup key={g.key}>
                    <SelectLabel>{g.label}</SelectLabel>
                    {g.files.map((n) => (
                      <SelectItem key={n.file.path} value={n.file.path}>
                        {nameOf(n)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid min-w-0 @3xl:grid-cols-[14rem_minmax(0,1fr)]">
            <nav aria-label="Parts of the package" className="@max-3xl:hidden rounded-bl-xl border-r bg-muted/30 p-2">
              <div className="sticky top-3 flex max-h-[calc(100dvh-7rem)] flex-col gap-1 overflow-y-auto">
                <NavGroup label="Report" open>
                  <ol className="flex flex-col gap-0.5">
                    {sections.map((s, i) => {
                      const on = onReport && active === s.id;
                      return (
                        <li key={s.id}>
                          <button
                            type="button"
                            aria-current={on || undefined}
                            title={s.title}
                            onClick={() => open(s.id)}
                            className={cn(navItem(on), "grid grid-cols-[1.5rem_minmax(0,1fr)] items-baseline")}
                          >
                            <span className={cn("font-mono text-[11px]", on ? "opacity-70" : "text-muted-foreground")}>
                              {i + 1}
                            </span>
                            <span className="truncate">{s.title}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                </NavGroup>
                {groups.map((g) => (
                  <NavGroup key={g.key} label={g.label} open>
                    <ul className="flex flex-col gap-0.5">
                      {g.files.map((n) => {
                        const on = file === n;
                        return (
                          <li key={n.file.path}>
                            <button
                              type="button"
                              aria-current={on || undefined}
                              title={nameOf(n)}
                              onClick={() => open(n.file.path)}
                              className={cn(navItem(on), "flex items-baseline gap-2")}
                            >
                              {n.tag && (
                                <span
                                  className={cn(
                                    "shrink-0 font-mono text-[11px]",
                                    on ? "opacity-70" : "text-muted-foreground",
                                  )}
                                >
                                  {n.tag}
                                </span>
                              )}
                              <span className="truncate">{n.label}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </NavGroup>
                ))}
              </div>
            </nav>
            <div className="min-w-0 rounded-b-xl bg-muted/40 @3xl:px-4 px-2 @3xl:py-8 py-4">
              {file ? (
                <article className="mx-auto w-full max-w-[60rem] bg-background @3xl:p-8 px-4 py-6 shadow-sm ring-1 ring-foreground/5">
                  <FilePage key={file.file.path} named={file} packageId={packageId} contents={contents} />
                </article>
              ) : (
                <article
                  className={cn(
                    "mx-auto flex w-full max-w-[52rem] flex-col gap-8 bg-background @3xl:px-9 px-5 @3xl:py-14 py-10 text-[15px] leading-[1.7] shadow-sm ring-1 ring-foreground/5",
                    serif,
                  )}
                >
                  <header className="flex flex-col items-center gap-2 text-center">
                    <p className="font-sans text-muted-foreground text-xs">Research package · version {version}</p>
                    <h1 className="break-words font-semibold text-[28px] leading-tight tracking-tight">{title}</h1>
                  </header>
                  {page.sections.map((s) => (
                    <section key={s.id} id={s.id} className="flex min-w-0 scroll-mt-4 flex-col gap-3 break-words">
                      {s.title && (
                        <h2 className="flex items-baseline gap-3 font-semibold text-[18px] text-sky-900 dark:text-sky-200">
                          <span className="tabular-nums">{sections.indexOf(s) + 1}</span>
                          {s.title}
                        </h2>
                      )}
                      <Markdown skipHtml remarkPlugins={[remarkGfm]} components={REPORT}>
                        {s.body}
                      </Markdown>
                    </section>
                  ))}
                </article>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
