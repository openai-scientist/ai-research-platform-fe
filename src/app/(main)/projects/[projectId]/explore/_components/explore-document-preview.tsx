"use client";

import { useEffect, useMemo, useRef } from "react";

import Link from "next/link";

import { useQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchProjectFiles } from "@/lib/api/services/fetch-project-files";
import { projectRefOf } from "@/lib/projects/project-ref";
import { projectUrl } from "@/lib/projects/project-url";

import type { ActivePaperCitationTarget } from "./explore-papers";

const TEXT_FILE = /\.(txt|md|markdown|json|ya?ml)$/i;
const TEXT_BYTES = 512 * 1024;

/** Splits a document around a quoted passage, however its lines are broken; null when it is not found word for word. */
export function aroundQuote(text: string, quote: string): [string, string, string] | null {
  const words = quote.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const pattern = words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s>*-]+");
  const found = new RegExp(pattern).exec(text);
  if (!found) return null;
  const end = found.index + found[0].length;
  return [text.slice(0, found.index), found[0], text.slice(end)];
}

/** The document's own text, with the cited passage marked and in view. */
function DocumentText({ projectId, target }: { projectId: string; target: ActivePaperCitationTarget }) {
  const markRef = useRef<HTMLElement>(null);
  const query = useQuery({
    queryKey: ["explore", "document-text", projectId, target.projectFileId],
    queryFn: async ({ signal }) => {
      const file = await fetchProjectFiles.download(projectId, target.projectFileId, signal);
      return { text: await file.blob.slice(0, TEXT_BYTES).text(), cut: file.blob.size > TEXT_BYTES };
    },
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  const text = query.data?.text;
  const parts = useMemo(() => (text ? aroundQuote(text, target.quote) : null), [text, target.quote]);

  useEffect(() => {
    if (parts) markRef.current?.scrollIntoView({ block: "center" });
  }, [parts]);

  if (query.isPending) return <Skeleton className="h-40 w-full" />;
  if (!text) return null;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="whitespace-pre-wrap break-words rounded-lg border bg-card p-3 text-xs leading-relaxed">
        {parts ? (
          <>
            {parts[0]}
            <mark ref={markRef} className="rounded-sm bg-yellow-200 px-0.5 text-foreground dark:bg-yellow-500/30">
              {parts[1]}
            </mark>
            {parts[2]}
          </>
        ) : (
          text
        )}
      </div>
      {query.data?.cut && <p className="text-muted-foreground text-xs">Only the first 512 KB are shown here.</p>}
    </div>
  );
}

export function ExploreDocumentPreview({
  target,
  projectId,
}: {
  target: ActivePaperCitationTarget;
  projectId?: string;
}) {
  const readable = Boolean(projectId) && TEXT_FILE.test(target.filename ?? target.title);
  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto p-4 text-sm [overflow-wrap:anywhere]">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h3 className="min-w-0 break-words font-medium">{target.title}</h3>
        {projectId && (
          <Button asChild variant="outline" size="xs">
            <Link href={projectUrl(projectRefOf(projectId), "/files")}>
              <FileText data-icon="inline-start" />
              Open Documents
            </Link>
          </Button>
        )}
      </div>
      {target.locator?.type === "row" && (
        <p className="text-muted-foreground">
          {target.locator.sheet ? `Sheet ${target.locator.sheet} · ` : ""}Row {target.locator.row}
        </p>
      )}
      {target.locator?.type === "section" && (
        <p className="text-muted-foreground">
          {target.locator.headings.join(" / ") || `Passage ${target.locator.chunk_index + 1}`}
        </p>
      )}
      {target.locator?.type === "page" && <p className="text-muted-foreground">Page {target.locator.page}</p>}
      {target.quote && (
        <blockquote className="whitespace-pre-wrap break-words border-l-2 pl-3">{target.quote}</blockquote>
      )}
      {!target.quote && !readable && (
        <p className="text-muted-foreground">
          Click a number such as [1] in an answer to see the passage it came from here.
        </p>
      )}
      {readable && projectId && <DocumentText key={target.projectFileId} projectId={projectId} target={target} />}
    </div>
  );
}
