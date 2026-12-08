"use client";

import { Badge } from "@/components/ui/badge";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { ColumnProfile } from "@/lib/api/services/fetch-data-ask";

const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });

/** The workspace table's columns and what is known about each. Source rows are never listed here. */
export function ColumnsTab({
  columns,
  loading,
  checked,
}: {
  columns: ColumnProfile[] | undefined;
  loading: boolean;
  checked: boolean;
}) {
  if (!checked)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>No columns yet</EmptyTitle>
          <EmptyDescription>Add data and run checks to see what each column holds.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  if (loading || !columns) return <Skeleton className="h-48 w-full" aria-label="Loading columns" />;
  if (columns.length === 0)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>No column profile</EmptyTitle>
          <EmptyDescription>The workspace has not described its columns yet.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  const showType = columns.some((column) => column.type);
  const showMissing = columns.some((column) => column.missing !== null);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className="text-muted-foreground text-xs">
        {columns.length} columns. Only the profile is shown; the rows of the source table are never displayed.
      </p>
      <div className="min-w-0 overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Column</TableHead>
              {showType && <TableHead>Type</TableHead>}
              <TableHead>Role</TableHead>
              {showMissing && <TableHead className="text-right">Missing</TableHead>}
              <TableHead>Meaning</TableHead>
              <TableHead>Source</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {columns.map((column) => (
              <TableRow key={column.name}>
                <TableCell className="whitespace-nowrap font-medium">{column.name}</TableCell>
                {showType && <TableCell className="text-muted-foreground">{column.type ?? ""}</TableCell>}
                <TableCell>{column.role ? <Badge variant="outline">{column.role}</Badge> : null}</TableCell>
                {showMissing && (
                  <TableCell className="text-right tabular-nums">
                    {column.missing === null ? "" : percent.format(column.missing)}
                  </TableCell>
                )}
                <TableCell className="min-w-48 whitespace-normal text-muted-foreground">
                  {column.meaning}
                  {column.unit ? ` (${column.unit})` : ""}
                </TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground text-xs">{column.source}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
