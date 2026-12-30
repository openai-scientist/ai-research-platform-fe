"use client";

import { RotateCcw } from "lucide-react";

import { SettingsGroup, SettingsRow } from "@/app/(main)/projects/[projectId]/_components/settings-panel";
import { Button } from "@/components/ui/button";
import type { ConfigurationSetting, ConfigurationVersion } from "@/lib/api/services/workspace-configuration";

/** Where a value falls back to once it is reset where it was set. */
const RESET_TO: Record<string, string> = { workspace: "project", project: "platform", platform: "default" };

function formatOriginLabel(origin: string): string {
  if (origin === "workspace") return "Workspace";
  if (origin === "project") return "Project";
  if (origin === "platform") return "Platform";
  return "Default";
}

const dateFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function formatTimestamp(iso: string): string {
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? iso : dateFmt.format(parsed);
}

/** When a setting takes effect, where its value comes from, and the way back. */
export function ConfigOriginAndReset({
  setting,
  modified,
  willUnset,
  canWrite,
  saving,
  onReset,
}: {
  setting: ConfigurationSetting;
  modified: boolean;
  willUnset: boolean;
  canWrite: boolean;
  saving: boolean;
  onReset: (key: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {setting.applies === "now" ? (
        <span className="rounded bg-teal-500/10 px-1.5 py-px font-medium text-[10.5px] text-teal-800 dark:text-teal-300">
          Takes effect now
        </span>
      ) : (
        <span className="rounded bg-secondary px-1.5 py-px font-medium text-[10.5px] text-muted-foreground">
          {setting.applies === "design" ? "Next design" : "Next run"}
        </span>
      )}
      <span className="rounded border border-border/80 bg-background px-1.5 py-px font-mono text-[10px] text-muted-foreground">
        {willUnset
          ? `Reset → ${formatOriginLabel(RESET_TO[setting.origin] ?? "default")}`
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
          onClick={() => onReset(setting.key)}
          className="cursor-pointer font-medium text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:cursor-not-allowed disabled:opacity-50"
        >
          Reset
        </button>
      )}
    </div>
  );
}

export function ConfigHistory({
  versions,
  headVersion,
  includes,
  labelOf,
  format,
  canWrite,
  saving,
  rollingBackVersion,
  onRollback,
}: {
  versions: readonly ConfigurationVersion[];
  headVersion: number | undefined;
  includes: (key: string) => boolean;
  labelOf: (key: string) => string;
  format: (key: string, value: unknown) => string;
  canWrite: boolean;
  saving: boolean;
  rollingBackVersion: number | null;
  onRollback: (version: number) => void;
}) {
  if (versions.length === 0) return null;
  return (
    <SettingsGroup title={`Change history (${versions.length})`}>
      {versions.map((ver, index) => {
        const relevantChanges = Object.entries(ver.changes).filter(([key]) => includes(key));
        const isCurrent = index === 0 && ver.version === headVersion;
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
                    <span className="font-medium text-foreground">{labelOf(key)}:</span>
                    <span className="break-words rounded bg-secondary px-1.5 py-px font-mono text-[11px] text-muted-foreground line-through">
                      {format(key, diff.from)}
                    </span>
                    <span className="text-muted-foreground">→</span>
                    <span className="break-words rounded border border-teal-700/25 bg-teal-500/10 px-1.5 py-px font-mono text-[11px] text-teal-800 dark:text-teal-300">
                      {format(key, diff.to)}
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
                  onClick={() => onRollback(ver.version)}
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
  );
}

/** Rises from the bottom while a form has changes; its button submits the form around it. */
export function ConfigSaveBar({ count, saving, onDiscard }: { count: number; saving: boolean; onDiscard: () => void }) {
  if (count === 0) return null;
  return (
    <div className="fade-in-0 slide-in-from-bottom-2 sticky bottom-4 z-10 flex animate-in flex-wrap items-center justify-between gap-3 rounded-xl border bg-popover p-2.5 shadow-lg duration-200 motion-reduce:animate-none sm:pl-4">
      <p className="shrink-0 font-medium text-sm">
        {count} unsaved {count === 1 ? "change" : "changes"}
      </p>
      <div className="ml-auto flex items-center gap-1.5">
        <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onDiscard}>
          Discard
        </Button>
        <Button type="submit" size="sm" disabled={saving}>
          {saving ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </div>
  );
}
