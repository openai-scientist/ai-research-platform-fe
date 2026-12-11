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
  Plug,
  Plus,
  Table2,
  Upload,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ExploreSession, ExploreSource } from "@/lib/api/services/fetch-explore";
import type { ExploreAskScope, PaperIndexItem } from "@/lib/api/services/fetch-papers";

import type { StudioErrorAction, StudioInlineError } from "../../workspaces/_components/data-studio/data-studio-errors";
import { StudioErrorAlert } from "../../workspaces/_components/data-studio/studio-error-alert";
import { ExploreAgentAvatar } from "./explore-agent-avatar";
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
  askScope = "data",
  sourcesPanelOpen = false,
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
  onOpenPapersTab,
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
  askScope?: ExploreAskScope;
  sourcesPanelOpen?: boolean;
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
  onOpenPapersTab?: () => void;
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
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [ingestJobs.length, turns.length]);

  const hasLoadedData = loadedVersionIds.length > 0;
  const hasLoadedPapers = loadedPapers.length > 0;
  const hasLoadedSources = hasLoadedData || hasLoadedPapers;
  const hasEntryTurns = turns.length > 0;
  const resolvedStarterPrompts: readonly ExploreStarterPrompt[] =
    starterPrompts ?? starterQuestions.map((text) => ({ text, mode: "answer" as const }));

  let entryHeading = "Start exploring your data";
  if (hasLoadedSources) {
    entryHeading = "What would you like to explore?";
  } else if (papersEnabled) {
    entryHeading = "Start exploring your data and papers";
  }

  let entrySubtitle = "Choose an existing session from History to review saved results.";
  if (hasLoadedSources) {
    if (askScope === "auto" && hasLoadedData && hasLoadedPapers) {
      entrySubtitle = "Ask a question about your checked datasets and papers, or switch scope below.";
    } else if (askScope === "papers") {
      entrySubtitle = "Ask a question to get cited answers directly from your selected papers.";
    } else {
      entrySubtitle = "Ask a question to generate charts, tables, and Python code from your loaded datasets.";
    }
  } else if (canAsk) {
    entrySubtitle = papersEnabled
      ? "Check datasets or papers in Sources to start asking, or upload a file."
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
          <div className="@container mx-auto flex w-full max-w-[660px] flex-1 flex-col items-center justify-center gap-6">
            {sourcesError && (
              <div className="w-full text-left">
                <StudioErrorAlert error={sourcesError} onAction={onErrorAction} />
              </div>
            )}

            <div className="flex flex-col items-center gap-2 text-center">
              <h1 className="text-balance font-medium text-2xl text-foreground tracking-tight sm:text-[1.625rem]">
                {entryHeading}
              </h1>
              <p className="max-w-md text-balance text-muted-foreground text-sm leading-relaxed">{entrySubtitle}</p>
            </div>

            {/* Centred composer */}
            <div className="w-full">{composer}</div>

            {/* Loaded session sources (compact, soft chips) */}
            {hasLoadedSources && (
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
                        "flex min-w-0 cursor-pointer items-start gap-2 rounded-xl border border-border/65 bg-muted/20 px-3.5 py-2.5 text-left text-foreground/90 text-xs leading-snug transition-colors hover:border-border hover:bg-muted/50 disabled:pointer-events-none disabled:opacity-50",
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

            {/* Simplified assistant-ui welcome suggestions + quiet inline utility row when no source is checked yet */}
            {!hasLoadedSources && (
              <div className="flex w-full flex-col items-center gap-3.5">
                <div className="grid w-full @md:grid-cols-2 grid-cols-1 gap-2">
                  <button
                    type="button"
                    onClick={onShowDatasets}
                    className={cn(
                      "flex min-w-0 cursor-pointer items-start gap-3 rounded-xl border border-border/65 bg-muted/20 px-3.5 py-3 text-left transition-colors hover:border-border hover:bg-muted/50",
                      FOCUS,
                    )}
                  >
                    <Database className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="font-medium text-foreground text-xs leading-snug">
                        Show me the datasets in this project
                      </span>
                      <span className="text-[11.5px] text-muted-foreground leading-snug">
                        Inspect available tables and pick what to analyze
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onCompareDatasets}
                    className={cn(
                      "flex min-w-0 cursor-pointer items-start gap-3 rounded-xl border border-border/65 bg-muted/20 px-3.5 py-3 text-left transition-colors hover:border-border hover:bg-muted/50",
                      FOCUS,
                    )}
                  >
                    <Table2 className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="font-medium text-foreground text-xs leading-snug">
                        Compare two datasets side by side
                      </span>
                      <span className="text-[11.5px] text-muted-foreground leading-snug">
                        Load multiple tables and explore shared patterns
                      </span>
                    </span>
                  </button>
                </div>

                <div className="flex w-full flex-wrap items-center justify-center gap-x-1 gap-y-1">
                  {!sourcesPanelOpen && (onOpenSourcesTab ?? onOpenPapersTab) && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={onOpenSourcesTab ?? onOpenPapersTab ?? onShowDatasets}
                      className="h-7 whitespace-nowrap rounded-lg px-2.5 font-normal text-muted-foreground text-xs hover:text-foreground"
                    >
                      <Database data-icon="inline-start" />
                      {papersEnabled ? "Open Sources" : "Browse datasets"}
                    </Button>
                  )}
                  {canAsk && onUploadFile && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={onUploadFile}
                      className="h-7 whitespace-nowrap rounded-lg px-2.5 font-normal text-muted-foreground text-xs hover:text-foreground"
                    >
                      <Upload data-icon="inline-start" />
                      Upload a file
                    </Button>
                  )}
                  {canAsk && onImportFromConnection && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={onImportFromConnection}
                      className="h-7 whitespace-nowrap rounded-lg px-2.5 font-normal text-muted-foreground text-xs hover:text-foreground"
                    >
                      <Plug data-icon="inline-start" />
                      Import from a connection
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={onWhatCanIAsk}
                    className="h-7 whitespace-nowrap rounded-lg px-2.5 font-normal text-muted-foreground text-xs hover:text-foreground"
                  >
                    <HelpCircle data-icon="inline-start" />
                    What can I ask?
                  </Button>
                </div>

                {recentSessions.length > 0 && onSelectSession && (
                  <section
                    aria-label="Recent sessions"
                    data-recent-sessions="true"
                    className="mt-1 flex w-full flex-col gap-1.5 border-border/55 border-t pt-4"
                  >
                    <div className="flex items-center justify-between gap-2 px-1">
                      <span className="flex items-center gap-1.5 font-medium text-muted-foreground text-xs">
                        <History className="size-3.5 shrink-0" aria-hidden="true" />
                        <span>Recent sessions</span>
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
                      {recentSessions.slice(0, 3).map((session) => {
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
                                "group flex w-full min-w-0 cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-muted/50",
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
                )}
              </div>
            )}

            {loadConfirmations.length > 0 && (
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
                    <div className="max-w-[85%] rounded-2xl bg-muted/75 px-4 py-2.5 text-foreground text-sm leading-relaxed">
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
                            <li>Load 1 to {MAX_EXPLORE_TABLES} tables into an analysis session.</li>
                            <li>
                              Ask natural-language questions to produce interactive charts, typed tables, and Python
                              code.
                            </li>
                            <li>Follow up on any result or inspect loaded tables in the right panel.</li>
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
          </div>

          <div className="shrink-0 bg-gradient-to-t from-background via-background/95 to-transparent px-4 pt-3 pb-5">
            <div className="mx-auto w-full max-w-[760px]">{composer}</div>
          </div>
        </>
      )}
    </div>
  );
}
