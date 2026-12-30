"use client";

import { useState } from "react";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Network } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { adminKeys } from "@/lib/api/query-keys";
import {
  type EmbeddingChoice,
  type EmbeddingProvider,
  type EmbeddingProviderId,
  type EmbeddingSettings,
  type EmbeddingTestResult,
  fetchAdmin,
} from "@/lib/api/services/fetch-admin";

import { ConnectionCard, StatusChip } from "./connection-card";

/** A model id: Hugging Face's "organisation/name", or a provider's own name. */
const MODEL_ID = /^[A-Za-z0-9][\w.:/-]{0,127}$/;
/** The select's value for a model typed by hand. */
const OTHER_MODEL = "__other__";

/** What each suggested model suits, shown beside its id. */
const MODEL_NOTES: Record<string, string> = {
  "BAAI/bge-small-en-v1.5": "English, recommended",
  "sentence-transformers/all-MiniLM-L6-v2": "English, fastest",
  "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2": "Multilingual, Vietnamese too",
  "intfloat/multilingual-e5-small": "Multilingual, Vietnamese too",
  "text-embedding-3-small": "Multilingual, low cost",
  "text-embedding-3-large": "Multilingual, most accurate",
  "gemini-embedding-001": "Multilingual",
  "jina-embeddings-v3": "Multilingual",
};

export interface EmbeddingDraft {
  provider: EmbeddingProviderId;
  model: string;
  baseUrl: string;
  key: string;
}

export function isModelId(value: string) {
  return MODEL_ID.test(value.trim());
}

export function providerOf(settings: EmbeddingSettings, id: EmbeddingProviderId): EmbeddingProvider | undefined {
  return (settings.providers ?? []).find((provider) => provider.id === id);
}

/** The model documents are embedded with now: the saved one, else the default Papers uses. */
export function currentModel(settings: EmbeddingSettings): string {
  return settings.model ?? settings.default_model ?? "";
}

/** The draft the dialog opens with: the saved choice. */
export function draftOf(settings: EmbeddingSettings): EmbeddingDraft {
  return {
    provider: settings.provider ?? settings.default_provider ?? "huggingface",
    model: currentModel(settings),
    baseUrl: settings.base_url ?? "",
    key: "",
  };
}

/** The draft for another provider: its first suggested model, or none to type. */
export function switchProvider(settings: EmbeddingSettings, id: EmbeddingProviderId): EmbeddingDraft {
  if (id === settings.provider) return draftOf(settings);
  return { provider: id, model: providerOf(settings, id)?.models[0] ?? "", baseUrl: "", key: "" };
}

/** Whether the draft has what its provider needs to be tested. */
export function canTestEmbedding(settings: EmbeddingSettings, draft: EmbeddingDraft) {
  const provider = providerOf(settings, draft.provider);
  if (!provider || !isModelId(draft.model)) return false;
  if (provider.needs_base_url && !/^https?:\/\/\S+$/.test(draft.baseUrl.trim())) return false;
  return !provider.needs_key || provider.key_configured || Boolean(draft.key.trim());
}

/** Whether the draft can be saved: testable, and something changed. */
export function canSaveEmbedding(settings: EmbeddingSettings, draft: EmbeddingDraft) {
  if (!canTestEmbedding(settings, draft)) return false;
  return (
    draft.provider !== settings.provider ||
    draft.model.trim() !== settings.model ||
    (draft.baseUrl.trim() || null) !== (settings.base_url ?? null) ||
    Boolean(draft.key.trim())
  );
}

export function choiceOf(draft: EmbeddingDraft): EmbeddingChoice {
  return {
    provider: draft.provider,
    model: draft.model.trim(),
    base_url: draft.baseUrl.trim() || undefined,
    api_key: draft.key.trim() || undefined,
  };
}

type ActionResult = EmbeddingTestResult & { version: number; provider: EmbeddingProviderId };

export function useEmbeddingConnection() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["admin", "document-embedding"],
    queryFn: ({ signal }) => fetchAdmin.getEmbedding(signal),
    retry: false,
  });
  const action = useMutation({
    mutationFn: async ({
      choice,
      version,
      save,
    }: {
      choice: EmbeddingChoice;
      version: number;
      save: boolean;
    }): Promise<ActionResult> => {
      if (save) {
        const result = await fetchAdmin.saveEmbedding(choice, version);
        await query.refetch();
        // A Hugging Face key is the platform's integration key: its card shows the new one.
        if (choice.api_key && choice.provider === "huggingface")
          await queryClient.invalidateQueries({ queryKey: adminKeys.integrations() });
        toast.success(
          result.reindexing > 0
            ? `Embedding model saved. Reindexing ${result.reindexing} document${result.reindexing === 1 ? "" : "s"}.`
            : "Embedding model saved.",
        );
        return {
          latency_ms: result.latency_ms,
          model: result.model,
          version: result.version,
          provider: choice.provider,
        };
      }
      const result = await fetchAdmin.testEmbedding(choice);
      toast.success(`Test passed · ${result.latency_ms} ms`);
      return { ...result, version, provider: choice.provider };
    },
    onError: (error) => toast.error(error.message || "Embedding test failed."),
  });
  const testSaved = async () => {
    if (!query.data || query.isError) {
      toast.error("Embedding settings unavailable.");
      return false;
    }
    try {
      await action.mutateAsync({ choice: choiceOf(draftOf(query.data)), version: query.data.version, save: false });
      return true;
    } catch {
      return false;
    }
  };
  return { query, action, testSaved, busy: action.isPending };
}

