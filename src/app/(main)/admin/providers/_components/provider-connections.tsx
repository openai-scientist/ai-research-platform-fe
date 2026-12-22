"use client";

import { useState } from "react";

import { Bot, ChartColumnBig, Copy, RefreshCw, ScanEye } from "lucide-react";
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
import { EmbeddingConnection, useEmbeddingConnection } from "./embedding-connection";
import {
  deriveModelCardState,
  isModelProfileConfigured,
  type ModelTestOutcome,
  modelProfileVersion,
} from "./model-card-state";
import { ModelCredentials } from "./model-credentials";

const ROLE_ICON = { stage: Bot, review: ScanEye, explore: ChartColumnBig } satisfies Record<ModelRole, typeof Bot>;

async function probe(role: ModelRole, profile: ModelProfile): Promise<ModelTestOutcome> {
  try {
    const { data } = await fetchAdmin.testModel(role, {
      base_url: profile.base_url ?? undefined,
      model: profile.model,
    });
    return { ok: data.ok, latency: data.latency_ms, message: data.message, version: modelProfileVersion(profile) };
  } catch (error) {
    return {
      ok: false,
      latency: null,
      message: error instanceof Error ? error.message : "The connection test failed.",
      version: modelProfileVersion(profile),
    };
  }
}

function ModelCard({
  role,
  profile,
  outcome,
  testing,
}: {
  readonly role: ModelRole;
  readonly profile: ModelProfile | null;
  readonly outcome: ModelTestOutcome | undefined;
  readonly testing: boolean;
}) {
  const [open, setOpen] = useState(false);
  const Icon = ROLE_ICON[role];
  const details = RUN_MODEL_DETAILS[role];
  const view = deriveModelCardState(role, profile, outcome, testing);
  const copy = async () => {
    if (!profile?.base_url) return;
    try {
      await navigator.clipboard.writeText(profile.base_url);
      toast.success(`${details.title} base URL copied.`);
    } catch {
      toast.error("The base URL could not be copied.");
    }
  };

  let dialogHeading = `Configure ${details.title.toLowerCase()}`;
  if (profile) {
    dialogHeading = `Edit ${details.title.toLowerCase()}`;
  } else if (details.optional) {
    dialogHeading = `Set up ${details.title.toLowerCase()}`;
  }

  return (
    <>
      <ConnectionCard
        mark={
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Icon className="size-5" aria-hidden="true" />
          </span>
        }
        title={details.title}
        status={view.chips.map((chip) => {
          const pill = (
            <StatusChip key={chip.label} tone={chip.tone} dot={!chip.spinning}>
              {chip.spinning && <Spinner className="size-3" />}
              {chip.label}
            </StatusChip>
          );
          return chip.tooltip ? (
            <span key={chip.label} title={chip.tooltip}>
              {pill}
            </span>
          ) : (
            pill
          );
        })}
        meta={
          view.meta.kind === "configured" ? (
            <span className="font-mono">
              {view.meta.model}
              {view.meta.host && <span className="font-sans"> · {view.meta.host}</span>}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5">
              <span className="truncate">{view.meta.text}</span>
              {view.meta.ctaLabel && (
                <span className="shrink-0 font-medium text-primary underline-offset-2 group-hover:underline">
                  {view.meta.ctaLabel}
                </span>
              )}
            </span>
          )
        }
        actionLabel={view.actionLabel}
        onOpen={() => setOpen(true)}
      />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogHeader className="flex-row items-center gap-3 text-left">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Icon className="size-5" aria-hidden="true" />
            </span>
            <div className="flex min-w-0 flex-col gap-1">
              <DialogTitle>{dialogHeading}</DialogTitle>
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
          <ModelCredentials role={role} />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The models every run uses, one card per role. A card opens its editor; Test all checks every saved one. */
export function ProviderConnections() {
  const models = useRunModelProfiles();
  const embedding = useEmbeddingConnection();
  const [outcomes, setOutcomes] = useState<Partial<Record<ModelRole, ModelTestOutcome>>>({});
  const [testing, setTesting] = useState<ModelRole[]>([]);
  const targets = RUN_MODEL_ROLES.flatMap((role) => {
    const profile = models.data?.[role];
    return isModelProfileConfigured(profile) ? [{ role, profile }] : [];
  });

  const run = useApiMutation(async (items: { role: ModelRole; profile: ModelProfile }[]) => {
    setTesting(items.map((item) => item.role));
    try {
      const [results, embeddingPassed] = await Promise.all([
        Promise.all(items.map(({ role, profile }) => probe(role, profile))),
        embedding.testSaved(),
      ]);
      setOutcomes((current) => {
        const next = { ...current };
        items.forEach(({ role }, index) => {
          next[role] = results[index];
        });
        return next;
      });
      return { results: items.map(({ role }, index) => ({ role, ...results[index] })), embeddingPassed };
    } finally {
      setTesting([]);
    }
  });

  const testAll = () =>
    run.mutate(targets, {
      onSuccess: ({ results, embeddingPassed }) => {
        const failures = results.filter((result) => !result.ok);
        if (failures.length === 0 && embeddingPassed) {
          toast.success(results.length === 0 ? "Connection passed." : `${results.length + 1} connections passed.`);
        }
        for (const failure of failures) {
          toast.error(failure.message, { description: RUN_MODEL_DETAILS[failure.role].title });
        }
      },
    });

  return (
    <ConnectionSection
      title="Model connections"
      description="Configure models for research, review, Explore and document search."
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={models.isLoading || embedding.query.isLoading || embedding.busy || run.isPending}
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
          return (
            <ModelCard
              key={role}
              role={role}
              profile={profile}
              outcome={outcomes[role]}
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
        ["a", "b", "c"].map((key) => <Skeleton key={key} className="h-[4.5rem] rounded-xl" />)}
      <EmbeddingConnection connection={embedding} />
    </ConnectionSection>
  );
}
