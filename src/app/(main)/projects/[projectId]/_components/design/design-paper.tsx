"use client";

import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";

import { cn } from "cn";
import { BookOpen, Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { showApiError } from "@/hooks/use-api";
import { usePlanDocumentQuery } from "@/hooks/use-design-query";
import { type Design, type ExportFormat, fetchDesign, type PlanBlock } from "@/lib/api/services/fetch-design";

import { saveProjectFile } from "../project-file-download";

const serif = "font-(family-name:--font-lora)";

const FILES: { format: ExportFormat; label: string; hint: string }[] = [
  { format: "pdf", label: "PDF", hint: "These pages, compiled by tectonic" },
  { format: "tex", label: "LaTeX", hint: "The source of the PDF" },
  { format: "ipynb", label: "Notebook", hint: "Runs one split again without the platform" },
  { format: "json", label: "JSON", hint: "The machine-readable plan Execution reads" },
];

/** Text with **bold** and `code` marks, as the plan writes them. */
function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*.+?\*\*|`[^`]+`)/g);
  return (
    <>
      {parts.map((part, i) => {
        // biome-ignore lint/suspicious/noArrayIndexKey: parts of one string, in order
        if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <b key={i}>{part.slice(2, -2)}</b>;
        if (part.startsWith("`") && part.endsWith("`") && part.length > 2)
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: parts of one string, in order
            <code key={i} className="font-mono text-[0.82em]">
              {part.slice(1, -1)}
            </code>
          );
        // biome-ignore lint/suspicious/noArrayIndexKey: parts of one string, in order
        return <Fragment key={i}>{part}</Fragment>;
      })}
    </>
  );
}

function Block({ block }: { block: PlanBlock }): ReactNode {
  switch (block.type) {
    case "pairs":
      return (
        <table className="w-full border-foreground/70 border-y-[1.5px] text-[13.5px] leading-snug">
          <tbody>
            {block.rows.map(([k, v]) => (
              <tr key={k} className="align-top">
                <th scope="row" className="w-[34%] py-1.5 pr-4 text-left font-normal text-muted-foreground">
                  {k}
                </th>
                <td className="break-words py-1.5">
                  <Inline text={v} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    case "table":
      return (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[32rem] border-foreground/70 border-y-[1.5px] text-[13px] leading-snug">
            <thead>
              <tr className="border-foreground/40 border-b">
                {block.head.map((h) => (
                  <th key={h} scope="col" className="py-1.5 pr-3 text-left font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: rows of the plan, in order
                <tr key={r} className="align-top">
                  {row.map((cell, c) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: cells of one row, in order
                    <td key={c} className="break-words py-1.5 pr-3">
                      <Inline text={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "list":
      return (
        <ul className="flex list-disc flex-col gap-1 pl-5">
          {block.items.map((item) => (
            <li key={item}>
              <Inline text={item} />
            </li>
          ))}
        </ul>
      );
    case "quote":
      return (
        <blockquote className="mx-6 italic">
          <Inline text={block.text} />
        </blockquote>
      );
    case "subhead":
      return <p className="font-semibold">{block.text}</p>;
    default:
      return (
        <p>
          <Inline text={block.text} />
        </p>
      );
  }
}

/** The analysis plan as pages: the same sections, in the same order, the PDF is compiled from. */
export function PlanPaper({
  projectId,
  workspaceId,
  design,
}: {
  projectId: string;
  workspaceId: string;
  design: Design;
}) {
  const doc = usePlanDocumentQuery(projectId, workspaceId, design.id, design.base_seq);
  const [active, setActive] = useState<string | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<ExportFormat | null>(null);

  useEffect(() => {
    const root = page.current;
    if (!root || !doc.data) return;
    const seen = new IntersectionObserver(
      (entries) => {
        const top = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActive(top.target.id);
      },
      { rootMargin: "0px 0px -70% 0px" },
    );
    for (const el of root.querySelectorAll("section[id]")) seen.observe(el);
    return () => seen.disconnect();
  }, [doc.data]);

  async function download(format: ExportFormat) {
    setBusy(format);
    try {
      const file = await fetchDesign.download(projectId, workspaceId, design.id, format);
      saveProjectFile(file, `${design.title}.${format}`);
    } catch (error) {
      showApiError(error);
    } finally {
      setBusy(null);
    }
  }

  const d = doc.data;
  return (
    <section aria-label="Analysis plan" className="rounded-xl bg-card ring-1 ring-foreground/10">
      <header className="flex flex-wrap items-center gap-3 border-b px-4 py-3 sm:px-5">
        <span className="grid size-9 place-items-center rounded-lg bg-foreground text-background">
          <BookOpen className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-sm">Statistical analysis plan</h3>
          <p className="text-muted-foreground text-xs">
            {d?.locked
              ? "The document Execution follows, exactly as locked"
              : "A draft: it changes with every decision until the Project Manager locks it"}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {FILES.map((f) => (
            <Button
              key={f.format}
              size="sm"
              variant={f.format === "pdf" ? "default" : "outline"}
              title={f.hint}
              disabled={busy !== null || !design.protocol}
              onClick={() => void download(f.format)}
            >
              <Download data-icon="inline-start" />
              {busy === f.format ? "Preparing…" : f.label}
            </Button>
          ))}
        </div>
      </header>

      {!d ? (
        <div className="flex flex-col gap-3 p-6" aria-busy="true">
          <Skeleton className="mx-auto h-7 w-1/2" />
          <Skeleton className="mx-auto h-4 w-2/3" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : (
        <div className="grid min-w-0 lg:grid-cols-[14rem_minmax(0,1fr)]">
          <nav aria-label="Sections of the plan" className="rounded-bl-xl border-r bg-muted/30 p-2 max-lg:hidden">
            <ol className="sticky top-3 flex flex-col gap-0.5">
              {d.sections.map((s, i) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() =>
                      document.getElementById(`plan-${s.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" })
                    }
                    className={cn(
                      "grid w-full grid-cols-[1.5rem_minmax(0,1fr)] items-baseline rounded-md px-2 py-1.5 text-left text-[13px]",
                      active === `plan-${s.id}` ? "bg-foreground text-background" : "hover:bg-muted",
                    )}
                  >
                    <span
                      className={cn(
                        "font-mono text-[11px]",
                        active === `plan-${s.id}` ? "opacity-70" : "text-muted-foreground",
                      )}
                    >
                      {i + 1}
                    </span>
                    <span className="truncate">{s.title}</span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          <div className="min-w-0 rounded-b-xl bg-muted/40 px-2 py-6 sm:px-6 sm:py-8 lg:rounded-bl-none">
            <article
              ref={page}
              className={cn(
                "mx-auto flex w-full max-w-[52rem] flex-col gap-7 bg-background px-5 py-10 text-[15px] leading-[1.7] shadow-sm ring-1 ring-foreground/5 sm:px-14 sm:py-14",
                serif,
              )}
            >
              <header className="flex flex-col items-center gap-2 text-center">
                <p className="font-sans text-muted-foreground text-xs">
                  {d.project} · {d.design} · version {d.version}
                </p>
                <h1 className="font-semibold text-[28px] leading-tight tracking-tight">{d.title}</h1>
                <p className="max-w-[40rem] text-[17px] leading-snug">{d.question}</p>
                <p className="font-sans text-muted-foreground text-xs">
                  {d.locked ? "Locked" : `${d.status} · not locked`}
                </p>
              </header>
              {!d.locked && (
                <p className="bg-sky-500/10 px-4 py-2.5 font-sans text-[13px]">
                  <b>Not locked.</b> This plan may still change; Execution runs only a locked plan.
                </p>
              )}
              {d.sections.map((s, i) => (
                <section key={s.id} id={`plan-${s.id}`} className="flex scroll-mt-4 flex-col gap-3">
                  <h2 className="flex items-baseline gap-3 font-semibold text-[18px] text-sky-900 dark:text-sky-200">
                    <span className="tabular-nums">{i + 1}</span>
                    {s.title}
                  </h2>
                  {s.blocks.map((b, j) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: blocks of one section, in order
                    <Block key={j} block={b} />
                  ))}
                </section>
              ))}
            </article>
          </div>
        </div>
      )}
    </section>
  );
}
