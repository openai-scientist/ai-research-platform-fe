import { ExternalLink } from "lucide-react";

export interface ProposedPaper {
  id: string;
  title: string;
  year: number | null;
  doi: string | null;
  retracted: boolean;
  open: boolean;
}

/** The papers a source approval is about. Titles come from outside, between the backend's markers. */
export function parseProposedPapers(raw: unknown): ProposedPaper[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((value) => {
    if (!value || typeof value !== "object") return [];
    const paper = value as Record<string, unknown>;
    const title = String(paper.title ?? "")
      .replace(/<<(?:outside|end):[^>]*>>/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!title) return [];
    const doi = typeof paper.doi === "string" ? paper.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").trim() : "";
    return [
      {
        id: String(paper.id ?? title),
        title,
        year: typeof paper.year === "number" ? paper.year : null,
        doi: /^10\.\d{4,}\/\S+$/.test(doi) ? doi : null,
        retracted: paper.retracted === true,
        open: paper.open === true,
      },
    ];
  });
}

/** What the researcher lets into the review, by name, so an approval is not given blind. */
export function ProposedPapers({ papers }: { papers: readonly ProposedPaper[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-muted-foreground text-xs">
        {papers.length} {papers.length === 1 ? "paper" : "papers"} to read and screen. Approving does not accept them as
        evidence.
      </p>
      <ul className="max-h-56 divide-y divide-border/70 overflow-y-auto rounded-lg border bg-background">
        {papers.map((paper) => (
          <li key={paper.id} className="flex flex-col gap-0.5 px-2.5 py-2 text-xs">
            <span className="font-medium text-foreground leading-snug">{paper.title}</span>
            <span className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground">
              {paper.year && <span>{paper.year}</span>}
              {paper.open && <span>· Open access</span>}
              {paper.retracted && <span className="font-medium text-destructive">· Retracted</span>}
              {paper.doi && (
                <a
                  href={`https://doi.org/${encodeURI(paper.doi)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 text-foreground/80 underline-offset-4 hover:underline"
                >
                  {paper.doi}
                  <ExternalLink className="size-2.5" aria-hidden="true" />
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
