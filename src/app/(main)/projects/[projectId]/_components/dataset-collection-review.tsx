"use client";

import { useState } from "react";

import { ArrowRight, GitBranch, Table2, Unlink } from "lucide-react";

import { Badge } from "@/components/ui/badge";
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
      <dl className="grid grid-cols-3 divide-x rounded-lg border bg-muted/30">
        {[
          { label: "Tables", value: tables.length, icon: Table2 },
          { label: "Suggested links", value: links.length + stackLinks.length, icon: GitBranch },
          { label: "Unlinked tables", value: unlinkedCount, icon: Unlink },
        ].map(({ label, value, icon: Icon }) => (
          <div key={label} className="flex min-w-0 flex-col gap-2 px-3 py-3 sm:px-4">
            <dt className="flex items-center gap-2 text-muted-foreground text-xs">
              <Icon className="hidden size-4 shrink-0 text-primary sm:block" aria-hidden="true" />
              {label}
            </dt>
            <dd className="font-semibold text-xl tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {inspection.suggestions.sampled && (
        <p className="text-muted-foreground text-xs">
          Suggestions are based on sampled data and have not been verified.
        </p>
      )}
      {links.length + stackLinks.length > 0 ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold text-sm">Possible relationships</p>
              <p className="mt-1 text-muted-foreground text-xs">Inspect suggested links between tables.</p>
            </div>
            <Badge variant="secondary">Unverified</Badge>
          </div>
          <ul className="flex flex-col divide-y rounded-lg border">
            {links.map((link) => (
              <li
                key={`${link.via}:${link.name}:${link.key}`}
                className="flex min-w-0 items-start gap-3 p-3 text-sm sm:p-4"
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <GitBranch className="size-4" aria-hidden="true" />
                </span>
                <div className="flex min-w-0 flex-col gap-1.5">
                  <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 font-medium">
                    <span className="break-all">{link.via}</span>
                    <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-label="to" />
                    <span className="break-all">{link.name}</span>
                  </span>
                  <span className="text-muted-foreground text-xs">
                    Suggested key: <span className="font-mono text-foreground">{link.key}</span>
                    {link.cardinality ? ` · ${link.cardinality}` : ""}
                    {link.confidence !== "none" ? ` · ${link.confidence} confidence` : ""}
                  </span>
                </div>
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
          <Button
            variant="outline"
            size="sm"
            className="self-start"
            aria-expanded={showGraph}
            aria-controls="collection-relationship-graph"
            onClick={() => setShowGraph((open) => !open)}
          >
            {showGraph ? "Hide relationships" : "Review relationships"}
          </Button>
          {showGraph && (
            <section id="collection-relationship-graph" aria-label="Suggested relationship graph">
              <p className="pb-2 text-muted-foreground text-xs">
                Suggested graph preview only. No relationship is applied to the collection. Scroll horizontally or use
                the graph controls to explore.
              </p>
              <DatasetPackageRelations
                resources={graphResources}
                suggestion={inspection.suggestions}
                compact
                hideSummary
                readableCanvas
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
