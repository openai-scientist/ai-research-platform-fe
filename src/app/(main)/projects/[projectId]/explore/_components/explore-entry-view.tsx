"use client";

import { type ReactNode, useEffect, useRef } from "react";

import { cn } from "cn";
import { Database, HelpCircle, Plug, Table2, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { ExploreSource } from "@/lib/api/services/fetch-explore";

import type { StudioErrorAction, StudioInlineError } from "../../workspaces/_components/data-studio/data-studio-errors";
import { StudioErrorAlert } from "../../workspaces/_components/data-studio/studio-error-alert";
import { ExploreAgentAvatar } from "./explore-agent-avatar";
import type { ExploreIngestJob } from "./explore-ingest";
import { ExploreIngestList } from "./explore-ingest-list";
import { MAX_EXPLORE_SOURCES } from "./explore-model";
import { ExploreTablePickerList } from "./explore-source-picker";

export interface EntryChatTurn {
  id: string;
  userPrompt: string;
  kind: "sources" | "help";
  assistantText: string;
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

/**
 * Entry state of Project Explore when the active session has no loaded datasets yet:
 * - Clean mostly-white canvas matching Microsoft Data Formulator
 * - Vertically centred empty prompt with mascot icon, two suggestion buttons, and link-style prompt
 * - Switches to a centred conversation stream when the user asks what data are available, rendering
 *   one light inline table preview per dataset with its own `Load table` button and expandable preview
 * - Composer centred at the bottom (max ~620px wide)
 */
export function ExploreEntryView({
  projectId,
  sources,
  sourcesLoading,
  sourcesError,
  loadedVersionIds = [],
  columnsByVersion,
  turns,
  ingestJobs = [],
  canAsk,
  busyVersionId = null,
  busy = false,
  onErrorAction,
  onShowDatasets,
  onCompareDatasets,
  onWhatCanIAsk,
  onUploadFile,
  onImportFromConnection,
  onRetryIngest,
  onDismissIngest,
  onLoadVersion,
  onRemoveVersion,
  sessionControls,
  composer,
}: {
  projectId: string;
  sources: readonly ExploreSource[];
  sourcesLoading: boolean;
  sourcesError: StudioInlineError | null;
  loadedVersionIds?: readonly string[];
  columnsByVersion?: ReadonlyMap<string, readonly string[]>;
  turns: readonly EntryChatTurn[];
  ingestJobs?: readonly ExploreIngestJob[];
  canAsk: boolean;
  busyVersionId?: string | null;
  busy?: boolean;
  onErrorAction: (action: StudioErrorAction) => void;
  onShowDatasets: () => void;
  onCompareDatasets: () => void;
  onWhatCanIAsk: () => void;
  onUploadFile?: () => void;
  onImportFromConnection?: () => void;
  onRetryIngest?: (job: ExploreIngestJob) => void;
  onDismissIngest?: (jobId: string) => void;
  onLoadVersion: (source: ExploreSource) => Promise<void> | void;
  onRemoveVersion: (source: ExploreSource) => Promise<void> | void;
  sessionControls?: ReactNode;
  composer: ReactNode;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && (turns.length > 0 || ingestJobs.length > 0)) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [ingestJobs.length, turns.length]);

  const hasActivity = turns.length > 0 || ingestJobs.length > 0;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col bg-background">
      {sessionControls && (
        <div className="pointer-events-none absolute top-2.5 right-3 z-20 flex items-center justify-end sm:right-4">
          <div className="pointer-events-auto">{sessionControls}</div>
        </div>
      )}

      <div ref={scrollRef} className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
        {!hasActivity ? (
          <div className="mx-auto flex w-full max-w-[620px] flex-1 flex-col items-center justify-center gap-5 px-4 pt-12 pb-10 text-center">
            {sourcesError && (
              <div className="w-full text-left">
                <StudioErrorAlert error={sourcesError} onAction={onErrorAction} />
              </div>
            )}

            <div className="flex flex-col items-center gap-3">
              <ExploreAgentAvatar size="lg" />

              <div className="flex flex-col items-center gap-1">
                <h1 className="font-semibold text-foreground text-lg tracking-tight">No data here yet</h1>
                <p className="max-w-md text-muted-foreground text-sm leading-relaxed">
                  {canAsk
                    ? "Ask below to load a dataset from this project, or drop a file here. It will appear here when it is ready."
                    : "Ask below to load a dataset from this project. It will appear here when it is ready."}
                </p>
              </div>
            </div>

            <div className="flex w-full max-w-md flex-col items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onShowDatasets}
                className="h-auto w-full justify-start gap-2 whitespace-normal rounded-xl bg-card px-3.5 py-2.5 text-left font-normal text-foreground text-xs hover:bg-accent/50"
              >
                <Database data-icon="inline-start" className="text-muted-foreground" />
                <span>Show me the datasets in this project</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onCompareDatasets}
                className="h-auto w-full justify-start gap-2 whitespace-normal rounded-xl bg-card px-3.5 py-2.5 text-left font-normal text-foreground text-xs hover:bg-accent/50"
              >
                <Table2 data-icon="inline-start" className="text-muted-foreground" />
                <span>Compare two datasets side by side</span>
              </Button>

              {canAsk && (onUploadFile ?? onImportFromConnection) && (
                <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
                  {onUploadFile && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={onUploadFile}
                      className="h-auto w-full justify-start gap-2 whitespace-normal rounded-xl bg-card px-3.5 py-2.5 text-left font-normal text-foreground text-xs hover:bg-accent/50"
                    >
                      <Upload data-icon="inline-start" className="text-muted-foreground" />
                      <span>Upload a file</span>
                    </Button>
                  )}
                  {onImportFromConnection && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={onImportFromConnection}
                      className="h-auto w-full justify-start gap-2 whitespace-normal rounded-xl bg-card px-3.5 py-2.5 text-left font-normal text-foreground text-xs hover:bg-accent/50"
                    >
                      <Plug data-icon="inline-start" className="text-muted-foreground" />
                      <span>Import from a connection</span>
                    </Button>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={onWhatCanIAsk}
                className={cn(
                  "mt-1 inline-flex cursor-pointer items-center gap-1 rounded-sm px-1.5 py-0.5 text-muted-foreground text-xs underline-offset-4 transition-colors hover:text-foreground hover:underline",
                  FOCUS,
                )}
              >
                <HelpCircle className="size-3.5" aria-hidden="true" />
                <span>What can I ask?</span>
              </button>
            </div>

            {!canAsk && (
              <p className="max-w-md text-muted-foreground text-xs">
                You have read-only access. Choose an existing session from the Sessions menu to review saved results.
              </p>
            )}
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-[620px] flex-1 flex-col gap-5 px-4 pt-12 pb-6">
            {sourcesError && <StudioErrorAlert error={sourcesError} onAction={onErrorAction} />}

            {turns.map((turn) => (
              <div key={turn.id} className="explore-message-enter flex flex-col gap-3">
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl bg-muted px-3.5 py-2 text-foreground text-sm leading-relaxed">
                    {turn.userPrompt}
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <ExploreAgentAvatar size="sm" className="mt-0.5" />
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <p className="text-foreground text-sm leading-relaxed">{turn.assistantText}</p>

                    {turn.kind === "sources" ? (
                      <ExploreTablePickerList
                        projectId={projectId}
                        sources={sources}
                        loading={sourcesLoading}
                        loadedVersionIds={loadedVersionIds}
                        canAsk={canAsk}
                        busyVersionId={busyVersionId}
                        busy={busy}
                        columnsByVersion={columnsByVersion}
                        onLoadVersion={onLoadVersion}
                        onRemoveVersion={onRemoveVersion}
                        onUploadFile={canAsk ? onUploadFile : undefined}
                        onImportFromConnection={canAsk ? onImportFromConnection : undefined}
                      />
                    ) : (
                      <div className="flex flex-col gap-2 pt-1 text-muted-foreground text-xs leading-relaxed">
                        <ul className="flex list-disc flex-col gap-1 pl-4 text-foreground/90">
                          <li>Load 1 to {MAX_EXPLORE_SOURCES} platform datasets into an analysis session.</li>
                          <li>
                            Ask natural-language questions to produce interactive charts, typed tables, and Python code.
                          </li>
                          <li>Follow up on any result or branch into alternative views over the same tables.</li>
                          <li>
                            Sealed datasets read only their exploration rows and record each answer as a study look.
                          </li>
                        </ul>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={onShowDatasets}
                          className="mt-1 w-fit whitespace-nowrap"
                        >
                          <Database data-icon="inline-start" />
                          Browse project datasets
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}

            {ingestJobs.length > 0 && (
              <ExploreIngestList
                jobs={ingestJobs}
                onRetry={onRetryIngest ?? (() => undefined)}
                onDismiss={onDismissIngest ?? (() => undefined)}
              />
            )}
          </div>
        )}
      </div>

      {/* Centred bottom composer (max ~620px wide) */}
      <div className="shrink-0 bg-background px-4 pt-2 pb-5">
        <div className="mx-auto w-full max-w-[620px]">{composer}</div>
      </div>
    </div>
  );
}
