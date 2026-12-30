"use client";

import { useState } from "react";

import { cn } from "cn";
import { Check, ChevronDown, Search, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";

import { columnNamedIn, FAMILY_CARDS, familyOfQuestion } from "./question-studio/question-families";
import { FAMILIES_WITHOUT_DOMAIN } from "./question-studio/start-question-agent";

const ROLE_META: Record<
  string,
  { label: string; hint: string; example: string; multi?: boolean; prefersOutcome?: boolean }
> = {
  target: {
    label: "Target column",
    hint: "The main outcome or metric you want to predict or describe.",
    example: "churn_next_30d",
    prefersOutcome: true,
  },
  predictors: {
    label: "Predictor columns",
    hint: "Input columns used to forecast the target.",
    example: "active_days_last_30d, tenure_months",
    multi: true,
  },
  exposure: {
    label: "Cause / intervention column",
    hint: "The action, treatment, or factor whose effect you want to estimate.",
    example: "reminder_sent",
  },
  outcome: {
    label: "Outcome column",
    hint: "The result affected by the cause or intervention.",
    example: "churn_next_30d",
    prefersOutcome: true,
  },
  x: {
    label: "First variable (X)",
    hint: "The predictor or explanatory column.",
    example: "active_days_last_30d",
  },
  y: {
    label: "Second variable (Y)",
    hint: "The outcome or response column to relate to X.",
    example: "churn_next_30d",
    prefersOutcome: true,
  },
  group: {
    label: "Group column",
    hint: "The category or cohort to split and compare across.",
    example: "plan_type",
  },
  measure: {
    label: "Measured column",
    hint: "The column the comparison is computed from. For a rate, such as the share of late deliveries, choose its source column and say in the question how the rate is worked out.",
    example: "churn_next_30d",
    prefersOutcome: true,
  },
  features: {
    label: "Columns to explore",
    hint: "Select the columns you want the agent to inspect for patterns.",
    example: "active_days_last_30d, sessions_last_30d",
    multi: true,
  },
};

export interface InitialResearchQuestion {
  family: string;
  text: string;
  roles: Record<string, string>;
  unit: string;
  population: string;
  why: string;
  done: string;
}

export const EMPTY_RESEARCH_QUESTION: InitialResearchQuestion = {
  family: "explore",
  text: "",
  roles: {},
  unit: "",
  population: "",
  why: "",
  done: "",
};

function parseRoleColumns(raw?: string): string[] {
  return (raw ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
}

/** A short tag for why a column may not be a predictor, from the Data Card's rule. */
function forbiddenLabel(reason: string | undefined): string {
  const text = reason?.toLowerCase() ?? "";
  if (text.includes("after the outcome")) return "post-outcome";
  if (text.includes("names the case")) return "ID";
  return "not allowed";
}

export function QuestionRunFields({
  value,
  onChange,
  disabled,
  columns = [],
  outcomeColumn = null,
  forbiddenColumns = [],
  forbiddenReasons = {},
  suggestedQuestions = [],
}: {
  value: InitialResearchQuestion;
  onChange: (value: InitialResearchQuestion) => void;
  disabled: boolean;
  columns?: readonly string[];
  outcomeColumn?: string | null;
  forbiddenColumns?: readonly string[];
  /** Why the Data Card forbids each column, in the Card's words. */
  forbiddenReasons?: Readonly<Record<string, string>>;
  suggestedQuestions?: readonly string[];
}) {
  const [columnSearch, setColumnSearch] = useState("");
  const family = FAMILY_CARDS.find((item) => item.value === value.family) ?? FAMILY_CARDS[5];
  const forbiddenSet = new Set(forbiddenColumns);
  const set = (key: "text" | "unit" | "population" | "why" | "done", text: string) =>
    onChange({ ...value, [key]: text });

  const optionalFilledCount = [value.unit, value.population, value.why, value.done].filter((v) => v.trim()).length;

  const toggleColumn = (role: string, column: string) => {
    const selected = parseRoleColumns(value.roles[role]);
    const next = selected.includes(column) ? selected.filter((name) => name !== column) : [...selected, column];
    onChange({
      ...value,
      roles: {
        ...value.roles,
        [role]: next.join(", "),
      },
    });
  };

  const setRoleColumns = (role: string, nextColumns: string[]) => {
    onChange({
      ...value,
      roles: {
        ...value.roles,
        [role]: nextColumns.join(", "),
      },
    });
  };

  /** The columns a family needs that are already known: the Data Card's outcome, a named group. */
  const rolesFor = (nextFamily: string, text: string) => {
    const nextRoles: Record<string, string> = {};
    if (outcomeColumn && columns.includes(outcomeColumn)) {
      const nextCard = FAMILY_CARDS.find((card) => card.value === nextFamily);
      const outcomeRole = nextCard?.requiredRoles.find((role) => ROLE_META[role]?.prefersOutcome);
      if (outcomeRole) {
        nextRoles[outcomeRole] = outcomeColumn;
      }
    }
    if (nextFamily === "compare") {
      const group = columnNamedIn(
        text,
        columns.filter((column) => column !== outcomeColumn),
      );
      if (group) nextRoles.group = group;
    }
    return nextRoles;
  };

  const handleFamilyChange = (nextFamily: string) =>
    onChange({ ...value, family: nextFamily, roles: rolesFor(nextFamily, value.text) });

  const query = columnSearch.trim().toLowerCase();

  return (
    <FieldGroup className="gap-5">
      <Field>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <FieldLabel htmlFor="initial-question-text" className="flex items-center gap-2">
            <span>Starting research question</span>
            <Badge variant="outline" className="h-5 px-1.5 font-normal text-[10.5px] text-muted-foreground">
              Optional
            </Badge>
          </FieldLabel>
          {value.text.trim() && !disabled && (
            <button
              type="button"
              onClick={() => onChange(EMPTY_RESEARCH_QUESTION)}
              className="text-muted-foreground text-xs underline-offset-4 hover:text-foreground hover:underline"
            >
              Let agent propose instead
            </button>
          )}
        </div>
        <FieldDescription>
          Leave this blank to let the agent propose candidate questions from your brief, or write your own below.
        </FieldDescription>
        <Textarea
          id="initial-question-text"
          aria-label="Initial research question"
          rows={2}
          disabled={disabled}
          value={value.text}
          placeholder="e.g. Which weather and occupancy factors best predict daily building energy use?"
          onChange={(event) => set("text", event.target.value)}
          className="resize-none"
        />

        {suggestedQuestions.length > 0 && !value.text.trim() && (
          <div className="mt-2 flex flex-col gap-1.5">
            <span className="flex items-center gap-1.5 font-medium text-[11px] text-muted-foreground">
              <Sparkles className="size-3 text-teal-700 dark:text-teal-300" aria-hidden />
              Suggested from Data Card
            </span>
            <div className="flex flex-col gap-1.5">
              {suggestedQuestions.slice(0, 3).map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    const family = familyOfQuestion(suggestion);
                    onChange({ ...value, text: suggestion, family, roles: rolesFor(family, suggestion) });
                  }}
                  className="rounded-lg border border-border/80 bg-muted/25 px-3 py-2 text-left text-foreground/90 text-xs leading-snug transition-colors hover:border-teal-600/40 hover:bg-teal-500/[0.05] disabled:opacity-50"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        )}
      </Field>

      {value.text.trim() && (
        <>
          <Field>
            <FieldLabel>What kind of question is this?</FieldLabel>
            <RadioGroup
              aria-label="Question family"
              value={value.family}
              disabled={disabled}
              onValueChange={handleFamilyChange}
              className="grid grid-cols-2 gap-2 sm:grid-cols-3"
            >
              {FAMILY_CARDS.map((card) => {
                const selected = value.family === card.value;
                return (
                  <label
                    key={card.value}
                    htmlFor={`initial-question-family-${card.value}`}
                    className={cn(
                      "flex cursor-pointer items-start gap-2 rounded-xl border p-2.5 transition-colors hover:bg-muted/40",
                      selected &&
                        "border-teal-600/50 bg-teal-500/[0.05] ring-1 ring-teal-600/20 dark:border-teal-400/50",
                    )}
                  >
                    <RadioGroupItem
                      id={`initial-question-family-${card.value}`}
                      value={card.value}
                      className="mt-0.5 shrink-0"
                    />
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="font-semibold text-foreground text-xs">{card.label}</span>
                      <span className="text-[11px] text-muted-foreground leading-snug">{card.desc}</span>
                    </span>
                  </label>
                );
              })}
            </RadioGroup>
            {value.text.trim() && !FAMILIES_WITHOUT_DOMAIN.has(value.family) && (
              <FieldDescription>
                {/^[aeiou]/i.test(family.label) ? "An" : "A"} {family.label.toLowerCase()} question is saved once you
                confirm what the data is about in the Context step. Until then the agent keeps it and proposes it as
                yours.
              </FieldDescription>
            )}
          </Field>

          <div className="flex flex-col gap-3.5 rounded-xl border border-border/80 bg-muted/20 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col gap-0.5">
                <span className="font-semibold text-foreground text-xs">Variables to use ({family.roles})</span>
                <span className="text-[11px] text-muted-foreground">
                  {columns.length > 0
                    ? "Click columns from your Data Card to assign each role."
                    : "Enter column or variable names (comma-separated for multiple)."}
                </span>
              </div>
              {columns.length > 10 && (
                <div className="relative w-44">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    value={columnSearch}
                    onChange={(event) => setColumnSearch(event.target.value)}
                    placeholder="Filter columns…"
                    className="h-7 bg-background pl-8 text-xs"
                  />
                </div>
              )}
            </div>

            {family.requiredRoles.map((role) => {
              const meta = ROLE_META[role] ?? {
                label: `${role.charAt(0).toUpperCase() + role.slice(1)} columns`,
                hint: "Select or enter the relevant columns.",
                example: "column_name",
              };
              const selected = parseRoleColumns(value.roles[role]);

              const orderedColumns = [...columns]
                .filter((col) => !query || col.toLowerCase().includes(query))
                .sort((a, b) => {
                  if (meta.prefersOutcome) {
                    if (a === outcomeColumn) return -1;
                    if (b === outcomeColumn) return 1;
                  }
                  const aForb = forbiddenSet.has(a) ? 1 : 0;
                  const bForb = forbiddenSet.has(b) ? 1 : 0;
                  return aForb - bForb;
                });

              const eligibleQuickAll = columns.filter(
                (col) => !forbiddenSet.has(col) && (meta.prefersOutcome || col !== outcomeColumn),
              );

              return (
                <Field key={role} className="gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <FieldLabel htmlFor={`initial-question-${role}`} className="text-xs">
                      {meta.label}
                      {selected.length > 0 && (
                        <span className="ml-1.5 font-mono font-normal text-[11px] text-teal-700 dark:text-teal-300">
                          ({selected.length} selected)
                        </span>
                      )}
                    </FieldLabel>
                    {columns.length > 0 && !disabled && (
                      <div className="flex items-center gap-2 text-[11px]">
                        {meta.multi && eligibleQuickAll.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setRoleColumns(role, eligibleQuickAll)}
                            className="text-teal-700 hover:underline dark:text-teal-300"
                          >
                            Select all eligible
                          </button>
                        )}
                        {selected.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setRoleColumns(role, [])}
                            className="text-muted-foreground hover:text-foreground hover:underline"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-snug">{meta.hint}</p>

                  {columns.length > 0 ? (
                    <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto rounded-lg border bg-background p-2">
                      {orderedColumns.length === 0 ? (
                        <span className="px-1 py-0.5 text-muted-foreground text-xs">No matching columns.</span>
                      ) : (
                        orderedColumns.map((column) => {
                          const isSelected = selected.includes(column);
                          const isOutcome = column === outcomeColumn;
                          const isForbidden = forbiddenSet.has(column);
                          return (
                            <button
                              key={column}
                              type="button"
                              disabled={disabled}
                              aria-pressed={isSelected}
                              onClick={() => toggleColumn(role, column)}
                              className={cn(
                                "inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[11px] transition-colors disabled:opacity-50",
                                isSelected
                                  ? "border-teal-600/50 bg-teal-500/15 font-medium text-teal-900 dark:border-teal-400/50 dark:text-teal-200"
                                  : isForbidden
                                    ? "border-border/60 bg-muted/40 text-muted-foreground/75 hover:bg-muted"
                                    : "border-border/80 bg-muted/25 text-foreground/85 hover:border-teal-600/35 hover:bg-muted/60",
                              )}
                            >
                              {isSelected && <Check className="size-3 shrink-0" strokeWidth={2.5} aria-hidden />}
                              <span>{column}</span>
                              {isOutcome && (
                                <span className="rounded bg-teal-600/15 px-1 font-sans text-[9.5px] font-medium text-teal-800 dark:text-teal-300">
                                  target
                                </span>
                              )}
                              {isForbidden && (
                                <span
                                  title={
                                    forbiddenReasons[column] ? `Data Card: ${forbiddenReasons[column]}` : undefined
                                  }
                                  className="rounded bg-amber-500/15 px-1 font-sans text-[9.5px] font-medium text-amber-800 dark:text-amber-300"
                                >
                                  {forbiddenLabel(forbiddenReasons[column])}
                                </span>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  ) : (
                    <Input
                      id={`initial-question-${role}`}
                      disabled={disabled}
                      placeholder={`e.g. ${meta.example}`}
                      value={value.roles[role] ?? ""}
                      onChange={(event) =>
                        onChange({ ...value, roles: { ...value.roles, [role]: event.target.value } })
                      }
                      className="bg-background"
                    />
                  )}
                </Field>
              );
            })}
          </div>

          <Collapsible className="rounded-xl border border-border/80">
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="group flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-foreground text-xs">Additional study details</span>
                  <span className="text-[11px] text-muted-foreground">
                    Optional · Unit, population &amp; completion criteria
                  </span>
                  {optionalFilledCount > 0 && (
                    <Badge
                      variant="outline"
                      className="h-4 border-teal-600/30 bg-teal-500/10 px-1.5 text-[10px] text-teal-800 dark:border-teal-400/35 dark:text-teal-300"
                    >
                      {optionalFilledCount} filled
                    </Badge>
                  )}
                </span>
                <ChevronDown
                  aria-hidden
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180"
                />
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent className="border-t px-3.5 pt-3 pb-3.5">
              <div className="grid gap-3.5 sm:grid-cols-2">
                {(
                  [
                    ["unit", "One record represents", "e.g. One building-day or one subscriber"],
                    ["population", "Who or what is included", "e.g. Active commercial buildings in 2025"],
                    ["why", "Decision it informs", "e.g. How to adjust HVAC schedules"],
                    ["done", "What counts as an answer", "e.g. Out-of-sample error beats baseline"],
                  ] as const
                ).map(([key, label, placeholder]) => (
                  <Field key={key} className="gap-1">
                    <FieldLabel htmlFor={`initial-question-${key}`} className="text-xs">
                      {label}
                    </FieldLabel>
                    <Input
                      id={`initial-question-${key}`}
                      disabled={disabled}
                      value={value[key]}
                      placeholder={placeholder}
                      onChange={(event) => set(key, event.target.value)}
                    />
                  </Field>
                ))}
              </div>
            </CollapsibleContent>
          </Collapsible>
        </>
      )}
    </FieldGroup>
  );
}
