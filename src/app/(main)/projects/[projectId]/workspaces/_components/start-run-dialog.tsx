"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronsUpDown,
  Database,
  Eye,
  Flag,
  Layers,
  Lightbulb,
  Lock,
  Play,
  Plug,
  RefreshCw,
  Sparkles,
  Upload,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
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
import { useWorkspaceSchemaQuery } from "@/hooks/use-data-studio";
import { useInfiniteDatasets, useInfiniteDatasetVersions } from "@/hooks/use-datasets-query";
import { invalidateWorkspaceConfig } from "@/hooks/use-workspace-configuration";
import { dswHandoff, isAgentMode } from "@/lib/api/services/dsw";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { type ProjectWorkspace, WORKSPACE_KIND_INFO, type WorkspaceKind } from "@/lib/api/services/fetch-workspaces";
import {
  hswApi,
  hswStudioSummaryApi,
  type QuestionPhaseKey,
  type WorkspaceLinkRecord,
  type WorkspaceRunRecord,
  workspaceLinksApi,
} from "@/lib/api/services/hsw";
import { type RunPreview, type RunSplit, type RunStart, type StageRun, stageRuns } from "@/lib/api/services/stage-runs";
import { workspaceConfigurationApi } from "@/lib/api/services/workspace-configuration";
import { ApiError } from "@/types/api";

import { AddDataDialog, type AddDataTab, type LoadWorkspaceSelection } from "./data-studio/add-data-dialog";
import { SEAL_METHOD_OPTIONS } from "./data-studio/seal-dialog";
import { deriveSealHoverPreview } from "./data-studio/sheet/sheet-model";
import { DialogPopoverContent } from "./dialog-popover-content";
import { EMPTY_RESEARCH_QUESTION, QuestionRunFields } from "./question-run-fields";
import { FAMILY_CARDS } from "./question-studio/question-families";
import {
  type QuestionRunDraft,
  questionRunDraftKey,
  readQuestionRunDraft,
  writeQuestionRunDraft,
} from "./question-studio/question-run-draft";
import {
  ensureQuestionRun,
  matchesSavedFields,
  type QuestionRunSetup,
  RunSetupUncertainError,
  recoveredRunSource,
  saveQuestionRunStep,
} from "./question-studio/question-run-setup";
import { startQuestionAgent } from "./question-studio/start-question-agent";
import { RowSplitPreview } from "./row-split-preview";

const numFmt = new Intl.NumberFormat("en-US");
const splitMethods = SEAL_METHOD_OPTIONS.filter((option) => option.value !== "none");
const defaultSplit = { method: "random", column: "", percent: "20", custom: false } as const;
type SplitSelection = { method: RunSplit["method"] | "recommend"; column: string; percent: string; custom: boolean };

const DATA_WIZARD_STEPS = ["Title & data", "Goal & target", "Holdout & review"] as const;
const EXPLORE_STEPS = ["Title & data", "Goal & target", "Review"] as const;
const QUESTION_WIZARD_STEPS = ["Source", "Problem", "Decision", "Question", "Review"] as const;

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

const DATA_MODE_HINTS = {
  guided: "Approve each decision and data change.",
  together: "Review key decisions and higher-risk changes.",
  auto: "Pause only for required approvals.",
} as const;

const QUESTION_MODE_HINTS: Record<NonNullable<RunStart["mode"]>, string> = {
  guided: "Stops before every agent decision for your sign-off.",
  together: "Runs routine work automatically; pauses at key research checkpoints.",
  auto: "Runs straight through and pauses only for required policy gates.",
};

const LITERATURE_OPTIONS = [
  {
    value: "propose_first",
    label: "Review queries",
    description: "Review the agent's search terms before it searches public sources.",
    recommended: true,
  },
  {
    value: "search_allowed",
    label: "Auto search",
    description: "Let the agent search public sources without asking first.",
  },
  {
    value: "selected_only",
    label: "Project only",
    description: "Use only selected project documents. Skip public searches.",
  },
] as const;

function QuestionChoiceCards<T extends string>({
  label,
  id,
  options,
  value,
  onChange,
  disabled,
}: {
  label: string;
  id: string;
  options: readonly { value: T; label: string; description: string; recommended?: boolean }[];
  value: T;
  onChange: (value: T) => void;
  disabled: boolean;
}) {
  return (
    <Field>
      <FieldLabel id={id}>{label}</FieldLabel>
      <RadioGroup
        aria-labelledby={id}
        value={value}
        disabled={disabled}
        onValueChange={(next) => {
          const option = options.find((item) => item.value === next);
          if (option) onChange(option.value);
        }}
        className="mt-1 grid grid-cols-1 gap-x-2 gap-y-3 sm:grid-cols-3"
      >
        {options.map((option) => (
          <label
            key={option.value}
            htmlFor={`${id}-${option.value}`}
            className={cn(
              "relative flex cursor-pointer flex-col gap-1.5 rounded-xl border p-3.5 transition-colors hover:bg-muted/40",
              value === option.value &&
                "border-teal-600/50 bg-teal-500/[0.05] ring-1 ring-teal-600/20 dark:border-teal-400/50",
            )}
          >
            {option.recommended && (
              <span className="absolute -top-2 right-3 rounded-full border border-teal-600/30 bg-background px-2 py-px text-[10px] font-medium text-teal-800 dark:border-teal-400/35 dark:text-teal-300">
                Recommended
              </span>
            )}
            <span className="flex items-center justify-between gap-1 text-sm font-semibold">
              {option.label}
              <RadioGroupItem id={`${id}-${option.value}`} value={option.value} />
            </span>
            <span className="text-xs leading-snug text-muted-foreground">{option.description}</span>
          </label>
        ))}
      </RadioGroup>
    </Field>
  );
}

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

const shortDateTimeFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatCompactTimestamp(iso?: string | null): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  return shortDateTimeFmt.format(new Date(ms));
}

function readOptionalString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

interface HandoffMeta {
  runNumber: number | null;
  runBadge: string | null;
  title: string;
  versionLabel: string;
  datasetSummary: string | null;
  timestampLabel: string | null;
  purpose: string | null;
  compactLabel: string;
  sortTime: number;
}

