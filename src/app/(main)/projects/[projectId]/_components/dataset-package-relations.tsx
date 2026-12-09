"use client";

import { cn } from "cn";
import { ArrowDown, ArrowLeft, FileText, KeyRound, Layers, Table2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { PackageResourceRole } from "@/lib/api/services/dataset-package-schemas";

import { ResourceRoleBadge } from "./dataset-package-badge";

export interface RelationDiagramResource {
  name: string;
  format: string;
  role: PackageResourceRole;
  key: string | null;
  row_count: number | null;
  column_names: readonly string[];
}

function ResourceNodeIcon({ role }: { role: PackageResourceRole }) {
  if (role === "aside") {
    return <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />;
  }
  if (role === "stack") {
    return <Layers className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />;
  }
  return (
    <Table2
      className={cn(
        "size-3.5 shrink-0",
        role === "primary" ? "text-sky-600 dark:text-sky-400" : "text-violet-600 dark:text-violet-400",
      )}
      aria-hidden="true"
    />
  );
}

function ResourceNode({
  resource,
  selected,
  onSelect,
  highlight = false,
}: {
  resource: RelationDiagramResource;
  selected: boolean;
  onSelect?: (name: string) => void;
  highlight?: boolean;
}) {
  const body = (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-1.5 rounded-lg border px-3 py-2.5 text-left transition-colors",
        highlight ? "border-sky-500/45 bg-sky-500/5" : "border-border bg-background",
        selected && "ring-2 ring-ring/50",
        onSelect && "cursor-pointer hover:border-foreground/30 hover:bg-muted/40",
      )}
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 font-medium text-sm">
          <ResourceNodeIcon role={resource.role} />
          <span className="truncate" title={resource.name}>
            {resource.name}
          </span>
        </span>
        <ResourceRoleBadge role={resource.role} />
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-muted-foreground text-xs tabular-nums">
        <span className="uppercase">{resource.format}</span>
        {resource.row_count !== null && <span>{resource.row_count.toLocaleString("en-US")} rows</span>}
        {resource.column_names.length > 0 && <span>{resource.column_names.length} cols</span>}
      </div>
    </div>
  );

  if (!onSelect) return body;
  return (
    <button
      type="button"
      onClick={() => onSelect(resource.name)}
      className="w-full min-w-0 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {body}
    </button>
  );
}

/**
 * Small Data Package relations diagram:
 * Primary in the middle, Lookups joined into Primary by key, Stacks underneath Primary,
 * and Aside files listed quietly at the bottom.
 */
export function DatasetPackageRelations({
  resources,
  selectedResource,
  onSelectResource,
  compact = false,
}: {
  resources: readonly RelationDiagramResource[];
  selectedResource?: string;
  onSelectResource?: (name: string) => void;
  compact?: boolean;
}) {
  const primaries = resources.filter((item) => item.role === "primary");
  const primary = primaries[0] ?? null;
  const lookups = resources.filter((item) => item.role === "lookup");
  const stacks = resources.filter((item) => item.role === "stack");
  const asides = resources.filter((item) => item.role === "aside");

  const diagram = (
    <div className="flex min-w-0 flex-col gap-4">
      <div
        className={cn(
          "grid min-w-0 gap-3",
          lookups.length > 0 ? "md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:items-start" : "grid-cols-1",
        )}
      >
        {/* Center / Primary column with Stacks directly underneath */}
        <div className="flex min-w-0 flex-col gap-2">
          {primary ? (
            <ResourceNode
              resource={primary}
              highlight
              selected={selectedResource === primary.name}
              onSelect={onSelectResource}
            />
          ) : (
            <div className="rounded-lg border border-dashed px-3 py-4 text-center text-muted-foreground text-xs">
              No primary table selected
            </div>
          )}

          {stacks.length > 0 && (
            <div className="flex min-w-0 flex-col items-center gap-2">
              <div className="flex items-center gap-1.5 text-muted-foreground text-xs">
                <ArrowDown className="size-3.5" aria-hidden="true" />
                <span>Stacked rows ({stacks.length})</span>
              </div>
              <div className="flex w-full min-w-0 flex-col gap-2">
                {stacks.map((stack) => (
                  <ResourceNode
                    key={stack.name}
                    resource={stack}
                    selected={selectedResource === stack.name}
                    onSelect={onSelectResource}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Connector between Primary and Lookups */}
        {lookups.length > 0 && (
          <div className="flex items-center justify-center gap-1.5 text-muted-foreground text-xs md:flex-col md:pt-5">
            <ArrowLeft className="hidden size-4 md:block" aria-hidden="true" />
            <span className="rounded-full border bg-muted/50 px-2 py-0.5 text-[11px]">Joined by key</span>
          </div>
        )}

        {/* Lookups connected to Primary */}
        {lookups.length > 0 && (
          <div className="flex min-w-0 flex-col gap-2">
            {lookups.map((lookup) => (
              <div key={lookup.name} className="flex min-w-0 flex-col gap-1">
                <div className="flex items-center gap-1.5 px-1 text-muted-foreground text-xs">
                  <KeyRound className="size-3 shrink-0 text-violet-600 dark:text-violet-400" aria-hidden="true" />
                  <span className="truncate font-mono text-[11px]">
                    {lookup.key ? `key: ${lookup.key}` : "key not selected"}
                  </span>
                </div>
                <ResourceNode
                  resource={lookup}
                  selected={selectedResource === lookup.name}
                  onSelect={onSelectResource}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {asides.length > 0 && (
        <div className="flex min-w-0 flex-col gap-1.5 border-t pt-3">
          <span className="text-muted-foreground text-xs">Aside (kept with package, not combined)</span>
          <div className="flex flex-wrap gap-1.5">
            {asides.map((aside) =>
              onSelectResource ? (
                <button
                  key={aside.name}
                  type="button"
                  onClick={() => onSelectResource(aside.name)}
                  className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Badge
                    variant={selectedResource === aside.name ? "default" : "outline"}
                    className="gap-1 font-normal"
                  >
                    <FileText data-icon="inline-start" aria-hidden="true" />
                    <span className="max-w-44 truncate">{aside.name}</span>
                    <span className="uppercase opacity-70">{aside.format}</span>
                  </Badge>
                </button>
              ) : (
                <Badge key={aside.name} variant="outline" className="gap-1 font-normal">
                  <FileText data-icon="inline-start" aria-hidden="true" />
                  <span className="max-w-44 truncate">{aside.name}</span>
                  <span className="uppercase opacity-70">{aside.format}</span>
                </Badge>
              ),
            )}
          </div>
        </div>
      )}
    </div>
  );

  if (compact) return diagram;

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Package relations</CardTitle>
        <CardDescription>
          Primary table with stacked rows below and lookup tables joined by shared keys.
        </CardDescription>
      </CardHeader>
      <CardContent>{diagram}</CardContent>
    </Card>
  );
}
