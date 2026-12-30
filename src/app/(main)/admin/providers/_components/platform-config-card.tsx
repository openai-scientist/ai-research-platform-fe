"use client";

import type { ReactNode } from "react";

import { Info } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import {
  ConfigHistory,
  ConfigSaveBar,
} from "../../../projects/[projectId]/workspaces/_components/config-settings-shared";
import { useConfigDrafts } from "../../../projects/[projectId]/workspaces/_components/use-config-drafts";
import { firstInvalidNumber, formatPlatformValue } from "./platform-config-model";

export type PlatformDrafts = ReturnType<typeof useConfigDrafts>;

/**
 * Full-width stacked settings section for the Admin Agent defaults tab, matching the Connections tab heading
 * rhythm: heading + info tooltip on top, controls spanning the full width below.
 */
export function AdminSettingSection({
  title,
  description,
  children,
}: {
  readonly title: string;
  readonly description: string;
  readonly children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-3">
      <div className="flex items-center gap-1.5">
        <h2 className="font-heading font-medium text-lg">{title}</h2>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={`About ${title}`}
              className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Info className="size-3.5" aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" align="start" className="max-w-xs leading-relaxed">
            {description}
          </TooltipContent>
        </Tooltip>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/**
 * One policy group of the Platform's configuration: its own form and save bar, rendered inline in the
 * full-width two-column layout. Nothing shows when the answer holds none of its settings. `includes` must be stable.
 */
export function PlatformConfigCard({
  title,
  description,
  includes,
  children,
}: {
  readonly title: string;
  readonly description: string;
  readonly includes: (key: string) => boolean;
  readonly children: (config: PlatformDrafts) => ReactNode;
}) {
  const config = useConfigDrafts({ projectId: null, workspaceId: null, includes, canWrite: true });
  const { configQuery, settingsByKey } = config;

  if (configQuery.isPending) {
    return (
      <div className="flex flex-col gap-3">
        <Skeleton className="h-6 w-44" />
        <Skeleton className="h-36 w-full rounded-xl" />
      </div>
    );
  }
  if (settingsByKey.size === 0) return null;

  return (
    <AdminSettingSection title={title} description={description}>
      <form
        noValidate
        className="flex min-w-0 flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void config.save(() => firstInvalidNumber(config.textDrafts, settingsByKey));
        }}
      >
        <fieldset disabled={config.saving} className="flex min-w-0 flex-col gap-4">
          {children(config)}
        </fieldset>
        <ConfigSaveBar count={config.dirtyKeys.length} saving={config.saving} onDiscard={config.discard} />
      </form>
    </AdminSettingSection>
  );
}

/** The versions that changed this section's settings. A restore brings back the whole version. */
export function PlatformHistory({ config, includes }: { config: PlatformDrafts; includes: (key: string) => boolean }) {
  if (config.versions.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <ConfigHistory
        versions={config.versions}
        headVersion={config.configQuery.data?.version}
        includes={includes}
        labelOf={(key) => config.settingsByKey.get(key)?.title ?? key}
        format={(_, value) => formatPlatformValue(value)}
        canWrite
        saving={config.saving}
        rollingBackVersion={config.rollingBackVersion}
        onRollback={(version) => void config.rollback(version)}
      />
      <p className="px-1 text-muted-foreground text-xs">
        Restoring a version brings back every Platform setting saved in it, not only the ones listed here.
      </p>
    </div>
  );
}
