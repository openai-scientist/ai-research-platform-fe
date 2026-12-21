"use client";

import { useEffect, useRef, useState } from "react";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { cn } from "cn";
import { Archive } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useRestoreProjectMutation } from "@/hooks/use-projects-query";
import type { ProjectItem } from "@/lib/api/services/fetch-project";
import { ProjectRole, ProjectStatus } from "@/types/enums";

import { WorkspaceConfigSettings } from "../workspaces/_components/workspace-config-settings";
import { MembersSection } from "./members-section";
import { ProjectEmailSettings } from "./project-email-settings";
import { SettingsApiProvider, useProjectSettings, wireField } from "./settings-api";
import { fieldSupported, openTab, tabVisible } from "./settings-capabilities";
import { SettingsAccess, SettingsData, SettingsReview } from "./settings-extra";
import { ChoiceRow, useDraft } from "./settings-kit";
import { SettingsDangerZone, StatusRow } from "./settings-lifecycle";
import {
  CharacterCount,
  SaveBar,
  SettingsGroup,
  SettingsHeading,
  SettingsRow,
  TagInput,
  useUnsavedWarning,
} from "./settings-panel";
import { FieldSupportProvider } from "./settings-support";
import { SettingsRuns } from "./settings-system";
import { WorkspaceActivity } from "./workspace-activity";
import { WorkspaceSpending } from "./workspace-spending";
import { perform, type WorkspaceProps } from "./workspace-ui";

const GROUPS: { label: string; tabs: { id: string; label: string }[] }[] = [
  {
    label: "Project",
    tabs: [
      { id: "general", label: "General" },
      { id: "access", label: "Members & access" },
    ],
  },
  {
    label: "Research",
    tabs: [
      { id: "runs", label: "Research runs" },
      { id: "models", label: "AI agents" },
      { id: "literature", label: "Literature & questions" },
      { id: "review", label: "Review & publishing" },
    ],
  },
  {
    label: "Data",
    tabs: [{ id: "data", label: "Data & storage" }],
  },
  {
    label: "Workspace",
    tabs: [
      { id: "spending", label: "Spending" },
      { id: "notifications", label: "Notifications" },
      { id: "activity", label: "Activity" },
    ],
  },
  { label: "", tabs: [{ id: "danger", label: "Danger zone" }] },
];
const TABS = GROUPS.flatMap((group) => group.tabs);
type Tab = string;

const sameTags = (a: string[], b: string[]) => a.length === b.length && a.every((tag, index) => tag === b[index]);

/** Everything that describes the project, edited and saved together. */
/** Every IANA time zone the browser knows, with the saved one first kept even if the list lacks it. */
function timeZoneOptions(current: string) {
  const zones = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  const list = zones.includes(current) ? zones : [current, ...zones];
  return list.map((zone) => ({ value: zone, label: zone.replaceAll("_", " ") }));
}

