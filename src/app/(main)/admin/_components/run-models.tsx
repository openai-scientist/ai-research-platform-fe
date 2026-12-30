"use client";

import { useId, useState } from "react";

import { Check, CircleAlert, KeyRound, PlugZap } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { useApiMutation, useApiQuery } from "@/hooks/use-api";
import { adminKeys } from "@/lib/api/query-keys";
import {
  fetchAdmin,
  type ModelProfile,
  type ModelRole,
  type ModelTestResult,
  type SaveModelRequest,
  type TestModelRequest,
} from "@/lib/api/services/fetch-admin";

import { timeAgo } from "../../projects/[projectId]/_components/dataset-format";

export const RUN_MODEL_ROLES = ["stage", "review", "explore"] as const;

export const RUN_MODEL_DETAILS: Record<ModelRole, { title: string; description: string; optional?: boolean }> = {
  stage: {
    title: "Stage model",
    description: "Does the research: the goal, the searches, the cards, the debate and the hypotheses.",
  },
  review: {
    title: "Review model",
    description:
      "Reviews what the stage model wrote, before the researcher sees it. It must differ from the stage model.",
  },
  explore: {
    title: "Explore model",
    description:
      "Data Formulator in Explore and the workspace answers. Separate key so exploring never uses the research stages' limits.",
    optional: true,
  },
};

export function KeyState({ saved, required }: { readonly saved: boolean; readonly required?: boolean }) {
  if (saved)
    return (
      <Badge
        variant="outline"
        className="gap-1 border-transparent bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
      >
        <Check />
        Key saved
      </Badge>
    );
  return (
    <Badge
      variant="outline"
      className={
        required
          ? "gap-1 border-transparent bg-amber-500/10 text-amber-800 dark:text-amber-300"
          : "border-transparent bg-muted text-muted-foreground"
      }
    >
      {required && <CircleAlert />}
      No key
    </Badge>
  );
}

const EFFORTS = [
  { value: "default", label: "Provider default" },
  { value: "minimal", label: "Minimal" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
] as const;

/** The effort a profile saves in `extra`, or "default" when it names none the form knows. */
function savedEffort(profile: ModelProfile | null): string {
  const value = profile?.extra.reasoning_effort;
  return EFFORTS.some((e) => e.value === value) ? String(value) : "default";
}

/** Edits one role's connection, in the model dialog of Models & Providers. */
export function ModelForm({
  role,
  profile,
  onSaved,
  onCancel,
}: {
  readonly role: ModelRole;
  readonly profile: ModelProfile | null;
  readonly onSaved?: () => void;
  readonly onCancel?: () => void;
}) {
  const id = useId();
  const [baseUrl, setBaseUrl] = useState(profile?.base_url ?? "");
  const [model, setModel] = useState(profile?.model ?? "");
  const [apiKey, setApiKey] = useState("");
  const [effort, setEffort] = useState(savedEffort(profile));
  const save = useApiMutation((body: SaveModelRequest) => fetchAdmin.saveModel(role, body), [adminKeys.models()]);
  const test = useApiMutation((body: TestModelRequest) => fetchAdmin.testModel(role, body));
  /** The last test that reached the model, for the values it was run with. */
  const [passed, setPassed] = useState<{ result: ModelTestResult; values: string } | null>(null);
  const values = `${baseUrl.trim()}\n${model.trim()}\n${apiKey.trim()}`;
  const changed =
    baseUrl.trim() !== (profile?.base_url ?? "") ||
    model.trim() !== (profile?.model ?? "") ||
    apiKey.trim() !== "" ||
    effort !== savedEffort(profile);

  /** The form's values, or null after saying in a toast what is missing. */
  const filled = () => {
    const url = baseUrl.trim();
    if (!url) {
      toast.error("Enter the base URL.");
      return null;
    }
    if (!/^https?:\/\/\S+$/.test(url)) {
      toast.error("Enter the base URL as http:// or https://.");
      return null;
    }
    if (!model.trim()) {
      toast.error("Enter the model name.");
      return null;
    }
    return { base_url: url, model: model.trim(), ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}) };
  };

  const check = () => {
    const body = filled();
    if (!body) return;
    test.mutate(body, {
      onSuccess: ({ data: result }) => {
        if (!result.ok) {
          setPassed(null);
          toast.error(result.message);
          return;
        }
        setPassed({ result, values });
        toast.success(`${result.message} It took ${result.latency_ms} ms.`);
      },
    });
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const body = filled();
    if (!body) return;
    // The saved settings go back with the form, so saving keeps the timeout and other settings.
    const { reasoning_effort: _, ...kept } = profile?.extra ?? {};
    save.mutate(
      {
        provider: "openai_compatible",
        base_url: body.base_url,
        model: body.model,
        ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
        extra: effort === "default" ? kept : { ...kept, reasoning_effort: effort },
      },
      {
        onSuccess: () => {
          setApiKey("");
          toast.success(`${RUN_MODEL_DETAILS[role].title} saved.`);
          onSaved?.();
        },
      },
    );
  };

  let footerStatus = "Not configured. Runs cannot start.";
  if (profile) {
    footerStatus = `Updated ${timeAgo(profile.updated_at)}`;
  } else if (RUN_MODEL_DETAILS[role].optional) {
    footerStatus = "Not set. Uses the Stage model until saved.";
  }

  return (
    <form onSubmit={submit} className="flex h-full flex-col gap-4">
      <FieldGroup className="grid gap-4 md:grid-cols-2">
        <Field className="md:col-span-2">
          <FieldLabel htmlFor={`${id}-url`}>Base URL</FieldLabel>
          <Input
            id={`${id}-url`}
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://api.example.com/v1"
            autoComplete="off"
            inputMode="url"
          />
          <FieldDescription>The OpenAI-compatible endpoint the engines call, usually ending in /v1.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-model`}>Model</FieldLabel>
          <Input
            id={`${id}-model`}
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="gpt-5"
            autoComplete="off"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-effort`}>Reasoning effort</FieldLabel>
          <Select value={effort} onValueChange={setEffort}>
            <SelectTrigger id={`${id}-effort`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {EFFORTS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <FieldDescription>How long a reasoning model thinks before it answers. Lower is faster.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-key`}>API key</FieldLabel>
          <div className="relative">
            <KeyRound className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id={`${id}-key`}
              type="password"
              className="pl-9"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={profile?.has_api_key ? "Saved. Paste a new key to replace it" : "Paste the provider's key"}
              autoComplete="new-password"
            />
          </div>
          <FieldDescription>Stored encrypted. It is never shown again, only replaced.</FieldDescription>
        </Field>
      </FieldGroup>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
        {passed?.values === values ? (
          <span className="flex items-center gap-1.5 text-emerald-700 text-xs dark:text-emerald-300">
            <Check className="size-3.5" />
            Connected · {passed.result.latency_ms} ms
          </span>
        ) : (
          <span className="text-muted-foreground text-xs">{footerStatus}</span>
        )}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {onCancel && (
            <Button type="button" size="sm" variant="ghost" onClick={onCancel} disabled={save.isPending}>
              Cancel
            </Button>
          )}
          <Button type="button" size="sm" variant="outline" onClick={check} disabled={test.isPending}>
            {test.isPending ? <Spinner /> : <PlugZap />}
            Test connection
          </Button>
          <Button type="submit" size="sm" disabled={!changed || save.isPending}>
            {save.isPending && <Spinner />}
            Save {role} model
          </Button>
        </div>
      </div>
    </form>
  );
}

export function useRunModelProfiles() {
  return useApiQuery(adminKeys.models(), async (signal) => (await fetchAdmin.getModels(signal)).data);
}