function cardStatus(settings: EmbeddingSettings, verified: boolean) {
  const provider = providerOf(settings, settings.provider);
  const label = provider?.label ?? settings.provider;
  if (provider?.needs_key && !provider.key_configured)
    return {
      tone: "warn" as const,
      label: `${label} · ${provider.key_unreadable ? "Save the key again" : "Key required"}`,
    };
  if (verified) return { tone: "ok" as const, label: `${label} · Tested` };
  return { tone: "muted" as const, label };
}

/** The line under the form; how a test went is told by its toast. */
function statusText(busy: boolean) {
  return busy ? "Testing the connection…" : "The model and key are tested before saving.";
}

function ModelField({
  provider,
  draft,
  dimensions,
  onChange,
}: {
  readonly provider: EmbeddingProvider;
  readonly draft: EmbeddingDraft;
  readonly dimensions: number;
  readonly onChange: (model: string) => void;
}) {
  const [typing, setTyping] = useState(
    provider.models.length > 0 && draft.model !== "" && !provider.models.includes(draft.model),
  );
  const showInput = provider.models.length === 0 || typing;
  const fixedSize = provider.id === "huggingface" || provider.id === "openai_compatible";
  return (
    <div className="space-y-2">
      <label htmlFor="embedding-model" className="block font-medium text-sm">
        Model
      </label>
      {provider.models.length > 0 && (
        <Select
          value={typing ? OTHER_MODEL : draft.model || undefined}
          onValueChange={(value) => {
            setTyping(value === OTHER_MODEL);
            onChange(value === OTHER_MODEL ? "" : value);
          }}
        >
          <SelectTrigger id="embedding-model" className="w-full">
            <SelectValue placeholder="Choose a model" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {provider.models.map((item) => (
                <SelectItem key={item} value={item}>
                  <span className="font-mono text-xs">{item}</span>
                  {MODEL_NOTES[item] && <span className="text-muted-foreground text-xs"> · {MODEL_NOTES[item]}</span>}
                </SelectItem>
              ))}
              <SelectItem value={OTHER_MODEL}>Another model…</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
      )}
      {showInput && (
        <Input
          id={provider.models.length > 0 ? "embedding-model-other" : "embedding-model"}
          aria-label="Model id"
          autoComplete="off"
          spellCheck={false}
          className="font-mono"
          placeholder={provider.id === "huggingface" ? "organisation/model" : "model name"}
          value={draft.model}
          aria-invalid={draft.model.trim() !== "" && !isModelId(draft.model)}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      <p className="text-muted-foreground text-xs">
        {fixedSize
          ? `The model must give ${dimensions} dimensions; the test checks it.`
          : `${provider.label} is asked for ${dimensions}-dimension vectors.`}
      </p>
    </div>
  );
}

function KeyField({
  provider,
  value,
  onChange,
}: {
  readonly provider: EmbeddingProvider;
  readonly value: string;
  readonly onChange: (key: string) => void;
}) {
  return (
    <div className="space-y-2">
      <label htmlFor="embedding-key" className="block font-medium text-sm">
        {provider.label} key
        {!provider.needs_key && <span className="font-normal text-muted-foreground"> · optional</span>}
        {provider.key_configured && provider.key_updated_at && (
          <span className="font-normal text-muted-foreground">
            {" "}
            · saved {new Date(provider.key_updated_at).toLocaleDateString("en-US", { dateStyle: "medium" })}
          </span>
        )}
      </label>
      <Input
        id="embedding-key"
        type="password"
        autoComplete="off"
        spellCheck={false}
        placeholder={provider.key_configured ? "Leave empty to keep the saved key" : "Paste a key"}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {provider.key_unreadable && (
        <p className="text-muted-foreground text-xs">The saved key can no longer be read. Paste it again.</p>
      )}
      {(provider.shared_key || provider.key_link) && (
        <p className="text-muted-foreground text-xs">
          {provider.shared_key && "The platform's Hugging Face integration key; research runs use it too. "}
          {provider.key_link && (
            <a className="underline underline-offset-2" href={provider.key_link} target="_blank" rel="noreferrer">
              Get a key
            </a>
          )}
        </p>
      )}
    </div>
  );
}

export function EmbeddingConnection({
  connection,
}: {
  readonly connection: ReturnType<typeof useEmbeddingConnection>;
}) {
  const { query, action, busy } = connection;
  const [open, setOpen] = useState(false);
  const [version, setVersion] = useState<number>();
  const [draft, setDraft] = useState<EmbeddingDraft>();
  const settings = query.isError ? undefined : query.data;
  const verified = Boolean(
    settings &&
      action.data &&
      action.data.version === settings.version &&
      action.data.provider === settings.provider &&
      action.data.model === currentModel(settings),
  );
  const status = settings ? cardStatus(settings, verified) : undefined;
  const provider = settings && draft ? providerOf(settings, draft.provider) : undefined;
  const fresh = settings !== undefined && version === settings.version;
  // A first save also reindexes what the earlier local embedding indexed.
  const changed =
    settings !== undefined &&
    draft !== undefined &&
    (draft.provider !== settings.provider || draft.model.trim() !== settings.model);
  const update = (next: EmbeddingDraft) => {
    action.reset();
    setDraft(next);
  };
  const run = (save: boolean) => {
    if (!settings || !draft) return;
    action.mutate(
      { choice: choiceOf(draft), version: settings.version, save },
      { onSuccess: () => save && setOpen(false) },
    );
  };
  const reset = (next: EmbeddingSettings | undefined) => {
    action.reset();
    setVersion(next?.version);
    setDraft(next ? draftOf(next) : undefined);
  };
  return (
    <>
      <ConnectionCard
        mark={
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Network className="size-5" aria-hidden />
          </span>
        }
        title="Embedding model"
        actionLabel="Configure embedding model"
        status={
          status ? (
            <StatusChip tone={status.tone}>{status.label}</StatusChip>
          ) : (
            <StatusChip tone={query.isFetching ? "muted" : "warn"}>
              {query.isFetching ? "Loading…" : "Unavailable"}
            </StatusChip>
          )
        }
        meta={
          settings ? (
            <span className="font-mono">
              {currentModel(settings)} · {settings.dimensions}d
            </span>
          ) : (
            "Document search"
          )
        }
        onOpen={() => {
          reset(settings);
          setOpen(true);
        }}
      />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Embedding model</DialogTitle>
            <DialogDescription>
              Documents and search questions are embedded on the provider chosen here. Changing it reindexes the
              documents indexed with another one.
            </DialogDescription>
          </DialogHeader>
          {settings && draft && provider && fresh ? (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (canSaveEmbedding(settings, draft)) run(true);
              }}
            >
              <fieldset disabled={busy} className="space-y-4">
                <div className="space-y-2">
                  <label htmlFor="embedding-provider" className="block font-medium text-sm">
                    Provider
                  </label>
                  <Select
                    value={draft.provider}
                    onValueChange={(value) => update(switchProvider(settings, value as EmbeddingProviderId))}
                  >
                    <SelectTrigger id="embedding-provider" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {settings.providers.map((item) => (
                          <SelectItem key={item.id} value={item.id}>
                            {item.label}
                            {item.key_configured && <span className="text-muted-foreground text-xs"> · key saved</span>}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
                <ModelField
                  key={draft.provider}
                  provider={provider}
                  draft={draft}
                  dimensions={settings.dimensions}
                  onChange={(model) => update({ ...draft, model })}
                />
                {provider.needs_base_url && (
                  <div className="space-y-2">
                    <label htmlFor="embedding-base-url" className="block font-medium text-sm">
                      Base URL
                    </label>
                    <Input
                      id="embedding-base-url"
                      type="url"
                      autoComplete="off"
                      spellCheck={false}
                      className="font-mono"
                      placeholder="http://ollama:11434/v1"
                      value={draft.baseUrl}
                      onChange={(event) => update({ ...draft, baseUrl: event.target.value })}
                    />
                    <p className="text-muted-foreground text-xs">An endpoint that serves the OpenAI /embeddings API.</p>
                  </div>
                )}
                <KeyField provider={provider} value={draft.key} onChange={(key) => update({ ...draft, key })} />
              </fieldset>
              {changed && (
                <p className="rounded-lg bg-muted px-3 py-2 text-xs">
                  Saving reindexes every document indexed with another model. Until then they cannot be searched.
                </p>
              )}
              <div role="status" className="text-muted-foreground text-sm">
                {statusText(busy)}
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || !canTestEmbedding(settings, draft)}
                  onClick={() => run(false)}
                >
                  Test
                </Button>
                <Button type="submit" disabled={busy || !canSaveEmbedding(settings, draft)}>
                  Test and save
                </Button>
              </DialogFooter>
            </form>
          ) : (
            <>
              <p className="text-sm">
                {settings
                  ? "Settings changed. Reload the current selection."
                  : "Check that Management and Papers support embedding configuration."}
              </p>
              <Button disabled={query.isFetching} onClick={async () => reset((await query.refetch()).data)}>
                Reload settings
              </Button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
