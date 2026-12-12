import type { ActivePaperCitationTarget } from "./explore-papers";

export function ExploreDocumentPreview({ target }: { target: ActivePaperCitationTarget }) {
  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto p-4 text-sm [overflow-wrap:anywhere]">
      <h3 className="break-words font-medium">{target.title}</h3>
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
      {target.quote ? (
        <blockquote className="whitespace-pre-wrap break-words border-l-2 pl-3">{target.quote}</blockquote>
      ) : (
        <p className="text-muted-foreground">
          No citation excerpt is available. Open the document from the project Documents library.
        </p>
      )}
    </div>
  );
}
