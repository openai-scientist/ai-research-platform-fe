"use client";

import { useCallback, useMemo, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { BookOpen, Check, Clock, Cpu, RotateCcw, ShieldCheck, SlidersHorizontal, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  invalidateWorkspaceConfig,
  useWorkspaceConfigQuery,
  useWorkspaceConfigVersionsQuery,
} from "@/hooks/use-workspace-configuration";
import {
  type ConfigurationSetting,
  type ConfigurationVersion,
  workspaceConfigurationApi,
} from "@/lib/api/services/workspace-configuration";
import { ApiError } from "@/types/api";

import { SettingsGroup, SettingsRow, useUnsavedWarning } from "../../_components/settings-panel";

export type WorkspaceConfigSection = "research" | "agent";

const RESEARCH_KEYS = new Set([
  "question.directions",
  "question.full_texts",
  "question.counterevidence",
  "literature.sources",
  "literature.recent_years",
]);

const AGENT_KEYS = new Set([
  "agent.mode",
  "agent.explanation",
  "agent.model",
  "agent.effort",
  "critic.model",
  "critic.effort",
]);

const UNSET_SENTINEL = Symbol("unset");
type DraftValue = unknown | typeof UNSET_SENTINEL;

interface ResearchPreset {
  id: "exploratory" | "standard" | "thorough";
  name: string;
  badge: string;
  description: string;
  summary: readonly string[];
  values: Record<string, number | null>;
}

const RESEARCH_PRESETS: readonly ResearchPreset[] = [
  {
    id: "exploratory",
    name: "Exploratory",
    badge: "Fast",
    description: "Focused framing across a couple of directions with a lean full-text pass.",
    summary: ["2 directions", "3 full texts", "1 contrary search"],
    values: {
      "question.directions": 2,
      "question.full_texts": 3,
      "question.counterevidence": 1,
    },
  },
  {
    id: "standard",
    name: "Standard",
    badge: "Recommended",
    description: "Let the agent adapt breadth, full-text reading depth, and counterevidence checks dynamically.",
    summary: ["Auto directions", "Auto full texts", "Auto contrary"],
    values: {
      "question.directions": null,
      "question.full_texts": null,
      "question.counterevidence": null,
    },
  },
  {
    id: "thorough",
    name: "Thorough",
    badge: "Rigorous",
    description: "Broad question exploration, deep full-text verification, and extra contrary-evidence searches.",
    summary: ["4 directions", "8 full texts", "3 contrary searches"],
    values: {
      "question.directions": 4,
      "question.full_texts": 8,
      "question.counterevidence": 3,
    },
  },
];

const LITERATURE_SOURCES: readonly { id: string; label: string; detail: string }[] = [
  { id: "openalex", label: "OpenAlex", detail: "Broad scholarly graph & open metadata" },
  { id: "crossref", label: "Crossref", detail: "DOI registry & publisher records" },
  { id: "arxiv", label: "arXiv", detail: "Preprints in CS, stats, physics & bio" },
  { id: "semantic_scholar", label: "Semantic Scholar", detail: "Citation graph & paper abstracts" },
];

const RECENCY_PRESETS: readonly { label: string; value: number | null }[] = [
  { label: "Any year", value: null },
  { label: "Last 3 yrs", value: 3 },
  { label: "Last 5 yrs", value: 5 },
  { label: "Last 10 yrs", value: 10 },
];

const AGENT_MODE_CARDS: readonly {
  value: "guided" | "together" | "auto";
  label: string;
  badge: string;
  description: string;
}[] = [
  {
    value: "guided",
    label: "Guided",
    badge: "Hands-on",
    description: "Pauses at every step for your review and sign-off before moving on.",
  },
  {
    value: "together",
    label: "Together",
    badge: "Recommended",
    description: "Handles routine checks on its own; stops for key decisions and high-impact edits.",
  },
  {
    value: "auto",
    label: "Auto",
    badge: "Autonomous",
    description: "Runs straight through and pauses only for required policy gates. Everything stays logged.",
  },
];

const EXPLANATION_OPTIONS: readonly {
  value: "brief" | "standard" | "teaching";
  label: string;
  description: string;
}[] = [
  {
    value: "brief",
    label: "Brief",
    description: "The result and what it rests on, with minimal commentary.",
  },
  {
    value: "standard",
    label: "Standard",
    description: "Concise reasoning alongside each step and decision.",
  },
  {
    value: "teaching",
    label: "Teaching",
    description: "Walks through the methodology behind each step at your pace.",
  },
];

const EFFORT_OPTIONS: readonly { value: string; label: string }[] = [
  { value: "__default__", label: "Platform default" },
  { value: "none", label: "None" },
  { value: "minimal", label: "Minimal" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "xhigh", label: "Extra high" },
  { value: "max", label: "Maximum" },
];

const EXPECTATION_ROWS: readonly {
  key: string;
  label: string;
  unit: string;
  placeholder: string;
  describe: (val: number | null) => { before: string; highlight: string; after: string };
}[] = [
  {
    key: "question.directions",
    label: "Directions to open",
    unit: "directions",
    placeholder: "Auto",
    describe: (val) =>
      val === null
        ? { before: "Currently ", highlight: "agent decides", after: " how many candidate directions to explore." }
        : {
            before: "Expect the study to open around ",
            highlight: `${val} ${val === 1 ? "direction" : "directions"}`,
            after: " before settling on a primary question.",
          },
  },
  {
    key: "question.full_texts",
    label: "Kept studies to read in full",
    unit: "papers",
    placeholder: "Auto",
    describe: (val) =>
      val === null
        ? { before: "Currently ", highlight: "agent decides", after: " how many kept papers to read beyond abstracts." }
        : {
            before: "Expect deep full-text reading of ",
            highlight: `${val} ${val === 1 ? "study" : "studies"}`,
            after: " beyond title and abstract screening.",
          },
  },
  {
    key: "question.counterevidence",
    label: "Searches for contrary evidence",
    unit: "searches",
    placeholder: "Auto",
    describe: (val) =>
      val === null
        ? { before: "Currently ", highlight: "agent decides", after: " how many disconfirming searches to run." }
        : {
            before: "Expect ",
            highlight: `${val} contrary ${val === 1 ? "search" : "searches"}`,
            after: " specifically looking for null, mixed, or opposing results.",
          },
  },
];

const SETTING_TITLE_FALLBACK: Record<string, string> = {
  "question.directions": "Directions to open",
  "question.full_texts": "Kept studies to read in full",
  "question.counterevidence": "Searches for contrary evidence",
  "literature.sources": "Literature sources",
  "literature.recent_years": "Only papers of the last years",
  "agent.mode": "Review mode",
  "agent.explanation": "Explanation detail",
  "agent.model": "Agent model",
  "agent.effort": "Agent reasoning effort",
  "critic.model": "Reviewer model",
  "critic.effort": "Reviewer reasoning effort",
};

const dateFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }
  return false;
}

