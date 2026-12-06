"use client";

import { useState } from "react";

import { Bot, Copy, RefreshCw, ScanEye } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useApiMutation } from "@/hooks/use-api";
import { fetchAdmin, type ModelProfile, type ModelRole } from "@/lib/api/services/fetch-admin";

import { timeAgo } from "../../../projects/[projectId]/_components/dataset-format";
import { ModelForm, RUN_MODEL_DETAILS, RUN_MODEL_ROLES, useRunModelProfiles } from "../../_components/run-models";
import { ConnectionCard, ConnectionSection, StatusChip } from "./connection-card";
import { hostOf } from "./provider-data";

type TestOutcome = { ok: boolean; latency: number | null; message: string; version: string };

const ROLE_ICON = { stage: Bot, review: ScanEye } satisfies Record<ModelRole, typeof Bot>;

/** A test result belongs to the profile it ran against; a later save makes it stale. */
const versionOf = (profile: ModelProfile) => `${profile.base_url}\n${profile.model}\n${profile.updated_at}`;

async function probe(role: ModelRole, profile: ModelProfile): Promise<TestOutcome> {
  try {
    const { data } = await fetchAdmin.testModel(role, {
      base_url: profile.base_url ?? undefined,
      model: profile.model,
    });
    return { ok: data.ok, latency: data.latency_ms, message: data.message, version: versionOf(profile) };
  } catch (error) {
    return {
      ok: false,
      latency: null,
      message: error instanceof Error ? error.message : "The connection test failed.",
      version: versionOf(profile),
    };
  }
}

function ModelStatus({
  profile,
  outcome,
  testing,
}: {
  readonly profile: ModelProfile | null;
  readonly outcome: TestOutcome | undefined;
  readonly testing: boolean;
}) {
  if (!profile?.base_url || !profile.model) return <StatusChip tone="warn">Not configured</StatusChip>;
  return (
    <>
      {profile.has_api_key ? <StatusChip tone="ok">Key saved</StatusChip> : <StatusChip tone="warn">No key</StatusChip>}
      {testing && (
        <StatusChip tone="muted" dot={false}>
          <Spinner className="size-3" />
          Testing
        </StatusChip>
      )}
      {!testing && outcome && (
        <span title={outcome.ok ? undefined : outcome.message}>
          <StatusChip tone={outcome.ok ? "ok" : "error"}>
            {outcome.ok ? `Connected${outcome.latency === null ? "" : ` · ${outcome.latency} ms`}` : "Test failed"}
          </StatusChip>
        </span>
      )}
    </>
  );
}

function ModelCard({
  role,
  profile,
  outcome,
  testing,
}: {
  readonly role: ModelRole;
  readonly profile: ModelProfile | null;
  readonly outcome: TestOutcome | undefined;
  readonly testing: boolean;
}) {
  const [open, setOpen] = useState(false);
  const Icon = ROLE_ICON[role];
  const details = RUN_MODEL_DETAILS[role];
  const copy = async () => {
    if (!profile?.base_url) return;
    try {
      await navigator.clipboard.writeText(profile.base_url);
      toast.success(`${details.title} base URL copied.`);
    } catch {
      toast.error("The base URL could not be copied.");
    }
  };

  return (
    <>
      <ConnectionCard
        mark={
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Icon className="size-5" aria-hidden="true" />
          </span>
        }
        title={details.title}
        status={<ModelStatus profile={profile} outcome={outcome} testing={testing} />}
        meta={
          profile?.model ? (
            <span className="font-mono">
              {profile.model}
              {profile.base_url && <span className="font-sans"> · {hostOf(profile.base_url)}</span>}
            </span>
          ) : (
            "Runs cannot start until it is saved."
          )
        }
        actionLabel={`${profile ? "Edit" : "Configure"} the ${details.title.toLowerCase()}`}
        onOpen={() => setOpen(true)}
      />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader className="flex-row items-center gap-3 text-left">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Icon className="size-5" aria-hidden="true" />
            </span>
            <div className="flex min-w-0 flex-col gap-1">
              <DialogTitle>
                {profile ? `Edit ${details.title.toLowerCase()}` : `Configure ${details.title.toLowerCase()}`}
              </DialogTitle>
              <DialogDescription>{details.description}</DialogDescription>
            </div>
          </DialogHeader>
          {profile?.base_url && (
            <div className="flex min-w-0 items-center gap-2 rounded-lg bg-muted/50 px-3 py-2">
              <span className="shrink-0 font-medium text-[0.6875rem] text-muted-foreground uppercase tracking-wide">
                Saved
              </span>
              <code className="min-w-0 flex-1 truncate font-mono text-xs">{profile.base_url}</code>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Copy the ${details.title.toLowerCase()} base URL`}
                onClick={() => void copy()}
              >
                <Copy />
              </Button>
              {profile.updated_at && (
                <span className="hidden shrink-0 text-muted-foreground text-xs sm:inline">
                  {timeAgo(profile.updated_at)}
                </span>
              )}
            </div>
          )}
          <ModelForm role={role} profile={profile} onSaved={() => setOpen(false)} onCancel={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The models every run uses, one card per role. A card opens its editor; Test all checks every saved one. */
export function ProviderConnections() {
  const models = useRunModelProfiles();
  const [outcomes, setOutcomes] = useState<Partial<Record<ModelRole, TestOutcome>>>({});
  const [testing, setTesting] = useState<ModelRole[]>([]);
  const targets = RUN_MODEL_ROLES.flatMap((role) => {
    const profile = models.data?.[role];
    return profile?.base_url && profile.model ? [{ role, profile }] : [];
  });

  const run = useApiMutation(async (items: { role: ModelRole; profile: ModelProfile }[]) => {
    setTesting(items.map((item) => item.role));
    try {
      const results = await Promise.all(items.map(({ role, profile }) => probe(role, profile)));
      setOutcomes((current) => {
        const next = { ...current };
        items.forEach(({ role }, index) => {
          next[role] = results[index];
        });
        return next;
      });
      return items.map(({ role }, index) => ({ role, ...results[index] }));
    } finally {
      setTesting([]);
    }
  });

  const testAll = () =>
    run.mutate(targets, {
      onSuccess: (results) => {
        const failures = results.filter((result) => !result.ok);
        if (failures.length === 0) {
          toast.success(results.length === 1 ? "Connection passed." : `${results.length} connections passed.`);
        }
        for (const failure of failures) {
          toast.error(failure.message, { description: RUN_MODEL_DETAILS[failure.role].title });
        }
      },
    });

  return (
    <ConnectionSection
      title="Model connections"
      description="The OpenAI-compatible provider and model each role calls through the gateway."
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={targets.length === 0 || run.isPending}
          onClick={testAll}
        >
          {run.isPending ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
          Test all
        </Button>
      }
    >
      {models.data &&
        RUN_MODEL_ROLES.map((role) => {
          const profile = models.data[role];
          const outcome = outcomes[role];
          return (
            <ModelCard
              key={role}
              role={role}
              profile={profile}
              outcome={profile && outcome?.version === versionOf(profile) ? outcome : undefined}
              testing={testing.includes(role)}
            />
          );
        })}
      {!models.data && models.isError && (
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={models.isFetching}
            onClick={() => void models.refetch()}
          >
            Retry loading model connections
          </Button>
        </div>
      )}
      {!models.data &&
        !models.isError &&
        ["a", "b"].map((key) => <Skeleton key={key} className="h-[4.5rem] rounded-xl" />)}
    </ConnectionSection>
  );
}
