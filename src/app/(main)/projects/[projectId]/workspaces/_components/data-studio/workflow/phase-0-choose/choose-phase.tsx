"use client";

import { useState } from "react";

import { ArrowRight, CheckCircle2, Database, ExternalLink, Plug, Search, Sparkles, Upload } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import type { AddDataTab } from "../../add-data-dialog";
import type { CatalogueCandidate, WorkflowPhaseProps } from "../types";

const numFmt = new Intl.NumberFormat("en-US");

const ADD_DATA_SOURCES: readonly {
  key: AddDataTab;
  title: string;
  description: string;
}[] = [
  {
    key: "library",
    title: "Project datasets",
    description: "Use a dataset version already stored in this project.",
  },
  {
    key: "upload",
    title: "Upload a file",
    description: "CSV or Excel; saved to the project library as well.",
  },
  {
    key: "connection",
    title: "From a connection",
    description: "Google Sheets, BigQuery, PostgreSQL, or MySQL.",
  },
];

function CandidateRow({ candidate, chosen }: { candidate: CatalogueCandidate; chosen: boolean }) {
  return (
    <TableRow className={chosen ? "bg-emerald-500/8" : undefined}>
      <TableCell className="font-mono text-xs">
        <div className="flex items-center gap-1.5">
          <span>{candidate.key}</span>
          {chosen && (
            <Badge
              variant="outline"
              className="border-emerald-500/40 bg-emerald-500/12 text-[10px] text-emerald-700 dark:text-emerald-300"
            >
              Chosen
            </Badge>
          )}
        </div>
      </TableCell>
      <TableCell className="font-medium text-xs">
        <div className="flex items-center gap-1.5">
          <span>{candidate.name}</span>
          {candidate.version !== null && candidate.version !== "" && (
            <span className="font-mono text-[11px] text-muted-foreground">v{candidate.version}</span>
          )}
          {candidate.url && (
            <a
              href={candidate.url}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open ${candidate.name} source page`}
              className="inline-flex text-muted-foreground hover:text-foreground"
            >
              <ExternalLink className="size-3" />
            </a>
          )}
        </div>
      </TableCell>
      <TableCell className="text-right font-mono text-xs">
        {candidate.rows !== null ? numFmt.format(candidate.rows) : "—"}
      </TableCell>
      <TableCell className="text-right font-mono text-xs">
        {candidate.columns !== null ? numFmt.format(candidate.columns) : "—"}
      </TableCell>
      <TableCell className="text-muted-foreground text-xs">{candidate.licence ?? "—"}</TableCell>
    </TableRow>
  );
}

/**
 * Phase 01 — Choose (`choose`):
 * Combines the direct Add data flow (project datasets, upload, connection + schema preview) with
 * the data agent's catalogue search path (`data_search` -> `data_choose` -> `data_intake`) from
 * OpenML and UCI, where the researcher always decides which candidate to take in.
 */
export function ChoosePhase({
  canWrite,
  progress,
  datasetInfo,
  datasetInfoLoading,
  schema,
  schemaLoading,
  onSelectPhase,
  onOpenAddData,
  chooseArtifacts,
  onAskAgent,
  agentBusy = false,
}: WorkflowPhaseProps) {
  const [searchPrompt, setSearchPrompt] = useState("");
  const checked = Boolean(progress.clean_version);
  const searches = chooseArtifacts?.searches ?? [];
  const choices = chooseArtifacts?.choices ?? [];
  const latestSearch = searches.length > 0 ? searches[searches.length - 1] : null;
  const latestChoice = choices.length > 0 ? choices[choices.length - 1] : null;
  const hasPendingChoiceQuestion = chooseArtifacts?.hasPendingChoiceQuestion ?? false;

  const canSubmitSearch = canWrite && Boolean(onAskAgent) && !agentBusy && searchPrompt.trim().length > 0;

  const handleDescribeSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = searchPrompt.trim();
    if (!canSubmitSearch || !onAskAgent) return;
    onAskAgent(
      `Find candidate public datasets on OpenML and UCI for this need, score them against clear criteria, and ask me which one to download: ${trimmed}`,
    );
    setSearchPrompt("");
  };

  return (
    <div className="flex flex-col gap-4">
      {hasPendingChoiceQuestion && (
        <Alert className="border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-100">
          <Sparkles className="size-4 text-amber-600 dark:text-amber-400" />
          <AlertTitle>Your dataset choice is waiting in the timeline</AlertTitle>
          <AlertDescription>
            Review the candidate datasets below and answer the agent&apos;s question in the timeline on the right before
            it downloads through platform intake.
          </AlertDescription>
        </Alert>
      )}

      {/* Selected dataset summary & schema preview (when data is already chosen) */}
      {checked && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <CardTitle className="flex items-center gap-2 text-sm">
                <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Chosen dataset</span>
              </CardTitle>
              <CardDescription>
                {datasetInfoLoading
                  ? "Loading dataset version metadata…"
                  : datasetInfo
                    ? `${datasetInfo.datasetName}${datasetInfo.versionNumber !== null ? ` · v${datasetInfo.versionNumber}` : ""}`
                    : "Active workspace table"}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {canWrite && (
                <Button type="button" size="xs" variant="outline" onClick={() => onOpenAddData("library")}>
                  <Upload data-icon="inline-start" className="size-3" />
                  Change dataset
                </Button>
              )}
              <Button type="button" size="xs" variant="secondary" onClick={() => onSelectPhase("intake")}>
                Continue to Intake
                <ArrowRight data-icon="inline-end" className="size-3" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <div>
                <span className="text-muted-foreground">Rows: </span>
                <span className="font-mono font-medium text-foreground">
                  {datasetInfo?.rows !== null && datasetInfo?.rows !== undefined
                    ? numFmt.format(datasetInfo.rows)
                    : "—"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground">Columns: </span>
                <span className="font-mono font-medium text-foreground">
                  {datasetInfo?.columns !== null && datasetInfo?.columns !== undefined
                    ? numFmt.format(datasetInfo.columns)
                    : schema
                      ? numFmt.format(schema.column_count)
                      : "—"}
                </span>
              </div>
              {datasetInfo?.sourceType && (
                <div>
                  <span className="text-muted-foreground">Source: </span>
                  <span className="font-mono text-foreground">{datasetInfo.sourceType}</span>
                </div>
              )}
            </div>

            {schemaLoading ? (
              <div className="flex flex-col gap-1.5" role="status" aria-label="Loading schema preview">
                <Skeleton className="h-5 w-40" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : schema && schema.columns.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <p className="font-medium text-muted-foreground text-xs">
                  Schema preview ({numFmt.format(schema.columns.length)} columns · metadata only, no raw rows)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {schema.columns.slice(0, 32).map((col) => (
                    <span
                      key={col.name}
                      className="inline-flex items-center gap-1.5 rounded-md bg-muted px-2 py-0.5 font-mono text-[11px] text-foreground"
                    >
                      <span>{col.name}</span>
                      {col.type && <span className="text-muted-foreground">{col.type}</span>}
                    </span>
                  ))}
                  {schema.columns.length > 32 && (
                    <span className="inline-flex items-center rounded-md bg-muted/60 px-2 py-0.5 text-[11px] text-muted-foreground">
                      +{schema.columns.length - 32} more
                    </span>
                  )}
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      )}

      {/* Direct Add data sources */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Database className="size-4 text-muted-foreground" aria-hidden="true" />
            <span>{checked ? "Load a different table" : "Choose a dataset directly"}</span>
          </CardTitle>
          <CardDescription>Load a dataset from this project, upload a file, or connect a source.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {ADD_DATA_SOURCES.map((source) => (
              <button
                key={source.key}
                type="button"
                disabled={!canWrite}
                onClick={() => onOpenAddData(source.key)}
                className="flex flex-col items-start gap-2 rounded-xl bg-background p-3.5 text-left ring-1 ring-border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 enabled:cursor-pointer enabled:hover:bg-accent/50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span className="grid size-7 place-items-center rounded-lg bg-muted text-muted-foreground">
                  {source.key === "library" ? (
                    <Database className="size-4" aria-hidden="true" />
                  ) : source.key === "upload" ? (
                    <Upload className="size-4" aria-hidden="true" />
                  ) : (
                    <Plug className="size-4" aria-hidden="true" />
                  )}
                </span>
                <b className="font-semibold text-foreground text-sm">{source.title}</b>
                <span className="text-muted-foreground text-xs leading-relaxed">{source.description}</span>
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Agent catalogue search path: describe what you need -> OpenML/UCI search -> researcher choice -> intake */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Search className="size-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span>Describe what you need</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <form onSubmit={handleDescribeSubmit} className="flex flex-col gap-2 sm:flex-row">
            <Input
              value={searchPrompt}
              onChange={(event) => setSearchPrompt(event.target.value)}
              disabled={!canWrite || !onAskAgent || agentBusy}
              aria-label="Describe the dataset you need"
              placeholder="e.g. Tabular credit risk dataset with >= 500 rows, binary outcome, open licence"
              className="h-9 flex-1 text-xs"
            />
            <Button
              type="submit"
              size="sm"
              disabled={!canSubmitSearch}
              className="h-9 shrink-0 whitespace-nowrap text-xs"
            >
              {agentBusy ? <Spinner className="size-3.5" /> : <Sparkles className="size-3.5" />}
              Search with the data agent
            </Button>
          </form>

          <CardDescription>
            The data agent compares public datasets on OpenML and UCI, then asks before loading one.
          </CardDescription>

          {!canWrite && (
            <p className="text-muted-foreground text-xs">
              Read-only access: a project writer can ask the data agent to search public catalogues.
            </p>
          )}

          {/* Recorded dataset choice matrix (`data.choice`) */}
          {latestChoice && (
            <div className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-foreground text-xs">Recorded dataset choice</span>
                  <Badge variant="secondary" className="font-mono text-[11px]">
                    {latestChoice.chosen}
                  </Badge>
                </div>
                {latestChoice.criteria.length > 0 && (
                  <span className="text-[11px] text-muted-foreground">
                    Criteria: {latestChoice.criteria.join(", ")}
                  </span>
                )}
              </div>
              {latestChoice.reason && (
                <p className="text-muted-foreground text-xs leading-relaxed">{latestChoice.reason}</p>
              )}
              {Object.keys(latestChoice.scores).length > 0 && latestChoice.criteria.length > 0 && (
                <div className="overflow-x-auto rounded-md border bg-background">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Candidate</TableHead>
                        {latestChoice.criteria.map((criterion) => (
                          <TableHead key={criterion} className="text-right text-xs">
                            {criterion}
                          </TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {Object.entries(latestChoice.scores).map(([key, scoreMap]) => (
                        <TableRow key={key} className={key === latestChoice.chosen ? "bg-emerald-500/8" : undefined}>
                          <TableCell className="font-mono text-xs">{key}</TableCell>
                          {latestChoice.criteria.map((criterion) => (
                            <TableCell key={criterion} className="text-right font-mono text-xs">
                              {scoreMap[criterion] !== undefined ? String(scoreMap[criterion]) : "—"}
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          )}

          {/* Latest catalogue search candidates (`data.candidates`) */}
          {latestSearch && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium text-foreground text-xs">
                  Catalogue search: <span className="font-mono">{latestSearch.query}</span>
                </p>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {latestSearch.candidates.length} {latestSearch.candidates.length === 1 ? "candidate" : "candidates"}
                </span>
              </div>
              {latestSearch.candidates.length > 0 ? (
                <div className="overflow-x-auto rounded-lg border bg-background">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="text-xs">Key</TableHead>
                        <TableHead className="text-xs">Dataset</TableHead>
                        <TableHead className="text-right text-xs">Rows</TableHead>
                        <TableHead className="text-right text-xs">Cols</TableHead>
                        <TableHead className="text-xs">Licence</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {latestSearch.candidates.map((cand) => (
                        <CandidateRow key={cand.key} candidate={cand} chosen={latestChoice?.chosen === cand.key} />
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <p className="text-muted-foreground text-xs">No catalogue candidates matched that query.</p>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