function formatConfigValue(key: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "Auto / inherited";
  if (Array.isArray(value)) {
    if (value.length === 0) return "None";
    return value.map((item) => LITERATURE_SOURCES.find((s) => s.id === String(item))?.label ?? String(item)).join(", ");
  }
  if (key === "literature.recent_years" && typeof value === "number") {
    return `${value} ${value === 1 ? "year" : "years"}`;
  }
  if (key === "agent.mode") {
    return AGENT_MODE_CARDS.find((c) => c.value === value)?.label ?? String(value);
  }
  if (key === "agent.explanation") {
    return EXPLANATION_OPTIONS.find((c) => c.value === value)?.label ?? String(value);
  }
  if (key.endsWith(".effort")) {
    return EFFORT_OPTIONS.find((c) => c.value === value)?.label ?? String(value);
  }
  return String(value);
}

function formatOriginLabel(origin: string): string {
  if (origin === "workspace") return "Workspace";
  if (origin === "project") return "Project";
  if (origin === "platform") return "Platform";
  return "Default";
}

function formatTimestamp(iso: string): string {
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? iso : dateFmt.format(parsed);
}

function parseNullableCount(raw: string): { ok: true; value: number | null } | { ok: false; message: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  if (!/^\d+$/.test(trimmed)) return { ok: false, message: "Enter a whole number between 1 and 1,000." };
  const n = Number(trimmed);
  if (!Number.isInteger(n) || n < 1 || n > 1000) {
    return { ok: false, message: "Enter a whole number between 1 and 1,000." };
  }
  return { ok: true, value: n };
}

