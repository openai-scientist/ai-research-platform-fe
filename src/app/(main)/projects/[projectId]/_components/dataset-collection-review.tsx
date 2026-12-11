"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { type CollectionInspection, collectionReviewSummary } from "@/lib/api/services/inspect-dataset-collection";

import { DatasetPackageRelations } from "./dataset-package-relations";

export function DatasetCollectionReview({ inspection }: { inspection: CollectionInspection }) {
  const [showGraph, setShowGraph] = useState(false);
  const { tables, links, stackLinks, unlinkedCount } = collectionReviewSummary(inspection);
  const primary = inspection.suggestions.primary;
  const graphResources = inspection.resources.map((resource) => {
    const link = links.find((item) => item.name === resource.name);
    return {
      name: resource.name,
      filename: resource.path,
      format: resource.format,
      role: resource.name === primary ? ("primary" as const) : link ? ("lookup" as const) : ("aside" as const),
      key: link?.key ?? null,
      row_count: resource.row_count,
      column_names: resource.column_names ?? [],
    };
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-3 rounded-lg border p-3">
        <div>
          <p className="font-semibold text-lg tabular-nums">{tables.length}</p>
          <p className="text-muted-foreground text-xs">Tables</p>
        </div>
        <div>
          <p className="font-semibold text-lg tabular-nums">{links.length + stackLinks.length}</p>
          <p className="text-muted-foreground text-xs">Suggested links</p>
        </div>
        <div>
          <p className="font-semibold text-lg tabular-nums">{unlinkedCount}</p>
          <p className="text-muted-foreground text-xs">Unlinked tables</p>
        </div>
      </div>
      {inspection.suggestions.sampled && (
        <p className="text-muted-foreground text-xs">
          Suggestions are based on sampled data and have not been verified.
        </p>
      )}
      {links.length + stackLinks.length > 0 ? (
        <div className="flex flex-col gap-3">
          <p className="font-medium text-sm">Possible relationships</p>
          <ul className="flex flex-col divide-y rounded-lg border">
            {links.map((link) => (
              <li key={`${link.via}:${link.name}:${link.key}`} className="flex flex-col gap-1 p-3 text-sm">
                <span className="break-words font-medium">
                  {link.via} → {link.name}
                </span>
                <span className="text-muted-foreground text-xs">
                  Suggested key: {link.key}
                  {link.cardinality ? ` · ${link.cardinality}` : ""}
                  {link.confidence !== "none" ? ` · ${link.confidence} confidence` : ""}
                </span>
              </li>
            ))}
            {stackLinks.map((link) => (
              <li key={`${link.head}:${link.member}`} className="flex flex-col gap-1 p-3 text-sm">
                <span className="break-words font-medium">
                  {link.head} + {link.member}
                </span>
                <span className="text-muted-foreground text-xs">Suggested compatible tables for stacking</span>
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground text-xs">
            Suggestions are unverified and are not saved as relationships. Tables remain independent; you can configure
            relationships after creation.
          </p>
          <Button variant="outline" size="sm" className="self-start" onClick={() => setShowGraph((open) => !open)}>
            {showGraph ? "Hide relationships" : "Review relationships"}
          </Button>
          {showGraph && (
            <section aria-label="Suggested relationship graph">
              <p className="pb-2 text-muted-foreground text-xs">
                Suggested graph preview only. No relationship is applied to the collection.
              </p>
              <DatasetPackageRelations
                resources={graphResources}
                suggestion={inspection.suggestions}
                compact
                hideSummary
              />
            </section>
          )}
        </div>
      ) : (
        <p className="text-muted-foreground text-sm">
          No relationships were suggested. Tables will remain independent and can be explored individually.
        </p>
      )}
      {inspection.suggestions.stacks.some((group) => group.resources.length > 1) && (
        <p className="text-muted-foreground text-xs">
          Unlinked tables exclude tables in suggested compatible groups. No tables are combined automatically.
        </p>
      )}
    </div>
  );
}
