"use client";

import { useMemo, useState } from "react";

import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useApiMutation, useApiQuery } from "@/hooks/use-api";
import { adminKeys } from "@/lib/api/query-keys";
import { fetchAdmin } from "@/lib/api/services/fetch-admin";

import { useUnsavedWarning } from "../../../projects/[projectId]/_components/settings-panel";
import {
  type FormValues,
  isDirty,
  mergeForSave,
  problemOf,
  type SettingsScope,
  toForm,
} from "./platform-settings-model";

/**
 * The platform settings for one screen. Settings edits who may sign up and Models & Providers edits the credit rate,
 * but the API takes the whole object, so a save reads the settings again and changes only this screen's field. Both
 * screens share one query, so a save on either refreshes the other.
 */
export function usePlatformSettings(scope: SettingsScope) {
  const client = useQueryClient();
  const query = useApiQuery(adminKeys.settings(), (signal) => fetchAdmin.getSettings(signal));
  const save = useApiMutation(
    async (form: FormValues) => {
      const latest = await fetchAdmin.getSettings();
      return fetchAdmin.saveSettings(mergeForSave(latest.data, form, scope));
    },
    [adminKeys.settings()],
  );
  const saved = useMemo(() => (query.data ? toForm(query.data.data) : null), [query.data]);
  const [draft, setDraft] = useState<FormValues | null>(null);

  const form = draft ?? saved;
  const dirty = Boolean(saved && draft && isDirty(draft, saved, scope));
  const problem = form ? problemOf(form, scope) : null;
  useUnsavedWarning(dirty);

  return {
    query,
    form,
    saved,
    dirty,
    problem,
    pending: save.isPending,
    edit: (change: Partial<FormValues>) => {
      if (form) setDraft({ ...form, ...change });
    },
    discard: () => setDraft(null),
    /** Saves the draft, or says why it can't be saved. Returns false when nothing was sent. */
    save: (onSaved?: () => void) => {
      if (!form || !dirty) return false;
      if (problem) {
        toast.error(problem, { id: "platform-settings" });
        return false;
      }
      save.mutate(form, {
        onSuccess: (response) => {
          client.setQueryData(adminKeys.settings(), response);
          setDraft(null);
          toast.success("Platform settings saved.");
          onSaved?.();
        },
      });
      return true;
    },
  };
}