function resolveHandoffMeta(link: WorkspaceLinkRecord, sourceRun?: StageRun): HandoffMeta {
  const runNumber =
    typeof sourceRun?.number === "number"
      ? sourceRun.number
      : typeof link.source?.run_number === "number"
        ? link.source.run_number
        : null;
  const runBadge = runNumber !== null ? formatRunNumber(runNumber) : null;
  const primaryDataset = sourceRun?.datasets?.find((d) => d.role === "primary") ?? sourceRun?.datasets?.[0] ?? null;
  const runTitle = sourceRun?.title?.trim() || primaryDataset?.dataset_name?.trim() || null;
  const title = runTitle ?? link.source?.workspace_name?.trim() ?? "Data workspace";
  // `link.version` counts revisions of the handoff, not versions of the data: say so, and say nothing for the first.
  const versionLabel = link.version > 1 ? `Data Card · revised ${link.version - 1}×` : "Data Card";

  const datasetParts: string[] = [];
  if (primaryDataset?.dataset_name?.trim() && primaryDataset.dataset_name.trim() !== title) {
    datasetParts.push(primaryDataset.dataset_name.trim());
  }
  if (typeof primaryDataset?.number === "number") {
    datasetParts.push(`v${primaryDataset.number}`);
  }
  if (typeof primaryDataset?.rows === "number") {
    datasetParts.push(`${numFmt.format(primaryDataset.rows)} rows`);
  }
  const datasetSummary = datasetParts.length > 0 ? datasetParts.join(" · ") : null;

  const rawLink = link as Record<string, unknown>;
  const rawTimestamp =
    sourceRun?.finished_at ??
    sourceRun?.started_at ??
    readOptionalString(rawLink, "accepted_at") ??
    readOptionalString(rawLink, "updated_at") ??
    readOptionalString(rawLink, "created_at");
  const parsedTime = rawTimestamp ? Date.parse(rawTimestamp) : Number.NaN;
  const sortTime = Number.isNaN(parsedTime) ? 0 : parsedTime;
  const timestampLabel = formatCompactTimestamp(rawTimestamp);
  const purpose = sourceRun?.purpose?.trim() || null;

  const compactParts = [runBadge, title, versionLabel].filter(Boolean);
  return {
    runNumber,
    runBadge,
    title,
    versionLabel,
    datasetSummary,
    timestampLabel,
    purpose,
    compactLabel: compactParts.join(" · "),
    sortTime,
  };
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

function RunColumnPicker({
  id,
  container,
  columns,
  value,
  placeholder,
  disabled,
  clearable = false,
  onChange,
}: {
  id: string;
  container: HTMLElement | null;
  columns: readonly string[];
  value: string;
  placeholder: string;
  disabled: boolean;
  clearable?: boolean;
  onChange: (column: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const select = (column: string) => {
    onChange(column);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className="w-full justify-between font-normal"
        >
          <span className={cn("truncate", value ? "font-mono" : "text-muted-foreground")}>{value || placeholder}</span>
          <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" aria-hidden />
        </Button>
      </PopoverTrigger>
      <DialogPopoverContent container={container}>
        <Command>
          <CommandInput autoFocus placeholder="Search columns…" />
          <CommandList className="max-h-52 overflow-y-auto overscroll-contain pt-1">
            <CommandEmpty>No matching column found.</CommandEmpty>
            <CommandGroup>
              {clearable && value && (
                <CommandItem value="Clear target column" onSelect={() => select("")}>
                  <span className="text-muted-foreground text-xs">Clear selection</span>
                </CommandItem>
              )}
              {columns.map((column) => (
                <CommandItem
                  key={column}
                  value={column}
                  data-checked={value === column}
                  onSelect={() => select(column)}
                >
                  <span className="truncate font-mono text-xs">{column}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </DialogPopoverContent>
    </Popover>
  );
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
                i < step &&
                  "border-teal-600/35 bg-teal-500/15 text-teal-800 dark:border-teal-400/40 dark:text-teal-300",
                i === step &&
                  "border-teal-600 bg-teal-600 text-white dark:border-teal-400 dark:bg-teal-500 dark:text-white",
              )}
            >
              {i < step ? <Check className="size-3" strokeWidth={3} /> : i + 1}
            </span>
            <span className={cn("step-label truncate", steps.length > 3 && i !== step && "max-sm:hidden")}>
              {stepLabel}
            </span>
            <motion.span
              className={cn(
                "absolute inset-x-0 -bottom-px h-0.5 origin-left",
                i < step ? "bg-teal-600/75 dark:bg-teal-400/75" : "bg-teal-600 dark:bg-teal-400",
              )}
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
              steps.length > 3 && i === step && "max-sm:flex-[3]",
              i > step && "max-sm:[&_.step-label]:hidden",
            )}
          >
            {clickable ? (
              <button
                type="button"
                onClick={() => onMove(i)}
                aria-label={stepLabel}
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
  const draftKey = questionRunDraftKey(userId, projectId, workspace.id);
  const [restored, setRestored] = useState(() => {
    try {
      return {
        draft:
          isQuestion && typeof window !== "undefined" ? readQuestionRunDraft(window.sessionStorage, draftKey) : null,
        error: null,
      };
    } catch (error) {
      return { draft: null, error: error instanceof Error ? error.message : "Could not read the saved run draft." };
    }
  });
  const draft = restored.draft?.form;
  const draftFinished = useRef(false);
  const [recoveryRuns, setRecoveryRuns] = useState<StageRun[]>([]);
  const [recoveryRunId, setRecoveryRunId] = useState("");
  const workspaceConfig = useQuery({
    queryKey: ["hsw-setup-mode", projectId, workspace.id],
    queryFn: ({ signal }) => workspaceConfigurationApi.get(projectId, workspace.id, signal),
    enabled: open && isQuestion,
  });
  const configuredMode = workspaceConfig.data?.data.settings.find((setting) => setting.key === "agent.mode")?.value;
  const inheritedMode = isAgentMode(configuredMode) ? configuredMode : null;

  const datasets = useInfiniteDatasets(projectId, { enabled: open && isData });
  const linksQuery = useQuery({
    queryKey: ["project-links", projectId],
    queryFn: ({ signal }) => workspaceLinksApi.listLinks(projectId, signal),
    enabled: open && isQuestion,
  });
  const questionSetup = useRef<QuestionRunSetup>(restored.draft?.setup ?? { run: null, saved: {} });
  const [createdQuestionRun, setCreatedQuestionRun] = useState<WorkspaceRunRecord | null>(
    restored.draft?.setup.run ?? null,
  );
  const stageHistoryQuery = useQuery({
    queryKey: ["stage-history", projectId],
    queryFn: ({ signal }) => stageRuns.history(projectId, signal),
    enabled: isQuestion && (open || Boolean(createdQuestionRun)),
  });

  const [step, setStep] = useState(draft?.step ?? 0);
  const [dir, setDir] = useState(1);
  const [title, setTitle] = useState(draft?.title ?? "");
  const [purpose, setPurpose] = useState(draft?.purpose ?? "");
  const [datasetId, setDatasetId] = useState("");
  const [datasetName, setDatasetName] = useState("");
  const [versionId, setVersionId] = useState("");
  const [datasetOpen, setDatasetOpen] = useState(false);
  const [addDataTab, setAddDataTab] = useState<AddDataTab | null>(null);
  const [aim, setAim] = useState<NonNullable<RunStart["aim"]>>("predict_or_test");
  const [outcome, setOutcome] = useState("");
  const dataSteps = aim === "predict_or_test" ? DATA_WIZARD_STEPS : EXPLORE_STEPS;
  const steps: readonly string[] = isData ? dataSteps : isQuestion ? QUESTION_WIZARD_STEPS : [];
  const hasWizard = steps.length > 0;
  const [splitChoice, setSplit] = useState<SplitSelection>(defaultSplit);
  const split: SplitSelection = outcome.trim() ? splitChoice : { ...defaultSplit, method: "recommend" };
  const [initialQuestion, setInitialQuestion] = useState(draft?.initialQuestion ?? EMPTY_RESEARCH_QUESTION);
  const [researchScope, setResearchScope] = useState(draft?.researchScope ?? "");
  const [decisionUse, setDecisionUse] = useState(draft?.decisionUse ?? "");
  const [answerA, setAnswerA] = useState(draft?.answerA ?? "");
  const [answerB, setAnswerB] = useState(draft?.answerB ?? "");
  const [questionSource, setQuestionSource] = useState<"dsw_link" | "literature_only">(
    draft?.questionSource ?? "dsw_link",
  );
  const [selectedLinkId, setSelectedLinkId] = useState(draft?.selectedLinkId ?? "");
  const [publicSources, setPublicSources] = useState<"propose_first" | "search_allowed" | "selected_only">(
    draft?.publicSources ?? "propose_first",
  );
  const [questionMode, setQuestionMode] = useState<NonNullable<RunStart["mode"]> | null>(
    draft?.mode && isAgentMode(draft.mode) ? draft.mode : null,
  );
  const questionModeTouched = useRef(Boolean(draft?.mode && isAgentMode(draft.mode)));
  const [mode, setMode] = useState<NonNullable<RunStart["mode"]>>("together");

  useEffect(() => {
    if (!open || !isQuestion) return;
    if (!questionModeTouched.current && inheritedMode) {
      setQuestionMode(inheritedMode);
    }
  }, [inheritedMode, isQuestion, open]);

  useEffect(() => {
    if (!open || !isQuestion || !workspaceConfig.isError) return;
    toast.error("Could not load the current workspace mode.", {
      id: `hsw-setup-mode-error-${workspace.id}`,
      description: "Choose a mode explicitly, or start without choosing one to keep the current workspace setting.",
    });
  }, [isQuestion, open, workspace.id, workspaceConfig.isError]);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [preview, setPreview] = useState<RunPreview | null>(null);
  const [dialogContainer, setDialogContainer] = useState<HTMLDivElement | null>(null);
  const setupSummary = useQuery({
    queryKey: ["hsw-setup-summary", projectId, workspace.id, createdQuestionRun?.id],
    queryFn: ({ signal }) => hswStudioSummaryApi.getSummary(projectId, workspace.id, createdQuestionRun!.id, signal),
    enabled: open && Boolean(createdQuestionRun),
  });
  const draftForm = useMemo<QuestionRunDraft["form"]>(
    () => ({
      step,
      title,
      purpose,
      initialQuestion,
      researchScope,
      decisionUse,
      answerA,
      answerB,
      questionSource,
      selectedLinkId,
      publicSources,
      mode: questionMode,
    }),
    [
      step,
      title,
      purpose,
      initialQuestion,
      researchScope,
      decisionUse,
      answerA,
      answerB,
      questionSource,
      selectedLinkId,
      publicSources,
      questionMode,
    ],
  );
  const checkpoint = () => {
    if (isQuestion && !draftFinished.current)
      writeQuestionRunDraft(window.sessionStorage, draftKey, {
        version: 1,
        form: draftForm,
        setup: questionSetup.current,
      });
  };
  const hasQuestionDraftContent =
    createdQuestionRun !== null ||
    questionSetup.current.creation !== undefined ||
    title.trim().length > 0 ||
    purpose.trim().length > 0 ||
    researchScope.trim().length > 0 ||
    decisionUse.trim().length > 0 ||
    answerA.trim().length > 0 ||
    answerB.trim().length > 0 ||
    initialQuestion.text.trim().length > 0;
  useEffect(() => {
    if (!open || !isQuestion) return;
    if (!createdQuestionRun && !questionSetup.current.creation) {
      draftFinished.current = false;
    }
  }, [createdQuestionRun, isQuestion, open]);
  useEffect(() => {
    if (!isQuestion || draftFinished.current || restored.error || !hasQuestionDraftContent) return;
    try {
      writeQuestionRunDraft(window.sessionStorage, draftKey, {
        version: 1,
        form: draftForm,
        setup: questionSetup.current,
      });
    } catch {
      toast.error("Could not preserve the run draft. Enable session storage before starting.", {
        id: "hsw-draft-storage",
      });
    }
  }, [draftForm, draftKey, hasQuestionDraftContent, isQuestion, restored.error]);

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

  const sourceRunsByKey = useMemo(() => {
    const byId = new Map<string, StageRun>();
    const byWsNum = new Map<string, StageRun>();
    for (const run of stageHistoryQuery.data?.data ?? []) {
      byId.set(run.id, run);
      if (run.workspace_id && typeof run.number === "number") {
        byWsNum.set(`${run.workspace_id}:${run.number}`, run);
      }
    }
    return { byId, byWsNum };
  }, [stageHistoryQuery.data?.data]);

  const acceptedDataLinkItems = useMemo(() => {
    const items = (linksQuery.data?.data ?? [])
      .filter(
        (link) =>
          link.status === "accepted" && link.target?.workspace_id === workspace.id && link.source?.kind === "data",
      )
      .map((link) => {
        const sourceRun =
          (link.source?.run_id ? sourceRunsByKey.byId.get(link.source.run_id) : undefined) ??
          (link.source?.workspace_id && typeof link.source.run_number === "number"
            ? sourceRunsByKey.byWsNum.get(`${link.source.workspace_id}:${link.source.run_number}`)
            : undefined);
        return { link, sourceRun, meta: resolveHandoffMeta(link, sourceRun) };
      });
    items.sort(
      (a, b) =>
        b.meta.sortTime - a.meta.sortTime ||
        (b.meta.runNumber ?? 0) - (a.meta.runNumber ?? 0) ||
        b.link.version - a.link.version,
    );
    return items;
  }, [linksQuery.data?.data, sourceRunsByKey, workspace.id]);

  const acceptedDataLinks = useMemo(() => acceptedDataLinkItems.map((item) => item.link), [acceptedDataLinkItems]);

  useEffect(() => {
    if (!isQuestion || linksQuery.isPending) return;
    if (acceptedDataLinks.length === 0 && questionSource === "dsw_link" && !selectedLinkId) {
      setQuestionSource("literature_only");
    } else if (acceptedDataLinks.length >= 1 && questionSource === "dsw_link" && !selectedLinkId) {
      setSelectedLinkId(acceptedDataLinks[0].id);
    }
  }, [acceptedDataLinks, isQuestion, linksQuery.isPending, questionSource, selectedLinkId]);

  const schema = useWorkspaceSchemaQuery(
    projectId,
    workspace.id,
    versionId || null,
    open && isData && step > 0 && (selectedVersion?.layout === "package" || !selectedVersion?.column_names?.length),
  );
  const primaryColumns = useMemo(
    () => schema.data?.columns.map((column) => column.name) ?? selectedVersion?.column_names ?? [],
    [schema.data, selectedVersion],
  );
  const splitMeta = splitMethods.find((option) => option.value === split.method);
  const splitColumns = primaryColumns.filter((column) => column !== outcome.trim());
  const manualSplit = isData && aim === "predict_or_test" && split.method !== "recommend";
  const percent = Number(split.percent);
  const validPercent = Number.isInteger(percent) && percent >= 5 && percent <= 50;
  const totalRows =
    preview?.datasets[0]?.rows ?? (selectedVersion?.layout === "package" ? null : selectedVersion?.row_count);
  const updateSplit = (change: Partial<SplitSelection>) => {
    setSplit((previous) => ({ ...previous, ...change }));
    setPreview(null);
  };
  const targetSuggestions = useMemo(() => quickTargetSuggestions(primaryColumns), [primaryColumns]);

  const move = (to: number) => {
    setDir(to > step ? 1 : -1);
    setStep(to);
  };

  const resetForm = useCallback(() => {
    if (isQuestion) {
      draftFinished.current = true;
      try {
        if (typeof window !== "undefined") {
          window.sessionStorage.removeItem(draftKey);
        }
      } catch {
        // Ignore storage errors when clearing a draft.
      }
    }
    questionSetup.current = { run: null, saved: {} };
    setCreatedQuestionRun(null);
    setRestored({ draft: null, error: null });
    setRecoveryRuns([]);
    setRecoveryRunId("");
    setStep(0);
    setDir(1);
    setTitle("");
    setPurpose("");
    setResearchScope("");
    setInitialQuestion(EMPTY_RESEARCH_QUESTION);
    setDecisionUse("");
    setAnswerA("");
    setAnswerB("");
    setDatasetId("");
    setDatasetName("");
    setVersionId("");
    setDatasetOpen(false);
    setAddDataTab(null);
    setAim("predict_or_test");
    setSplit(defaultSplit);
    setOutcome("");
    setQuestionSource("dsw_link");
    setSelectedLinkId("");
    setPublicSources("propose_first");
    setQuestionMode(inheritedMode);
    questionModeTouched.current = false;
    setMode("together");
    setPreview(null);
  }, [draftKey, inheritedMode, isQuestion]);

  const trackedQuestionRun = useMemo(() => {
    if (!isQuestion || !createdQuestionRun) return null;
    return stageHistoryQuery.data?.data.find((run) => run.id === createdQuestionRun.id) ?? null;
  }, [createdQuestionRun, isQuestion, stageHistoryQuery.data?.data]);

  const setupSummaryNotFound = setupSummary.error instanceof ApiError && setupSummary.error.status === 404;

  // Clear saved setup draft automatically once the tracked run has ended (failed, stopped, completed) or no longer exists.
  useEffect(() => {
    if (!isQuestion || !createdQuestionRun || busy || submitting.current) return;
    if ((trackedQuestionRun && trackedQuestionRun.status !== "running") || setupSummaryNotFound) {
      resetForm();
    }
  }, [busy, createdQuestionRun, isQuestion, resetForm, setupSummaryNotFound, trackedQuestionRun]);

  const handleOpenChange = (next: boolean) => {
    if (busy || submitting.current) return;
    // Keep the draft only if a run was already partially created on the server.
    if (!next && isQuestion && (createdQuestionRun || questionSetup.current.creation)) {
      try {
        checkpoint();
      } catch {
        toast.error("Could not preserve the draft. Keep this dialog open until session storage is available.");
        return;
      }
      onOpenChange(false);
      return;
    }
    if (!next) resetForm();
    onOpenChange(next);
  };

  const handleSelectDataset = (id: string, name: string) => {
    setSplit(defaultSplit);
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
    setOutcome(selection.outcome ?? "");
    setSplit(defaultSplit);
    if (selection.datasetName && !title.trim()) {
      setTitle(selection.datasetName);
    }
    setPreview(null);
  };

  const selectedLinkItem = acceptedDataLinkItems.find((item) => item.link.id === selectedLinkId) ?? null;
  const selectedLink = selectedLinkItem?.link ?? null;

  const sourceHandoffQuery = useQuery({
    queryKey: [
      "dsw-source-handoff",
      projectId,
      selectedLink?.source?.workspace_id ?? "",
      selectedLink?.source?.run_id ?? "",
    ],
    queryFn: ({ signal }) =>
      dswHandoff.getHandoff(
        projectId,
        selectedLink?.source?.workspace_id ?? "",
        signal,
        selectedLink?.source?.run_id ?? null,
      ),
    enabled: open && isQuestion && questionSource === "dsw_link" && Boolean(selectedLink?.source?.workspace_id),
    retry: false,
  });
  // The Data Card names only the columns it says something about; the table it hands has them all.
  // The schema is read by the platform id of the dataset the source run opened.
  const sourceDatasetVersionId =
    (
      selectedLinkItem?.sourceRun?.datasets?.find((d) => d.role === "primary") ??
      selectedLinkItem?.sourceRun?.datasets?.[0]
    )?.version_id ?? null;
  const sourceSchema = useWorkspaceSchemaQuery(
    projectId,
    selectedLink?.source?.workspace_id ?? "",
    sourceDatasetVersionId,
    open && isQuestion && questionSource === "dsw_link" && Boolean(sourceDatasetVersionId),
  );

  const { questionColumns, handoffOutcome, handoffForbiddenColumns, handoffSuggestedQuestions } = useMemo(() => {
    const summaryCols = Object.keys(setupSummary.data?.data.context.data.roles ?? {});
    const doc = sourceHandoffQuery.data?.data;
    const colSet = new Set<string>(summaryCols);
    for (const column of sourceSchema.data?.columns ?? []) {
      if (column.name?.trim()) colSet.add(column.name.trim());
    }
    if (doc) {
      if (doc.outcome?.trim()) colSet.add(doc.outcome.trim());
      for (const view of doc.views ?? []) {
        for (const col of view.columns ?? []) {
          if (col?.trim()) colSet.add(col.trim());
        }
      }
      for (const constraint of doc.constraints ?? []) {
        for (const col of constraint.columns ?? []) {
          if (col?.trim()) colSet.add(col.trim());
        }
      }
    }

    const forbidden = new Set<string>();
    for (const constraint of doc?.constraints ?? []) {
      if (constraint.kind === "forbidden_column") {
        for (const col of constraint.columns ?? []) {
          if (col?.trim()) forbidden.add(col.trim());
        }
      }
    }

    const suggestions: string[] = [];
    const seenSuggestions = new Set<string>();
    for (const item of doc?.candidate_questions ?? []) {
      const text = item.text?.trim() || item.claim?.trim() || item.label?.trim();
      if (text && !seenSuggestions.has(text)) {
        seenSuggestions.add(text);
        suggestions.push(text);
      }
    }

    return {
      questionColumns: Array.from(colSet),
      handoffOutcome: doc?.outcome?.trim() || null,
      handoffForbiddenColumns: Array.from(forbidden),
      handoffSuggestedQuestions: suggestions,
    };
  }, [setupSummary.data, sourceHandoffQuery.data, sourceSchema.data]);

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
      if (isQuestion && questionSource === "dsw_link" && !selectedLink) {
        toast.warning("Choose an accepted Data handoff link, or switch to Literature only.");
        return false;
      }
      return true;
    }
    if (isQuestion && currentStep === 1) {
      if (!purpose.trim()) {
        toast.warning("Enter the research problem.");
        return false;
      }
    }
    if (isQuestion && currentStep === 2) {
      if (
        [decisionUse, answerA, answerB].some((value) => value.trim()) &&
        ![decisionUse, answerA, answerB].every((value) => value.trim())
      ) {
        toast.warning("Complete the decision and both actions, or leave decision stakes empty.");
        return false;
      }
    }
    if (isQuestion && currentStep === 3 && initialQuestion.text.trim()) {
      const family = FAMILY_CARDS.find((item) => item.value === initialQuestion.family);
      if (family?.requiredRoles.some((role) => !initialQuestion.roles[role]?.trim())) {
        toast.error("Choose columns for every required question role.");
        return false;
      }
      const columns = Object.values(initialQuestion.roles).flatMap((value) =>
        value
          .split(",")
          .map((name) => name.trim())
          .filter(Boolean),
      );
      if (questionColumns.length && columns.some((column) => !questionColumns.includes(column))) {
        toast.error("Choose columns from the pinned Data Card.");
        return false;
      }
    }
    if (currentStep === 2 && manualSplit) {
      if (!outcome.trim() || (primaryColumns.length > 0 && !primaryColumns.includes(outcome.trim()))) {
        toast.error("Choose a target column before setting a holdout.");
        return false;
      }
      if (splitMeta?.needsColumn && !splitColumns.includes(split.column)) {
        toast.error("Choose a split column other than the target.");
        return false;
      }
      if (!validPercent) {
        toast.error("Enter a whole holdout percentage from 5 to 50.");
        return false;
      }
    }
    return true;
  };

  const handleNext = () => {
    if (!validateStep(step)) return;
    if (
      isQuestion &&
      step === 3 &&
      questionSource === "literature_only" &&
      /\b(data[ -]?card|dsw|hold[ -]?out|linked dataset)\b/i.test(
        [purpose, researchScope, decisionUse, initialQuestion.text].join(" "),
      )
    ) {
      toast.warning("Your brief mentions dataset checks, but this run uses literature only.", {
        description: "Choose an accepted Data handoff to use a Data Card or holdout.",
        duration: 6500,
      });
    }
    move(step + 1);
  };

  const buildBody = (): RunStart | null => {
    if (hasWizard && !steps.every((_, index) => validateStep(index))) return null;
    if (isQuestion) {
      const modeField = questionMode ? { mode: questionMode } : {};
      if (questionSource === "dsw_link") {
        return {
          title: title.trim(),
          purpose: purpose.trim() || undefined,
          ...modeField,
          question_link_id: selectedLinkId,
        };
      }
      return {
        title: title.trim(),
        purpose: purpose.trim() || undefined,
        ...modeField,
        question_intake: {
          mode: "literature_only",
          objective: purpose.trim() || null,
          documents: [],
          public_sources: publicSources,
        },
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
      split:
        aim === "predict_or_test" && split.method !== "recommend"
          ? {
              method: split.method,
              fraction: Number(split.percent) / 100,
              column: splitMeta?.needsColumn ? split.column : undefined,
            }
          : undefined,
      mode,
      until: "handoff",
    };
  };

  const submit = async (previewOnly: boolean) => {
    if (isQuestion && restored.error) {
      toast.error(restored.error);
      return;
    }
    const request = buildBody();
    if (!request || busy || previewBusy || submitting.current) return;
    if (
      isQuestion &&
      [decisionUse, answerA, answerB].some((value) => value.trim()) &&
      ![decisionUse, answerA, answerB].every((value) => value.trim())
    ) {
      toast.error("Complete the decision and both possible actions, or leave all decision stakes empty.");
      return;
    }
    if (isQuestion && !purpose.trim()) {
      toast.error("Enter the research problem before starting the run.");
      return;
    }
    if (isQuestion && !previewOnly) {
      draftFinished.current = false;
    }
    submitting.current = true;
    if (previewOnly) setPreviewBusy(true);
    else setBusy(true);
    try {
      if (previewOnly) {
        const result = await stageRuns.preview(projectId, workspace.id, request);
        setPreview(result.data);
      } else {
        const run = isQuestion
          ? await ensureQuestionRun(projectId, workspace.id, questionSetup.current, request, checkpoint, userId)
          : (await stageRuns.start(projectId, workspace.id, request)).data;
        if (isQuestion) {
          questionSetup.current.run = run;
          setCreatedQuestionRun(run);
          onOpenChange(false);
          if (request.mode) {
            void client.invalidateQueries({ queryKey: ["hsw-setup-mode", projectId, workspace.id] });
            void invalidateWorkspaceConfig(client, projectId, workspace.id);
          }
          let savingStep = "research problem";
          try {
            const intake = {
              problem: purpose.trim(),
              scope: researchScope.trim(),
            };
            await saveQuestionRunStep(
              questionSetup.current,
              "intake",
              intake,
              () => hswApi.saveIntake(projectId, workspace.id, intake, run.id),
              async () => {
                const canvas = (await hswApi.getCanvas(projectId, workspace.id, undefined, run.id)).data;
                return matchesSavedFields(intake, canvas.research_intake ?? canvas.intake);
              },
              checkpoint,
            );
            if (decisionUse.trim()) {
              savingStep = "decision stakes";
              const stakes = {
                use: decisionUse.trim(),
                if_a: answerA.trim(),
                if_b: answerB.trim(),
                same_action: false,
              };
              await saveQuestionRunStep(
                questionSetup.current,
                "purpose",
                stakes,
                () => hswApi.savePurpose(projectId, workspace.id, stakes, run.id),
                async () =>
                  matchesSavedFields(
                    stakes,
                    (await hswApi.getCanvas(projectId, workspace.id, undefined, run.id)).data.purpose,
                  ),
                checkpoint,
              );
            }
            if (initialQuestion.text.trim()) {
              savingStep = "research question";
              const targets = Object.fromEntries(
                Object.entries(initialQuestion.roles).map(([role, columns]) => [
                  role,
                  columns
                    .split(",")
                    .map((column) => column.trim())
                    .filter(Boolean),
                ]),
              );
              const question = {
                text: initialQuestion.text.trim(),
                family: initialQuestion.family,
                kind: initialQuestion.family,
                targets,
                unit: initialQuestion.unit.trim(),
                population: initialQuestion.population.trim(),
                why_it_matters: initialQuestion.why.trim(),
                done_when: initialQuestion.done.trim(),
              };
              await saveQuestionRunStep(
                questionSetup.current,
                "question",
                question,
                () => hswApi.proposeQuestion(projectId, workspace.id, question, run.id),
                async () =>
                  (await hswApi.getProgress(projectId, workspace.id, undefined, run.id)).data.questions.some((saved) =>
                    matchesSavedFields(question, saved),
                  ),
                checkpoint,
              );
            }
            savingStep = "agent start";
            await startQuestionAgent(projectId, workspace.id, run.id, questionSetup.current, checkpoint);
          } catch (error) {
            toast.error(error instanceof Error ? error.message : "Could not finish starting the hypothesis run.", {
              description: `Run ${formatRunNumber(run.number)} was created. Could not finish ${savingStep}. Reopen New hypothesis run to continue the saved setup. The agent has not been confirmed started.`,
            });
            await client.invalidateQueries({ queryKey: ["stage-history", projectId] });
            if (createdQuestionRun) void setupSummary.refetch();
            if (savingStep === "research question") move(3);
            return;
          }
        }
        await client.invalidateQueries({ queryKey: ["stage-history", projectId] });
        resetForm();
        onOpenChange(false);
        if (isQuestion)
          toast.success("Run setup completed.", { description: "Open Activity to review the agent's current status." });
        else toast.success("Run started.");
        onStarted(run);
      }
    } catch (error) {
      if (isQuestion && error instanceof RunSetupUncertainError) {
        setRecoveryRuns(error.candidates);
        setRecoveryRunId("");
      }
      if (!previewOnly) {
        await client.invalidateQueries({ queryKey: ["stage-history", projectId] });
        if (error instanceof ApiError && ["HANDOFF_UNAVAILABLE", "ITEM_SUPERSEDED", "NOT_FOUND"].includes(error.code)) {
          await client.invalidateQueries({ queryKey: ["project-links", projectId] });
        }
      }
      toast.error(error instanceof Error ? error.message : "Could not start the run.", {
        description:
          isQuestion && questionSetup.current.creation
            ? "Run creation is unconfirmed. Use Check saved run to reconcile it; another run will not be created."
            : undefined,
      });
    } finally {
      submitting.current = false;
      setBusy(false);
      setPreviewBusy(false);
    }
  };

  const stageInfo = WORKSPACE_KIND_INFO[workspace.kind as WorkspaceKind];
  const isFinalStep = !hasWizard || step === steps.length - 1;
  const aimMeta = AIM_OPTIONS.find((item) => item.value === aim) ?? AIM_OPTIONS[0];
  const modeMeta = MODE_OPTIONS.find((item) => item.value === mode) ?? MODE_OPTIONS[1];

  const effectiveQuestionMode = questionMode ?? inheritedMode;
  const questionPlan = QUESTION_PHASES.map((phase) => ({
    ...phase,
    stop: effectiveQuestionMode === "guided" ? true : effectiveQuestionMode === "together" ? phase.togetherStop : false,
  }));
  const questionStopCount = questionPlan.filter((phase) => phase.stop).length;
  const questionModeLocked = busy || Boolean(createdQuestionRun) || Boolean(questionSetup.current.creation);
  const inheritedModeLabel = inheritedMode
    ? (MODE_OPTIONS.find((option) => option.value === inheritedMode)?.label ?? inheritedMode)
    : null;
  const selectedQuestionModeLabel = questionMode
    ? (MODE_OPTIONS.find((option) => option.value === questionMode)?.label ?? questionMode)
    : null;
  const mainDialogOpen = open && addDataTab === null;

  return (
    <>
      <Dialog open={mainDialogOpen} onOpenChange={handleOpenChange}>
        <DialogContent
          ref={setDialogContainer}
          className={cn(
            "flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl",
            isQuestion && "h-fit max-h-[min(760px,calc(100dvh-2rem))]",
          )}
        >
          <DialogHeader className="shrink-0 gap-1 px-5.5 pt-5">
            <DialogTitle className="flex items-center gap-2.5 text-base">
              {isData ? (
                <span className="grid size-7 shrink-0 place-items-center rounded-lg border border-teal-600/25 bg-teal-500/10 text-teal-700 dark:border-teal-400/30 dark:text-teal-300">
                  <Database className="size-3.5" aria-hidden />
                </span>
              ) : isQuestion ? (
                <span className="grid size-7 shrink-0 place-items-center rounded-lg border border-teal-600/25 bg-teal-500/10 text-teal-700 dark:border-teal-400/30 dark:text-teal-300">
                  <Lightbulb className="size-3.5" aria-hidden />
                </span>
              ) : (
                <span className="grid size-7 shrink-0 place-items-center rounded-lg border border-sky-500/25 bg-sky-500/10 text-sky-700 dark:border-sky-400/30 dark:text-sky-300">
                  <Layers className="size-3.5" aria-hidden />
                </span>
              )}
              <span>New {stageInfo?.label.toLowerCase() ?? "stage"} run</span>
            </DialogTitle>
            <DialogDescription>
              {isData
                ? "Pick a dataset, define the research target, and configure how the agent works with you."
                : isQuestion
                  ? "Choose your sources, frame the research, and decide how you want to work with the agent."
                  : "Set a clear title and purpose for this run."}
            </DialogDescription>
            {createdQuestionRun && (
              <div
                role="status"
                className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-900 text-xs dark:border-amber-400/30 dark:text-amber-200"
              >
                <span className="min-w-0 flex-1 leading-relaxed">
                  Continuing setup for run {formatRunNumber(createdQuestionRun.number)}. Saved:{" "}
                  {Object.keys(questionSetup.current.saved).join(", ") || "run only"}. The agent has not been confirmed
                  started.
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={busy}
                  onClick={resetForm}
                  className="h-7 shrink-0 bg-background text-foreground"
                >
                  Start fresh
                </Button>
              </div>
            )}
            {isQuestion && questionSetup.current.creation && recoveryRuns.length > 0 && (
              <Field>
                <FieldLabel htmlFor="hsw-recover-run">Confirm a saved run to resume setup</FieldLabel>
                <Select value={recoveryRunId} onValueChange={setRecoveryRunId} disabled={busy}>
                  <SelectTrigger id="hsw-recover-run" className="w-full">
                    <SelectValue placeholder="Check the run number and title" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {recoveryRuns.map((candidate) => (
                        <SelectItem key={candidate.id} value={candidate.id} disabled={candidate.status !== "running"}>
                          {formatRunNumber(candidate.number)} · {candidate.title}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                {recoveryRuns
                  .filter((candidate) => candidate.id === recoveryRunId)
                  .map((candidate) => (
                    <FieldDescription key={candidate.id} className="wrap-anywhere">
                      {recoveredRunSource(candidate)}. Created {candidate.started_at ?? "at an unavailable time"}. Run
                      ID: {candidate.id}. Creator: {candidate.started_by ?? "Unavailable"}.
                    </FieldDescription>
                  ))}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy || !recoveryRunId}
                    onClick={() => {
                      const candidate = recoveryRuns.find((item) => item.id === recoveryRunId);
                      if (!candidate) return;
                      questionSetup.current.run = candidate;
                      delete questionSetup.current.creation;
                      try {
                        checkpoint();
                      } catch {
                        toast.error("Could not preserve the recovered run. Enable session storage before continuing.");
                        return;
                      }
                      setCreatedQuestionRun(candidate);
                      setRecoveryRuns([]);
                    }}
                  >
                    Use selected saved run
                  </Button>
                  <Button type="button" variant="outline" size="sm" disabled={busy} onClick={resetForm}>
                    Start fresh
                  </Button>
                </div>
              </Field>
            )}
            {hasWizard && <WizardStepper steps={steps} step={step} disabled={busy || previewBusy} onMove={move} />}
          </DialogHeader>

          <div
            className={cn(
              "min-h-0 overflow-y-auto overflow-x-hidden px-5.5 py-5",
              isQuestion ? "flex-initial" : "flex-1",
            )}
          >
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
                      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-teal-600/25 bg-teal-500/[0.04] px-3.5 py-3 text-xs dark:border-teal-400/25">
                        <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-teal-600/25 bg-background dark:border-teal-400/30">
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
                                setOutcome("");
                                setSplit(defaultSplit);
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
                        {AIM_OPTIONS.map((opt) => {
                          const selected = aim === opt.value;
                          const isPredict = opt.value === "predict_or_test";
                          return (
                            <label
                              key={opt.value}
                              htmlFor={`run-aim-${opt.value}`}
                              className={cn(
                                "grid cursor-pointer grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 rounded-xl border px-3.5 py-3 transition-[background-color,box-shadow,border-color] hover:bg-muted/50",
                                selected &&
                                  (isPredict
                                    ? "border-teal-600/50 bg-teal-500/[0.05] ring-1 ring-teal-600/25 dark:border-teal-400/50"
                                    : "border-sky-500/50 bg-sky-500/[0.05] ring-1 ring-sky-500/25 dark:border-sky-400/50"),
                              )}
                            >
                              <RadioGroupItem
                                id={`run-aim-${opt.value}`}
                                value={opt.value}
                                className="row-span-2 mt-0.5"
                              />
                              <span className="flex items-center gap-1.5 font-semibold text-sm">
                                {isPredict ? (
                                  <Lock
                                    className={cn(
                                      "size-3.5 shrink-0",
                                      selected ? "text-teal-700 dark:text-teal-300" : "text-muted-foreground",
                                    )}
                                    aria-hidden
                                  />
                                ) : (
                                  <Sparkles
                                    className={cn(
                                      "size-3.5 shrink-0",
                                      selected ? "text-sky-700 dark:text-sky-300" : "text-muted-foreground",
                                    )}
                                    aria-hidden
                                  />
                                )}
                                <span>{opt.label}</span>
                                {opt.recommended && (
                                  <span className="rounded-full border border-teal-600/25 bg-teal-500/10 px-1.5 py-px font-medium text-[10.5px] text-teal-800 dark:border-teal-400/30 dark:text-teal-300">
                                    Recommended
                                  </span>
                                )}
                              </span>
                              <span className="text-muted-foreground text-xs leading-snug">{opt.description}</span>
                            </label>
                          );
                        })}
                      </RadioGroup>
                    </Field>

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

                    {aim === "predict_or_test" && (
                      <Field>
                        <FieldLabel htmlFor="stage-run-outcome">
                          Target column (outcome)
                          <span className="font-normal text-muted-foreground">(optional)</span>
                        </FieldLabel>
                        {primaryColumns.length > 0 ? (
                          <RunColumnPicker
                            id="stage-run-outcome"
                            container={dialogContainer}
                            columns={primaryColumns}
                            value={outcome}
                            placeholder="Select a target column"
                            disabled={busy}
                            clearable
                            onChange={(column) => {
                              setOutcome(column);
                              setPreview(null);
                            }}
                          />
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
                                  variant="outline"
                                  className={cn(
                                    "font-mono text-[11px] transition-colors",
                                    outcome === col
                                      ? "border-teal-600/45 bg-teal-500/15 text-teal-900 dark:border-teal-400/45 dark:text-teal-200"
                                      : "border-border/80 bg-muted/45 text-foreground/85 hover:bg-muted",
                                  )}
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
                      <FieldLabel id="data-run-mode-label">Agent mode</FieldLabel>
                      <RadioGroup
                        aria-labelledby="data-run-mode-label"
                        value={mode}
                        onValueChange={(value) => {
                          setMode(value as NonNullable<RunStart["mode"]>);
                          setPreview(null);
                        }}
                        disabled={busy}
                        className="grid gap-2.5 sm:grid-cols-3"
                      >
                        {MODE_OPTIONS.map((opt) => {
                          const hint = DATA_MODE_HINTS[opt.value];
                          const selected = mode === opt.value;
                          const selectedTone =
                            opt.value === "guided"
                              ? "border-sky-500/50 bg-sky-500/[0.05] ring-1 ring-sky-500/20 dark:border-sky-400/50"
                              : opt.value === "together"
                                ? "border-teal-600/50 bg-teal-500/[0.05] ring-1 ring-teal-600/20 dark:border-teal-400/50"
                                : "border-amber-500/50 bg-amber-500/[0.05] ring-1 ring-amber-500/20 dark:border-amber-400/50";
                          const dotTone =
                            opt.value === "guided"
                              ? "bg-sky-500"
                              : opt.value === "together"
                                ? "bg-teal-600 dark:bg-teal-400"
                                : "bg-amber-500";
                          return (
                            <label
                              key={opt.value}
                              htmlFor={`data-mode-${opt.value}`}
                              className={cn(
                                "relative flex cursor-pointer flex-col gap-1.5 rounded-xl border p-3 transition-colors hover:bg-muted/50",
                                selected && selectedTone,
                              )}
                            >
                              {opt.recommended && (
                                <Badge
                                  variant="outline"
                                  className="absolute -top-2 right-3 h-4 border-teal-600/30 bg-background px-1.5 text-[10px] text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                                >
                                  Recommended
                                </Badge>
                              )}
                              <span className="flex items-center gap-2 font-semibold text-sm">
                                <span className={cn("size-2 shrink-0 rounded-full", dotTone)} aria-hidden />
                                {opt.label}
                                <RadioGroupItem id={`data-mode-${opt.value}`} value={opt.value} className="ml-auto" />
                              </span>
                              <span className="text-muted-foreground text-xs leading-snug">{hint}</span>
                            </label>
                          );
                        })}
                      </RadioGroup>
                    </Field>
                  </>
                )}

                {isData && step === 2 && (
                  <>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-teal-600/20 bg-teal-500/[0.035] px-3.5 py-2.5 text-xs dark:border-teal-400/25">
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
                        <span className="inline-flex items-center gap-1 text-muted-foreground">
                          Target:
                          <code className="rounded border border-teal-600/30 bg-teal-500/10 px-1.5 py-px font-mono font-medium text-[11px] text-teal-800 dark:border-teal-400/35 dark:text-teal-300">
                            {outcome.trim()}
                          </code>
                        </span>
                      )}
                      <span className="text-muted-foreground">
                        Agent: <strong className="font-medium text-foreground">{modeMeta.label}</strong>
                      </span>
                    </div>

                    {aim === "predict_or_test" && outcome.trim() && (
                      <>
                        <div className="grid gap-3.5 sm:grid-cols-2">
                          <Field>
                            <div className="flex items-center justify-between">
                              <FieldLabel id="fraction-label">Holdout fraction</FieldLabel>
                              {manualSplit && (
                                <Button
                                  type="button"
                                  variant="link"
                                  size="xs"
                                  className="h-auto px-0 text-muted-foreground"
                                  disabled={busy || previewBusy}
                                  aria-pressed={split.custom}
                                  onClick={() =>
                                    updateSplit({
                                      custom: !split.custom,
                                      percent: validPercent ? split.percent : defaultSplit.percent,
                                    })
                                  }
                                >
                                  Custom
                                </Button>
                              )}
                            </div>
                            <fieldset aria-labelledby="fraction-label" className="flex gap-1.5 border-0 p-0">
                              {["10", "20", "30"].map((pct) => {
                                const active = manualSplit && split.percent === pct;
                                return (
                                  <Button
                                    type="button"
                                    key={pct}
                                    size="sm"
                                    className={cn(
                                      "flex-1 tabular-nums",
                                      active &&
                                        "border-amber-500/50 bg-amber-500/15 font-semibold text-amber-950 hover:bg-amber-500/20 dark:border-amber-400/50 dark:text-amber-200",
                                    )}
                                    disabled={busy || previewBusy || !manualSplit}
                                    variant="outline"
                                    aria-pressed={active}
                                    onClick={() => updateSplit({ percent: pct, custom: false })}
                                  >
                                    {pct}%
                                  </Button>
                                );
                              })}
                            </fieldset>
                            {manualSplit && split.custom && (
                              <Input
                                aria-label="Custom holdout percentage"
                                type="number"
                                min={5}
                                max={50}
                                placeholder="5–50%"
                                disabled={busy || previewBusy}
                                value={split.percent}
                                onChange={(event) => updateSplit({ percent: event.target.value })}
                              />
                            )}
                            <FieldDescription>
                              {manualSplit
                                ? `Reserve ${validPercent ? `${percent}% of ` : ""}rows before exploration or cleaning.`
                                : "Set during Intake."}
                            </FieldDescription>
                          </Field>
                          <Field className="min-w-0 flex-1">
                            <FieldLabel htmlFor="run-split-method">Split method</FieldLabel>
                            <Select
                              value={split.method}
                              disabled={busy || previewBusy}
                              onValueChange={(method) => {
                                const choice = splitMethods.find((item) => item.value === method);
                                if (!choice) updateSplit({ ...defaultSplit, method: "recommend" });
                                else if (choice.value !== "none") updateSplit({ method: choice.value, column: "" });
                              }}
                            >
                              <SelectTrigger id="run-split-method" className="w-full">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectGroup>
                                  <SelectItem value="recommend">Let AI recommend</SelectItem>
                                  {splitMethods.map((item) => (
                                    <SelectItem key={item.value} value={item.value}>
                                      {item.label}
                                    </SelectItem>
                                  ))}
                                </SelectGroup>
                              </SelectContent>
                            </Select>
                            <FieldDescription>
                              {splitMeta?.hint ?? "The agent will suggest a split during Intake."}
                            </FieldDescription>
                          </Field>
                        </div>
                        {splitMeta?.needsColumn && (
                          <Field className="min-w-0">
                            <FieldLabel htmlFor="run-split-column">
                              {split.method === "by_time" ? "Time column" : "Group column"}
                            </FieldLabel>
                            <RunColumnPicker
                              id="run-split-column"
                              container={dialogContainer}
                              columns={splitColumns}
                              value={splitColumns.includes(split.column) ? split.column : ""}
                              placeholder={schema.isLoading ? "Loading columns…" : "Select column"}
                              disabled={busy || previewBusy || !splitColumns.length}
                              onChange={(column) => updateSplit({ column })}
                            />
                          </Field>
                        )}
                        {split.method !== "recommend" && validPercent && (
                          <RowSplitPreview
                            split={deriveSealHoverPreview(totalRows ?? null, split.method, percent / 100)}
                            note={
                              splitMeta?.needsColumn ? "Actual counts may vary by split column" : "Locked for this run"
                            }
                          />
                        )}
                      </>
                    )}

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
                          {preview.split && "Split validated · "}
                          {preview.starts_agent ? "Agent starts automatically" : "Manual start"}
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-3 rounded-xl border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
                        <span>
                          {aim === "predict_or_test" && !outcome.trim()
                            ? "Choose a target in Goal & target to set the holdout now, or decide during Intake."
                            : "Check your setup before starting the run."}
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
                  <fieldset
                    disabled={busy || Boolean(createdQuestionRun) || Boolean(questionSetup.current.creation)}
                    className="min-w-0"
                  >
                    <FieldGroup>
                      <Field>
                        <FieldLabel htmlFor="stage-run-title">Run title</FieldLabel>
                        <Input
                          id="stage-run-title"
                          maxLength={120}
                          autoComplete="off"
                          autoFocus
                          disabled={busy}
                          placeholder="e.g. Customer churn and declining app use"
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
                              "grid cursor-pointer grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 rounded-xl border px-3.5 py-3 transition-[background-color,box-shadow,border-color] hover:bg-muted/50",
                              questionSource === "dsw_link" &&
                                "border-teal-600/50 bg-teal-500/[0.05] ring-1 ring-teal-600/25 dark:border-teal-400/50",
                            )}
                          >
                            <RadioGroupItem id="q-source-dsw" value="dsw_link" className="row-span-2 mt-0.5" />
                            <span className="flex items-center gap-1.5 font-semibold text-sm">
                              <Database
                                className={cn(
                                  "size-3.5 shrink-0",
                                  questionSource === "dsw_link"
                                    ? "text-teal-700 dark:text-teal-300"
                                    : "text-muted-foreground",
                                )}
                                aria-hidden
                              />
                              Accepted Data handoff
                            </span>
                            <span className="text-muted-foreground text-xs leading-snug">
                              Ground questions in an accepted, verified Data Card.
                            </span>
                          </label>

                          <label
                            htmlFor="q-source-lit"
                            className={cn(
                              "grid cursor-pointer grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5 rounded-xl border px-3.5 py-3 transition-[background-color,box-shadow,border-color] hover:bg-muted/50",
                              questionSource === "literature_only" &&
                                "border-sky-500/50 bg-sky-500/[0.05] ring-1 ring-sky-500/25 dark:border-sky-400/50",
                            )}
                          >
                            <RadioGroupItem id="q-source-lit" value="literature_only" className="row-span-2 mt-0.5" />
                            <span className="flex items-center gap-1.5 font-semibold text-sm">
                              <BookOpen
                                className={cn(
                                  "size-3.5 shrink-0",
                                  questionSource === "literature_only"
                                    ? "text-sky-700 dark:text-sky-300"
                                    : "text-muted-foreground",
                                )}
                                aria-hidden
                              />
                              Literature only
                            </span>
                            <span className="text-muted-foreground text-xs leading-snug">
                              Formulate hypotheses from papers. A pinned Data Card is required later for Experiment
                              Design handoff.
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
                              No accepted Data handoffs for this workspace yet. Accept a Data handoff first, or switch
                              to Literature only.
                            </p>
                          ) : (
                            <div className="flex flex-col gap-2">
                              <Select value={selectedLinkId} onValueChange={setSelectedLinkId} disabled={busy}>
                                <SelectTrigger className="w-full bg-background">
                                  <SelectValue placeholder="Choose an accepted Data handoff">
                                    {selectedLinkItem ? (
                                      <span className="flex min-w-0 items-center gap-1.5 truncate">
                                        {selectedLinkItem.meta.runBadge && (
                                          <span className="font-mono text-muted-foreground text-xs">
                                            {selectedLinkItem.meta.runBadge}
                                          </span>
                                        )}
                                        <span className="truncate font-medium text-foreground">
                                          {selectedLinkItem.meta.title}
                                        </span>
                                        <span className="shrink-0 font-mono text-[11px] text-teal-700 dark:text-teal-300">
                                          {selectedLinkItem.meta.versionLabel}
                                        </span>
                                      </span>
                                    ) : null}
                                  </SelectValue>
                                </SelectTrigger>
                                <SelectContent position="popper" className="max-h-64">
                                  <SelectGroup>
                                    {acceptedDataLinkItems.map(({ link, meta }, index) => {
                                      const subtitle = [
                                        meta.datasetSummary,
                                        meta.timestampLabel ? `Finished ${meta.timestampLabel}` : null,
                                      ]
                                        .filter(Boolean)
                                        .join(" · ");
                                      return (
                                        <SelectItem key={link.id} value={link.id} className="items-start py-2">
                                          <span className="flex min-w-0 flex-col items-start gap-0.5">
                                            <span className="flex flex-wrap items-center gap-1.5 text-sm">
                                              {meta.runBadge && (
                                                <span className="font-mono text-muted-foreground text-xs">
                                                  {meta.runBadge}
                                                </span>
                                              )}
                                              <span className="font-medium text-foreground">{meta.title}</span>
                                              <span className="rounded-md border border-teal-600/25 bg-teal-500/10 px-1.5 py-px font-mono text-[10.5px] text-teal-800 dark:border-teal-400/30 dark:text-teal-300">
                                                {meta.versionLabel}
                                              </span>
                                              {index === 0 && acceptedDataLinkItems.length > 1 && (
                                                <span className="rounded-md bg-muted px-1.5 py-px font-medium text-[10px] text-muted-foreground">
                                                  Latest
                                                </span>
                                              )}
                                            </span>
                                            {subtitle && (
                                              <span className="text-[11px] text-muted-foreground">{subtitle}</span>
                                            )}
                                          </span>
                                        </SelectItem>
                                      );
                                    })}
                                  </SelectGroup>
                                </SelectContent>
                              </Select>

                              {selectedLinkItem && (
                                <div className="flex flex-col gap-1 rounded-lg border border-teal-600/20 bg-teal-500/[0.035] px-3 py-2 text-xs dark:border-teal-400/25">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="flex min-w-0 items-center gap-1.5 text-foreground">
                                      <Database
                                        className="size-3.5 shrink-0 text-teal-700 dark:text-teal-300"
                                        aria-hidden
                                      />
                                      <span className="font-medium">
                                        {selectedLinkItem.meta.runBadge
                                          ? `Data Run ${selectedLinkItem.meta.runBadge}`
                                          : "Data Run"}
                                      </span>
                                      <span className="text-muted-foreground">·</span>
                                      <span className="truncate font-medium">{selectedLinkItem.meta.title}</span>
                                    </span>
                                    <span className="shrink-0 font-mono text-[11px] text-teal-800 dark:text-teal-300">
                                      {selectedLinkItem.meta.versionLabel}
                                    </span>
                                  </div>
                                  {(selectedLinkItem.meta.datasetSummary || selectedLinkItem.meta.timestampLabel) && (
                                    <p className="text-[11px] text-muted-foreground">
                                      {[
                                        selectedLinkItem.meta.datasetSummary,
                                        selectedLinkItem.meta.timestampLabel
                                          ? `Finished ${selectedLinkItem.meta.timestampLabel}`
                                          : null,
                                      ]
                                        .filter(Boolean)
                                        .join(" · ")}
                                    </p>
                                  )}
                                  {selectedLinkItem.meta.purpose && (
                                    <p className="line-clamp-1 text-[11px] text-muted-foreground">
                                      {selectedLinkItem.meta.purpose}
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </Field>
                      ) : (
                        <QuestionChoiceCards
                          label="Public literature search"
                          id="q-search"
                          options={LITERATURE_OPTIONS}
                          value={publicSources}
                          onChange={setPublicSources}
                          disabled={busy}
                        />
                      )}
                    </FieldGroup>
                  </fieldset>
                )}

                {isQuestion && step === 1 && (
                  <FieldGroup className="gap-5">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-600/20 bg-teal-500/[0.035] px-3.5 py-2.5 text-xs dark:border-teal-400/25">
                      <span className="font-medium text-foreground">{title.trim()}</span>
                      <Badge
                        variant="outline"
                        className={cn(
                          "h-5 px-2 text-[10.5px]",
                          questionSource === "dsw_link"
                            ? "border-teal-600/30 bg-teal-500/10 text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                            : "border-sky-500/30 bg-sky-500/10 text-sky-800 dark:border-sky-400/35 dark:text-sky-300",
                        )}
                      >
                        {questionSource === "dsw_link"
                          ? (selectedLinkItem?.meta.compactLabel ?? "Data handoff")
                          : "Literature only"}
                      </Badge>
                    </div>
                    <Field>
                      <FieldLabel htmlFor="stage-run-purpose">Research problem</FieldLabel>
                      <FieldDescription>What question or decision should this research address?</FieldDescription>
                      <Textarea
                        id="stage-run-purpose"
                        rows={3}
                        maxLength={2000}
                        disabled={busy || Boolean(questionSetup.current.pending?.intake)}
                        value={purpose}
                        onChange={(event) => setPurpose(event.target.value)}
                        placeholder="e.g. Find out whether declining app use predicts customer churn."
                        className="resize-none"
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="q-run-scope">Scope &amp; boundaries</FieldLabel>
                      <FieldDescription>Population, time window and exclusions for this study.</FieldDescription>
                      <Textarea
                        id="q-run-scope"
                        rows={2}
                        className="resize-none"
                        placeholder="e.g. Active subscribers in 2025, using only activity recorded before renewal."
                        disabled={busy || Boolean(questionSetup.current.pending?.intake)}
                        value={researchScope}
                        onChange={(event) => setResearchScope(event.target.value)}
                      />
                    </Field>
                  </FieldGroup>
                )}

                {isQuestion && step === 2 && (
                  <fieldset
                    disabled={
                      busy ||
                      Boolean(questionSetup.current.saved.purpose) ||
                      Boolean(questionSetup.current.pending?.purpose)
                    }
                    className="min-w-0"
                  >
                    <FieldGroup className="gap-5">
                      <div className="flex flex-col gap-1 border-b pb-4">
                        <p className="font-medium text-sm">How will you use the findings?</p>
                        <p className="text-xs text-muted-foreground">
                          Optional. Leave these fields empty if the study does not inform a specific decision.
                        </p>
                      </div>
                      <Field>
                        <FieldLabel htmlFor="q-run-decision">What decision will you make?</FieldLabel>
                        <Textarea
                          id="q-run-decision"
                          rows={2}
                          disabled={busy}
                          value={decisionUse}
                          placeholder="e.g. Should we contact subscribers whose app use drops?"
                          onChange={(event) => setDecisionUse(event.target.value)}
                        />
                      </Field>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Field>
                          <FieldLabel htmlFor="q-run-answer-a" className="flex items-center gap-1.5">
                            <span className="size-2 shrink-0 rounded-full bg-teal-600 dark:bg-teal-400" aria-hidden />
                            <span>If the finding is supported</span>
                          </FieldLabel>
                          <Textarea
                            id="q-run-answer-a"
                            rows={2}
                            disabled={busy}
                            value={answerA}
                            placeholder="e.g. Test a reminder for less active subscribers."
                            onChange={(event) => setAnswerA(event.target.value)}
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor="q-run-answer-b" className="flex items-center gap-1.5">
                            <span className="size-2 shrink-0 rounded-full bg-amber-500" aria-hidden />
                            <span>If inconclusive or reversed</span>
                          </FieldLabel>
                          <Textarea
                            id="q-run-answer-b"
                            rows={2}
                            disabled={busy}
                            value={answerB}
                            placeholder="e.g. Keep the current outreach plan."
                            onChange={(event) => setAnswerB(event.target.value)}
                          />
                        </Field>
                      </div>
                    </FieldGroup>
                  </fieldset>
                )}

                {isQuestion && step === 3 && (
                  <>
                    {setupSummary.data && !setupSummary.data.data.context.domain_known && (
                      <p className="text-sm text-muted-foreground">
                        The Data Card domain is not confirmed. Question validation may require domain confirmation in
                        Context.
                      </p>
                    )}
                    <QuestionRunFields
                      value={initialQuestion}
                      onChange={setInitialQuestion}
                      columns={questionColumns}
                      outcomeColumn={handoffOutcome}
                      forbiddenColumns={handoffForbiddenColumns}
                      suggestedQuestions={handoffSuggestedQuestions}
                      disabled={
                        busy ||
                        Boolean(questionSetup.current.saved.question) ||
                        Boolean(questionSetup.current.pending?.question)
                      }
                    />
                  </>
                )}

                {isQuestion && step === 4 && (
                  <>
                    <section
                      aria-label="Study brief"
                      className="flex flex-col gap-3 rounded-xl border border-teal-600/25 bg-teal-500/[0.03] p-4 dark:border-teal-400/25"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2 border-border/70 border-b pb-3">
                        <div className="min-w-0">
                          <p className="font-mono text-[10.5px] text-teal-700 uppercase tracking-wider dark:text-teal-300">
                            Study brief
                          </p>
                          <h3 className="break-words font-semibold text-foreground">{title.trim()}</h3>
                        </div>
                        <Button type="button" variant="outline" size="xs" disabled={busy} onClick={() => move(0)}>
                          Change source
                        </Button>
                      </div>
                      <dl className="grid gap-2 text-sm">
                        {[
                          [
                            "Source",
                            questionSource === "dsw_link" && selectedLinkItem
                              ? selectedLinkItem.meta.compactLabel
                              : "Literature only · No Data Card or holdout",
                          ],
                          [
                            "Search",
                            questionSource === "literature_only"
                              ? LITERATURE_OPTIONS.find((option) => option.value === publicSources)?.label
                              : null,
                          ],
                          ["Problem", purpose],
                          ["Scope", researchScope],
                          ["Decision", decisionUse],
                          ["Question", initialQuestion.text.trim() || "The agent will propose questions."],
                        ].map(
                          ([label, value]) =>
                            value?.trim() && (
                              <div key={label} className="grid gap-1 sm:grid-cols-[5rem_1fr]">
                                <dt className="text-muted-foreground">{label}</dt>
                                <dd className="min-w-0 wrap-anywhere">{value.trim()}</dd>
                              </div>
                            ),
                        )}
                      </dl>
                    </section>
                    {questionSource === "literature_only" && (
                      <p className="rounded-lg border border-amber-500/30 bg-amber-500/[0.06] px-3.5 py-2.5 text-amber-900 text-xs leading-relaxed dark:border-amber-400/30 dark:text-amber-200">
                        Literature research can proceed without data. Handoff to Experiment Design requires a pinned
                        Data Card. The backend determines readiness; other open checks may be carried forward as
                        limitations. Pinning a card alone does not confirm handoff readiness.
                      </p>
                    )}
                    <Field>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <FieldLabel id="question-run-mode-label">Workspace agent mode</FieldLabel>
                        <div className="flex items-center gap-1.5">
                          <Badge variant="outline" className="h-5 px-2 font-normal text-[10.5px] text-muted-foreground">
                            Shared workspace setting
                          </Badge>
                          {workspaceConfig.isError && (
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              disabled={workspaceConfig.isFetching}
                              onClick={() => void workspaceConfig.refetch()}
                              className="h-6 gap-1 text-[11px]"
                            >
                              <RefreshCw
                                className={cn("size-3", workspaceConfig.isFetching && "animate-spin")}
                                aria-hidden
                              />
                              Retry
                            </Button>
                          )}
                        </div>
                      </div>

                      {workspaceConfig.isPending && !questionMode ? (
                        <div
                          className="mt-1 grid gap-2.5 sm:grid-cols-3"
                          role="status"
                          aria-label="Loading workspace mode"
                        >
                          {[0, 1, 2].map((idx) => (
                            <Skeleton key={idx} className="h-24 w-full rounded-xl" />
                          ))}
                        </div>
                      ) : (
                        <RadioGroup
                          aria-labelledby="question-run-mode-label"
                          value={questionMode ?? ""}
                          onValueChange={(value) => {
                            if (!isAgentMode(value)) return;
                            questionModeTouched.current = true;
                            setQuestionMode(value);
                          }}
                          disabled={questionModeLocked}
                          className="mt-1 grid gap-2.5 sm:grid-cols-3"
                        >
                          {MODE_OPTIONS.map((opt) => {
                            const hint = QUESTION_MODE_HINTS[opt.value];
                            const selected = questionMode === opt.value;
                            const isCurrent = inheritedMode === opt.value;
                            const selectedTone =
                              opt.value === "guided"
                                ? "border-sky-500/50 bg-sky-500/[0.05] ring-1 ring-sky-500/20 dark:border-sky-400/50"
                                : opt.value === "together"
                                  ? "border-teal-600/50 bg-teal-500/[0.05] ring-1 ring-teal-600/20 dark:border-teal-400/50"
                                  : "border-amber-500/50 bg-amber-500/[0.05] ring-1 ring-amber-500/20 dark:border-amber-400/50";
                            const dotTone =
                              opt.value === "guided"
                                ? "bg-sky-500"
                                : opt.value === "together"
                                  ? "bg-teal-600 dark:bg-teal-400"
                                  : "bg-amber-500";
                            return (
                              <label
                                key={opt.value}
                                htmlFor={`question-mode-${opt.value}`}
                                className={cn(
                                  "relative flex flex-col gap-1.5 rounded-xl border p-3 transition-colors",
                                  questionModeLocked
                                    ? "cursor-not-allowed opacity-70"
                                    : "cursor-pointer hover:bg-muted/50",
                                  selected && selectedTone,
                                )}
                              >
                                {isCurrent ? (
                                  <Badge
                                    variant="outline"
                                    className="absolute -top-2 right-3 h-4 border-border bg-background px-1.5 text-[10px] text-muted-foreground"
                                  >
                                    Current
                                  </Badge>
                                ) : opt.recommended ? (
                                  <Badge
                                    variant="outline"
                                    className="absolute -top-2 right-3 h-4 border-teal-600/30 bg-background px-1.5 text-[10px] text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                                  >
                                    Recommended
                                  </Badge>
                                ) : null}
                                <span className="flex items-center gap-2 font-semibold text-sm">
                                  <span className={cn("size-2 shrink-0 rounded-full", dotTone)} aria-hidden />
                                  {opt.label}
                                  <RadioGroupItem
                                    id={`question-mode-${opt.value}`}
                                    value={opt.value}
                                    className="ml-auto"
                                  />
                                </span>
                                <span className="text-muted-foreground text-xs leading-snug">{hint}</span>
                              </label>
                            );
                          })}
                        </RadioGroup>
                      )}

                      <FieldDescription className="text-xs leading-relaxed">
                        {questionModeLocked
                          ? "Run already created. Retrying setup keeps the mode saved with this run."
                          : workspaceConfig.isError && !questionMode
                            ? "Current workspace mode is unavailable. Select a mode to update this workspace, or start without selecting one to keep the existing setting."
                            : selectedQuestionModeLabel && inheritedModeLabel && questionMode !== inheritedMode
                              ? `Mode is shared across this workspace. Starting this run updates the workspace mode from ${inheritedModeLabel} to ${selectedQuestionModeLabel} for later runs and sessions; running sessions keep their existing gates.`
                              : "Mode is shared across this workspace, not isolated to a single run. Changing it updates later runs and sessions; running sessions keep their existing gates."}
                      </FieldDescription>
                    </Field>
                    <Collapsible className="rounded-xl border">
                      <CollapsibleTrigger asChild>
                        <button
                          type="button"
                          className="group flex w-full items-center justify-between gap-3 rounded-xl px-4 py-3 text-left text-sm font-medium hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          View research plan{" "}
                          <ChevronDown
                            aria-hidden
                            className="size-4 transition-transform group-data-[state=open]:rotate-180"
                          />
                        </button>
                      </CollapsibleTrigger>
                      <CollapsibleContent className="px-4 pb-4">
                        <section aria-label="Run plan" className="flex flex-col gap-2">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-foreground">7-phase execution plan</span>
                            <span className="text-muted-foreground">
                              {!effectiveQuestionMode
                                ? "Follows workspace mode"
                                : questionStopCount
                                  ? `${questionStopCount} checkpoint${questionStopCount > 1 ? "s" : ""}`
                                  : "Policy gates only"}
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
                                  <span className="text-[11px] text-muted-foreground">
                                    {effectiveQuestionMode === "auto"
                                      ? "Policy gates only"
                                      : effectiveQuestionMode
                                        ? "Runs on its own"
                                        : "Follows workspace mode"}
                                  </span>
                                )}
                              </li>
                            ))}
                          </ol>
                        </section>
                      </CollapsibleContent>
                    </Collapsible>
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

          <DialogFooter className="m-0 shrink-0 flex-row items-center gap-2.5 border-t bg-muted/40 px-5.5 py-3.5 sm:justify-between">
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

            {busy && (
              <span role="status" className="text-muted-foreground text-xs">
                Opening the run reads the whole dataset; this can take a few minutes. Keep this window open.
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
                {busy
                  ? "Starting…"
                  : isQuestion && questionSetup.current.creation
                    ? "Check saved run"
                    : createdQuestionRun
                      ? "Retry setup"
                      : manualSplit
                        ? "Start & seal run"
                        : "Start run"}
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
