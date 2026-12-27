"use client";

import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { useApiMutation, useApiQuery } from "@/hooks/use-api";
import { workspaceKeys } from "@/lib/api/query-keys";
import {
  fetchWorkspaceSettings,
  type NotificationEventKey,
  type NotificationPreferences,
  type NotificationPreferencesPatch,
} from "@/lib/api/services/fetch-workspace-settings";
import { ApiError } from "@/types/api";

import { WorkspaceSettingsLoading, WorkspaceSettingsReload } from "./workspace-settings-state";

const DESCRIPTIONS: Record<NotificationEventKey, string> = {
  review: "Your run stops and waits for you, a request needs a decision, or you are given a question to design.",
  finished: "Another member ends a run you started, or a study is finished.",
  comments: "A new discussion starts on a research run.",
  members: "Invitations are answered or project membership changes.",
  budget: "Project spending reaches a warning threshold or its limit.",
  integrations: "A connected chat channel cannot receive updates.",
};

interface ProjectEmailControls {
  canManage: boolean;
  pending: boolean;
  supported: (group: NotificationEventKey) => boolean;
  update: (group: NotificationEventKey, enabled: boolean) => void;
}

export function WorkspaceNotifications({
  projectId,
  userId,
  emailControls,
}: {
  projectId: string;
  userId: string;
  emailControls?: ProjectEmailControls;
}) {
  const client = useQueryClient();
  const key = workspaceKeys.preferences(projectId, userId);
  const query = useApiQuery(key, (signal) => fetchWorkspaceSettings.preferences(projectId, signal));
  const mutation = useApiMutation((body: NotificationPreferencesPatch) =>
    fetchWorkspaceSettings.updatePreferences(projectId, body),
  );
  const values = query.data?.data;

  /** Saves one switch as it is flipped, against the version on screen. */
  async function setInApp(event: NotificationPreferences["events"][number], checked: boolean) {
    if (!values || mutation.isPending) return;
    try {
      const result = await mutation.mutateAsync({
        version: values.version,
        events: { [event.key]: { in_app: checked } },
      });
      client.setQueryData(key, result);
      toast.success(`${event.label} notifications ${checked ? "on" : "off"}`);
    } catch (error) {
      // Someone else changed the preferences first: show what is saved now and let the person flip it again.
      if (error instanceof ApiError && error.code === "NOTIFICATION_PREFERENCES_VERSION_CONFLICT") void query.refetch();
    }
  }

  if (!values)
    return query.isPending ? (
      <WorkspaceSettingsLoading />
    ) : (
      <WorkspaceSettingsReload pending={query.isFetching} onReload={() => void query.refetch()} />
    );
  const events = values.events.filter((event) => event.key !== "integrations" && event.key !== "comments");
  return (
    <section className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h2 className="font-semibold text-lg">Notifications</h2>
        <p className="max-w-prose text-muted-foreground text-sm">
          Your in-app choices save as you change them. Email is set for the whole project by a Project Manager.
        </p>
      </div>
      <div className="flex min-w-0 flex-col gap-6">
        <fieldset disabled={mutation.isPending} className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Project updates</CardTitle>
              <CardDescription>
                You always get invitations and notices about losing access, whatever you choose here.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-[minmax(0,1fr)_3rem_4rem] gap-3 border-b pb-3 text-muted-foreground text-xs sm:grid-cols-[minmax(0,1fr)_5rem_6rem]">
                <span>Event</span>
                <span className="text-center">In-app</span>
                <span className="text-center leading-tight">
                  Email
                  <span className="block text-[10px]">whole project</span>
                </span>
              </div>
              <div className="divide-y">
                {events.map((event) => (
                  <div
                    key={event.key}
                    className="grid grid-cols-[minmax(0,1fr)_3rem_4rem] items-center gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_5rem_6rem]"
                  >
                    <div className="flex min-w-0 flex-col gap-1">
                      <p className="font-medium text-sm">{event.label}</p>
                      <p className="text-muted-foreground text-xs">{DESCRIPTIONS[event.key]}</p>
                    </div>
                    <div className="flex justify-center">
                      <Switch
                        aria-label={`${event.label}: in-app${event.supported.in_app ? "" : " (unavailable)"}`}
                        disabled={!event.supported.in_app}
                        checked={event.supported.in_app && event.in_app}
                        onCheckedChange={(checked) => void setInApp(event, checked)}
                      />
                    </div>
                    <div className="flex justify-center">
                      <Switch
                        aria-label={`${event.label}: project email`}
                        disabled={
                          !emailControls?.canManage || emailControls.pending || !emailControls.supported(event.key)
                        }
                        checked={query.data?.data.events.find((item) => item.key === event.key)?.email ?? event.email}
                        onCheckedChange={(checked) => emailControls?.update(event.key, checked)}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </fieldset>
      </div>
      {query.isError && <WorkspaceSettingsReload pending={query.isFetching} onReload={() => void query.refetch()} />}
    </section>
  );
}
