"use client";

import { Switch } from "@/components/ui/switch";
import { useApiQuery } from "@/hooks/use-api";
import { workspaceKeys } from "@/lib/api/query-keys";
import { fetchWorkspaceSettings } from "@/lib/api/services/fetch-workspace-settings";
import { groupedDigits, wholeNumber } from "@/lib/number-text";

import { useProjectSettings } from "./settings-api";
import { ChoiceRow, DraftTab, NumberRow, SwitchRow, TextRow, useDraft } from "./settings-kit";
import { SettingsGroup } from "./settings-panel";

const AT_LIMIT_HINTS: Record<string, string> = {
  stop: "No new run or step can start until next month or a higher limit. A step already running finishes.",
  pause: "The saved pause policy currently acts as stop. Select a supported option to replace it.",
  notify: "Managers get a notification and the work goes on, up to the ceiling. There it stops.",
};

/** How many tokens the project may use in a month, under the ceiling an administrator set, with an early warning. */
export function SettingsSpending({ readOnly }: { readOnly: boolean }) {
  const { project, snapshot } = useProjectSettings();
  const allowance = useApiQuery(workspaceKeys.allowance(project.id), (signal) =>
    fetchWorkspaceSettings.allowance(project.id, signal),
  );
  const ceiling = allowance.data?.token_ceiling;
  const unsupported = (field: string) => readOnly || !snapshot.capabilities[`spending.${field}`]?.supported;
  const draft = useDraft("spending", {
    tokenLimit: "100000000",
    warnAt: "80",
    atLimit: "stop",
    billingEmail: "",
  });
  const { values: v, set } = draft;

  return (
    <DraftTab
      id="spending"
      title="Spending"
      what="the spending limit"
      dirty={draft.dirty}
      onDiscard={draft.discard}
      onSave={draft.save}
      validate={() => {
        if (!wholeNumber(String(v.tokenLimit))) return "Enter the monthly token limit as a whole number above 0.";
        if (ceiling && Number(v.tokenLimit) > ceiling)
          return `The limit can be at most ${ceiling.toLocaleString("en-US")} tokens a month.`;
        if (v.billingEmail && !/^\S+@\S+\.\S+$/.test(v.billingEmail)) return "Enter a valid billing email.";
      }}
    >
      <SettingsGroup title="Monthly limit">
        <NumberRow
          id="spending-limit"
          field="tokenLimit"
          label="Limit"
          unit="tokens per month"
          hint={
            <>
              {wholeNumber(String(v.tokenLimit)) !== null && `${groupedDigits(String(v.tokenLimit))} tokens. `}
              {ceiling && `At most ${ceiling.toLocaleString("en-US")}, the ceiling an administrator set. `}
              It starts again on the 1st.
            </>
          }
          value={String(v.tokenLimit)}
          onChange={set("tokenLimit")}
          disabled={unsupported("token_limit")}
        />
        <ChoiceRow
          id="spending-warn"
          field="warnAt"
          label="Warn at"
          value={v.warnAt}
          onChange={set("warnAt")}
          disabled={unsupported("warn_at")}
          options={["50", "75", "80", "90"].map((percent) => ({
            value: percent,
            label: `${percent}% of the limit`,
          }))}
        />
        <ChoiceRow
          id="spending-at-limit"
          field="atLimit"
          label="At the limit"
          value={v.atLimit}
          onChange={set("atLimit")}
          disabled={unsupported("at_limit")}
          hint={AT_LIMIT_HINTS[v.atLimit]}
          wide
          options={[
            { value: "stop", label: "Stop new work at the limit" },
            ...(v.atLimit === "pause"
              ? [{ value: "pause", label: "Legacy pause (acts as stop)", disabled: true }]
              : []),
            { value: "notify", label: "Only notify managers" },
          ]}
        />
      </SettingsGroup>
      <SettingsGroup title="Billing">
        <TextRow
          id="spending-email"
          field="billingEmail"
          label="Billing contact"
          hint="Billing email delivery is not available yet. Budget alerts are sent in-app to active Project Managers."
          type="email"
          value={v.billingEmail}
          onChange={set("billingEmail")}
          placeholder="finance@example.com"
          disabled={unsupported("billing_email")}
        />
      </SettingsGroup>
    </DraftTab>
  );
}

const EVENTS = [
  { key: "decision", title: "A run needs a decision" },
  { key: "finished", title: "A run finishes or fails" },
  { key: "comments", title: "New comments on a run" },
  { key: "mentions", title: "Someone mentions you" },
  { key: "approved", title: "A paper is approved" },
  { key: "imports", title: "A data import finishes" },
  { key: "spending", title: "Spending reaches the warning" },
  { key: "members", title: "Member changes" },
] as const;

type EventKey = (typeof EVENTS)[number]["key"];

const CHANNELS: Record<EventKey, { app: boolean; email: boolean }> = {
  decision: { app: true, email: true },
  finished: { app: true, email: false },
  comments: { app: true, email: false },
  mentions: { app: true, email: true },
  approved: { app: true, email: false },
  imports: { app: true, email: false },
  spending: { app: true, email: true },
  members: { app: true, email: false },
};

/** Which project events reach you, and where. Every member picks their own. */
export function SettingsNotifications() {
  const draft = useDraft("notifications", { channels: CHANNELS, digest: "off", quiet: false });
  const { values: v, set } = draft;
  const toggle = (key: EventKey, channel: "app" | "email", on: boolean) =>
    set("channels")({ ...v.channels, [key]: { ...v.channels[key], [channel]: on } });

  return (
    <DraftTab
      id="notifications"
      title="Notifications"
      what="notification choices"
      dirty={draft.dirty}
      onDiscard={draft.discard}
      onSave={draft.save}
    >
      <SettingsGroup title="Only for you">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-muted-foreground text-xs">
              <th scope="col" className="py-2.5 pl-4 text-left font-normal sm:pl-5">
                Event
              </th>
              <th scope="col" className="w-16 py-2.5 text-center font-normal sm:w-20">
                In app
              </th>
              <th scope="col" className="w-16 py-2.5 pr-3 text-center font-normal sm:w-20">
                Email
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {EVENTS.map((event) => (
              <tr key={event.key}>
                <th scope="row" className="py-3.5 pl-5 text-left font-medium">
                  {event.title}
                </th>
                {(["app", "email"] as const).map((channel) => (
                  <td key={channel} className={channel === "email" ? "pr-3 text-center" : "text-center"}>
                    <Switch
                      checked={v.channels[event.key][channel]}
                      onCheckedChange={(on) => toggle(event.key, channel, on)}
                      aria-label={`${event.title}: ${channel === "app" ? "in app" : "email"}`}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </SettingsGroup>
      <SettingsGroup title="Delivery">
        <ChoiceRow
          id="notifications-digest"
          label="Email digest"
          hint="Bundle the emails above into one."
          value={v.digest}
          onChange={set("digest")}
          options={[
            { value: "off", label: "Send right away" },
            { value: "daily", label: "Once a day" },
            { value: "weekly", label: "Once a week" },
          ]}
        />
        <SwitchRow
          id="notifications-quiet"
          label="Quiet hours"
          hint="No emails between 10 PM and 8 AM in the project's time zone."
          checked={v.quiet}
          onChange={set("quiet")}
        />
      </SettingsGroup>
    </DraftTab>
  );
}
