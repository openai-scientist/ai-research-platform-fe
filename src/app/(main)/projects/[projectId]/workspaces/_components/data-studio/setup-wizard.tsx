"use client";

import { useCallback, useMemo, useState } from "react";

import Link from "next/link";

import { cn } from "cn";
import {
  ArrowRight,
  ArrowUpRight,
  ChartNoAxesColumn,
  ChartNoAxesCombined,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  Eye,
  EyeOff,
  Lock,
  Plug,
  ScanSearch,
  Search,
  Sparkles,
  Table2,
  Target,
  Upload,
} from "lucide-react";

import { EmptyState } from "@/components/affectui/empty-state-clean";
import { SegmentedControl } from "@/components/affectui/segmented-control-clean";
import { ThinkingLoader } from "@/components/affectui/thinking-loader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useDatasetsQuery } from "@/hooks/use-datasets-query";
import type { DatasetItem } from "@/lib/api/services/fetch-datasets";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { versionColumnCount } from "@/lib/dataset-version-size";
import { projectUrl } from "@/lib/projects/project-url";

import { useDatasetVersionPreview } from "../../../_components/dataset-sheet-utils";
import { AddDataDialog, type AddDataTab } from "./add-data-dialog";
import { datasetDetailHref } from "./data-studio-errors";
import { planSplit } from "./setup-adapter";
import { type ColumnReviewIssue, SetupColumnsStep } from "./setup-columns-step";
import { DatasetPreview } from "./setup-dataset-preview";
import { selectionOf, whyUnavailable } from "./setup-dataset-step";
import type { SetupFlow } from "./setup-flow";
import { SetupLocksStep } from "./setup-locks-step";
import { dswTone } from "./studio-tone";
import { formatCount, type WorkspaceSummary } from "./workspace-model";

export const SETUP_STEPS = [
  { label: "Dataset", hint: "Choose your data" },
  { label: "Goal", hint: "Choose your question" },
] as const;

type DatasetFilter = "all" | "open" | "sealed";

const normalize = (text: string) => text.toLowerCase().replace(/_/g, " ");
const friendlyName = (name: string) => name.replace(/_/g, " ").replace(/^./, (letter) => letter.toUpperCase());

function quickTargetSuggestions(names: readonly string[]): string[] {
  const matched = names.filter((name) =>
    /(^|_)(score|outcome|result|completed|rating|target|label|churn|status|y)(_|$)/i.test(name),
  );
  if (matched.length >= 3) return matched.slice(0, 4);
  const extras: string[] = [];
  if (names.length > 0 && !matched.includes(names[names.length - 1])) {
    extras.push(names[names.length - 1]);
  }
  for (const name of names) {
    if (matched.length + extras.length >= 4) break;
    if (!matched.includes(name) && !extras.includes(name)) extras.push(name);
  }
  return [...matched, ...extras].slice(0, 4);
}

const STRATEGY_LABEL: Record<string, string> = {
  random: "Random",
  group: "Grouped",
  time: "By time",
  stratified: "Stratified",
};

