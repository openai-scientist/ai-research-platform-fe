"use client";

import { type ReactNode, useEffect, useRef } from "react";

import { cn } from "cn";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Database,
  FileText,
  HelpCircle,
  History,
  Lock,
  Package,
  Plus,
  Table2,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ExploreSession, ExploreSource } from "@/lib/api/services/fetch-explore";
import type { ExploreAskScope, PaperIndexItem } from "@/lib/api/services/fetch-papers";

import type { StudioErrorAction, StudioInlineError } from "../../workspaces/_components/data-studio/data-studio-errors";
import { StudioErrorAlert } from "../../workspaces/_components/data-studio/studio-error-alert";
import type { ExploreIngestJob } from "./explore-ingest";
import { ExploreIngestList } from "./explore-ingest-list";
import {
  type ExploreComposerMode,
  type ExploreLoadConfirmation,
  type ExploreStarterPrompt,
  formatSourceDimensions,
  getExploreSourceResources,
  getSourceSealInfo,
  isPackageExploreSource,
  isSourceSelectable,
  MAX_EXPLORE_TABLES,
  type ResolvedThreadSource,
  sessionLabel,
  sessionPopoverMeta,
} from "./explore-model";
import { getPaperDisplayTitle, isPaperSelectable } from "./explore-papers";
import { resolveSessionDatasetNames } from "./explore-session-history";
import { ExploreTablePickerList } from "./explore-source-picker";

