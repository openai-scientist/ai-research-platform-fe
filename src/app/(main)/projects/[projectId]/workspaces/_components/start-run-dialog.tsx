"use client";

import { useEffect, useId, useMemo, useState } from "react";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronsUpDown,
  Database,
  Eye,
  Flag,
  Layers,
  Lightbulb,
  Lock,
  Play,
  Plug,
  Sparkles,
  Upload,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useInfiniteDatasets, useInfiniteDatasetVersions } from "@/hooks/use-datasets-query";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { type ProjectWorkspace, WORKSPACE_KIND_INFO, type WorkspaceKind } from "@/lib/api/services/fetch-workspaces";
import {
  type QuestionPhaseKey,
  type WorkspaceLinkRecord,
  type WorkspaceRunRecord,
  workspaceLinksApi,
} from "@/lib/api/services/hsw";
import { type RunPreview, type RunStart, stageRuns } from "@/lib/api/services/stage-runs";
import { ApiError } from "@/types/api";

import { AddDataDialog, type AddDataTab, type LoadWorkspaceSelection } from "./data-studio/add-data-dialog";
import { DialogPopoverContent } from "./dialog-popover-content";

const numFmt = new Intl.NumberFormat("en-US");

const DATA_WIZARD_STEPS = ["Title & data", "Goal & target", "Mode & review"] as const;
const QUESTION_WIZARD_STEPS = ["Title & source", "Review mode", "Plan & start"] as const;

const AIM_OPTIONS: readonly {
  value: "predict_or_test" | "explore";
  label: string;
  description: string;
  recommended?: boolean;
}[] = [
  {
    value: "predict_or_test",
    label: "Predict & seal",
    description: "Declare a target column and lock a confirmation split before modeling.",
    recommended: true,
  },
  {
    value: "explore",
    label: "Explore first",
    description: "Run intake checks now without locking a target or holdout split yet.",
  },
];

const MODE_OPTIONS: readonly {
  value: NonNullable<RunStart["mode"]>;
  label: string;
  description: string;
  recommended?: boolean;
}[] = [
  {
    value: "guided",
    label: "Guided",
    description: "Stops before every agent decision and data change for your sign-off.",
  },
  {
    value: "together",
    label: "Together",
    description: "Handles routine checks automatically; pauses for higher-risk changes and key decisions.",
    recommended: true,
  },
  {
    value: "auto",
    label: "Auto",
    description: "Runs straight through and pauses only for policy gates. Every step remains logged.",
  },
];

const QUESTION_PHASES: readonly { key: QuestionPhaseKey; title: string; togetherStop: boolean }[] = [
  { key: "context", title: "Context", togetherStop: false },
  { key: "question", title: "Question", togetherStop: true },
  { key: "literature", title: "Literature", togetherStop: false },
  { key: "synthesis", title: "Synthesis", togetherStop: false },
  { key: "hypothesis", title: "Hypothesis", togetherStop: true },
  { key: "critique", title: "Critique", togetherStop: false },
  { key: "handoff", title: "Handoff", togetherStop: true },
];

function formatRunNumber(number: number): string {
  return `#${String(number).padStart(3, "0")}`;
}

