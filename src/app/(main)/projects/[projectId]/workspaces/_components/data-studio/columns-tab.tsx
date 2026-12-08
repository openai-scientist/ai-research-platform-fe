"use client";

import { FileCheck2, FileQuestion, Target } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { ColumnProfile } from "@/lib/api/services/fetch-data-ask";

const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });

const STRUCTURAL_ROLES = new Set(["unit", "time", "weight", "stratum", "cluster", "identifier"]);

export type ColumnRoleTone = "outcome" | "structural" | "default";

/** Classifies a dictionary column role so outcome and structural design roles stand out clearly. */
export function columnRoleTone(role: string | null): ColumnRoleTone | null {
  if (!role) return null;
  const normalized = role.trim().toLowerCase();
  if (!normalized) return null;
  if (normalized === "outcome") return "outcome";
  if (STRUCTURAL_ROLES.has(normalized)) return "structural";
  return "default";
}

function RoleBadge({ role }: { role: string | null }) {
  const tone = columnRoleTone(role);
  if (!tone || !role) return <span className="text-muted-foreground/60">—</span>;
  if (tone === "outcome") {
    return (
      <Badge variant="outline" className="border-primary/35 bg-primary/10 text-foreground">
        <Target data-icon="inline-start" />
        {role}
      </Badge>
    );
  }
  if (tone === "structural") {
    return <Badge variant="secondary">{role}</Badge>;
  }
  return <Badge variant="outline">{role}</Badge>;
}

function SourceBadge({ sourced, label }: { sourced: boolean; label: string | null }) {
  if (sourced) {
    return (
      <Badge
        variant="outline"
        className="border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-400/15 dark:text-emerald-300"
      >
        <FileCheck2 data-icon="inline-start" />
        {label ?? "Sourced"}
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-muted-foreground">
      <FileQuestion data-icon="inline-start" />
      {label ?? "Unsourced"}
    </Badge>
  );
}

/**
 * The workspace table's columns from `/data/dictionary` (`column`, `role`, `meaning`, `unit`, `sourced`, `label`).
 * Raw source rows are never displayed in a data workspace.
 */
export function ColumnsTab({ columns, loading }: { columns: ColumnProfile[] | undefined; loading: boolean }) {
  if (loading || !columns) {
    return (
      <div role="status" className="flex flex-col gap-2" aria-label="Loading columns">
        <Skeleton className="h-4 w-56" />
        <div className="flex flex-col gap-2 rounded-lg border p-3">
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-7 w-4/5" />
        </div>
      </div>
    );
  }

  if (columns.length === 0) {
    return (
      <p className="py-2 text-muted-foreground text-sm">
        No column descriptions yet — roles, meanings, and units appear here once the workspace profiles its columns.
      </p>
    );
  }

  const showType = columns.some((column) => Boolean(column.type));
  const showMissing = columns.some((column) => column.missing !== null);

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs">
        <span className="font-medium text-foreground">
          {columns.length} {columns.length === 1 ? "column" : "columns"}
        </span>
        <span>Column dictionary only — raw source rows are never shown.</span>
      </div>

      <div className="min-w-0 overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader className="bg-muted/30">
            <TableRow>
              <TableHead>Column</TableHead>
              {showType && <TableHead>Type</TableHead>}
              <TableHead>Role</TableHead>
              <TableHead>Meaning</TableHead>
              <TableHead>Unit</TableHead>
              {showMissing && <TableHead className="text-right">Missing</TableHead>}
              <TableHead>Source</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {columns.map((column) => (
              <TableRow key={column.name}>
                <TableCell className="whitespace-nowrap">
                  <code className="font-medium font-mono text-foreground text-xs">{column.name}</code>
                </TableCell>
                {showType && <TableCell className="text-muted-foreground text-xs">{column.type ?? "—"}</TableCell>}
                <TableCell className="whitespace-nowrap">
                  <RoleBadge role={column.role} />
                </TableCell>
                <TableCell className="min-w-48 max-w-md whitespace-normal text-sm">
                  {column.meaning ? (
                    <span className="text-foreground/90">{column.meaning}</span>
                  ) : (
                    <span className="text-muted-foreground/60">—</span>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {column.unit ? (
                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-foreground text-xs">
                      {column.unit}
                    </code>
                  ) : (
                    <span className="text-muted-foreground/60">—</span>
                  )}
                </TableCell>
                {showMissing && (
                  <TableCell className="text-right tabular-nums">
                    {column.missing === null ? "—" : percent.format(column.missing)}
                  </TableCell>
                )}
                <TableCell className="whitespace-nowrap">
                  <SourceBadge sourced={column.sourced} label={column.source} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
