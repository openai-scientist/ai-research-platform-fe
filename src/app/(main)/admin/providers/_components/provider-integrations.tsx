"use client";

import { useEffect, useId, useRef, useState } from "react";

import Image from "next/image";

import { ExternalLink, KeyRound, Plug } from "lucide-react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useApiMutation, useApiQuery } from "@/hooks/use-api";
import { adminKeys } from "@/lib/api/query-keys";
import { fetchAdmin, type IntegrationItem } from "@/lib/api/services/fetch-admin";

import { timeAgo } from "../../../projects/[projectId]/_components/dataset-format";
import { ConnectionCard, ConnectionSection, StatusChip } from "./connection-card";

type IntegrationDefinition = {
  readonly name: string;
  readonly label: string;
  readonly description: string;
  readonly required?: boolean;
  readonly keyLink?: { href: string; label: string };
  /** The service's own logo, from /public/integrations. `fill` logos cover their tile. */
  readonly logo?: { src: string; fill?: boolean };
};

const INTEGRATIONS: IntegrationDefinition[] = [
  {
    name: "typesafe",
    label: "Typesafe",
    description: "Decision provider of the experiment design stage. Accepting hypotheses into that stage needs it.",
    required: true,
    logo: { src: "/integrations/typesafe.png", fill: true },
    keyLink: { href: "https://console.typesafe.ai/keys", label: "Get API key" },
  },
  {
    name: "openalex",
    label: "OpenAlex",
    description: "Literature search. A key raises the daily request limit.",
    logo: { src: "/integrations/openalex.png" },
    keyLink: { href: "https://openalex.org/settings/api", label: "Get API key" },
  },
  {
    name: "semantic_scholar",
    label: "Semantic Scholar",
    description: "Literature search. Without a key, the shared rate limit often turns searches away.",
    logo: { src: "/integrations/semanticscholar.svg" },
    keyLink: { href: "https://www.semanticscholar.org/product/api#api-key-form", label: "Request API key" },
  },
  {
    name: "huggingface",
    label: "Hugging Face",
    description: "Datasets and models the experiment design stage may use.",
    logo: { src: "/integrations/huggingface.svg" },
    keyLink: { href: "https://huggingface.co/settings/tokens", label: "Create access token" },
  },
];

function IntegrationLogo({ logo }: { readonly logo: IntegrationDefinition["logo"] }) {
  if (!logo) {
    return (
      <span
        className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"
        aria-hidden="true"
      >
        <Plug className="size-5" />
      </span>
    );
  }
  // A white tile keeps dark marks readable in dark mode, as the services show them.
  return (
    <span
      className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white ring-1 ring-border"
      aria-hidden="true"
    >
      {logo.fill ? (
        <Image src={logo.src} alt="" fill sizes="40px" className="object-cover" />
      ) : (
        <Image src={logo.src} alt="" width={24} height={24} className="size-6 object-contain" />
      )}
    </span>
  );
}

function IntegrationStatus({
  saved,
  required,
}: {
  readonly saved: IntegrationItem | undefined;
  readonly required?: boolean;
}) {
  if (saved?.unreadable) return <StatusChip tone="warn">Save the key again</StatusChip>;
  if (saved) return <StatusChip tone="ok">Key saved</StatusChip>;
  if (required) return <StatusChip tone="warn">Required · no key</StatusChip>;
  return <StatusChip tone="muted">No key</StatusChip>;
}