function GeneralTab({ project, readOnly }: { project: ProjectItem; readOnly: boolean }) {
  const settings = useProjectSettings();
  const initial = {
    name: project.name,
    description: project.description ?? "",
    objective: project.objective ?? "",
    domain: project.domain ?? "",
    tags: project.tags,
  };
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const [objective, setObjective] = useState(initial.objective);
  const [domain, setDomain] = useState(initial.domain);
  const [tags, setTags] = useState(initial.tags);
  const dirty =
    name.trim() !== initial.name ||
    description.trim() !== initial.description.trim() ||
    objective.trim() !== initial.objective.trim() ||
    domain.trim() !== initial.domain.trim() ||
    !sameTags(tags, initial.tags);
  const prefs = useDraft("general", { language: "en", timezone: "Asia/Ho_Chi_Minh" });
  useUnsavedWarning(dirty);

  const discard = () => {
    prefs.discard();
    setName(initial.name);
    setDescription(initial.description);
    setObjective(initial.objective);
    setDomain(initial.domain);
    setTags(initial.tags);
  };

  return (
    <fieldset disabled={settings.pending} className="flex min-w-0 flex-col gap-6">
      <SettingsHeading title="General" />
      <form
        id="settings-general"
        noValidate
        className="flex flex-col gap-6"
        onSubmit={async (event) => {
          event.preventDefault();
          const trimmed = name.trim();
          if (trimmed.length < 2) return void toast.error("The project name needs at least 2 characters.");
          if (trimmed.length > 160) return void toast.error("The project name can be up to 160 characters.");
          if (description.length > 5000) return void toast.error("The description can be up to 5,000 characters.");
          if (objective.length > 10000) return void toast.error("The objective can be up to 10,000 characters.");
          if (domain.trim().length > 160) return void toast.error("The domain can be up to 160 characters.");
          const data = {
            name: trimmed,
            description: description.trim() || null,
            objective: objective.trim() || null,
            domain: domain.trim() || null,
            tags,
          };
          if (dirty && !(await settings.updateProject(data))) return;
          if (!(await prefs.save())) return;
          toast.success("Project settings saved");
          setName(trimmed);
          setDescription(description.trim());
          setObjective(objective.trim());
          setDomain(domain.trim());
        }}
      >
        <SettingsGroup>
          <SettingsRow label="Name" htmlFor="settings-name">
            <Input
              id="settings-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={readOnly}
              autoComplete="off"
            />
            <CharacterCount length={name.length} max={160} />
          </SettingsRow>
          <SettingsRow label="Description" htmlFor="settings-description">
            <Textarea
              id="settings-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              disabled={readOnly}
              placeholder="What is this project about?"
              className="min-h-20"
            />
            <CharacterCount length={description.length} max={5000} />
          </SettingsRow>
        </SettingsGroup>
        <SettingsGroup title="Research">
          <SettingsRow
            label="Objective"
            htmlFor="settings-objective"
            hint="The question the project sets out to answer."
          >
            <Textarea
              id="settings-objective"
              value={objective}
              onChange={(event) => setObjective(event.target.value)}
              disabled={readOnly}
              placeholder="e.g. Which store and weather factors drive weekly demand for fresh produce?"
              className="min-h-20"
            />
            <CharacterCount length={objective.length} max={10000} />
          </SettingsRow>
          <SettingsRow label="Domain" htmlFor="settings-domain">
            <Input
              id="settings-domain"
              value={domain}
              onChange={(event) => setDomain(event.target.value)}
              disabled={readOnly}
              placeholder="e.g. Retail forecasting"
            />
          </SettingsRow>
          <SettingsRow label="Tags" htmlFor="settings-tags" hint="Up to 20.">
            <TagInput id="settings-tags" value={tags} onChange={setTags} disabled={readOnly} />
          </SettingsRow>
        </SettingsGroup>
      </form>
      <SettingsGroup title="Language and time">
        <ChoiceRow
          id="settings-language"
          field="language"
          label="Language"
          hint="Every agent of a run answers and writes in this language."
          value={prefs.values.language}
          onChange={prefs.set("language")}
          disabled={readOnly}
          wide
          options={[
            { value: "en", label: "English" },
            { value: "vi", label: "Vietnamese" },
          ]}
        />
        <ChoiceRow
          id="settings-timezone"
          field="timezone"
          label="Time zone"
          hint="Dates in the project, and the day the monthly budget resets."
          value={prefs.values.timezone}
          onChange={prefs.set("timezone")}
          disabled={readOnly}
          wide
          options={timeZoneOptions(prefs.values.timezone)}
        />
      </SettingsGroup>
      <SettingsGroup title="About">
        <StatusRow project={project} />
        <SettingsRow label="Created">
          <p className="text-muted-foreground text-sm sm:pt-1.5">
            {new Date(project.created_at).toLocaleDateString("en-US", {
              month: "long",
              day: "numeric",
              year: "numeric",
            })}
          </p>
        </SettingsRow>
      </SettingsGroup>
      <SaveBar dirty={dirty || prefs.dirty} pending={settings.pending} form="settings-general" onDiscard={discard} />
    </fieldset>
  );
}

function ArchivedNotice() {
  const settings = useProjectSettings();
  const restore = useRestoreProjectMutation();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card py-2.5 pr-2.5 pl-4">
      <p className="flex items-center gap-2.5 text-sm">
        <Archive className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        This project is archived and read only.
      </p>
      <Button
        variant="outline"
        size="sm"
        disabled={restore.isPending}
        onClick={() => void perform(() => restore.mutateAsync(settings.project.id), "Project restored")}
      >
        Restore
      </Button>
    </div>
  );
}

function TabLink({ id, label, active }: { id: Tab; label: string; active: boolean }) {
  const danger = id === "danger";
  return (
    <Link
      href={`?tab=${id}`}
      scroll={false}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-8 shrink-0 items-center whitespace-nowrap rounded-md px-2.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        active && "bg-sidebar-accent font-medium",
        !active && "hover:bg-sidebar-accent/60",
        danger && "text-destructive",
        !danger && active && "text-sidebar-accent-foreground",
        !danger && !active && "text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
    </Link>
  );
}

