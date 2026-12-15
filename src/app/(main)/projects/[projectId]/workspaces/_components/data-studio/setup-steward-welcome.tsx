"use client";

import {
  ArrowUpRight,
  Columns3,
  Compass,
  Database,
  Globe,
  LockKeyhole,
  Search,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

import { Button } from "@/components/ui/button";

import type { LoadWorkspaceSelection } from "./add-data-dialog";
import { dswTone } from "./studio-tone";

type Suggestion = { label: string; prompt: string; icon: typeof Search };
const steps: { title: string; description: string; suggestions: Suggestion[] }[] = [
  {
    title: "Let’s find your data",
    description: "Tell me what you want to study, or start with a question below.",
    suggestions: [
      { label: "Find public datasets", prompt: "Find public datasets about ", icon: Globe },
      { label: "Compare project datasets", prompt: "Compare the datasets in this project for ", icon: Database },
      { label: "Help me choose", prompt: "Help me choose a dataset for ", icon: Compass },
    ],
  },
  {
    title: "Shape your question",
    description: "I can help you choose between exploring patterns and predicting a result.",
    suggestions: [
      { label: "Define my goal", prompt: "Help me define a research goal for ", icon: Sparkles },
      {
        label: "Explore or predict?",
        prompt: "Help me decide whether to explore patterns or predict an outcome for ",
        icon: Compass,
      },
    ],
  },
  {
    title: "Understand your columns",
    description: "Review the fields and any available measurements.",
    suggestions: [
      { label: "Explain missing values", prompt: "Help me understand missing values in ", icon: Columns3 },
      { label: "Review a field", prompt: "Help me review this field: ", icon: Search },
    ],
  },
  {
    title: "Choose inputs carefully",
    description: "Consider what will be available when you make a prediction.",
    suggestions: [
      { label: "Check for leakage", prompt: "Help me check for potential target leakage in ", icon: LockKeyhole },
      { label: "Review exclusions", prompt: "Help me decide which inputs to exclude from ", icon: Columns3 },
    ],
  },
  {
    title: "Plan your evaluation",
    description: "Compare ways to reserve data or continue exploring.",
    suggestions: [
      { label: "Compare split methods", prompt: "Compare the available split methods for ", icon: ShieldCheck },
      {
        label: "Explore without a target",
        prompt: "Explain how I can explore this dataset without an outcome.",
        icon: Compass,
      },
    ],
  },
];
export function SetupStewardWelcome({
  step,
  selection,
  canCompare,
  disabled,
  onPick,
}: {
  step: number;
  selection?: Pick<LoadWorkspaceSelection, "datasetName" | "versionNumber" | "columnNames"> | null;
  canCompare: boolean;
  disabled: boolean;
  onPick: (text: string) => void;
}) {
  const selected = step === 0 && selection;
  const current = selected
    ? {
        title: selected.datasetName,
        description: "Review this dataset before choosing your research goal.",
        suggestions: [
          { label: "Explain the columns", prompt: "Explain the columns in this dataset.", icon: Columns3 },
          { label: "Check data quality", prompt: "What quality checks would you recommend?", icon: Search },
          { label: "Suggest questions", prompt: "Suggest research questions for this dataset.", icon: Sparkles },
        ],
      }
    : (steps[step] ?? steps[0]);

  function choosePrompt(prompt: string) {
    if (!selected) return onPick(prompt);
    const columns = selected.columnNames?.slice(0, 12).join(", ");
    const context = columns ? ` Some columns: ${columns}.` : "";
    onPick(`${prompt} Dataset: ${selected.datasetName} (v${selected.versionNumber}).${context}`);
  }
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-col gap-2">
        <span className={`grid size-8 place-items-center rounded-lg border ${dswTone.analysis}`}>
          <Sparkles className="size-4" aria-hidden />
        </span>
        <div className="flex flex-col gap-0.5">
          <h2 className="wrap-anywhere font-semibold text-base tracking-tight">{current.title}</h2>
          <p className="text-muted-foreground text-xs leading-relaxed">{current.description}</p>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <p className="font-medium text-[11px] text-muted-foreground uppercase tracking-wider">Suggested prompts</p>
        <div className="overflow-hidden rounded-xl bg-card ring-1 ring-border shadow-2xs divide-y">
          {current.suggestions
            .filter((item) => item.label !== "Compare project datasets" || canCompare)
            .map((item) => (
              <Button
                key={item.label}
                type="button"
                variant="ghost"
                disabled={disabled}
                onClick={() => choosePrompt(item.prompt)}
                className="h-auto w-full justify-start gap-2.5 rounded-none px-3 py-2.5 text-left font-normal hover:bg-muted/45"
              >
                <item.icon data-icon="inline-start" className={step === 0 ? dswTone.dataIcon : dswTone.analysisIcon} />
                <span className="min-w-0 flex-1 whitespace-normal text-xs">{item.label}</span>
                <ArrowUpRight data-icon="inline-end" className="text-muted-foreground" />
              </Button>
            ))}
        </div>
      </div>
    </div>
  );
}