/** The editor of one integration's key: add or replace it, or remove it after a confirmation. */
function IntegrationDialog({
  integration,
  saved,
  open,
  onOpenChange,
}: {
  readonly integration: IntegrationDefinition;
  readonly saved: IntegrationItem | undefined;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const { name, label, description, keyLink, required, logo } = integration;
  const id = useId();
  const keyInput = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const [removing, setRemoving] = useState(false);
  const invalidate = [adminKeys.integrations()];
  const save = useApiMutation((key: string) => fetchAdmin.saveIntegration(name, key), invalidate);
  const remove = useApiMutation(() => fetchAdmin.deleteIntegration(name), invalidate);

  useEffect(() => {
    if (!open) setValue("");
  }, [open]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (save.isPending) return;
    if (!value.trim()) {
      toast.error(`Paste the ${label} key.`);
      keyInput.current?.focus();
      return;
    }
    save.mutate(value.trim(), {
      onSuccess: () => {
        onOpenChange(false);
        toast.success(`${label} key saved.`);
      },
    });
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader className="flex-row items-center gap-3 text-left">
            <IntegrationLogo logo={logo} />
            <div className="flex min-w-0 flex-col gap-1">
              <DialogTitle className="flex flex-wrap items-center gap-2">
                {label}
                <IntegrationStatus saved={saved} required={required} />
              </DialogTitle>
              <DialogDescription>{description}</DialogDescription>
            </div>
          </DialogHeader>
          <form id={`${id}-form`} onSubmit={submit} className="flex flex-col gap-3">
            <Field>
              <FieldLabel htmlFor={id}>{saved ? "New API key" : "API key"}</FieldLabel>
              <div className="relative">
                <KeyRound className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  ref={keyInput}
                  id={id}
                  type="password"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  placeholder={saved ? "Paste a key to replace the saved one" : "Paste the API key"}
                  autoComplete="new-password"
                  className="pl-9 font-mono"
                  readOnly={save.isPending}
                />
              </div>
              <FieldDescription>
                Stored encrypted and never shown again.
                {saved?.updated_at && ` The saved key was updated ${timeAgo(saved.updated_at)}.`}
              </FieldDescription>
            </Field>
            {keyLink && (
              <Button asChild variant="link" size="sm" className="h-auto self-start p-0 text-xs">
                <a href={keyLink.href} target="_blank" rel="noopener noreferrer">
                  {keyLink.label}
                  <span className="sr-only"> for {label} (opens in a new tab)</span>
                  <ExternalLink data-icon="inline-end" aria-hidden="true" />
                </a>
              </Button>
            )}
          </form>
          <DialogFooter className="sm:justify-between">
            {saved ? (
              <Button
                type="button"
                variant="ghost"
                className="text-destructive hover:text-destructive"
                disabled={remove.isPending || save.isPending}
                onClick={() => setRemoving(true)}
              >
                Remove key
              </Button>
            ) : (
              <span />
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button type="button" variant="outline" disabled={save.isPending} onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" form={`${id}-form`} disabled={!value.trim() || save.isPending}>
                {save.isPending && <Spinner />}
                {saved ? "Replace key" : "Save key"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={removing} onOpenChange={setRemoving}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove the {label} key?</AlertDialogTitle>
            <AlertDialogDescription>
              {required
                ? "Hypotheses can no longer be accepted into experiment design until a key is saved again."
                : "Runs go on without it."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() =>
                remove.mutate(undefined, {
                  onSuccess: () => {
                    onOpenChange(false);
                    toast.success(`${label} key removed.`);
                  },
                })
              }
            >
              Remove key
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function integrationMeta(integration: IntegrationDefinition, saved: IntegrationItem | undefined) {
  if (saved?.unreadable) return "The saved key can no longer be read.";
  return saved?.updated_at ? `Updated ${timeAgo(saved.updated_at)}` : integration.description;
}

function IntegrationCard({
  integration,
  saved,
}: {
  readonly integration: IntegrationDefinition;
  readonly saved: IntegrationItem | undefined;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ConnectionCard
        mark={<IntegrationLogo logo={integration.logo} />}
        title={integration.label}
        status={<IntegrationStatus saved={saved} required={integration.required} />}
        meta={integrationMeta(integration, saved)}
        actionLabel={`${saved ? "Manage" : "Add"} the ${integration.label} key`}
        onOpen={() => setOpen(true)}
      />
      <IntegrationDialog integration={integration} saved={saved} open={open} onOpenChange={setOpen} />
    </>
  );
}

/** Keys the engines use besides the models (`/admin/integrations`), one card per service. */
export function IntegrationSettings() {
  const { data, isPending } = useApiQuery(
    adminKeys.integrations(),
    async (signal) => (await fetchAdmin.getIntegrations(signal)).data,
  );
  const saved = new Map((data ?? []).map((item) => [item.name, item]));
  const known = new Set(INTEGRATIONS.map((i) => i.name));
  const others: IntegrationDefinition[] = (data ?? [])
    .filter((item) => !known.has(item.name))
    .map((item) => ({ name: item.name, label: item.name, description: "Saved by an earlier setup." }));
  const all = [...INTEGRATIONS, ...others];
  const connected = all.filter((item) => saved.has(item.name) && !saved.get(item.name)?.unreadable).length;

  return (
    <ConnectionSection
      title="Integration keys"
      description="Keys the research engines use besides the models. Stored encrypted and never shown again."
      actions={
        !isPending && (
          <StatusChip
            tone={connected === all.length ? "ok" : "muted"}
          >{`${connected} / ${all.length} connected`}</StatusChip>
        )
      }
    >
      {isPending
        ? ["a", "b", "c", "d"].map((key) => <Skeleton key={key} className="h-[4.5rem] rounded-xl" />)
        : all.map((item) => <IntegrationCard key={item.name} integration={item} saved={saved.get(item.name)} />)}
    </ConnectionSection>
  );
}