function SettingsContent({ workspace }: { workspace: WorkspaceProps }) {
  const { project, snapshot } = useProjectSettings();
  const archived = project.status === ProjectStatus.Archived;
  // The project's own time zone once the Platform applies it; until then the day starts where the reader is.
  const activityTimezone = snapshot.capabilities["general.timezone"]?.supported
    ? String(snapshot.sections.general.timezone ?? "UTC")
    : Intl.DateTimeFormat().resolvedOptions().timeZone;
  const requested = useSearchParams().get("tab");
  // A tab made only of settings the Platform does not apply yet is left out, and its link opens General.
  const groups = GROUPS.map((group) => ({
    ...group,
    tabs: group.tabs.filter((item) => tabVisible(snapshot.capabilities, item.id)),
  })).filter((group) => group.tabs.length > 0);
  const tab: Tab =
    openTab(
      snapshot.capabilities,
      requested,
      TABS.map((item) => item.id),
    ) ?? "general";
  const row = useRef<HTMLUListElement>(null);
  // Keep the open tab in view in the phone's scrolling row.
  useEffect(() => {
    const list = row.current;
    const link = list?.querySelector<HTMLElement>(`a[href="?tab=${tab}"]`);
    if (list && link && list.scrollWidth > list.clientWidth)
      list.scrollTo({
        left: link.offsetLeft - 16,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      });
  }, [tab]);

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="grid gap-6 lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-10">
        <nav aria-label="Settings" className="min-w-0">
          <ul ref={row} className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:hidden">
            {groups
              .flatMap((group) => group.tabs)
              .map((item) => (
                <li key={item.id}>
                  <TabLink id={item.id} label={item.label} active={tab === item.id} />
                </li>
              ))}
          </ul>
          <div className="sticky top-[calc(var(--dashboard-header-height)+1.5rem)] hidden flex-col gap-5 lg:flex">
            {groups.map((group) => (
              <div
                key={group.label || "danger"}
                className={cn("flex flex-col gap-0.5", !group.label && "border-t pt-5")}
              >
                {group.label && (
                  <p className="px-2.5 pb-1 font-semibold text-foreground text-xs uppercase tracking-wide">
                    {group.label}
                  </p>
                )}
                <ul className="flex flex-col gap-0.5">
                  {group.tabs.map((item) => (
                    <li key={item.id}>
                      <TabLink id={item.id} label={item.label} active={tab === item.id} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </nav>
        <div
          key={tab}
          className="@container/settings fade-in-0 flex min-w-0 max-w-5xl animate-in flex-col gap-6 duration-200 motion-reduce:animate-none"
        >
          {archived && <ArchivedNotice />}
          {tab === "general" && (
            <FieldSupportProvider
              value={(field) => fieldSupported(snapshot.capabilities, "general", wireField("general", field))}
            >
              <GeneralTab project={project} readOnly={archived} />
            </FieldSupportProvider>
          )}
          {tab === "access" && (
            <MembersSection
              {...workspace}
              canManage={workspace.canManage && !archived}
              header={<SettingsHeading title="Members & access" />}
              accessPanel={<SettingsAccess projectId={project.id} readOnly={archived} embedded />}
            />
          )}
          {tab === "runs" && <SettingsRuns readOnly={archived} />}
          {(tab === "models" || tab === "literature") && (
            <div className="flex flex-col gap-4">
              <SettingsHeading title={tab === "models" ? "AI agents" : "Literature & questions"} />
              <p className="-mt-2 text-muted-foreground text-sm">
                {tab === "models"
                  ? "How the agents of every workspace in this project work. A workspace can set its own value; an open run keeps what it started with."
                  : "How the Hypothesis stage searches and reads the literature. A workspace can set its own value; an open run keeps what it started with."}
              </p>
              <WorkspaceConfigSettings
                projectId={project.id}
                workspaceId={null}
                section={tab === "models" ? "agent" : "research"}
                canWrite={!archived}
              />
            </div>
          )}
          {tab === "review" && <SettingsReview readOnly={archived} />}
          {tab === "data" && <SettingsData readOnly={archived} />}
          {tab === "spending" && (
            <WorkspaceSpending
              key={project.id}
              projectId={project.id}
              timezone={activityTimezone}
              readOnly={archived}
            />
          )}
          {tab === "notifications" && (
            <ProjectEmailSettings
              key={`${project.id}:${workspace.userId}`}
              userId={workspace.userId}
              readOnly={archived}
            />
          )}
          {tab === "activity" && (
            <WorkspaceActivity key={project.id} projectId={project.id} timezone={activityTimezone} />
          )}
          {tab === "danger" && <SettingsDangerZone project={project} userId={workspace.userId} />}
        </div>
      </div>
    </div>
  );
}

export function SettingsSection(workspace: WorkspaceProps) {
  const { project, userId } = workspace;
  if (project.my_role !== ProjectRole.ProjectManager) return null;
  return (
    <SettingsApiProvider key={`${project.id}:${userId}`} project={project}>
      <SettingsContent workspace={workspace} />
    </SettingsApiProvider>
  );
}
