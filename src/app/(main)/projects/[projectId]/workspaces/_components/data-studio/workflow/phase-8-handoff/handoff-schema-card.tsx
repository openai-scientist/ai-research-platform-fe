"use client";

import { useMemo, useState } from "react";

import { Check, Code2, Copy, HelpCircle } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useApiQuery } from "@/hooks/use-api";
import { dswRootKey } from "@/hooks/use-dsw-workflow";
import { type DataHandoffDocument, dswHandoff } from "@/lib/api/services/dsw";

import { StudioErrorAlert } from "../../studio-error-alert";
import { dswTone } from "../../studio-tone";
import { describeHandoffError, extractSchemaSummary } from "./handoff-helpers";

const SILENT_CODES = ["DATA_REFUSED", "NOT_SEALED", "DATASET_FILE_MISSING", "PARENT_UNREADABLE", "NOT_FOUND"] as const;

export function HandoffSchemaAndQuestions({
  projectId,
  workspaceId,
  datasetId,
  checked,
  handoff,
}: {
  projectId: string;
  workspaceId: string;
  datasetId: string | null | undefined;
  checked: boolean;
  handoff: DataHandoffDocument | undefined;
}) {
  const [rawSchemaOpen, setRawSchemaOpen] = useState(false);
  const [copiedSchema, setCopiedSchema] = useState(false);
  const [copiedHandoff, setCopiedHandoff] = useState(false);

  const schemaQuery = useApiQuery(
    [...dswRootKey(projectId, workspaceId), "handoff-schema"],
    async (signal) => (await dswHandoff.getHandoffSchema(projectId, workspaceId, signal)).data,
    {
      enabled: Boolean(projectId && workspaceId),
      silentErrorCodes: SILENT_CODES,
      refetchOnWindowFocus: false,
    },
  );

  const schemaSummary = useMemo(() => extractSchemaSummary(schemaQuery.data), [schemaQuery.data]);
  const candidateQuestions = handoff?.candidate_questions ?? [];

  const copyJson = (value: unknown, kind: "schema" | "handoff") => {
    if (!value || typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard.writeText(JSON.stringify(value, null, 2)).then(() => {
      if (kind === "schema") {
        setCopiedSchema(true);
        window.setTimeout(() => setCopiedSchema(false), 1500);
      } else {
        setCopiedHandoff(true);
        window.setTimeout(() => setCopiedHandoff(false), 1500);
      }
    });
  };

  return (
    <div className="grid min-w-0 items-start gap-4 xl:grid-cols-2">
      {/* Candidate Questions with Provenance */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <HelpCircle className="size-4 text-muted-foreground" aria-hidden="true" />
            Candidate questions
            <Badge variant="secondary" className={`font-mono text-[11px] ${dswTone.analysis}`}>
              {candidateQuestions.length}
            </Badge>
          </CardTitle>
          <CardDescription>
            Open research questions raised by exploration patterns, carrying full provenance (source pattern, run ID,
            multiplicity counts, and post-look label) to the Question & Hypothesis stage.
          </CardDescription>
        </CardHeader>

        <CardContent>
          {!checked || candidateQuestions.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyTitle>No candidate questions in handoff</EmptyTitle>
                <EmptyDescription>
                  Patterns recorded with follow-up questions during Phase 6 exploration appear here with their source
                  run and look counts.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="flex flex-col gap-2.5">
              {candidateQuestions.map((q) => (
                <li
                  key={`${q.source}:${q.text}`}
                  className="flex flex-col gap-2 rounded-lg border bg-muted/15 p-3 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="font-medium text-foreground leading-relaxed">{q.text}</p>
                    <Badge
                      variant="outline"
                      className="border-amber-600/35 bg-amber-500/15 text-[10px] text-amber-900 dark:text-amber-200"
                    >
                      {q.label}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    <Badge variant="secondary" className="text-[10px]">
                      {q.claim}
                    </Badge>
                    <span className="font-mono">Source: {q.source}</span>
                    <span className="font-mono">· Run: {q.run}</span>
                    <span>
                      · {q.runs} run{q.runs === 1 ? "" : "s"}, {q.looks} look{q.looks === 1 ? "" : "s"}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Versioned Handoff Schema (GET /handoff/schema) */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-1">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Code2 className="size-4 text-muted-foreground" aria-hidden="true" />
              Handoff schema (Draft 2020-12)
            </CardTitle>
            <CardDescription>Machine-validated JSON Schema contract read by downstream stages.</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {handoff && (
              <Button type="button" size="xs" variant="outline" onClick={() => copyJson(handoff, "handoff")}>
                {copiedHandoff ? (
                  <Check data-icon="inline-start" className="text-emerald-600" />
                ) : (
                  <Copy data-icon="inline-start" />
                )}
                {copiedHandoff ? "Copied handoff" : "Copy handoff JSON"}
              </Button>
            )}
            {schemaQuery.data && (
              <Button type="button" size="xs" variant="outline" onClick={() => copyJson(schemaQuery.data, "schema")}>
                {copiedSchema ? (
                  <Check data-icon="inline-start" className="text-emerald-600" />
                ) : (
                  <Copy data-icon="inline-start" />
                )}
                {copiedSchema ? "Copied schema" : "Copy schema"}
              </Button>
            )}
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-3">
          {schemaQuery.isPending && (
            <div className="flex flex-col gap-2" role="status" aria-label="Loading handoff schema">
              <Skeleton className="h-6 w-56" />
              <Skeleton className="h-32 w-full rounded-lg" />
            </div>
          )}

          {schemaQuery.isError && (
            <StudioErrorAlert
              error={describeHandoffError(schemaQuery.error, { area: "schema", projectId, datasetId })}
              onAction={() => void schemaQuery.refetch()}
            />
          )}

          {schemaQuery.data && (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {schemaSummary.title && (
                  <Badge variant="secondary" className={dswTone.data}>
                    {schemaSummary.title}
                  </Badge>
                )}
                {schemaSummary.id && (
                  <code className="truncate rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                    {schemaSummary.id}
                  </code>
                )}
              </div>

              {schemaSummary.properties.length > 0 && (
                <div className="max-h-64 overflow-auto rounded-lg border">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-teal-500/5">
                        <TableHead>Field</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Required</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {schemaSummary.properties.map((prop) => (
                        <TableRow key={prop.name}>
                          <TableCell className="font-mono text-xs">{prop.name}</TableCell>
                          <TableCell className="font-mono text-[11px] text-muted-foreground">
                            {prop.typeLabel}
                          </TableCell>
                          <TableCell className="text-xs">
                            {prop.required ? (
                              <Badge variant="outline" className="text-[10px]">
                                required
                              </Badge>
                            ) : (
                              <span className="text-muted-foreground">optional</span>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}

              <Collapsible open={rawSchemaOpen} onOpenChange={setRawSchemaOpen}>
                <CollapsibleTrigger asChild>
                  <Button type="button" size="xs" variant="ghost" className="px-0 text-muted-foreground">
                    <Code2 data-icon="inline-start" />
                    {rawSchemaOpen ? "Hide raw JSON Schema" : "Inspect raw JSON Schema"}
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <pre className="mt-2 max-h-72 overflow-auto rounded-md border bg-muted/40 p-2.5 font-mono text-[11px] text-foreground">
                    {JSON.stringify(schemaQuery.data, null, 2)}
                  </pre>
                </CollapsibleContent>
              </Collapsible>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