export interface EntryChatTurn {
  id: string;
  userPrompt: string;
  kind: "sources" | "help";
  assistantText: string;
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60";

/**
 * Julius-style centred entry state for an empty Explore session (either before datasets are attached
 * or right after attaching datasets before the first question is asked):
 * - Centred heading and composer (max ~680px)
 * - Source chips directly under the composer (loaded tables clickable to open Data tab, or quick add actions)
 * - Starter questions centred under the source chips
 */
export function ExploreEntryView({
  projectId,
  sources,
  resolvedSources = [],
  sourcesLoading,
  sourcesError,
  loadedVersionIds = [],
  papersEnabled = false,
  loadedPapers = [],
  hideLoadedSourcesStrip = false,
  askScope = "data",
  workspaceMode = "data",
  columnsByVersion,
  turns,
  loadConfirmations = [],
  ingestJobs = [],
  recentSessions = [],
  sourcesByVersion,
  starterQuestions = [],
  starterPrompts,
  canAsk,
  askDisabled = false,
  busyVersionId = null,
  busy = false,
  onErrorAction,
  onShowDatasets,
  onCompareDatasets,
  onWhatCanIAsk,
  onAskStarter,
  onOpenDataTab,
  onOpenSourcesTab,
  onOpenPaper,
  onRemovePaper,
  onUploadFile,
  onImportFromConnection,
  onRetryIngest,
  onDismissIngest,
  onLoadVersion,
  onRemoveVersion,
  onSelectSession,
  onOpenHistory,
  sessionControls,
  composer,
}: {
  projectId: string;
  sources: readonly ExploreSource[];
  resolvedSources?: readonly ResolvedThreadSource[];
  sourcesLoading: boolean;
  sourcesError: StudioInlineError | null;
  loadedVersionIds?: readonly string[];
  papersEnabled?: boolean;
  loadedPapers?: readonly PaperIndexItem[];
  hideLoadedSourcesStrip?: boolean;
  askScope?: ExploreAskScope;
  workspaceMode?: "data" | "papers";
  columnsByVersion?: ReadonlyMap<string, readonly string[]>;
  turns: readonly EntryChatTurn[];
  loadConfirmations?: readonly ExploreLoadConfirmation[];
  ingestJobs?: readonly ExploreIngestJob[];
  recentSessions?: readonly ExploreSession[];
  sourcesByVersion?: ReadonlyMap<string, ExploreSource>;
  starterQuestions?: readonly string[];
  starterPrompts?: readonly ExploreStarterPrompt[];
  canAsk: boolean;
  askDisabled?: boolean;
  busyVersionId?: string | null;
  busy?: boolean;
  onErrorAction: (action: StudioErrorAction) => void;
  onShowDatasets: () => void;
  onCompareDatasets: () => void;
  onWhatCanIAsk: () => void;
  onAskStarter?: (question: string, mode?: ExploreComposerMode) => void;
  onOpenDataTab?: (versionId?: string) => void;
  onOpenSourcesTab?: () => void;
  onOpenPaper?: (paper: PaperIndexItem) => void;
  onRemovePaper?: (paper: PaperIndexItem) => Promise<void> | void;
  onUploadFile?: () => void;
  onImportFromConnection?: () => void;
  onRetryIngest?: (job: ExploreIngestJob) => void;
  onDismissIngest?: (jobId: string) => void;
  onLoadVersion: (source: ExploreSource) => Promise<void> | void;
  onRemoveVersion: (source: ExploreSource) => Promise<void> | void;
  onSelectSession?: (sessionId: string) => void;
  onOpenHistory?: () => void;
  sessionControls?: ReactNode;
  composer: ReactNode;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && (turns.length > 0 || ingestJobs.length > 0)) {
      el.scrollTo({
        top: el.scrollHeight,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
    }
  }, [ingestJobs.length, turns.length]);

  const hasLoadedData = loadedVersionIds.length > 0;
  const hasLoadedPapers = loadedPapers.length > 0;
  const hasLoadedSources = hasLoadedData || hasLoadedPapers;
  const hasEntryTurns = turns.length > 0;
  const resolvedStarterPrompts: readonly ExploreStarterPrompt[] =
    starterPrompts ?? starterQuestions.map((text) => ({ text, mode: "answer" as const }));

  let entryHeading = "What would you like to explore?";
  if (!hasLoadedSources) {
    entryHeading =
      workspaceMode === "papers"
        ? "What would you like to explore in your documents?"
        : "What would you like to explore in your data?";
  }

  let entrySubtitle = "Choose an existing session from History to review saved results.";
  if (hasLoadedSources) {
    if (askScope === "auto" && hasLoadedData && hasLoadedPapers) {
      entrySubtitle = "Ask a question about your checked datasets and documents, or switch scope below.";
    } else if (askScope === "papers") {
      entrySubtitle = "Ask a question to get cited answers directly from your selected documents.";
    } else {
      entrySubtitle = "Ask a question to generate charts, tables, and Python code from your loaded datasets.";
    }
  } else if (canAsk) {
    entrySubtitle = papersEnabled
      ? "Choose datasets or documents to start asking, or upload a file."
      : "Choose a dataset from this project, or drop a file here.";
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col bg-background">
      {sessionControls && (
        <div className="pointer-events-none absolute top-2.5 right-3 z-20 flex items-center justify-end sm:right-4">
          <div className="pointer-events-auto">{sessionControls}</div>
        </div>
      )}

      {!hasEntryTurns ? (
        <div
          ref={scrollRef}
          className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 py-8 sm:px-6"
        >
          <div className="@container mx-auto flex w-full max-w-[790px] flex-1 flex-col items-center justify-center gap-6">
            {sourcesError && (
              <div className="w-full text-left">
                <StudioErrorAlert error={sourcesError} onAction={onErrorAction} />
              </div>
            )}

            <div className="flex flex-col items-center gap-2 text-center">
              <h1 className="text-balance font-medium text-2xl text-foreground tracking-tight sm:text-3xl">
                {entryHeading}
              </h1>
              <p className="max-w-md text-balance text-muted-foreground text-sm leading-relaxed">{entrySubtitle}</p>
            </div>

            {/* Centred composer */}
            <div className="w-full">{composer}</div>

            {/* Loaded session sources (shown when composer does not render inline source chips) */}
            {hasLoadedSources && !hideLoadedSourcesStrip && (
              <section
                aria-label="Loaded session sources"
                className="flex w-full flex-wrap items-center justify-center gap-1.5"
              >
                {resolvedSources.map(({ versionId, source }) => {
                  if (!source) {
                    return (
                      <span
                        key={versionId}
                        className="inline-flex h-7 items-center gap-1.5 rounded-full border border-destructive/30 bg-destructive/10 px-2.5 text-destructive text-xs"
                      >
                        <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
                        <span className="max-w-44 truncate font-mono text-[11px]">Missing ({versionId})</span>
                      </span>
                    );
                  }

                  const isPackage = isPackageExploreSource(source);
                  const packageCount = getExploreSourceResources(source).length;
                  let dims = formatSourceDimensions(source);
                  if (isPackage) {
                    dims = packageCount > 0 ? `${packageCount} ${packageCount === 1 ? "file" : "files"}` : "Package";
                  }
                  const sealInfo = getSourceSealInfo(source);
                  const unavailable = !isSourceSelectable(source);

                  return (
                    <div
                      key={versionId}
                      className={cn(
                        "inline-flex h-7 max-w-full items-center gap-1 rounded-full border border-border/65 bg-muted/40 pr-1 pl-2.5 text-xs transition-colors hover:border-border hover:bg-muted/65",
                        unavailable && "border-destructive/35 bg-destructive/5 text-destructive",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => onOpenDataTab?.(versionId)}
                        title={source.dataset_name}
                        className={cn(
                          "inline-flex min-w-0 cursor-pointer items-center gap-1.5 text-left transition-colors hover:text-primary",
                          FOCUS,
                        )}
                      >
                        {isPackage ? (
                          <Package className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                        ) : (
                          <Table2 className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                        )}
                        <span className="max-w-40 truncate font-medium text-foreground">{source.dataset_name}</span>
                        {dims && (
                          <span className="hidden font-mono text-[10.5px] text-muted-foreground tabular-nums sm:inline">
                            {dims}
                          </span>
                        )}
                        {sealInfo.kind !== "unsealed" && (
                          <Lock className="size-3 shrink-0 text-muted-foreground" aria-label={sealInfo.badge} />
                        )}
                      </button>

                      {canAsk && (
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Remove ${source.dataset_name} from session`}
                          onClick={() => void onRemoveVersion(source)}
                          className={cn(
                            "inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-50",
                            FOCUS,
                          )}
                        >
                          <X className="size-3" />
                        </button>
                      )}
                    </div>
                  );
                })}

                {loadedPapers.map((paper) => {
                  const title = getPaperDisplayTitle(paper);
                  const notReady = !isPaperSelectable(paper);
                  return (
                    <div
                      key={paper.project_file_id}
                      className={cn(
                        "inline-flex h-7 max-w-full items-center gap-1 rounded-full border border-border/65 bg-muted/40 pr-1 pl-2.5 text-xs transition-colors hover:border-border hover:bg-muted/65",
                        notReady && "bg-muted/30 text-muted-foreground",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => onOpenPaper?.(paper)}
                        title={title}
                        className={cn(
                          "inline-flex min-w-0 cursor-pointer items-center gap-1.5 text-left transition-colors hover:text-primary",
                          FOCUS,
                        )}
                      >
                        <FileText className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="max-w-44 truncate font-medium text-foreground">{title}</span>
                        {notReady && (
                          <span className="font-mono text-[10px] text-muted-foreground capitalize">{paper.status}</span>
                        )}
                      </button>

                      {canAsk && onRemovePaper && (
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Remove ${title} from session`}
                          onClick={() => void onRemovePaper(paper)}
                          className={cn(
                            "inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-50",
                            FOCUS,
                          )}
                        >
                          <X className="size-3" />
                        </button>
                      )}
                    </div>
                  );
                })}

                {canAsk && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={busy}
                    onClick={() => (onOpenSourcesTab ? onOpenSourcesTab() : onShowDatasets())}
                    className="h-7 rounded-full border border-border/70 border-dashed px-2.5 font-normal text-muted-foreground text-xs hover:border-border hover:bg-muted/50 hover:text-foreground"
                  >
                    <Plus data-icon="inline-start" />
                    {papersEnabled ? "Add sources" : "Add data"}
                  </Button>
                )}
              </section>
            )}

            {/* Assistant-UI style 2-column suggestion cards when sources are loaded */}
            {hasLoadedSources && resolvedStarterPrompts.length > 0 && onAskStarter && (
              <section aria-label="Starter questions" className="flex w-full flex-col gap-2">
                <div className="grid w-full @md:grid-cols-2 grid-cols-1 gap-2">
                  {resolvedStarterPrompts.map((prompt) => (
                    <button
                      key={`${prompt.mode}-${prompt.text}`}
                      type="button"
                      disabled={!canAsk || askDisabled}
                      onClick={() => onAskStarter(prompt.text, prompt.mode)}
                      className={cn(
                        "flex min-w-0 cursor-pointer items-start gap-2 rounded-xl border border-border/65 bg-muted/20 px-3.5 py-2.5 text-left text-foreground/90 text-xs leading-snug transition-[background-color,border-color,transform] duration-150 ease-out hover:border-border hover:bg-muted/50 active:scale-[0.995] disabled:pointer-events-none disabled:opacity-50 motion-reduce:transform-none",
                        FOCUS,
                      )}
                    >
                      {prompt.mode === "report" && (
                        <Badge
                          variant="secondary"
                          className="mt-0.5 inline-flex h-4.5 shrink-0 items-center gap-1 px-1.5 font-medium text-[10px]"
                        >
                          <FileText className="size-2.5" aria-hidden="true" />
                          Report
                        </Badge>
                      )}
                      <span className="min-w-0 flex-1">{prompt.text}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Calm, compact starter shortcuts + non-empty recent sessions when no source is selected yet */}
            {!hasLoadedSources && (
              <div className="flex w-full flex-col items-center gap-4">
                <div className="flex w-full flex-wrap items-center justify-center gap-1.5">
                  <button
                    type="button"
                    onClick={workspaceMode === "papers" && onOpenSourcesTab ? onOpenSourcesTab : onShowDatasets}
                    className={cn(
                      "inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-border/80 bg-background px-3 font-normal text-foreground/85 text-xs transition-[background-color,border-color,color,transform] duration-150 ease-out hover:border-foreground/25 hover:bg-secondary/70 hover:text-foreground active:scale-[0.99] motion-reduce:transform-none dark:border-border/70 dark:bg-card/60 dark:hover:bg-muted/60",
                      FOCUS,
                    )}
                  >
                    {workspaceMode === "papers" ? (
                      <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    ) : (
                      <Database className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    )}
                    <span>{workspaceMode === "papers" ? "Choose documents" : "Explore datasets"}</span>
                  </button>

                  {workspaceMode === "data" && (
                    <button
                      type="button"
                      onClick={onCompareDatasets}
                      className={cn(
                        "inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-border/80 bg-background px-3 font-normal text-foreground/85 text-xs transition-[background-color,border-color,color,transform] duration-150 ease-out hover:border-foreground/25 hover:bg-secondary/70 hover:text-foreground active:scale-[0.99] motion-reduce:transform-none dark:border-border/70 dark:bg-card/60 dark:hover:bg-muted/60",
                        FOCUS,
                      )}
                    >
                      <Table2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span>Compare datasets</span>
                    </button>
                  )}

                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={onWhatCanIAsk}
                    className="h-8 whitespace-nowrap rounded-full px-2.5 font-normal text-muted-foreground text-xs hover:bg-secondary/70 hover:text-foreground"
                  >
                    <HelpCircle data-icon="inline-start" />
                    What can I ask?
                  </Button>
                </div>

                {(() => {
                  const activeRecent = recentSessions.filter((session) => session.step_count > 0);
                  if (activeRecent.length === 0 || !onSelectSession) return null;
                  return (
                    <section
                      aria-label="Recent analyses"
                      data-recent-sessions="true"
                      className="mt-1 flex w-full flex-col gap-1 border-border/55 border-t pt-3.5"
                    >
                      <div className="flex items-center justify-between gap-2 px-1">
                        <span className="flex items-center gap-1.5 font-medium text-muted-foreground text-xs">
                          <History className="size-3.5 shrink-0" aria-hidden="true" />
                          <span>Recent analyses</span>
                        </span>
                        {onOpenHistory && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            onClick={onOpenHistory}
                            className="h-6 whitespace-nowrap px-1.5 font-normal text-[11px] text-muted-foreground hover:text-foreground"
                          >
                            All history
                            <ArrowRight data-icon="inline-end" />
                          </Button>
                        )}
                      </div>
                      <ul className="flex flex-col gap-0.5">
                        {activeRecent.slice(0, 3).map((session) => {
                          const datasetNames = sourcesByVersion
                            ? resolveSessionDatasetNames(session, sourcesByVersion)
                            : [];
                          const title = sessionLabel(session, null, datasetNames);
                          const meta = sessionPopoverMeta(session);
                          return (
                            <li key={session.id}>
                              <button
                                type="button"
                                onClick={() => onSelectSession(session.id)}
                                className={cn(
                                  "group flex w-full min-w-0 cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-muted/50",
                                  FOCUS,
                                )}
                              >
                                <span className="min-w-0 truncate text-foreground/90 text-xs group-hover:text-foreground">
                                  {title}
                                </span>
                                <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{meta}</span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  );
                })()}
              </div>
            )}

            {loadConfirmations.length > 0 && hasLoadedSources && (
              <div className="flex w-full flex-col items-center gap-1">
                {loadConfirmations.map((item) => (
                  <div
                    key={item.id}
                    className="explore-message-enter flex items-center gap-1.5 text-muted-foreground text-xs"
                  >
                    <Check className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span className="truncate">{item.text}</span>
                  </div>
                ))}
              </div>
            )}

            {ingestJobs.length > 0 && (
              <div className="w-full">
                <ExploreIngestList
                  jobs={ingestJobs}
                  onRetry={onRetryIngest ?? (() => undefined)}
                  onDismiss={onDismissIngest ?? (() => undefined)}
                />
              </div>
            )}

            {!canAsk && (
              <p className="max-w-md text-center text-muted-foreground text-xs">
                You have read-only access. Choose an existing session from History to review saved results.
              </p>
            )}
          </div>
        </div>
      ) : (
        <>
          <div ref={scrollRef} className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
            <div className="mx-auto flex w-full max-w-[760px] flex-1 flex-col gap-5 px-4 pt-6 pb-6">
              {sourcesError && <StudioErrorAlert error={sourcesError} onAction={onErrorAction} />}

              {turns.map((turn) => (
                <div key={turn.id} className="explore-message-enter flex flex-col gap-3">
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl border border-border/75 bg-secondary/90 px-4 py-2.5 text-foreground text-sm leading-relaxed shadow-2xs dark:border-transparent dark:bg-muted/75 dark:shadow-none">
                      {turn.userPrompt}
                    </div>
                  </div>

                  <div className="flex min-w-0 flex-col gap-1.5">
                    {/* with nothing to pick, the empty list below says so */}
                    {(turn.kind !== "sources" || sources.length > 0) && (
                      <p className="text-foreground text-sm leading-relaxed">{turn.assistantText}</p>
                    )}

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
                          <li>Load a dataset (up to {MAX_EXPLORE_TABLES} at a time), then ask in your own words.</li>
                          <li>What is in it: “What does each column mean, and how many values are missing?”</li>
                          <li>Compare groups: “What is the average for each group?”</li>
                          <li>Look for a link: “How does one column change when another goes up?”</li>
                          <li>Each answer comes with a chart, its table and the code behind it, and you can ask on.</li>
                          <li>
                            If some rows are kept aside for the final test, Explore never reads them. The project keeps
                            a note of every question asked about the others.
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
              ))}

              {ingestJobs.length > 0 && (
                <ExploreIngestList
                  jobs={ingestJobs}
                  onRetry={onRetryIngest ?? (() => undefined)}
                  onDismiss={onDismissIngest ?? (() => undefined)}
                />
              )}
            </div>
          </div>

          <div className="shrink-0 bg-gradient-to-t from-background via-background/95 to-transparent px-4 pt-3 pb-5">
            <div className="mx-auto w-full max-w-[760px]">{composer}</div>
          </div>
        </>
      )}
    </div>
  );
}