/** Guided, beginner-friendly progressive setup inside the 3-zone DSW shell. */
export function SetupWizard({
  project,
  userId,
  workspaceId,
  flow,
  others,
  canWrite,
  demoItems,
}: {
  project: ProjectItem;
  userId: string;
  workspaceId: string;
  flow: SetupFlow;
  others: readonly WorkspaceSummary[];
  canWrite: boolean;
  /** The workspace's checks have already run (resuming setup). */
  checked: boolean;
  demoItems?: DatasetItem[];
  reviewIssues?: ColumnReviewIssue[];
  onReview?: (name: string, choice: string) => void;
  distribution?: React.ReactNode;
  sample?: boolean;
  onAskSteward?: () => void;
}) {
  const [addTab, setAddTab] = useState<AddDataTab | null>(null);
  const [datasetOpen, setDatasetOpen] = useState(false);
  const [datasetSearch, setDatasetSearch] = useState("");
  const [datasetFilter, setDatasetFilter] = useState<DatasetFilter>("all");
  const [targetOpen, setTargetOpen] = useState(false);
  const [targetSearch, setTargetSearch] = useState("");
  const [splitOpen, setSplitOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [exclusionsOpen, setExclusionsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const query = useDatasetsQuery(demoItems ? "" : project.id, { limit: 100 }, { silentErrorCodes: ["FORBIDDEN"] });
  const all = demoItems ?? query.data?.data ?? [];
  const otherWorkspaces = useMemo(() => others.filter((other) => other.home.id !== workspaceId), [others, workspaceId]);

  const sealedBy = useCallback(
    (item: DatasetItem) =>
      otherWorkspaces.find((o) => o.sealed && o.versionId !== null && o.versionId === item.latest_version?.id)?.name ??
      null,
    [otherWorkspaces],
  );

  const selectedItem = useMemo(() => {
    const targetVersion = flow.picked?.versionId ?? flow.versionId;
    if (!targetVersion) return null;
    return all.find((item) => item.latest_version?.id === targetVersion) ?? null;
  }, [all, flow.picked?.versionId, flow.versionId]);

  const activeSelection = useMemo(() => {
    if (selectedItem && whyUnavailable(selectedItem)) return null;
    if (flow.picked) return flow.picked;
    if (selectedItem) return selectionOf(selectedItem);
    return null;
  }, [flow.picked, selectedItem]);

  const previewQuery = useDatasetVersionPreview(
    project.id,
    activeSelection?.datasetId ?? "",
    activeSelection?.versionId ?? "",
    Boolean(activeSelection) && !demoItems,
  );
  const previewColumns =
    previewQuery.data?.version_id === activeSelection?.versionId && previewQuery.data?.columns.length
      ? previewQuery.data.columns
      : null;

  const columnNames = useMemo(
    () =>
      previewColumns ??
      activeSelection?.columnNames ??
      selectedItem?.latest_version?.column_names ??
      flow.columns.map((column) => column.name),
    [previewColumns, activeSelection?.columnNames, selectedItem?.latest_version?.column_names, flow.columns],
  );
  const displayColumnCount = previewColumns?.length ?? activeSelection?.columnCount ?? columnNames.length;

  const needle = normalize(datasetSearch.trim());
  const filteredDatasets = useMemo(
    () =>
      all.filter(
        (item) =>
          (normalize(item.name).includes(needle) ||
            (item.latest_version?.column_names ?? []).some((name) => normalize(name).includes(needle))) &&
          (datasetFilter === "all" || (datasetFilter === "sealed") === (sealedBy(item) !== null)),
      ),
    [all, needle, datasetFilter, sealedBy],
  );

  const quickChips = useMemo(() => {
    const base = quickTargetSuggestions(columnNames);
    if (flow.outcome && !base.includes(flow.outcome)) {
      return [flow.outcome, ...base.slice(0, 3)];
    }
    return base;
  }, [columnNames, flow.outcome]);

  const filteredColumns = useMemo(() => {
    const q = normalize(targetSearch.trim());
    return columnNames.filter((name) => normalize(name).includes(q));
  }, [columnNames, targetSearch]);

  const splitOptions = useMemo(
    () => planSplit(flow.columns, flow.outcome, flow.rows).options.filter((option) => option.strategy !== "stratified"),
    [flow.columns, flow.outcome, flow.rows],
  );
  const activeSplit = splitOptions.find((option) => option.strategy === flow.strategy);

  const pickDataset = (item: DatasetItem) => {
    const selection = selectionOf(item);
    if (!selection || !canWrite || whyUnavailable(item)) return;
    if (selection.versionId !== flow.picked?.versionId) {
      flow.selectDataset(selection, item);
      flow.setIntentChosen(true);
    }
    setDatasetOpen(false);
    setDatasetSearch("");
  };

  const switchIntent = (next: "explore" | "predict") => {
    if (!canWrite) return;
    if (flow.intent !== next) {
      flow.setOutcome("");
      flow.setLocks([]);
      if (flow.step === 4) flow.setStep(1);
    }
    flow.setIntent(next);
    flow.setIntentChosen(true);
  };

  const pickOutcome = (name: string) => {
    if (!canWrite) return;
    if (flow.intent !== "predict") {
      flow.setIntent("predict");
      flow.setIntentChosen(true);
    }
    if (flow.outcome !== name) {
      flow.setLocks((current) => current.filter((col) => col !== name));
      if (flow.step === 4) flow.setStep(1);
    }
    flow.setOutcome(name);
    setTargetOpen(false);
    setTargetSearch("");
  };

  const toggleExclude = (name: string) => {
    if (!canWrite || name === flow.outcome) return;
    flow.setLocks((current) => (current.includes(name) ? current.filter((col) => col !== name) : [...current, name]));
  };

  const busy = flow.checking || flow.sealing;
  const hasQuestion = flow.purpose.trim().length > 0;
  const canSubmit =
    canWrite &&
    !busy &&
    hasQuestion &&
    (Boolean(activeSelection) || flow.checksComplete) &&
    (flow.intent === "explore" || Boolean(flow.outcome));

  const questionTemplates = useMemo(() => {
    if (!activeSelection) return [];
    const name = activeSelection.datasetName;
    if (flow.intent === "predict" && flow.outcome) {
      return [
        `Which features best predict ${flow.outcome} in ${name}, and what potential leakage should be removed?`,
        `How accurately can we predict ${flow.outcome} using pre-outcome attributes in ${name}?`,
      ];
    }
    return [
      `What key patterns, segment differences, and anomalies stand out in ${name}?`,
      `Which variables in ${name} correlate most strongly, and where are the main data quality risks?`,
    ];
  }, [activeSelection, flow.intent, flow.outcome]);

  const handleSubmit = () => {
    if (!canSubmit) return;
    if (!flow.intentChosen) flow.setIntentChosen(true);
    if (flow.intent === "predict") {
      if (activeSelection) {
        void flow.checkAndSeal(activeSelection);
      } else if (flow.checksComplete) {
        void (flow.sealedElsewhere ? flow.confirmInherited() : flow.confirmSeal());
      }
      return;
    }
    if (activeSelection) void flow.runChecks(activeSelection);
    else if (flow.checksComplete) flow.setStep(4);
  };

  const checkPhaseIndex =
    flow.checkStage === "refreshing" ? 3 : flow.checkStage === "sealing" ? 2 : flow.checkStage === "running" ? 1 : 0;
  const checkPhases = useMemo(
    () => [
      `Submitting ${activeSelection?.datasetName ?? "dataset"}`,
      flow.intent === "predict" && flow.outcome
        ? `Checking data quality & leakage for ${flow.outcome}`
        : "Checking data quality & column types",
      flow.intent === "predict"
        ? `Sealing ${flow.holdout}% holdout split & unlocking Phase 3`
        : "Preparing workspace summary",
      "Opening workspace studio",
    ],
    [activeSelection?.datasetName, flow.intent, flow.outcome, flow.holdout],
  );

  const holdoutPct = Math.min(50, Math.max(5, Number(flow.holdout) || 20));
  const workingPct = 100 - holdoutPct;

  /* --------------------------------------------------------------------------
   * STEP 1 — Choose your data (focused, zero clutter)
   * ------------------------------------------------------------------------ */
  if (!activeSelection) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas">
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-8 sm:px-8">
          <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-col gap-1">
                <h1 className="font-semibold text-xl tracking-tight">Choose your data</h1>
                <p className="text-muted-foreground text-sm">
                  Pick a dataset from this project, or upload a new file to begin.
                </p>
              </div>
              {!demoItems && canWrite && (
                <div className="flex items-center gap-1.5">
                  <Button type="button" size="sm" variant="outline" onClick={() => setAddTab("upload")}>
                    <Upload data-icon="inline-start" className={dswTone.dataIcon} />
                    Upload file
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setAddTab("connection")}>
                    <Plug data-icon="inline-start" className={dswTone.dataIcon} />
                    Connect
                  </Button>
                </div>
              )}
            </div>

            {all.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative min-w-52 flex-1">
                  <Search
                    aria-hidden
                    className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-muted-foreground"
                  />
                  <Input
                    value={datasetSearch}
                    onChange={(event) => setDatasetSearch(event.target.value)}
                    aria-label="Search datasets or columns"
                    placeholder="Search datasets or columns…"
                    className="h-8.5 bg-card pl-8 text-xs"
                  />
                </div>
                {(datasetFilter !== "all" || all.some((item) => sealedBy(item))) && (
                  <SegmentedControl<DatasetFilter>
                    aria-label="Filter datasets"
                    size="sm"
                    value={datasetFilter}
                    onChange={setDatasetFilter}
                    options={[
                      { value: "all", label: "All", count: all.length },
                      { value: "open", label: "Open" },
                      { value: "sealed", label: "Sealed" },
                    ]}
                  />
                )}
              </div>
            )}

            {!demoItems && query.isPending ? (
              <div className="flex flex-col gap-2 rounded-2xl bg-card p-3 ring-1 ring-border">
                <Skeleton className="h-12 rounded-lg" />
                <Skeleton className="h-12 rounded-lg" />
                <Skeleton className="h-12 rounded-lg" />
              </div>
            ) : all.length === 0 ? (
              <EmptyState
                icon={<Database className={dswTone.dataIcon} />}
                title="No datasets in this project yet"
                text="Upload a CSV or Excel file, or connect a data source to set up this workspace."
                action={
                  !demoItems && canWrite ? (
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <Button type="button" size="sm" onClick={() => setAddTab("upload")}>
                        <Upload data-icon="inline-start" />
                        Upload file
                      </Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => setAddTab("connection")}>
                        <Plug data-icon="inline-start" />
                        Connect source
                      </Button>
                    </div>
                  ) : undefined
                }
              />
            ) : filteredDatasets.length === 0 ? (
              <EmptyState
                title="No matching datasets"
                text={`Nothing matched "${datasetSearch.trim()}".`}
                action={
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setDatasetSearch("");
                      setDatasetFilter("all");
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <div className="overflow-hidden rounded-2xl bg-card ring-1 ring-border shadow-2xs divide-y">
                {filteredDatasets.map((item) => {
                  const version = item.latest_version;
                  const blocked = whyUnavailable(item);
                  const sealName = sealedBy(item);
                  const colMatch = needle && version?.column_names.find((name) => normalize(name).includes(needle));
                  return (
                    <div key={item.id} className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={Boolean(blocked) || !canWrite}
                        onClick={() => pickDataset(item)}
                        className="group flex min-w-0 flex-1 cursor-pointer items-center gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:cursor-not-allowed disabled:opacity-55"
                      >
                        <span
                          className={cn(
                            "grid size-9 shrink-0 place-items-center rounded-xl border",
                            blocked ? "border-border text-muted-foreground" : dswTone.data,
                          )}
                        >
                          <Table2 aria-hidden className="size-4" />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="flex items-center gap-2">
                            <span className="truncate font-medium text-foreground text-sm" title={item.name}>
                              {item.name}
                            </span>
                            {version && (
                              <span className={`shrink-0 font-mono text-xs ${dswTone.dataIcon}`}>
                                v{version.version_number}
                              </span>
                            )}
                            {sealName && (
                              <Badge
                                variant="secondary"
                                className={`h-4.5 gap-1 px-1.5 text-[10px] ${dswTone.complete}`}
                              >
                                <Lock className="size-2.5" aria-hidden />
                                Sealed
                              </Badge>
                            )}
                          </span>
                          {version && (
                            <span className="text-muted-foreground text-xs tabular-nums">
                              {formatCount(version.row_count)} rows · {versionColumnCount(version)} columns
                            </span>
                          )}
                          {colMatch && (
                            <span className="truncate font-mono text-[11px] text-muted-foreground">
                              Matches column: {colMatch}
                            </span>
                          )}
                          {blocked && <span className={`text-xs ${dswTone.attentionIcon}`}>{blocked}</span>}
                        </span>
                        {!blocked && (
                          <ChevronRight
                            aria-hidden
                            className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                          />
                        )}
                      </button>
                      {blocked === "Local only" && canWrite && (
                        <Button asChild variant="outline" size="xs" className="mr-3">
                          <Link href={datasetDetailHref(project.id, item.id)}>Re-upload</Link>
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {!demoItems && (
          <AddDataDialog
            project={project}
            userId={userId}
            workspaceId={workspaceId}
            canWrite={canWrite}
            deferChecks
            open={addTab !== null}
            initialTab={addTab ?? "library"}
            onOpenChange={(open) => {
              if (!open) setAddTab(null);
            }}
            onLoad={(selection) => {
              flow.selectDataset(selection);
              flow.setIntentChosen(true);
            }}
          />
        )}
      </div>
    );
  }

  /* --------------------------------------------------------------------------
   * STEP 2 — Guided Goal & Evaluation (1 calm question, progressive disclosure)
   * ------------------------------------------------------------------------ */
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas">
      {/* Single slim dataset context bar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b bg-background px-4">
        <div className="flex min-w-0 items-center gap-2">
          <Table2 aria-hidden className={`size-4 shrink-0 ${dswTone.dataIcon}`} />
          <span className="truncate font-medium text-sm" title={activeSelection.datasetName}>
            {activeSelection.datasetName}
          </span>
          <Badge variant="secondary" className={`h-5 px-1.5 font-mono text-[10.5px] ${dswTone.data}`}>
            v{activeSelection.versionNumber}
          </Badge>
          <span className="hidden text-muted-foreground text-xs tabular-nums sm:inline">
            · {formatCount(activeSelection.rowCount)} rows · {formatCount(displayColumnCount)} cols
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button type="button" size="xs" variant="ghost" onClick={() => setPreviewOpen(true)}>
            <Eye data-icon="inline-start" className={dswTone.dataIcon} />
            Preview data
          </Button>
          <Popover open={datasetOpen} onOpenChange={setDatasetOpen}>
            <PopoverTrigger asChild>
              <Button type="button" size="xs" variant="outline" disabled={!canWrite || busy}>
                Change
                <ChevronDown data-icon="inline-end" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 p-0">
              <div className="flex flex-col">
                <div className="border-b p-2">
                  <div className="relative">
                    <Search
                      aria-hidden
                      className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-muted-foreground"
                    />
                    <Input
                      autoFocus
                      value={datasetSearch}
                      onChange={(event) => setDatasetSearch(event.target.value)}
                      aria-label="Search datasets"
                      placeholder="Switch dataset…"
                      className="h-8 pl-8 text-xs"
                    />
                  </div>
                </div>
                <div className="max-h-56 divide-y overflow-y-auto">
                  {filteredDatasets.map((item) => {
                    const version = item.latest_version;
                    const blocked = whyUnavailable(item);
                    const isSelected = selectedItem?.id === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={Boolean(blocked) || !canWrite}
                        onClick={() => pickDataset(item)}
                        className={cn(
                          "flex w-full cursor-pointer items-center gap-2.5 px-3 py-2 text-left text-xs hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-50",
                          isSelected && "bg-teal-500/8",
                        )}
                      >
                        <Table2 className={`size-3.5 shrink-0 ${dswTone.dataIcon}`} aria-hidden />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate font-medium">{item.name}</span>
                          {version && (
                            <span className="text-[11px] text-muted-foreground tabular-nums">
                              v{version.version_number} · {formatCount(version.row_count)} rows
                            </span>
                          )}
                        </span>
                        {isSelected && <Check className={`size-3.5 shrink-0 ${dswTone.dataIcon}`} aria-hidden />}
                      </button>
                    );
                  })}
                </div>
                {!demoItems && canWrite && (
                  <div className="flex items-center gap-1 border-t bg-muted/25 p-1.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="flex-1"
                      onClick={() => {
                        setDatasetOpen(false);
                        setAddTab("upload");
                      }}
                    >
                      <Upload data-icon="inline-start" className={dswTone.dataIcon} />
                      Upload
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="flex-1"
                      onClick={() => {
                        setDatasetOpen(false);
                        setAddTab("connection");
                      }}
                    >
                      <Plug data-icon="inline-start" className={dswTone.dataIcon} />
                      Connect
                    </Button>
                  </div>
                )}
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </header>

      {/* Main calm progressive content */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-8 sm:px-8">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
          {/* Plain-English Question */}
          <div className="flex flex-col gap-1">
            <h1 className="font-semibold text-xl tracking-tight">
              What do you want to do with {activeSelection.datasetName}?
            </h1>
            <p className="text-muted-foreground text-sm">
              Pick a goal so Steward knows how to check and prepare your data.
            </p>
          </div>

          {/* 2 clear goal tiles */}
          <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2" aria-label="Workspace goal">
            <button
              type="button"
              aria-pressed={flow.intent === "explore"}
              disabled={!canWrite || busy}
              onClick={() => switchIntent("explore")}
              className={cn(
                "flex cursor-pointer flex-col gap-2.5 rounded-2xl bg-card p-4 text-left ring-1 transition-[box-shadow,background-color] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
                flow.intent === "explore" ? "bg-teal-500/5 ring-2 ring-teal-500/60" : "ring-border hover:bg-muted/35",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={cn("grid size-9 place-items-center rounded-xl border", dswTone.data)}>
                  <ScanSearch aria-hidden className="size-4" />
                </span>
                <div className="flex items-center gap-1.5">
                  <Badge variant="outline" className="h-5 px-1.5 font-normal text-[10px] text-muted-foreground">
                    Checks only
                  </Badge>
                  {flow.intent === "explore" && <CheckCircle2 aria-hidden className={`size-4.5 ${dswTone.dataIcon}`} />}
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <span className="font-semibold text-sm">Explore patterns</span>
                <span className="text-muted-foreground text-xs leading-relaxed">
                  Find trends, anomalies, and data quality issues. No target column needed.
                </span>
              </div>
            </button>

            <button
              type="button"
              aria-pressed={flow.intent === "predict"}
              disabled={!canWrite || busy}
              onClick={() => switchIntent("predict")}
              className={cn(
                "flex cursor-pointer flex-col gap-2.5 rounded-2xl bg-card p-4 text-left ring-1 transition-[box-shadow,background-color] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
                flow.intent === "predict" ? "bg-sky-500/5 ring-2 ring-sky-500/60" : "ring-border hover:bg-muted/35",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={cn("grid size-9 place-items-center rounded-xl border", dswTone.analysis)}>
                  <ChartNoAxesCombined aria-hidden className="size-4" />
                </span>
                <div className="flex items-center gap-1.5">
                  <Badge variant="secondary" className={`h-5 px-1.5 text-[10px] ${dswTone.analysis}`}>
                    Unlocks Phase 3–9
                  </Badge>
                  {flow.intent === "predict" && (
                    <CheckCircle2 aria-hidden className={`size-4.5 ${dswTone.analysisIcon}`} />
                  )}
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <span className="font-semibold text-sm">Predict an outcome</span>
                <span className="text-muted-foreground text-xs leading-relaxed">
                  Predict one column and keep a hidden test set to measure accuracy fairly.
                </span>
              </div>
            </button>
          </fieldset>

          {/* Progressive step: ONLY shown when Predict is chosen */}
          {flow.intent === "predict" && (
            <div className="flex flex-col gap-4 rounded-2xl bg-card p-4 ring-1 ring-border shadow-2xs">
              <div className="flex flex-col gap-2.5">
                <span className="font-medium text-sm">Which column do you want to predict?</span>
                <div className="flex flex-wrap items-center gap-2">
                  {quickChips.map((name) => {
                    const selected = flow.outcome === name;
                    return (
                      <Button
                        key={name}
                        type="button"
                        size="sm"
                        variant={selected ? "secondary" : "outline"}
                        disabled={!canWrite || busy}
                        onClick={() => pickOutcome(name)}
                        className={cn("h-8 rounded-full px-3 font-mono text-xs", selected && dswTone.analysis)}
                      >
                        {selected && <Target data-icon="inline-start" className={dswTone.analysisIcon} />}
                        {name}
                      </Button>
                    );
                  })}

                  <Popover open={targetOpen} onOpenChange={setTargetOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={!canWrite || busy}
                        className="h-8 rounded-full px-3 text-muted-foreground text-xs hover:text-foreground"
                      >
                        Browse all {displayColumnCount} columns
                        <ChevronDown data-icon="inline-end" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-72 p-2">
                      <div className="flex flex-col gap-2">
                        <div className="relative">
                          <Search
                            aria-hidden
                            className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-muted-foreground"
                          />
                          <Input
                            autoFocus
                            value={targetSearch}
                            onChange={(event) => setTargetSearch(event.target.value)}
                            aria-label="Search columns"
                            placeholder="Search columns…"
                            className="h-8 pl-8 text-xs"
                          />
                        </div>
                        <div className="max-h-56 divide-y overflow-y-auto border-y">
                          {filteredColumns.map((name) => (
                            <Button
                              key={name}
                              type="button"
                              variant="ghost"
                              onClick={() => pickOutcome(name)}
                              className={cn(
                                "flex h-auto w-full items-center justify-between gap-2 rounded-none px-2 py-1.5 text-left",
                                flow.outcome === name && "bg-sky-500/10",
                              )}
                            >
                              <span className="flex min-w-0 flex-col">
                                <span className="truncate font-mono text-xs">{name}</span>
                                <span className="truncate font-normal text-[10.5px] text-muted-foreground">
                                  {friendlyName(name)}
                                </span>
                              </span>
                              {flow.outcome === name && (
                                <Check className={`size-3.5 shrink-0 ${dswTone.analysisIcon}`} />
                              )}
                            </Button>
                          ))}
                          {filteredColumns.length === 0 && (
                            <p className="py-4 text-center text-muted-foreground text-xs">No matching columns.</p>
                          )}
                        </div>
                      </div>
                    </PopoverContent>
                  </Popover>
                </div>
              </div>

              {/* Simple visual holdout summary */}
              <div className="flex flex-col gap-2 border-t pt-3.5">
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
                  <div
                    className="h-full bg-teal-500/80 transition-[width] duration-300 ease-out"
                    style={{ width: `${workingPct}%` }}
                  />
                  <div
                    className="h-full bg-amber-500/80 transition-[width] duration-300 ease-out"
                    style={{ width: `${holdoutPct}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-muted-foreground tabular-nums">
                    {flow.sealedElsewhere ? (
                      <>
                        Reuses hidden test set from{" "}
                        <strong className="text-foreground">{flow.sealedElsewhere.name}</strong>
                      </>
                    ) : (
                      <>
                        <strong className="font-medium text-foreground">{workingPct}%</strong> for analysis (~
                        {formatCount(flow.split.explorationRows)} rows) ·{" "}
                        <strong className="font-medium text-foreground">{holdoutPct}%</strong> saved for final check (
                        {STRATEGY_LABEL[flow.strategy] ?? "Random"})
                      </>
                    )}
                  </span>

                  {!flow.sealedElsewhere && (
                    <Popover open={splitOpen} onOpenChange={setSplitOpen}>
                      <PopoverTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          disabled={!canWrite || busy}
                          className="h-6 px-2 text-xs"
                        >
                          Edit split
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent align="end" className="w-72 p-3.5">
                        <div className="flex flex-col gap-3">
                          <Field>
                            <FieldLabel className="text-xs">How to split</FieldLabel>
                            <Select
                              value={flow.strategy}
                              onValueChange={(value) => {
                                const next = splitOptions.find((option) => option.strategy === value);
                                if (next) {
                                  flow.setStrategy(next.strategy);
                                  flow.setSplitColumn("");
                                }
                              }}
                            >
                              <SelectTrigger className="h-8 w-full text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectGroup>
                                  {splitOptions.map((option) => (
                                    <SelectItem
                                      key={option.strategy}
                                      value={option.strategy}
                                      disabled={Boolean(option.disabled)}
                                    >
                                      {option.label}
                                    </SelectItem>
                                  ))}
                                </SelectGroup>
                              </SelectContent>
                            </Select>
                          </Field>
                          <Field>
                            <FieldLabel className="text-xs">Saved for final check</FieldLabel>
                            <SegmentedControl<string>
                              aria-label="Holdout percentage"
                              size="sm"
                              fullWidth
                              value={flow.holdout}
                              onChange={flow.setHoldout}
                              options={[
                                { value: "10", label: "10%" },
                                { value: "20", label: "20%" },
                                { value: "30", label: "30%" },
                              ]}
                            />
                            <FieldDescription className="text-[11px] tabular-nums">
                              ~{formatCount(flow.split.confirmationRows)} hidden test rows
                            </FieldDescription>
                          </Field>
                          {activeSplit?.needs && (
                            <Field>
                              <FieldLabel className="text-xs">
                                {activeSplit.needs === "key" ? "Group column" : "Date column"}
                              </FieldLabel>
                              <Select value={flow.splitColumn} onValueChange={flow.setSplitColumn}>
                                <SelectTrigger className="h-8 w-full text-xs">
                                  <SelectValue placeholder="Choose column" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectGroup>
                                    {activeSplit.columns.map((name) => (
                                      <SelectItem key={name} value={name}>
                                        {name}
                                      </SelectItem>
                                    ))}
                                  </SelectGroup>
                                </SelectContent>
                              </Select>
                            </Field>
                          )}
                        </div>
                      </PopoverContent>
                    </Popover>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Signature Research Question block (required, focal part of the workspace contract) */}
          <section
            aria-label="Research question"
            className={cn(
              "flex flex-col overflow-hidden rounded-2xl bg-card ring-1 ring-border shadow-2xs transition-[box-shadow]",
              flow.intent === "predict"
                ? "focus-within:ring-2 focus-within:ring-sky-500/50"
                : "focus-within:ring-2 focus-within:ring-teal-500/50",
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <Sparkles
                  aria-hidden
                  className={cn("size-4 shrink-0", flow.intent === "predict" ? dswTone.analysisIcon : dswTone.dataIcon)}
                />
                <label htmlFor="setup-purpose" className="font-semibold text-sm">
                  Research question
                </label>
                <Badge
                  variant="secondary"
                  className={cn(
                    "h-4.5 px-1.5 text-[10px]",
                    flow.intent === "predict" ? dswTone.analysis : dswTone.data,
                  )}
                >
                  Required
                </Badge>
              </div>
              <span className="text-[11px] text-muted-foreground">Guides checks, leakage detection &amp; runs</span>
            </div>

            <div className="px-4 pt-3 pb-2.5">
              <textarea
                id="setup-purpose"
                rows={3}
                disabled={!canWrite || busy}
                value={flow.purpose}
                onChange={(event) => flow.setPurpose(event.target.value)}
                onKeyDown={(event) => {
                  if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && canSubmit) {
                    event.preventDefault();
                    handleSubmit();
                  }
                }}
                placeholder={
                  flow.intent === "predict" && flow.outcome
                    ? `e.g., Which customer attributes best predict ${flow.outcome} without target leakage?`
                    : `e.g., What patterns, anomalies, or key drivers exist across ${activeSelection.datasetName}?`
                }
                className="field-sizing-content block max-h-48 min-h-20 w-full resize-none bg-transparent text-foreground text-sm leading-relaxed outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-60"
              />
            </div>

            {!hasQuestion && questionTemplates.length > 0 && canWrite && (
              <div className="flex flex-wrap items-center gap-1.5 border-t bg-muted/15 px-4 py-2.5">
                <span className="mr-1 font-medium text-[11px] text-muted-foreground">Try:</span>
                {questionTemplates.map((template) => (
                  <button
                    key={template}
                    type="button"
                    disabled={busy}
                    onClick={() => flow.setPurpose(template)}
                    className="max-w-full cursor-pointer truncate rounded-full border border-border/80 bg-background px-2.5 py-1 text-left text-[11px] text-foreground/85 transition-colors hover:border-foreground/25 hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    title={template}
                  >
                    {template}
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Compact single-line exclusions trigger */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2 text-xs">
              <EyeOff aria-hidden className={`size-3.5 ${dswTone.attentionIcon}`} />
              <span className="text-muted-foreground">
                Exclude columns before running:{" "}
                <strong className="font-medium text-foreground">
                  {flow.locks.length ? `${flow.locks.length} selected` : "None"}
                </strong>
              </span>
            </div>
            <Button type="button" size="xs" variant="ghost" onClick={() => setExclusionsOpen(true)}>
              {flow.locks.length ? "Edit exclusions" : "Exclude columns"}
            </Button>
          </div>

          {/* Explore checks complete notice */}
          {!busy && flow.step === 4 && flow.intent === "explore" && !flow.outcome && (
            <div className="flex flex-col gap-3 rounded-2xl bg-card p-4 ring-1 ring-emerald-500/30">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm">
                  <CheckCircle2 aria-hidden className={`size-4 shrink-0 ${dswTone.completeIcon}`} />
                  <span className="font-medium">Data checks complete</span>
                  <span className="text-muted-foreground text-xs tabular-nums">
                    · {flow.columns.length} columns profiled
                  </span>
                </div>
                <Button type="button" size="xs" variant="ghost" onClick={() => setProfileOpen(true)}>
                  <ChartNoAxesColumn data-icon="inline-start" className={dswTone.analysisIcon} />
                  View column profile
                </Button>
              </div>
              <p className="text-muted-foreground text-xs leading-relaxed">
                Your data looks readable. To start structured Data Workspace runs, pick a target column to seal a test
                split — or jump straight into Explore to ask free-form questions.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {canWrite && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      switchIntent("predict");
                      setTargetOpen(true);
                    }}
                    className={dswTone.analysis}
                  >
                    <Target data-icon="inline-start" className={dswTone.analysisIcon} />
                    Predict a column instead
                  </Button>
                )}
                <Button asChild size="sm" variant="ghost">
                  <Link href={projectUrl(project, "/explore")}>
                    Open in Explore
                    <ArrowUpRight data-icon="inline-end" />
                  </Link>
                </Button>
              </div>
            </div>
          )}

          {/* Single clear action row */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            {busy ? (
              <>
                <ThinkingLoader variant="pill" size="sm" phases={checkPhases} phase={checkPhaseIndex} />
                {flow.checking && (
                  <Button type="button" variant="outline" size="sm" onClick={flow.cancelChecks}>
                    Cancel
                  </Button>
                )}
              </>
            ) : (
              <>
                <span className="text-muted-foreground text-xs">
                  {flow.intent === "predict" && !flow.outcome
                    ? "Pick a target column above to continue."
                    : !hasQuestion
                      ? "Write a research question above to continue."
                      : flow.intent === "predict"
                        ? flow.checksComplete
                          ? `Data already checked — sealing your ${flow.holdout}% test split will open Phase 3.`
                          : `Next: Steward will check your data, seal the ${flow.holdout}% split, and open Phase 3.`
                        : "Next: Steward will profile all columns for quality issues."}
                </span>
                <Button type="button" disabled={!canSubmit} onClick={handleSubmit}>
                  {flow.intent === "predict"
                    ? flow.checksComplete
                      ? "Seal & start Phase 3"
                      : "Check, seal & start Phase 3"
                    : "Check data"}
                  <ArrowRight data-icon="inline-end" />
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* On-demand Data Preview Dialog (clean framed table, never crowds the setup screen) */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="flex h-[80dvh] max-h-[85dvh] flex-col gap-3 sm:max-w-5xl">
          <DialogHeader className="shrink-0">
            <DialogTitle className="flex items-center gap-2">
              <Table2 className={`size-4 ${dswTone.dataIcon}`} aria-hidden />
              {activeSelection.datasetName}
              <Badge variant="secondary" className={`font-mono text-[11px] ${dswTone.data}`}>
                v{activeSelection.versionNumber}
              </Badge>
            </DialogTitle>
            <DialogDescription>
              {formatCount(activeSelection.rowCount)} rows · {formatCount(displayColumnCount)} columns. Click any column
              header to set it as your prediction target or exclude it.
            </DialogDescription>
          </DialogHeader>
          <DatasetPreview
            projectId={project.id}
            selection={activeSelection}
            sample={false}
            canWrite={canWrite}
            highlightColumn={flow.intent === "predict" ? flow.outcome : null}
            excludedColumns={flow.locks}
            onSetTarget={pickOutcome}
            onToggleExclude={toggleExclude}
          />
        </DialogContent>
      </Dialog>

      {/* On-demand Exclusions Dialog */}
      <Dialog open={exclusionsOpen} onOpenChange={setExclusionsOpen}>
        <DialogContent className="flex h-[75dvh] max-h-[85dvh] flex-col gap-3 sm:max-w-xl">
          <DialogHeader className="shrink-0">
            <DialogTitle className="flex items-center gap-2">
              <EyeOff className={`size-4 ${dswTone.attentionIcon}`} aria-hidden />
              Exclude columns
              {flow.locks.length > 0 && (
                <Badge variant="secondary" className={`h-5 px-2 text-[11px] tabular-nums ${dswTone.attention}`}>
                  {flow.locks.length} excluded
                </Badge>
              )}
            </DialogTitle>
            <DialogDescription>Choose fields to leave out of analysis (saved locally after sealing).</DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col">
            <SetupLocksStep flow={flow} slot={null} columnNames={columnNames} hideHeader />
          </div>
          <DialogFooter className="shrink-0">
            <Button type="button" onClick={() => setExclusionsOpen(false)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* On-demand Column Profile Dialog (after checks complete) */}
      <Dialog open={profileOpen} onOpenChange={setProfileOpen}>
        <DialogContent className="flex h-[75dvh] max-h-[85dvh] flex-col gap-3 sm:max-w-2xl">
          <DialogHeader className="shrink-0">
            <DialogTitle className="flex items-center gap-2">
              <ChartNoAxesColumn className={`size-4 ${dswTone.analysisIcon}`} aria-hidden />
              Column profile
            </DialogTitle>
            <DialogDescription className="tabular-nums">
              {formatCount(flow.rows)} {flow.rows === 1 ? "row" : "rows"} · {flow.columns.length}{" "}
              {flow.columns.length === 1 ? "column" : "columns"}
              {flow.readErrors !== null ? ` · ${flow.readErrors} read errors` : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col">
            <SetupColumnsStep flow={flow} checked slot={null} hideHeader />
          </div>
          <DialogFooter className="shrink-0">
            <Button type="button" onClick={() => setProfileOpen(false)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {!demoItems && (
        <AddDataDialog
          project={project}
          userId={userId}
          workspaceId={workspaceId}
          canWrite={canWrite}
          deferChecks
          open={addTab !== null}
          initialTab={addTab ?? "library"}
          onOpenChange={(open) => {
            if (!open) setAddTab(null);
          }}
          onLoad={(selection) => {
            flow.selectDataset(selection);
            flow.setIntentChosen(true);
          }}
        />
      )}
    </div>
  );
}
