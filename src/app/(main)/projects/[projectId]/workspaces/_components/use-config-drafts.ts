"use client";

import { useCallback, useMemo, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useUnsavedWarning } from "@/app/(main)/projects/[projectId]/_components/settings-panel";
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

import { buildConfigChanges, type ConfigDrafts, UNSET_SENTINEL, valuesEqual } from "./config-drafts-model";

function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record;
  const next = { ...record };
  delete next[key];
  return next;
}

/**
 * The unsaved choices of one part of a scope's configuration, with saving, resetting, restoring a version and the
 * 409 answer to a stale one. `includes` must be a stable function: it picks the settings this part edits.
 */
export function useConfigDrafts({
  projectId,
  workspaceId,
  includes,
  canWrite,
}: {
  projectId: string | null;
  workspaceId: string | null;
  includes: (key: string) => boolean;
  canWrite: boolean;
}) {
  const queryClient = useQueryClient();
  const configQuery = useWorkspaceConfigQuery(projectId, workspaceId, true);
  const versionsQuery = useWorkspaceConfigVersionsQuery(projectId, workspaceId, true);

  const [drafts, setDrafts] = useState<ConfigDrafts>({});
  const [textDrafts, setTextDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [rollingBackVersion, setRollingBackVersion] = useState<number | null>(null);

  const settingsByKey = useMemo(() => {
    const map = new Map<string, ConfigurationSetting>();
    for (const item of configQuery.data?.settings ?? []) {
      if (includes(item.key)) map.set(item.key, item);
    }
    return map;
  }, [includes, configQuery.data?.settings]);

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

  const setKeyValue = useCallback(
    (key: string, nextValue: unknown) => {
      const setting = settingsByKey.get(key);
      setDrafts((current) => {
        if (setting && valuesEqual(nextValue, setting.value)) return withoutKey(current, key);
        return { ...current, [key]: nextValue };
      });
    },
    [settingsByKey],
  );

  /** Forgets what was typed or chosen for one setting: the saved value shows again. */
  const dropDraft = useCallback((key: string) => {
    setDrafts((current) => withoutKey(current, key));
    setTextDrafts((current) => withoutKey(current, key));
  }, []);

  const markKeyReset = useCallback(
    (key: string) => {
      const setting = settingsByKey.get(key);
      if (!setting) return;
      setTextDrafts((current) => withoutKey(current, key));
      if (!setting.set_here) {
        setDrafts((current) => withoutKey(current, key));
        return;
      }
      setDrafts((current) => ({ ...current, [key]: UNSET_SENTINEL }));
    },
    [settingsByKey],
  );

  const discard = () => {
    setDrafts({});
    setTextDrafts({});
  };

  const reload = () => invalidateWorkspaceConfig(queryClient, projectId, workspaceId);

  /** `validate` answers why the drafts cannot be saved, or null when they can. */
  const save = async (validate?: () => string | null) => {
    if (!canWrite || saving || !configQuery.data) return;
    const invalid = validate?.();
    if (invalid) {
      toast.error(invalid);
      return;
    }
    if (!isDirty) return;
    const changes = buildConfigChanges(dirtyKeys, drafts);

    setSaving(true);
    try {
      await workspaceConfigurationApi.patch(projectId, workspaceId, {
        version: configQuery.data.version,
        ...changes,
      });
      discard();
      await reload();
      const count = dirtyKeys.length;
      toast.success("Settings saved", {
        description: `${count} ${count === 1 ? "setting" : "settings"} updated.`,
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) await reload();
      toast.error(error instanceof ApiError && error.message ? error.message : "Could not save the settings.");
    } finally {
      setSaving(false);
    }
  };

  const rollback = async (targetVersion: number) => {
    if (!canWrite || saving || rollingBackVersion !== null || !configQuery.data) return;
    setRollingBackVersion(targetVersion);
    try {
      await workspaceConfigurationApi.rollback(projectId, workspaceId, {
        version: configQuery.data.version,
        to_version: targetVersion,
      });
      discard();
      await reload();
      toast.success(`Restored settings to v${targetVersion}`);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) await reload();
      toast.error(error instanceof ApiError && error.message ? error.message : "Could not restore settings version.");
    } finally {
      setRollingBackVersion(null);
    }
  };

  /** The versions that changed a setting of this part, newest first. */
  const versions = useMemo<ConfigurationVersion[]>(() => {
    const all = versionsQuery.data ?? [];
    return all.filter((ver) => Object.keys(ver.changes).some(includes));
  }, [includes, versionsQuery.data]);

  return {
    configQuery,
    settingsByKey,
    drafts,
    setDrafts,
    textDrafts,
    setTextDrafts,
    effectiveValue,
    isKeyDirty,
    dirtyKeys,
    isDirty,
    setKeyValue,
    dropDraft,
    markKeyReset,
    discard,
    save,
    saving,
    rollback,
    rollingBackVersion,
    versions,
  };
}