export function WorkspaceConfigSettings({
  projectId,
  workspaceId,
  section,
  canWrite,
}: {
  projectId: string;
  /** Null for the project's own configuration, which every Workspace of it inherits. */
  workspaceId: string | null;
  section: WorkspaceConfigSection;
  canWrite: boolean;
}) {
  const queryClient = useQueryClient();
  const configQuery = useWorkspaceConfigQuery(projectId, workspaceId, true);
  const versionsQuery = useWorkspaceConfigVersionsQuery(projectId, workspaceId, true);

  const [drafts, setDrafts] = useState<Record<string, DraftValue>>({});
  const [textDrafts, setTextDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [rollingBackVersion, setRollingBackVersion] = useState<number | null>(null);

  const allowedKeys = section === "research" ? RESEARCH_KEYS : AGENT_KEYS;

  const settingsByKey = useMemo(() => {
    const map = new Map<string, ConfigurationSetting>();
    for (const item of configQuery.data?.settings ?? []) {
      if (allowedKeys.has(item.key)) map.set(item.key, item);
    }
    return map;
  }, [allowedKeys, configQuery.data?.settings]);

  const effectiveValue = useCallback(
    (key: string): unknown => {
      const setting = settingsByKey.get(key);
      if (!setting) return null;
      if (!(key in drafts)) return setting.value;
      const draft = drafts[key];
      return draft === UNSET_SENTINEL ? setting.inherited : draft;
    },
    [drafts, settingsByKey],
  );

  const isKeyDirty = useCallback(
    (key: string): boolean => {
      const setting = settingsByKey.get(key);
      if (!setting || !(key in drafts)) return false;
      const draft = drafts[key];
      if (draft === UNSET_SENTINEL) return setting.set_here;
      return !valuesEqual(draft, setting.value);
    },
    [drafts, settingsByKey],
  );

  const dirtyKeys = useMemo(() => {
    const out: string[] = [];
    for (const key of settingsByKey.keys()) {
      if (isKeyDirty(key)) out.push(key);
    }
    return out;
  }, [isKeyDirty, settingsByKey]);

  const isDirty = dirtyKeys.length > 0;
  useUnsavedWarning(isDirty);

  const setKeyValue = (key: string, nextValue: unknown) => {
    const setting = settingsByKey.get(key);
    setDrafts((current) => {
      if (setting && valuesEqual(nextValue, setting.value)) {
        const rest = { ...current };
        delete rest[key];
        return rest;
      }
      return { ...current, [key]: nextValue };
    });
  };

  const markKeyReset = (key: string) => {
    const setting = settingsByKey.get(key);
    if (!setting) return;
    setTextDrafts((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
    if (!setting.set_here) {
      setDrafts((current) => {
        const rest = { ...current };
        delete rest[key];
        return rest;
      });
      return;
    }
    setDrafts((current) => ({ ...current, [key]: UNSET_SENTINEL }));
  };

  const handleDiscard = () => {
    setDrafts({});
    setTextDrafts({});
  };

  const activeResearchPresetId = useMemo(() => {
    if (section !== "research") return null;
    for (const preset of RESEARCH_PRESETS) {
      const matches = Object.entries(preset.values).every(([k, expected]) => {
        if (!settingsByKey.has(k)) return true;
        return valuesEqual(effectiveValue(k), expected);
      });
      if (matches) return preset.id;
    }
    return null;
  }, [effectiveValue, section, settingsByKey]);

  const applyResearchPreset = (preset: ResearchPreset) => {
    if (!canWrite || saving) return;
    setTextDrafts((current) => {
      const next = { ...current };
      for (const k of Object.keys(preset.values)) delete next[k];
      return next;
    });
    setDrafts((current) => {
      const next = { ...current };
      for (const [k, val] of Object.entries(preset.values)) {
        const setting = settingsByKey.get(k);
        if (!setting) continue;
        if (valuesEqual(val, setting.value)) {
          delete next[k];
        } else {
          next[k] = val;
        }
      }
      return next;
    });
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canWrite || saving || !isDirty || !configQuery.data) return;

    const setPayload: Record<string, unknown> = {};
    const unsetPayload: string[] = [];

    for (const key of dirtyKeys) {
      const draft = drafts[key];
      if (draft === UNSET_SENTINEL) {
        unsetPayload.push(key);
        continue;
      }
      if (key === "literature.sources") {
        const list = Array.isArray(draft) ? draft : [];
        if (list.length === 0) {
          toast.error("Select at least one literature source.");
          return;
        }
      }
      setPayload[key] = draft;
    }

    // Validate independent reviewer model differs from agent model when both are set explicitly.
    if (section === "agent") {
      const agentModel = effectiveValue("agent.model");
      const criticModel = effectiveValue("critic.model");
      if (
        typeof agentModel === "string" &&
        agentModel.trim() &&
        typeof criticModel === "string" &&
        criticModel.trim() &&
        agentModel === criticModel
      ) {
        toast.error("The reviewer's model must differ from the agent's model so reviews stay independent.");
        return;
      }
    }

    setSaving(true);
    try {
      await workspaceConfigurationApi.patch(projectId, workspaceId, {
        version: configQuery.data.version,
        set: setPayload,
        unset: unsetPayload,
      });
      setDrafts({});
      setTextDrafts({});
      await invalidateWorkspaceConfig(queryClient, projectId, workspaceId);
      const count = Object.keys(setPayload).length + unsetPayload.length;
      toast.success("Settings saved", {
        description: `${count} ${count === 1 ? "setting" : "settings"} updated.`,
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        await invalidateWorkspaceConfig(queryClient, projectId, workspaceId);
      }
      toast.error(error instanceof ApiError && error.message ? error.message : "Could not save the settings.");
    } finally {
      setSaving(false);
    }
  };

  const handleRollback = async (targetVersion: number) => {
    if (!canWrite || saving || rollingBackVersion !== null || !configQuery.data) return;
    setRollingBackVersion(targetVersion);
    try {
      await workspaceConfigurationApi.rollback(projectId, workspaceId, {
        version: configQuery.data.version,
        to_version: targetVersion,
      });
      setDrafts({});
      setTextDrafts({});
      await invalidateWorkspaceConfig(queryClient, projectId, workspaceId);
      toast.success(`Restored settings to v${targetVersion}`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        await invalidateWorkspaceConfig(queryClient, projectId, workspaceId);
      }
      toast.error(error instanceof ApiError && error.message ? error.message : "Could not restore settings version.");
    } finally {
      setRollingBackVersion(null);
    }
  };

  const sectionVersions = useMemo<ConfigurationVersion[]>(() => {
    const all = versionsQuery.data ?? [];
    return all.filter((ver) => Object.keys(ver.changes).some((k) => allowedKeys.has(k)));
  }, [allowedKeys, versionsQuery.data]);

  const openRuns = configQuery.data?.open_runs ?? [];
  const hasRunScopedSettings = Array.from(settingsByKey.values()).some((s) => s.applies === "run");

  if (configQuery.isPending) {
    return (
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 md:grid-cols-3">
          <Skeleton className="h-28 w-full rounded-xl" />
          <Skeleton className="h-28 w-full rounded-xl" />
          <Skeleton className="h-28 w-full rounded-xl" />
        </div>
        <Skeleton className="h-56 w-full rounded-xl" />
      </div>
    );
  }

  if (settingsByKey.size === 0) {
    return (
      <div className="rounded-xl border border-dashed bg-muted/20 px-5 py-8 text-center text-muted-foreground text-sm">
        No configurable settings are available for this {workspaceId ? "workspace" : "project"} yet.
      </div>
    );
  }

  const renderOriginAndReset = (setting: ConfigurationSetting) => {
    const modified = isKeyDirty(setting.key);
    const willUnset = drafts[setting.key] === UNSET_SENTINEL;
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {setting.applies === "now" ? (
          <span className="rounded bg-teal-500/10 px-1.5 py-px font-medium text-[10.5px] text-teal-800 dark:text-teal-300">
            Takes effect now
          </span>
        ) : (
          <span className="rounded bg-secondary px-1.5 py-px font-medium text-[10.5px] text-muted-foreground">
            Next run
          </span>
        )}
        <span className="rounded border border-border/80 bg-background px-1.5 py-px font-mono text-[10px] text-muted-foreground">
          {willUnset
            ? `Reset → ${formatOriginLabel(setting.origin === "workspace" ? "project" : setting.origin === "project" ? "platform" : setting.origin)}`
            : formatOriginLabel(setting.origin)}
        </span>
        {modified && (
          <span className="inline-flex items-center gap-1 font-medium text-[10.5px] text-amber-700 dark:text-amber-300">
            <span className="size-1.5 rounded-full bg-amber-500" aria-hidden />
            Edited
          </span>
        )}
        {canWrite && (setting.set_here || modified) && !willUnset && (
          <button
            type="button"
            disabled={saving}
            onClick={() => markKeyReset(setting.key)}
            className="cursor-pointer font-medium text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:cursor-not-allowed disabled:opacity-50"
          >
            Reset
          </button>
        )}
      </div>
    );
  };

  const literatureSourcesSetting = settingsByKey.get("literature.sources");
  const activeSources = Array.isArray(effectiveValue("literature.sources"))
    ? (effectiveValue("literature.sources") as string[])
    : [];
  const recentYearsSetting = settingsByKey.get("literature.recent_years");
  const activeRecentYears =
    typeof effectiveValue("literature.recent_years") === "number"
      ? (effectiveValue("literature.recent_years") as number)
      : null;

  const agentModeSetting = settingsByKey.get("agent.mode");
  const activeAgentMode = String(effectiveValue("agent.mode") ?? "together");
  const explanationSetting = settingsByKey.get("agent.explanation");
  const activeExplanation = String(effectiveValue("agent.explanation") ?? "standard");
  const agentModelSetting = settingsByKey.get("agent.model");
  const agentEffortSetting = settingsByKey.get("agent.effort");
  const criticModelSetting = settingsByKey.get("critic.model");
  const criticEffortSetting = settingsByKey.get("critic.effort");

  return (
    <form onSubmit={(e) => void handleSave(e)} noValidate className="flex flex-col gap-5">
      {openRuns.length > 0 && hasRunScopedSettings && (
        <div className="flex items-start gap-2.5 rounded-xl border border-border/80 bg-muted/30 px-3.5 py-2.5 text-muted-foreground text-xs">
          <Clock className="mt-0.5 size-3.5 shrink-0 text-foreground/70" aria-hidden />
          <p className="leading-relaxed">
            <strong className="font-medium text-foreground">
              {openRuns.length} active {openRuns.length === 1 ? "run" : "runs"}
            </strong>{" "}
            in this {workspaceId ? "workspace" : "project"} will keep the{" "}
            <span className="font-medium text-foreground">Next run</span> settings they opened with. Changes marked{" "}
            <span className="font-medium text-foreground">Takes effect now</span> apply immediately.
          </p>
        </div>
      )}

      <fieldset disabled={!canWrite || saving} className="flex min-w-0 flex-col gap-5">
        {section === "research" && (
          <>
            {/* Tier 1: Research Depth Presets */}
            <section aria-label="Research depth profile" className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-foreground text-sm">Research depth profile</h3>
                  <p className="text-muted-foreground text-xs">
                    Set how broadly and deeply the agent investigates questions and literature. Most studies keep
                    Standard.
                  </p>
                </div>
                {activeResearchPresetId === null && (
                  <Badge
                    variant="outline"
                    className="border-amber-600/30 bg-amber-500/10 font-medium text-[11px] text-amber-800 dark:border-amber-400/35 dark:text-amber-300"
                  >
                    Custom expectations
                  </Badge>
                )}
              </div>

              <div className="grid gap-2.5 md:grid-cols-3">
                {RESEARCH_PRESETS.map((preset) => {
                  const selected = activeResearchPresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={selected}
                      disabled={!canWrite || saving}
                      onClick={() => applyResearchPreset(preset)}
                      className={cn(
                        "flex cursor-pointer flex-col gap-2 rounded-xl border p-3.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-70",
                        selected
                          ? "border-teal-700/50 bg-teal-500/[0.06] ring-1 ring-teal-700/20 dark:border-teal-400/50 dark:bg-teal-400/[0.08]"
                          : "border-border bg-card hover:border-foreground/25 hover:bg-muted/20",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-foreground text-sm">{preset.name}</span>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 font-medium text-[10.5px]",
                            selected
                              ? "bg-teal-700/15 text-teal-800 dark:bg-teal-400/20 dark:text-teal-200"
                              : "bg-secondary text-muted-foreground",
                          )}
                        >
                          {selected ? "Active" : preset.badge}
                        </span>
                      </div>
                      <p className="text-muted-foreground text-xs leading-relaxed">{preset.description}</p>
                      <div className="mt-auto flex flex-wrap gap-x-3 gap-y-1 border-t border-dashed border-border/70 pt-2 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                        {preset.summary.map((line) => (
                          <span key={line}>{line}</span>
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Tier 2: Research Expectations */}
            <section aria-label="Research expectations" className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="flex items-center gap-1.5 font-semibold text-foreground text-sm">
                  <SlidersHorizontal className="size-3.5 text-muted-foreground" aria-hidden />
                  Research expectations
                </h3>
                <span className="text-muted-foreground text-xs">
                  Guidance for the agent, not hard stops · Leave blank to let the agent decide.
                </span>
              </div>

              <div className="divide-y overflow-hidden rounded-xl border bg-card">
                {EXPECTATION_ROWS.map((row) => {
                  const setting = settingsByKey.get(row.key);
                  if (!setting) return null;
                  const val = effectiveValue(row.key);
                  const numericVal = typeof val === "number" ? val : null;
                  const displayRaw =
                    row.key in textDrafts ? textDrafts[row.key] : numericVal === null ? "" : String(numericVal);
                  const copy = row.describe(numericVal);
                  const modified = isKeyDirty(row.key);
                  const inputId = `hsw-cfg-${row.key}`;

                  return (
                    <div
                      key={row.key}
                      className={cn(
                        "flex flex-wrap items-center justify-between gap-4 px-4 py-3.5 transition-colors sm:flex-nowrap",
                        modified && "bg-amber-500/[0.05]",
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <label htmlFor={inputId} className="font-medium text-foreground text-[13px]">
                            {setting.title || row.label}
                          </label>
                          {renderOriginAndReset(setting)}
                        </div>
                        <p className="mt-1 text-muted-foreground text-xs leading-relaxed">
                          {copy.before}
                          <span className="font-medium text-foreground">{copy.highlight}</span>
                          {copy.after}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <Input
                          id={inputId}
                          type="number"
                          min={1}
                          max={1000}
                          step={1}
                          value={displayRaw}
                          placeholder={row.placeholder}
                          disabled={!canWrite || saving}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setTextDrafts((curr) => ({ ...curr, [row.key]: raw }));
                            const parsed = parseNullableCount(raw);
                            if (parsed.ok) {
                              setKeyValue(row.key, parsed.value);
                            }
                          }}
                          onBlur={() => {
                            const raw = textDrafts[row.key];
                            if (raw === undefined) return;
                            const parsed = parseNullableCount(raw);
                            if (!parsed.ok) {
                              toast.error(`${setting.title || row.label}: ${parsed.message}`);
                              setTextDrafts((curr) => {
                                const next = { ...curr };
                                delete next[row.key];
                                return next;
                              });
                            }
                          }}
                          className={cn(
                            "h-8 w-22 text-right font-mono text-xs tabular-nums",
                            modified && "border-amber-500/60 focus-visible:border-amber-500",
                          )}
                        />
                        <span className="w-16 font-mono text-muted-foreground text-xs">{row.unit}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Tier 3: Literature Sources & Recency */}
            {(literatureSourcesSetting ?? recentYearsSetting) && (
              <section aria-label="Literature search scope" className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 font-semibold text-foreground text-sm">
                    <BookOpen className="size-3.5 text-muted-foreground" aria-hidden />
                    Literature search scope
                  </h3>
                  <span className="text-muted-foreground text-xs">
                    Controls which open indexes and publication window the agent &amp; reviewer query.
                  </span>
                </div>

                <div className="divide-y overflow-hidden rounded-xl border bg-card">
                  {literatureSourcesSetting && (
                    <div
                      className={cn(
                        "flex flex-col gap-3 px-4 py-3.5 transition-colors",
                        isKeyDirty("literature.sources") && "bg-amber-500/[0.05]",
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-medium text-foreground text-[13px]">{literatureSourcesSetting.title}</p>
                          <p className="mt-0.5 text-muted-foreground text-xs">{literatureSourcesSetting.help}</p>
                        </div>
                        {renderOriginAndReset(literatureSourcesSetting)}
                      </div>

                      <div className="grid gap-2 sm:grid-cols-2">
                        {LITERATURE_SOURCES.map((source) => {
                          const checked = activeSources.includes(source.id);
                          return (
                            <button
                              key={source.id}
                              type="button"
                              aria-pressed={checked}
                              disabled={!canWrite || saving}
                              onClick={() => {
                                if (checked) {
                                  if (activeSources.length <= 1) {
                                    toast.warning("Keep at least one literature source enabled.");
                                    return;
                                  }
                                  setKeyValue(
                                    "literature.sources",
                                    activeSources.filter((item) => item !== source.id),
                                  );
                                } else {
                                  setKeyValue("literature.sources", [...activeSources, source.id]);
                                }
                              }}
                              className={cn(
                                "flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-65",
                                checked
                                  ? "border-teal-700/45 bg-teal-500/[0.06] dark:border-teal-400/45 dark:bg-teal-400/[0.08]"
                                  : "border-border bg-background hover:bg-muted/30",
                              )}
                            >
                              <span
                                aria-hidden
                                className={cn(
                                  "mt-0.5 grid size-4 shrink-0 place-items-center rounded border transition-colors",
                                  checked
                                    ? "border-teal-700 bg-teal-700 text-white dark:border-teal-400 dark:bg-teal-400 dark:text-slate-950"
                                    : "border-input bg-background",
                                )}
                              >
                                {checked && <Check className="size-3" strokeWidth={3} />}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block font-medium text-foreground text-xs">{source.label}</span>
                                <span className="block text-[11px] text-muted-foreground leading-snug">
                                  {source.detail}
                                </span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {recentYearsSetting && (
                    <div
                      className={cn(
                        "flex flex-wrap items-center justify-between gap-4 px-4 py-3.5 transition-colors sm:flex-nowrap",
                        isKeyDirty("literature.recent_years") && "bg-amber-500/[0.05]",
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <label htmlFor="hsw-cfg-recent-years" className="font-medium text-foreground text-[13px]">
                            {recentYearsSetting.title}
                          </label>
                          {renderOriginAndReset(recentYearsSetting)}
                        </div>
                        <p className="mt-1 text-muted-foreground text-xs leading-relaxed">
                          {activeRecentYears === null
                            ? "Searches include papers from any publication year. Papers cited by DOI are always read."
                            : `Searches return papers published within the last ${activeRecentYears} ${activeRecentYears === 1 ? "year" : "years"}. Cited DOIs are still read.`}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {RECENCY_PRESETS.map((chip) => {
                            const selected = activeRecentYears === chip.value;
                            return (
                              <button
                                key={chip.label}
                                type="button"
                                disabled={!canWrite || saving}
                                onClick={() => {
                                  setTextDrafts((curr) => {
                                    const next = { ...curr };
                                    delete next["literature.recent_years"];
                                    return next;
                                  });
                                  setKeyValue("literature.recent_years", chip.value);
                                }}
                                className={cn(
                                  "cursor-pointer rounded-full border px-2.5 py-0.5 font-medium text-[11px] transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                                  selected
                                    ? "border-foreground bg-foreground text-background"
                                    : "border-border bg-background text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                                )}
                              >
                                {chip.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <Input
                          id="hsw-cfg-recent-years"
                          type="number"
                          min={1}
                          max={1000}
                          step={1}
                          placeholder="Any"
                          value={
                            "literature.recent_years" in textDrafts
                              ? textDrafts["literature.recent_years"]
                              : activeRecentYears === null
                                ? ""
                                : String(activeRecentYears)
                          }
                          disabled={!canWrite || saving}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setTextDrafts((curr) => ({ ...curr, "literature.recent_years": raw }));
                            const parsed = parseNullableCount(raw);
                            if (parsed.ok) {
                              setKeyValue("literature.recent_years", parsed.value);
                            }
                          }}
                          onBlur={() => {
                            const raw = textDrafts["literature.recent_years"];
                            if (raw === undefined) return;
                            const parsed = parseNullableCount(raw);
                            if (!parsed.ok) {
                              toast.error(`${recentYearsSetting.title}: ${parsed.message}`);
                              setTextDrafts((curr) => {
                                const next = { ...curr };
                                delete next["literature.recent_years"];
                                return next;
                              });
                            }
                          }}
                          className={cn(
                            "h-8 w-22 text-right font-mono text-xs tabular-nums",
                            isKeyDirty("literature.recent_years") &&
                              "border-amber-500/60 focus-visible:border-amber-500",
                          )}
                        />
                        <span className="w-12 font-mono text-muted-foreground text-xs">years</span>
                      </div>
                    </div>
                  )}
                </div>
              </section>
            )}
          </>
        )}

        {section === "agent" && (
          <>
            {/* Tier 1: Agent Autonomy Mode */}
            {agentModeSetting && (
              <section aria-label="Agent autonomy mode" className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-foreground text-sm">{agentModeSetting.title}</h3>
                    <p className="text-muted-foreground text-xs">{agentModeSetting.help}</p>
                  </div>
                  {renderOriginAndReset(agentModeSetting)}
                </div>

                <div className="grid gap-2.5 md:grid-cols-3">
                  {AGENT_MODE_CARDS.map((card) => {
                    const selected = activeAgentMode === card.value;
                    return (
                      <button
                        key={card.value}
                        type="button"
                        aria-pressed={selected}
                        disabled={!canWrite || saving}
                        onClick={() => setKeyValue("agent.mode", card.value)}
                        className={cn(
                          "flex cursor-pointer flex-col gap-2 rounded-xl border p-3.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-70",
                          selected
                            ? "border-teal-700/50 bg-teal-500/[0.06] ring-1 ring-teal-700/20 dark:border-teal-400/50 dark:bg-teal-400/[0.08]"
                            : "border-border bg-card hover:border-foreground/25 hover:bg-muted/20",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-foreground text-sm">{card.label}</span>
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 font-medium text-[10.5px]",
                              selected
                                ? "bg-teal-700/15 text-teal-800 dark:bg-teal-400/20 dark:text-teal-200"
                                : "bg-secondary text-muted-foreground",
                            )}
                          >
                            {selected ? "Active" : card.badge}
                          </span>
                        </div>
                        <p className="text-muted-foreground text-xs leading-relaxed">{card.description}</p>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Tier 2: Explanation Style */}
            {explanationSetting && (
              <section aria-label="Explanation detail" className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="flex items-center gap-1.5 font-semibold text-foreground text-sm">
                      <Sparkles className="size-3.5 text-muted-foreground" aria-hidden />
                      {explanationSetting.title}
                    </h3>
                    <p className="text-muted-foreground text-xs">
                      Choose how much rationale and background the agent includes alongside each step.
                    </p>
                  </div>
                  {renderOriginAndReset(explanationSetting)}
                </div>

                <div className="grid gap-2.5 md:grid-cols-3">
                  {EXPLANATION_OPTIONS.map((opt) => {
                    const selected = activeExplanation === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        disabled={!canWrite || saving}
                        onClick={() => setKeyValue("agent.explanation", opt.value)}
                        className={cn(
                          "flex cursor-pointer flex-col gap-1.5 rounded-xl border p-3.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-70",
                          selected
                            ? "border-foreground bg-muted/40 ring-1 ring-foreground/20"
                            : "border-border bg-card hover:border-foreground/25 hover:bg-muted/20",
                        )}
                      >
                        <span className="font-semibold text-foreground text-sm">{opt.label}</span>
                        <span className="text-muted-foreground text-xs leading-relaxed">{opt.description}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Tier 3: Agent & Independent Reviewer Models */}
            {(agentModelSetting ?? agentEffortSetting ?? criticModelSetting ?? criticEffortSetting) && (
              <section aria-label="Models and reasoning effort" className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 font-semibold text-foreground text-sm">
                    <Cpu className="size-3.5 text-muted-foreground" aria-hidden />
                    Models &amp; reasoning effort
                  </h3>
                  <span className="text-muted-foreground text-xs">
                    The reviewer model must differ from the agent model to keep critique independent.
                  </span>
                </div>

                <div className="divide-y overflow-hidden rounded-xl border bg-card">
                  {agentModelSetting && (
                    <div
                      className={cn(
                        "flex flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:flex-nowrap",
                        isKeyDirty("agent.model") && "bg-amber-500/[0.05]",
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-foreground text-[13px]">{agentModelSetting.title}</span>
                          {renderOriginAndReset(agentModelSetting)}
                        </div>
                        <p className="mt-0.5 text-muted-foreground text-xs">{agentModelSetting.help}</p>
                      </div>
                      <Select
                        value={
                          typeof effectiveValue("agent.model") === "string" && effectiveValue("agent.model")
                            ? String(effectiveValue("agent.model"))
                            : "__default__"
                        }
                        onValueChange={(v) => setKeyValue("agent.model", v === "__default__" ? null : v)}
                        disabled={!canWrite || saving || !agentModelSetting.choices?.length}
                      >
                        <SelectTrigger aria-label="Agent model" className="h-8 w-56 bg-background text-xs">
                          <SelectValue placeholder="Platform default" />
                        </SelectTrigger>
                        <SelectContent position="popper" align="end">
                          <SelectGroup>
                            <SelectItem value="__default__">Platform default</SelectItem>
                            {(agentModelSetting.choices ?? []).map((modelName) => (
                              <SelectItem key={modelName} value={modelName}>
                                {modelName}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {agentEffortSetting && (
                    <div
                      className={cn(
                        "flex flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:flex-nowrap",
                        isKeyDirty("agent.effort") && "bg-amber-500/[0.05]",
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-foreground text-[13px]">{agentEffortSetting.title}</span>
                          {renderOriginAndReset(agentEffortSetting)}
                        </div>
                        <p className="mt-0.5 text-muted-foreground text-xs">{agentEffortSetting.help}</p>
                      </div>
                      <Select
                        value={
                          typeof effectiveValue("agent.effort") === "string" && effectiveValue("agent.effort")
                            ? String(effectiveValue("agent.effort"))
                            : "__default__"
                        }
                        onValueChange={(v) => setKeyValue("agent.effort", v === "__default__" ? null : v)}
                        disabled={!canWrite || saving}
                      >
                        <SelectTrigger aria-label="Agent reasoning effort" className="h-8 w-56 bg-background text-xs">
                          <SelectValue placeholder="Platform default" />
                        </SelectTrigger>
                        <SelectContent position="popper" align="end">
                          <SelectGroup>
                            {EFFORT_OPTIONS.map((opt) => (
                              <SelectItem key={opt.value} value={opt.value}>
                                {opt.label}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {criticModelSetting && (
                    <div
                      className={cn(
                        "flex flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:flex-nowrap",
                        isKeyDirty("critic.model") && "bg-amber-500/[0.05]",
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 font-medium text-foreground text-[13px]">
                            <ShieldCheck className="size-3.5 text-muted-foreground" aria-hidden />
                            {criticModelSetting.title}
                          </span>
                          {renderOriginAndReset(criticModelSetting)}
                        </div>
                        <p className="mt-0.5 text-muted-foreground text-xs">{criticModelSetting.help}</p>
                      </div>
                      <Select
                        value={
                          typeof effectiveValue("critic.model") === "string" && effectiveValue("critic.model")
                            ? String(effectiveValue("critic.model"))
                            : "__default__"
                        }
                        onValueChange={(v) => setKeyValue("critic.model", v === "__default__" ? null : v)}
                        disabled={!canWrite || saving || !criticModelSetting.choices?.length}
                      >
                        <SelectTrigger aria-label="Reviewer model" className="h-8 w-56 bg-background text-xs">
                          <SelectValue placeholder="Platform default" />
                        </SelectTrigger>
                        <SelectContent position="popper" align="end">
                          <SelectGroup>
                            <SelectItem value="__default__">Platform default</SelectItem>
                            {(criticModelSetting.choices ?? []).map((modelName) => (
                              <SelectItem key={modelName} value={modelName}>
                                {modelName}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {criticEffortSetting && (
                    <div
                      className={cn(
                        "flex flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:flex-nowrap",
                        isKeyDirty("critic.effort") && "bg-amber-500/[0.05]",
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-foreground text-[13px]">{criticEffortSetting.title}</span>
                          {renderOriginAndReset(criticEffortSetting)}
                        </div>
                        <p className="mt-0.5 text-muted-foreground text-xs">{criticEffortSetting.help}</p>
                      </div>
                      <Select
                        value={
                          typeof effectiveValue("critic.effort") === "string" && effectiveValue("critic.effort")
                            ? String(effectiveValue("critic.effort"))
                            : "__default__"
                        }
                        onValueChange={(v) => setKeyValue("critic.effort", v === "__default__" ? null : v)}
                        disabled={!canWrite || saving}
                      >
                        <SelectTrigger
                          aria-label="Reviewer reasoning effort"
                          className="h-8 w-56 bg-background text-xs"
                        >
                          <SelectValue placeholder="Platform default" />
                        </SelectTrigger>
                        <SelectContent position="popper" align="end">
                          <SelectGroup>
                            {EFFORT_OPTIONS.map((opt) => (
                              <SelectItem key={opt.value} value={opt.value}>
                                {opt.label}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>
              </section>
            )}
          </>
        )}
      </fieldset>

      {/* Change history & rollback */}
      {sectionVersions.length > 0 && (
        <SettingsGroup title={`Change history (${sectionVersions.length})`}>
          {sectionVersions.map((ver, index) => {
            const relevantChanges = Object.entries(ver.changes).filter(([k]) => allowedKeys.has(k));
            const isCurrent = index === 0 && ver.version === configQuery.data?.version;
            return (
              <SettingsRow
                key={ver.version}
                label={`v${ver.version}${isCurrent ? " · Current" : ""}`}
                hint={formatTimestamp(ver.created_at)}
              >
                <div className="flex flex-wrap items-start justify-between gap-3 sm:pt-0.5">
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    {relevantChanges.map(([key, diff]) => (
                      <div key={key} className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="font-medium text-foreground">
                          {settingsByKey.get(key)?.title ?? SETTING_TITLE_FALLBACK[key] ?? key}:
                        </span>
                        <span className="rounded bg-secondary px-1.5 py-px font-mono text-[11px] text-muted-foreground line-through">
                          {formatConfigValue(key, diff.from)}
                        </span>
                        <span className="text-muted-foreground">→</span>
                        <span className="rounded border border-teal-700/25 bg-teal-500/10 px-1.5 py-px font-mono text-[11px] text-teal-800 dark:text-teal-300">
                          {formatConfigValue(key, diff.to)}
                        </span>
                      </div>
                    ))}
                  </div>
                  {canWrite && !isCurrent && (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={saving || rollingBackVersion !== null}
                      onClick={() => void handleRollback(ver.version)}
                      className="shrink-0 whitespace-nowrap"
                    >
                      <RotateCcw data-icon="inline-start" className="size-3" />
                      {rollingBackVersion === ver.version ? "Restoring…" : "Restore"}
                    </Button>
                  )}
                </div>
              </SettingsRow>
            );
          })}
        </SettingsGroup>
      )}

      {/* Sticky bottom SaveBar (matches DSW Quality rules SaveBar) */}
      {isDirty && (
        <div className="fade-in-0 slide-in-from-bottom-2 sticky bottom-4 z-10 flex animate-in flex-wrap items-center justify-between gap-3 rounded-xl border bg-popover p-2.5 shadow-lg duration-200 motion-reduce:animate-none sm:pl-4">
          <p className="shrink-0 font-medium text-sm">
            {dirtyKeys.length} unsaved {dirtyKeys.length === 1 ? "change" : "changes"}
          </p>
          <div className="ml-auto flex items-center gap-1.5">
            <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={handleDiscard}>
              Discard
            </Button>
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </div>
      )}
    </form>
  );
}