function quickTargetSuggestions(names: readonly string[]): string[] {
  const matched = names.filter((name) =>
    /(^|_)(score|outcome|result|completed|rating|target|label|churn|status|quality|approved|demand|y)(_|$)/i.test(name),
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

function WizardStepper({
  steps,
  step,
  disabled,
  onMove,
}: {
  steps: readonly string[];
  step: number;
  disabled?: boolean;
  onMove: (to: number) => void;
}) {
  return (
    <ol className="mt-4 flex gap-3 border-b">
      {steps.map((stepLabel, i) => {
        const clickable = i < step && !disabled;
        const inner = (
          <>
            <span
              className={cn(
                "grid size-5 shrink-0 place-items-center rounded-full border font-mono font-semibold text-[11px] transition-colors",
                i < step && "border-foreground bg-foreground text-background",
                i === step && "border-foreground",
              )}
            >
              {i < step ? <Check className="size-3" strokeWidth={3} /> : i + 1}
            </span>
            <span className="step-label truncate">{stepLabel}</span>
            <motion.span
              className="absolute inset-x-0 -bottom-px h-0.5 origin-left bg-foreground"
              initial={false}
              animate={{ scaleX: i <= step ? 1 : 0 }}
              transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            />
          </>
        );
        return (
          <li
            key={stepLabel}
            className={cn(
              "relative min-w-0 flex-1 pb-3 text-[13px]",
              i === step ? "font-medium text-foreground" : "text-muted-foreground",
              i > step && "max-sm:[&_.step-label]:hidden",
            )}
          >
            {clickable ? (
              <button
                type="button"
                onClick={() => onMove(i)}
                className="flex w-full cursor-pointer items-center gap-2 text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                {inner}
              </button>
            ) : (
              <div className="flex items-center gap-2">{inner}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** 3-step guided New Run dialog aligned with CreateWorkspaceDialog & NewRunForm. */
export function StartRunDialog({
  project,
  userId,
  canWrite,
  workspace,
  open,
  onOpenChange,
  onStarted,
}: {
  project: ProjectItem;
  userId: string;
  canWrite: boolean;
  workspace: ProjectWorkspace;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStarted: (run: WorkspaceRunRecord) => void;
}) {
  const projectId = project.id;
  const fieldId = useId();
  const client = useQueryClient();
  const isData = workspace.kind === "data";
  const isQuestion = workspace.kind === "question";
  const steps: readonly string[] = isData ? DATA_WIZARD_STEPS : isQuestion ? QUESTION_WIZARD_STEPS : [];
  const hasWizard = steps.length > 0;

  const datasets = useInfiniteDatasets(projectId, { enabled: open && isData });
  const linksQuery = useQuery({
    queryKey: ["project-links", projectId],
    queryFn: ({ signal }) => workspaceLinksApi.listLinks(projectId, signal),
    enabled: open && isQuestion,
  });

  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [title, setTitle] = useState("");
  const [purpose, setPurpose] = useState("");
  const [datasetId, setDatasetId] = useState("");
  const [datasetName, setDatasetName] = useState("");
  const [versionId, setVersionId] = useState("");
  const [datasetOpen, setDatasetOpen] = useState(false);
  const [addDataTab, setAddDataTab] = useState<AddDataTab | null>(null);
  const [aim, setAim] = useState<NonNullable<RunStart["aim"]>>("predict_or_test");
  const [outcome, setOutcome] = useState("");
  const [outcomeOpen, setOutcomeOpen] = useState(false);
  const [questionSource, setQuestionSource] = useState<"dsw_link" | "literature_only">("dsw_link");
  const [selectedLinkId, setSelectedLinkId] = useState("");
  const [publicSources, setPublicSources] = useState<"propose_first" | "search_allowed" | "selected_only">(
    "propose_first",
  );
  const [mode, setMode] = useState<NonNullable<RunStart["mode"]>>("together");
  const [busy, setBusy] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [preview, setPreview] = useState<RunPreview | null>(null);
  const [dialogContainer, setDialogContainer] = useState<HTMLDivElement | null>(null);

  const versions = useInfiniteDatasetVersions(projectId, isData ? datasetId : "", { kind: "all" });
  const eligibleVersions = useMemo(
    () =>
      versions.versions
        .filter((version) => version.kind === "intake" || version.kind === "published" || version.layout === "package")
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.version_number - a.version_number),
    [versions.versions],
  );
  const selectedVersion = eligibleVersions.find((v) => v.id === versionId) ?? null;

  // Auto-select the latest openable version once versions load for the chosen dataset.
  useEffect(() => {
    if (!isData || !datasetId || eligibleVersions.length === 0) return;
    if (!versionId || !eligibleVersions.some((v) => v.id === versionId)) {
      setVersionId(eligibleVersions[0].id);
    }
  }, [datasetId, eligibleVersions, isData, versionId]);

  const acceptedDataLinks: WorkspaceLinkRecord[] = useMemo(
    () =>
      (linksQuery.data?.data ?? []).filter(
        (link) =>
          link.status === "accepted" && link.target?.workspace_id === workspace.id && link.source?.kind === "data",
      ),
    [linksQuery.data?.data, workspace.id],
  );

  useEffect(() => {
    if (!isQuestion || linksQuery.isPending) return;
    if (acceptedDataLinks.length === 0 && questionSource === "dsw_link" && !selectedLinkId) {
      setQuestionSource("literature_only");
    } else if (acceptedDataLinks.length === 1 && questionSource === "dsw_link" && !selectedLinkId) {
      setSelectedLinkId(acceptedDataLinks[0].id);
    }
  }, [acceptedDataLinks, isQuestion, linksQuery.isPending, questionSource, selectedLinkId]);

  const primaryColumns = selectedVersion?.column_names ?? [];
  const targetSuggestions = useMemo(() => quickTargetSuggestions(primaryColumns), [primaryColumns]);

  const move = (to: number) => {
    setDir(to > step ? 1 : -1);
    setStep(to);
  };

  const resetForm = () => {
    setStep(0);
    setDir(1);
    setTitle("");
    setPurpose("");
    setDatasetId("");
    setDatasetName("");
    setVersionId("");
    setDatasetOpen(false);
    setAddDataTab(null);
    setAim("predict_or_test");
    setOutcome("");
    setOutcomeOpen(false);
    setQuestionSource("dsw_link");
    setSelectedLinkId("");
    setPublicSources("propose_first");
    setMode("together");
    setPreview(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (busy) return;
    if (!next) resetForm();
    onOpenChange(next);
  };

  const handleSelectDataset = (id: string, name: string) => {
    setDatasetId(id);
    setDatasetName(name);
    setVersionId("");
    setOutcome("");
    setPreview(null);
    if (name && !title.trim()) {
      setTitle(name);
    }
  };

  const handleDataImported = (selection: LoadWorkspaceSelection) => {
    setAddDataTab(null);
    setDatasetId(selection.datasetId);
    setDatasetName(selection.datasetName);
    setVersionId("");
    if (selection.outcome) setOutcome(selection.outcome);
    if (selection.datasetName && !title.trim()) {
      setTitle(selection.datasetName);
    }
    setPreview(null);
  };

  const validateStep = (currentStep: number): boolean => {
    if (currentStep === 0) {
      if (!title.trim()) {
        toast.warning("Enter a run title.");
        return false;
      }
      if (isData && !versionId) {
        toast.warning("Choose a dataset and version to continue.");
        return false;
      }
      if (isQuestion && questionSource === "dsw_link" && !selectedLinkId) {
        toast.warning("Choose an accepted Data handoff link, or switch to Literature only.");
        return false;
      }
      return true;
    }
    return true;
  };

  const handleNext = () => {
    if (!validateStep(step)) return;
    move(step + 1);
  };

  const buildBody = (): RunStart | null => {
    if (!validateStep(0)) return null;
    if (isQuestion) {
      if (questionSource === "dsw_link") {
        return {
          title: title.trim(),
          purpose: purpose.trim() || undefined,
          question_link_id: selectedLinkId,
          mode,
        };
      }
      return {
        title: title.trim(),
        purpose: purpose.trim() || undefined,
        question_intake: {
          mode: "literature_only",
          objective: purpose.trim() || null,
          documents: [],
          public_sources: publicSources,
        },
        mode,
      };
    }
    if (!isData) {
      return { title: title.trim(), purpose: purpose.trim() || undefined };
    }
    const previewPackageSha =
      typeof preview?.combination?.package_sha256 === "string" && preview.combination.package_sha256
        ? preview.combination.package_sha256
        : null;
    return {
      title: title.trim(),
      purpose: purpose.trim() || undefined,
      inputs: [
        {
          dataset_version_id: versionId,
          role: "primary",
          ...(previewPackageSha ? { package_sha256: previewPackageSha } : {}),
        },
      ],
      aim,
      outcome: aim === "predict_or_test" ? outcome.trim() || undefined : undefined,
      mode,
      until: "handoff",
    };
  };

  const submit = async (previewOnly: boolean) => {
    const request = buildBody();
    if (!request || busy || previewBusy) return;
    if (previewOnly) setPreviewBusy(true);
    else setBusy(true);
    try {
      if (previewOnly) {
        const result = await stageRuns.preview(projectId, workspace.id, request);
        setPreview(result.data);
      } else {
        const result = await stageRuns.start(projectId, workspace.id, request);
        await client.invalidateQueries({ queryKey: ["stage-history", projectId] });
        resetForm();
        onOpenChange(false);
        toast.success("Run started.");
        onStarted(result.data);
      }
    } catch (error) {
      if (!previewOnly) {
        await client.invalidateQueries({ queryKey: ["stage-history", projectId] });
        if (error instanceof ApiError && ["HANDOFF_UNAVAILABLE", "ITEM_SUPERSEDED", "NOT_FOUND"].includes(error.code)) {
          await client.invalidateQueries({ queryKey: ["project-links", projectId] });
        }
      }
      toast.error(error instanceof Error ? error.message : "Could not start the run.");
    } finally {
      setBusy(false);
      setPreviewBusy(false);
    }
  };

  const stageInfo = WORKSPACE_KIND_INFO[workspace.kind as WorkspaceKind];
  const isFinalStep = !hasWizard || step === steps.length - 1;
  const aimMeta = AIM_OPTIONS.find((item) => item.value === aim) ?? AIM_OPTIONS[0];
  const modeMeta = MODE_OPTIONS.find((item) => item.value === mode) ?? MODE_OPTIONS[1];
  const selectedLink = acceptedDataLinks.find((item) => item.id === selectedLinkId) ?? null;

  const questionPlan = QUESTION_PHASES.map((phase) => ({
    ...phase,
    stop: mode === "guided" ? true : mode === "together" ? phase.togetherStop : false,
  }));
  const questionStopCount = questionPlan.filter((phase) => phase.stop).length;
  const mainDialogOpen = open && addDataTab === null;

  return (
    <>
      <Dialog open={mainDialogOpen} onOpenChange={handleOpenChange}>
        <DialogContent
          ref={setDialogContainer}
          className="flex max-h-[calc(100%-2rem)] flex-col gap-0 overflow-visible p-0 sm:max-w-2xl"
        >
          <DialogHeader className="gap-1 px-5.5 pt-5">
            <DialogTitle className="flex items-center gap-2 text-base">
              {isData ? (
                <Database className="size-4" aria-hidden />
              ) : isQuestion ? (
                <Lightbulb className="size-4" aria-hidden />
              ) : (
                <Layers className="size-4" aria-hidden />
              )}
              <span>New {stageInfo?.label.toLowerCase() ?? "stage"} run</span>
            </DialogTitle>
            <DialogDescription>
              {isData
                ? "Pick a dataset, define the research target, and configure how the agent works with you."
                : isQuestion
                  ? "Select an accepted Data handoff or literature scope, then configure review checkpoints."
                  : "Set a clear title and purpose for this run."}
            </DialogDescription>

            {hasWizard && <WizardStepper steps={steps} step={step} disabled={busy || previewBusy} onMove={move} />}
          </DialogHeader>

          <div className="min-h-[300px] flex-1 overflow-y-auto overflow-x-hidden px-5.5 py-5">
            <AnimatePresence mode="wait" initial={false} custom={dir}>
              <motion.div
                key={step}
                custom={dir}
                initial={{ opacity: 0, x: dir * 18 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: dir * -18 }}
                transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                className="flex flex-col gap-4.5"
              >
                {/* DATA STAGE WIZARD */}
                {isData && step === 0 && (
                  <>
                    <Field>
                      <FieldLabel htmlFor="stage-run-title">Run title</FieldLabel>
                      <Input
                        id="stage-run-title"
                        maxLength={120}
                        autoComplete="off"
                        autoFocus
                        disabled={busy}
                        placeholder="e.g. Loan approval data prep"
                        value={title}
                        onChange={(event) => {
                          setTitle(event.target.value);
                          setPreview(null);
                        }}
                      />
                    </Field>

                    <Field>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <FieldLabel htmlFor={`${fieldId}-dataset`}>Dataset</FieldLabel>
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            disabled={busy || !canWrite}
                            onClick={() => setAddDataTab("upload")}
                            className="h-7 gap-1.5 text-xs"
                          >
                            <Upload className="size-3.5" aria-hidden />
                            Upload
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            disabled={busy || !canWrite}
                            onClick={() => setAddDataTab("connection")}
                            className="h-7 gap-1.5 text-xs"
                          >
                            <Plug className="size-3.5" aria-hidden />
                            Connect
                          </Button>
                        </div>
                      </div>

                      <Popover open={datasetOpen} onOpenChange={setDatasetOpen}>
                        <PopoverTrigger asChild>
                          <Button
                            id={`${fieldId}-dataset`}
                            type="button"
                            variant="outline"
                            role="combobox"
                            aria-expanded={datasetOpen}
                            disabled={busy}
                            className="w-full justify-between font-normal"
                          >
                            <span className={cn("truncate", !datasetName && "text-muted-foreground")}>
                              {datasetName || "Choose a project dataset"}
                            </span>
                            <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" aria-hidden />
                          </Button>
                        </PopoverTrigger>
                        <DialogPopoverContent container={dialogContainer}>
                          <Command>
                            <CommandInput autoFocus placeholder="Search project datasets…" />
                            <CommandList className="max-h-56 overflow-y-auto overscroll-contain">
                              <CommandEmpty>No matching dataset found.</CommandEmpty>
                              <CommandGroup>
                                {datasets.datasets.map((dataset) => {
                                  const v = dataset.latest_version;
                                  const meta = v
                                    ? [
                                        `v${v.version_number}`,
                                        typeof v.row_count === "number" ? `${numFmt.format(v.row_count)} rows` : null,
                                        v.column_names?.length ? `${v.column_names.length} cols` : null,
                                      ]
                                        .filter(Boolean)
                                        .join(" · ")
                                    : "Ready";
                                  return (
                                    <CommandItem
                                      key={dataset.id}
                                      value={`${dataset.name} ${dataset.id}`}
                                      data-checked={datasetId === dataset.id}
                                      onSelect={() => {
                                        handleSelectDataset(dataset.id, dataset.name);
                                        setDatasetOpen(false);
                                      }}
                                      className="items-start py-2"
                                    >
                                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                        <span className="truncate font-medium text-foreground">{dataset.name}</span>
                                        <span className="truncate text-[11px] text-muted-foreground">{meta}</span>
                                      </div>
                                    </CommandItem>
                                  );
                                })}
                              </CommandGroup>
                            </CommandList>
                          </Command>
                        </DialogPopoverContent>
                      </Popover>

                      <FieldDescription>
                        Pick a dataset from this project library, or upload a new file / import from a connection.
                      </FieldDescription>

                      {datasets.hasNextPage && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          disabled={busy}
                          onClick={() => void datasets.fetchNextPage()}
                          className="w-fit text-muted-foreground text-xs"
                        >
                          Load more project datasets
                        </Button>
                      )}
                    </Field>

                    {datasetId && datasetName && (
                      <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-muted/30 px-3.5 py-3 text-xs">
                        <span className="grid size-8 shrink-0 place-items-center rounded-lg border bg-background">
                          <Database className="size-4 text-teal-600 dark:text-teal-400" aria-hidden />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-foreground text-sm">{datasetName}</p>
                          <p className="text-muted-foreground tabular-nums">
                            {versions.isPending
                              ? "Loading versions…"
                              : selectedVersion
                                ? [
                                    typeof selectedVersion.row_count === "number"
                                      ? `${numFmt.format(selectedVersion.row_count)} rows`
                                      : null,
                                    selectedVersion.column_names.length > 0
                                      ? `${selectedVersion.column_names.length} columns`
                                      : null,
                                    selectedVersion.layout === "package" ? "collection" : selectedVersion.kind,
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")
                                : "No openable version available"}
                          </p>
                        </div>

                        {versions.isPending ? (
                          <Skeleton className="h-8 w-36 rounded-md" />
                        ) : eligibleVersions.length > 0 ? (
                          <div className="flex shrink-0 items-center gap-1.5">
                            <Select
                              value={versionId}
                              onValueChange={(nextVersionId) => {
                                setVersionId(nextVersionId);
                                setPreview(null);
                              }}
                              disabled={busy}
                            >
                              <SelectTrigger
                                aria-label="Dataset version"
                                className="h-8 w-auto min-w-36 bg-background text-xs"
                              >
                                <SelectValue placeholder="Choose version" />
                              </SelectTrigger>
                              <SelectContent position="popper" align="end">
                                <SelectGroup>
                                  {eligibleVersions.map((version, index) => (
                                    <SelectItem key={version.id} value={version.id}>
                                      v{version.version_number}
                                      {index === 0 ? " (latest)" : ""} ·{" "}
                                      {version.layout === "package" ? "collection" : version.kind}
                                    </SelectItem>
                                  ))}
                                </SelectGroup>
                              </SelectContent>
                            </Select>
                          </div>
                        ) : (
                          <Badge variant="outline" className="shrink-0 text-amber-700 text-[11px] dark:text-amber-300">
                            Unavailable
                          </Badge>
                        )}
                      </div>
                    )}
                  </>
                )}

                {isData && step === 1 && (
                  <>
                    <Field>
                      <FieldLabel>How will this dataset be used?</FieldLabel>
                      <RadioGroup
                        value={aim}
                        onValueChange={(value) => {
                          if (value === "explore" || value === "predict_or_test") {
                            setAim(value);
                            setPreview(null);
                          }
                        }}
                        disabled={busy}
                        className="grid gap-2 sm:grid-cols-2"
                      >
                        {AIM_OPTIONS.map((opt) => (
                          <label
                            key={opt.value}
                            htmlFor={`run-aim-${opt.value}`}
                            className={cn(
                              "grid cursor-pointer grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 rounded-xl border px-3.5 py-3 transition-[background-color,box-shadow,border-color] hover:bg-muted/60",
                              aim === opt.value && "border-foreground ring-1 ring-foreground",
                            )}
                          >
                            <RadioGroupItem
                              id={`run-aim-${opt.value}`}
                              value={opt.value}
                              className="row-span-2 mt-0.5"
                            />
                            <span className="flex items-center gap-1.5 font-semibold text-sm">
                              {opt.value === "predict_or_test" ? (
                                <Lock className="size-3.5 shrink-0" aria-hidden />
                              ) : (
                                <Sparkles className="size-3.5 shrink-0" aria-hidden />
                              )}
                              <span>{opt.label}</span>
                              {opt.recommended && (
                                <span className="rounded-full bg-muted px-1.5 py-px font-medium text-[10.5px] text-muted-foreground">
                                  Recommended
                                </span>
                              )}
                            </span>
                            <span className="text-muted-foreground text-xs leading-snug">{opt.description}</span>
                          </label>
                        ))}
                      </RadioGroup>
                    </Field>

                    {aim === "predict_or_test" && (
                      <Field>
                        <FieldLabel htmlFor="stage-run-outcome">
                          Target column (outcome) <span className="font-normal text-muted-foreground">(optional)</span>
                        </FieldLabel>
                        {primaryColumns.length > 0 ? (
                          <Popover open={outcomeOpen} onOpenChange={setOutcomeOpen}>
                            <PopoverTrigger asChild>
                              <Button
                                id="stage-run-outcome"
                                type="button"
                                variant="outline"
                                role="combobox"
                                aria-expanded={outcomeOpen}
                                disabled={busy}
                                className="w-full justify-between font-normal"
                              >
                                <span className={cn("truncate", outcome ? "font-mono" : "text-muted-foreground")}>
                                  {outcome || "Select a target column (optional)"}
                                </span>
                                <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" aria-hidden />
                              </Button>
                            </PopoverTrigger>
                            <DialogPopoverContent container={dialogContainer}>
                              <Command>
                                <CommandInput autoFocus placeholder="Search columns…" />
                                <CommandList className="max-h-56 overflow-y-auto overscroll-contain">
                                  <CommandEmpty>No matching column found.</CommandEmpty>
                                  <CommandGroup>
                                    {outcome && (
                                      <CommandItem
                                        value="Clear target column"
                                        onSelect={() => {
                                          setOutcome("");
                                          setPreview(null);
                                          setOutcomeOpen(false);
                                        }}
                                      >
                                        <span className="text-muted-foreground text-xs">Clear selection</span>
                                      </CommandItem>
                                    )}
                                    {primaryColumns.map((col) => (
                                      <CommandItem
                                        key={col}
                                        value={col}
                                        data-checked={outcome === col}
                                        onSelect={() => {
                                          setOutcome(col);
                                          setPreview(null);
                                          setOutcomeOpen(false);
                                        }}
                                      >
                                        <span className="truncate font-mono text-xs">{col}</span>
                                      </CommandItem>
                                    ))}
                                  </CommandGroup>
                                </CommandList>
                              </Command>
                            </DialogPopoverContent>
                          </Popover>
                        ) : (
                          <Input
                            id="stage-run-outcome"
                            maxLength={200}
                            disabled={busy}
                            placeholder="e.g. loan_approved"
                            value={outcome}
                            onChange={(event) => {
                              setOutcome(event.target.value);
                              setPreview(null);
                            }}
                            className="font-mono text-xs"
                          />
                        )}
                        {targetSuggestions.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] text-muted-foreground">Suggested:</span>
                            {targetSuggestions.map((col) => (
                              <button
                                key={col}
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setOutcome(outcome === col ? "" : col);
                                  setPreview(null);
                                }}
                                className="cursor-pointer"
                              >
                                <Badge
                                  variant={outcome === col ? "default" : "secondary"}
                                  className="font-mono text-[11px]"
                                >
                                  {col}
                                </Badge>
                              </button>
                            ))}
                          </div>
                        )}
                      </Field>
                    )}

                    <Field>
                      <FieldLabel htmlFor="stage-run-purpose">
                        Research goal <span className="font-normal text-muted-foreground">(optional)</span>
                      </FieldLabel>
                      <Textarea
                        id="stage-run-purpose"
                        rows={3}
                        maxLength={2000}
                        disabled={busy}
                        placeholder="What question or preparation goal should guide this run?"
                        value={purpose}
                        onChange={(event) => {
                          setPurpose(event.target.value);
                          setPreview(null);
                        }}
                      />
                    </Field>
                  </>
                )}

                {isData && step === 2 && (
                  <>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-border/70 bg-muted/25 px-3.5 py-2.5 text-xs">
                      <span className="text-muted-foreground">
                        Run: <strong className="font-medium text-foreground">{title.trim()}</strong>
                      </span>
                      <span className="text-muted-foreground">
                        Dataset:{" "}
                        <strong className="font-medium text-foreground">
                          {datasetName ? datasetName : "Selected dataset"}
                          {selectedVersion ? ` v${selectedVersion.version_number}` : ""}
                        </strong>
                      </span>
                      <span className="text-muted-foreground">
                        Aim: <strong className="font-medium text-foreground">{aimMeta.label}</strong>
                      </span>
                      {aim === "predict_or_test" && outcome.trim() && (
                        <span className="text-muted-foreground">
                          Target: <strong className="font-mono font-medium text-foreground">{outcome.trim()}</strong>
                        </span>
                      )}
                    </div>

                    <Field>
                      <FieldLabel id="data-run-mode-label">How often should the agent stop and ask you?</FieldLabel>
                      <RadioGroup
                        aria-labelledby="data-run-mode-label"
                        value={mode}
                        onValueChange={(value) => {
                          setMode(value as NonNullable<RunStart["mode"]>);
                          setPreview(null);
                        }}
                        disabled={busy}
                        className="grid gap-2"
                      >
                        {MODE_OPTIONS.map((opt) => (
                          <label
                            key={opt.value}
                            htmlFor={`data-mode-${opt.value}`}
                            className={cn(
                              "grid cursor-pointer grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 rounded-xl border px-3.5 py-3 transition-[background-color,box-shadow,border-color] hover:bg-muted/60",
                              mode === opt.value && "border-foreground ring-1 ring-foreground",
                            )}
                          >
                            <RadioGroupItem
                              id={`data-mode-${opt.value}`}
                              value={opt.value}
                              className="row-span-2 mt-0.5"
                            />
                            <span className="flex items-center gap-2 font-semibold text-sm">
                              {opt.label}
                              {opt.recommended && (
                                <span className="rounded-full bg-muted px-1.5 py-px font-medium text-[11px] text-muted-foreground">
                                  Recommended
                                </span>
                              )}
                            </span>
                            <span className="text-muted-foreground text-xs leading-snug">{opt.description}</span>
                          </label>
                        ))}
                      </RadioGroup>
                    </Field>

                    {preview ? (
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-teal-600/30 bg-teal-500/[0.05] px-3.5 py-2.5 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                          <CheckCircle2 className="size-3.5 text-teal-700 dark:text-teal-400" aria-hidden />
                          {preview.datasets[0]?.dataset_name ?? datasetName} · v
                          {preview.datasets[0]?.number ?? selectedVersion?.version_number ?? 1} verified
                          {preview.datasets[0]?.rows != null
                            ? ` (${numFmt.format(preview.datasets[0].rows)} rows)`
                            : ""}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {preview.starts_agent ? "Agent starts automatically" : "Manual start"}
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-3 rounded-xl border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
                        <span>
                          In <strong className="font-medium text-foreground">{modeMeta.label}</strong> mode, the agent
                          will check and prepare your dataset automatically.
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={busy || previewBusy}
                          onClick={() => void submit(true)}
                          className="shrink-0 bg-background"
                        >
                          {previewBusy ? <Spinner data-icon="inline-start" /> : <Eye data-icon="inline-start" />}
                          Preview
                        </Button>
                      </div>
                    )}
                  </>
                )}

                {/* QUESTION STAGE WIZARD */}
                {isQuestion && step === 0 && (
                  <FieldGroup>
                    <Field>
                      <FieldLabel htmlFor="stage-run-title">Run title</FieldLabel>
                      <Input
                        id="stage-run-title"
                        maxLength={120}
                        autoComplete="off"
                        autoFocus
                        disabled={busy}
                        placeholder="e.g. Formulate causal drivers of approval rate"
                        value={title}
                        onChange={(event) => setTitle(event.target.value)}
                      />
                    </Field>

                    <Field>
                      <FieldLabel>Research source</FieldLabel>
                      <RadioGroup
                        value={questionSource}
                        onValueChange={(value) => setQuestionSource(value as "dsw_link" | "literature_only")}
                        disabled={busy}
                        className="grid gap-2 sm:grid-cols-2"
                      >
                        <label
                          htmlFor="q-source-dsw"
                          className={cn(
                            "grid cursor-pointer grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 rounded-xl border px-3.5 py-3 transition-[background-color,box-shadow,border-color] hover:bg-muted/60",
                            questionSource === "dsw_link" && "border-foreground ring-1 ring-foreground",
                          )}
                        >
                          <RadioGroupItem id="q-source-dsw" value="dsw_link" className="row-span-2 mt-0.5" />
                          <span className="flex items-center gap-1.5 font-semibold text-sm">
                            <Database className="size-3.5 shrink-0" aria-hidden />
                            Accepted Data handoff
                          </span>
                          <span className="text-muted-foreground text-xs leading-snug">
                            Ground questions in an accepted, verified Data Card.
                          </span>
                        </label>

                        <label
                          htmlFor="q-source-lit"
                          className={cn(
                            "grid cursor-pointer grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 rounded-xl border px-3.5 py-3 transition-[background-color,box-shadow,border-color] hover:bg-muted/60",
                            questionSource === "literature_only" && "border-foreground ring-1 ring-foreground",
                          )}
                        >
                          <RadioGroupItem id="q-source-lit" value="literature_only" className="row-span-2 mt-0.5" />
                          <span className="flex items-center gap-1.5 font-semibold text-sm">
                            <BookOpen className="size-3.5 shrink-0" aria-hidden />
                            Literature only
                          </span>
                          <span className="text-muted-foreground text-xs leading-snug">
                            Formulate hypotheses from papers without a bound dataset.
                          </span>
                        </label>
                      </RadioGroup>
                    </Field>

                    {questionSource === "dsw_link" ? (
                      <Field>
                        <FieldLabel>Accepted Data handoff</FieldLabel>
                        {linksQuery.isPending ? (
                          <Skeleton className="h-9 w-full rounded-md" />
                        ) : acceptedDataLinks.length === 0 ? (
                          <p className="rounded-lg border border-dashed bg-muted/20 px-3 py-2.5 text-muted-foreground text-xs">
                            No accepted Data handoffs for this workspace yet. Accept a Data handoff first, or switch to
                            Literature only.
                          </p>
                        ) : (
                          <Select value={selectedLinkId} onValueChange={setSelectedLinkId} disabled={busy}>
                            <SelectTrigger className="w-full bg-background">
                              <SelectValue placeholder="Choose an accepted Data handoff" />
                            </SelectTrigger>
                            <SelectContent position="popper">
                              <SelectGroup>
                                {acceptedDataLinks.map((link) => {
                                  const sourceName = link.source?.workspace_name ?? "Data workspace";
                                  const runLabel =
                                    typeof link.source?.run_number === "number"
                                      ? ` · ${formatRunNumber(link.source.run_number)}`
                                      : "";
                                  return (
                                    <SelectItem key={link.id} value={link.id}>
                                      {sourceName}
                                      {runLabel} (v{link.version})
                                    </SelectItem>
                                  );
                                })}
                              </SelectGroup>
                            </SelectContent>
                          </Select>
                        )}
                      </Field>
                    ) : (
                      <Field>
                        <FieldLabel>Public literature search</FieldLabel>
                        <Select
                          value={publicSources}
                          disabled={busy}
                          onValueChange={(value) => {
                            if (["propose_first", "search_allowed", "selected_only"].includes(value)) {
                              setPublicSources(value as "propose_first" | "search_allowed" | "selected_only");
                            }
                          }}
                        >
                          <SelectTrigger className="w-full bg-background">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent position="popper">
                            <SelectGroup>
                              <SelectItem value="propose_first">Propose queries first (Recommended)</SelectItem>
                              <SelectItem value="search_allowed">Search public sources automatically</SelectItem>
                              <SelectItem value="selected_only">Selected project documents only</SelectItem>
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                        <FieldDescription>
                          Controls how the agent searches external literature during this run.
                        </FieldDescription>
                      </Field>
                    )}

                    <Field>
                      <FieldLabel htmlFor="stage-run-purpose">
                        Objective <span className="font-normal text-muted-foreground">(optional)</span>
                      </FieldLabel>
                      <Textarea
                        id="stage-run-purpose"
                        rows={2}
                        maxLength={2000}
                        disabled={busy}
                        placeholder="What research direction or question should guide this run?"
                        value={purpose}
                        onChange={(event) => setPurpose(event.target.value)}
                      />
                    </Field>
                  </FieldGroup>
                )}

                {isQuestion && step === 1 && (
                  <>
                    <Field>
                      <FieldLabel id="q-run-mode-label">How often should the agent stop and ask you?</FieldLabel>
                      <RadioGroup
                        aria-labelledby="q-run-mode-label"
                        value={mode}
                        onValueChange={(value) => setMode(value as NonNullable<RunStart["mode"]>)}
                        disabled={busy}
                        className="grid gap-2"
                      >
                        {MODE_OPTIONS.map((opt) => {
                          const stops = QUESTION_PHASES.filter((p) =>
                            opt.value === "guided" ? true : opt.value === "together" ? p.togetherStop : false,
                          ).length;
                          return (
                            <label
                              key={opt.value}
                              htmlFor={`q-mode-${opt.value}`}
                              className={cn(
                                "grid cursor-pointer grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 rounded-xl border px-3.5 py-3 transition-[background-color,box-shadow,border-color] hover:bg-muted/60",
                                mode === opt.value && "border-foreground ring-1 ring-foreground",
                              )}
                            >
                              <RadioGroupItem
                                id={`q-mode-${opt.value}`}
                                value={opt.value}
                                className="row-span-2 mt-0.5"
                              />
                              <span className="flex items-center gap-2 font-semibold text-sm">
                                {opt.label}
                                {opt.recommended && (
                                  <span className="rounded-full bg-muted px-1.5 py-px font-medium text-[11px] text-muted-foreground">
                                    Recommended
                                  </span>
                                )}
                                <span className="ml-auto font-mono font-normal text-[11px] text-muted-foreground">
                                  {stops ? `${stops} stop${stops > 1 ? "s" : ""}` : "0 stops"}
                                </span>
                              </span>
                              <span className="text-muted-foreground text-xs leading-snug">{opt.description}</span>
                            </label>
                          );
                        })}
                      </RadioGroup>
                    </Field>

                    <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
                      <span>
                        In <strong className="font-medium text-foreground">{modeMeta.label}</strong> mode, the agent
                        stops at{" "}
                        <strong className="font-medium text-foreground">{questionStopCount} of 7 phases</strong>.
                      </span>
                      <span>You can switch modes mid-run.</span>
                    </div>
                  </>
                )}

                {isQuestion && step === 2 && (
                  <>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-border/70 bg-muted/25 px-3.5 py-2.5 text-xs">
                      <span className="text-muted-foreground">
                        Run: <strong className="font-medium text-foreground">{title.trim()}</strong>
                      </span>
                      <span className="text-muted-foreground">
                        Source:{" "}
                        <strong className="font-medium text-foreground">
                          {questionSource === "dsw_link"
                            ? `${selectedLink?.source?.workspace_name ?? "Data handoff"} (v${selectedLink?.version ?? 1})`
                            : "Literature only"}
                        </strong>
                      </span>
                      <span className="text-muted-foreground">
                        Mode: <strong className="font-medium text-foreground">{modeMeta.label}</strong>
                      </span>
                    </div>

                    <section aria-label="Run plan" className="flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-foreground">7-phase execution plan</span>
                        <span className="text-muted-foreground">
                          {questionStopCount
                            ? `${questionStopCount} checkpoint${questionStopCount > 1 ? "s" : ""}`
                            : "Runs straight through"}
                        </span>
                      </div>

                      <ol className="divide-y rounded-xl border bg-card px-3.5">
                        {questionPlan.map((phase, index) => (
                          <li key={phase.key} className="flex items-center gap-3 py-2 text-xs">
                            <span className="w-5 font-mono text-[11px] text-muted-foreground tabular-nums">
                              {String(index + 1).padStart(2, "0")}
                            </span>
                            <span className="min-w-0 flex-1 font-medium text-foreground">{phase.title}</span>
                            {phase.stop ? (
                              <Badge
                                variant="secondary"
                                className="h-5 bg-amber-500/15 text-[10.5px] text-amber-800 dark:text-amber-300"
                              >
                                <Flag data-icon="inline-start" className="size-3" />
                                Stops for you
                              </Badge>
                            ) : (
                              <span className="text-[11px] text-muted-foreground">Runs on its own</span>
                            )}
                          </li>
                        ))}
                      </ol>
                    </section>
                  </>
                )}

                {/* DESIGN & EXECUTION SIMPLE FORM */}
                {!hasWizard && (
                  <FieldGroup>
                    <Field>
                      <FieldLabel htmlFor="stage-run-title">Run title</FieldLabel>
                      <Input
                        id="stage-run-title"
                        maxLength={120}
                        autoComplete="off"
                        autoFocus
                        disabled={busy}
                        placeholder="e.g. Initial run"
                        value={title}
                        onChange={(event) => setTitle(event.target.value)}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="stage-run-purpose">
                        Purpose <span className="font-normal text-muted-foreground">(optional)</span>
                      </FieldLabel>
                      <Textarea
                        id="stage-run-purpose"
                        rows={3}
                        maxLength={2000}
                        disabled={busy}
                        placeholder="Describe what this run should test or execute."
                        value={purpose}
                        onChange={(event) => setPurpose(event.target.value)}
                      />
                    </Field>
                  </FieldGroup>
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          <DialogFooter className="m-0 flex-row items-center gap-2.5 border-t bg-muted/40 px-5.5 py-3.5 sm:justify-between">
            <Button
              type="button"
              variant="outline"
              disabled={busy || previewBusy}
              onClick={() => (!hasWizard || step === 0 ? handleOpenChange(false) : move(step - 1))}
            >
              {!hasWizard || step === 0 ? "Cancel" : "Back"}
            </Button>

            {hasWizard && (
              <span className="ml-auto text-muted-foreground text-xs max-sm:hidden">
                Step {step + 1} of {steps.length}
              </span>
            )}

            {!isFinalStep ? (
              <Button type="button" disabled={busy || previewBusy} onClick={handleNext}>
                Next: {steps[step + 1]}
                <ArrowRight />
              </Button>
            ) : (
              <Button type="button" disabled={busy || previewBusy} onClick={() => void submit(false)}>
                {busy ? <Spinner data-icon="inline-start" /> : <Play data-icon="inline-start" />}
                {busy ? "Starting…" : "Start run"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {isData && addDataTab !== null && (
        <AddDataDialog
          project={project}
          workspaceId={workspace.id}
          userId={userId}
          canWrite={canWrite}
          initialTab={addDataTab}
          open={addDataTab !== null}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setAddDataTab(null);
          }}
          onLoad={handleDataImported}
          deferChecks
        />
      )}
    </>
  );
}
