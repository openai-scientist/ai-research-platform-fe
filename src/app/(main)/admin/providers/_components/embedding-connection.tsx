"use client";

import { useState } from "react";

import { useMutation, useQuery } from "@tanstack/react-query";
import { Network } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { type EmbeddingProvider, type EmbeddingSettings, fetchAdmin } from "@/lib/api/services/fetch-admin";

import { ConnectionCard, StatusChip } from "./connection-card";

export function useEmbeddingConnection() {
  const query = useQuery({
    queryKey: ["admin", "document-embedding"],
    queryFn: ({ signal }) => fetchAdmin.getEmbedding(signal),
    retry: false,
  });
  const action = useMutation({
    mutationFn: async ({
      provider,
      version,
      save,
    }: {
      provider: EmbeddingProvider;
      version: number;
      save: boolean;
    }) => {
      if (save) {
        const result = await fetchAdmin.saveEmbedding(provider, version);
        await query.refetch();
        toast.success("Embedding model saved.");
        return result;
      }
      return { ...(await fetchAdmin.testEmbedding(provider)), provider, version };
    },
    onError: (error) => toast.error(error.message || "Embedding test failed."),
  });
  const testSaved = async () => {
    if (!query.data || query.isError) {
      toast.error("Embedding settings unavailable.");
      return false;
    }
    try {
      await action.mutateAsync({ ...query.data, save: false });
      return true;
    } catch {
      return false;
    }
  };
  const key = useMutation({
    mutationFn: async (apiKey: string | null) => {
      if (apiKey === null) {
        await fetchAdmin.deleteGeminiKey();
        toast.success("Gemini key removed.");
      } else {
        await fetchAdmin.saveGeminiKey(apiKey);
        toast.success("Gemini key tested and saved.");
      }
      await query.refetch();
    },
    onError: (error) => toast.error(error.message || "The Gemini key did not work."),
  });
  return { query, action, key, testSaved, busy: action.isPending || key.isPending };
}

function GeminiKey({
  settings,
  connection,
}: {
  readonly settings: EmbeddingSettings;
  readonly connection: ReturnType<typeof useEmbeddingConnection>;
}) {
  const { key, busy } = connection;
  const [value, setValue] = useState("");
  if (settings.gemini_key_source === "env") {
    return (
      <p className="mt-2 text-muted-foreground text-xs">
        The key is set with PAPERS_GEMINI_API_KEY on the Papers service. Remove it there to manage the key here.
      </p>
    );
  }
  const saved = settings.gemini_key_source === "admin";
  const idleLabel = saved ? "Replace" : "Save key";
  return (
    <form
      className="mt-2 space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (value.trim()) key.mutate(value.trim(), { onSuccess: () => setValue("") });
      }}
    >
      <label htmlFor="gemini-key" className="block font-medium text-xs">
        Gemini API key
        {saved && settings.gemini_key_updated_at && (
          <span className="font-normal text-muted-foreground">
            {" "}
            · saved {new Date(settings.gemini_key_updated_at).toLocaleDateString()}
          </span>
        )}
      </label>
      <div className="flex gap-2">
        <Input
          id="gemini-key"
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={saved ? "Enter a new key to replace the saved one" : "Paste a key from Google AI Studio"}
          value={value}
          disabled={busy}
          onChange={(event) => setValue(event.target.value)}
        />
        <Button type="submit" size="sm" disabled={busy || !value.trim()}>
          {key.isPending && key.variables !== null ? "Testing…" : idleLabel}
        </Button>
        {saved && (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => key.mutate(null)}>
            Remove
          </Button>
        )}
      </div>
      <p className="text-muted-foreground text-xs">The key is tested before it is saved, and stored encrypted.</p>
    </form>
  );
}

export function embeddingAvailable(settings: EmbeddingSettings, provider: EmbeddingProvider) {
  return provider === "local" || settings.gemini_configured;
}

export function EmbeddingConnection({
  connection,
}: {
  readonly connection: ReturnType<typeof useEmbeddingConnection>;
}) {
  const { query, action, busy } = connection;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<EmbeddingSettings>();
  const settings = query.isError ? undefined : query.data;
  const verified =
    action.data && action.data.version === settings?.version && action.data.provider === settings?.provider;
  const unavailable = settings && !embeddingAvailable(settings, settings.provider);
  const canRun =
    draft && settings && draft.version === settings.version && embeddingAvailable(settings, draft.provider) && !busy;
  const result = action.data;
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
          settings ? (
            <StatusChip tone={unavailable ? "warn" : verified ? "ok" : "muted"}>
              {settings.provider === "local" ? "Local" : "Gemini"}
              {unavailable ? " · Key required" : verified ? " · Tested" : ""}
            </StatusChip>
          ) : (
            <StatusChip tone={query.isFetching ? "muted" : "warn"}>
              {query.isFetching ? "Loading…" : "Unavailable"}
            </StatusChip>
          )
        }
        meta={
          settings ? (
            <span className="font-mono">
              {settings.models[settings.provider]} · {settings.dimensions}d
            </span>
          ) : (
            "Document search"
          )
        }
        onOpen={() => {
          setDraft(settings);
          setOpen(true);
        }}
      />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Embedding model</DialogTitle>
            <DialogDescription>
              New and reindexed documents use this model. Existing documents keep their original model for search.
            </DialogDescription>
          </DialogHeader>
          {draft && settings && settings.version === draft.version ? (
            <>
              <fieldset disabled={busy} className="space-y-2">
                <legend className="mb-2 font-medium text-sm">Provider · {settings.dimensions} dimensions</legend>
                {(["local", "gemini"] as const).map((provider) => (
                  <div
                    key={provider}
                    className="rounded-xl border p-3 text-sm has-checked:border-primary has-checked:bg-muted/50"
                  >
                    <label className="flex items-start gap-3">
                      <input
                        type="radio"
                        name="embedding"
                        className="mt-1 accent-primary"
                        checked={draft.provider === provider}
                        disabled={!embeddingAvailable(settings, provider)}
                        onChange={() => {
                          action.reset();
                          setDraft({ ...draft, provider });
                        }}
                      />
                      <span>
                        <strong>{provider === "local" ? "Local" : "Google Gemini"}</strong> ·{" "}
                        {settings.models[provider]}
                        <span className="mt-1 block text-muted-foreground">
                          {provider === "local"
                            ? "Processes documents and queries on this server."
                            : "Sends document text and search queries to Google."}
                        </span>
                        {provider === "gemini" && !settings.gemini_configured && (
                          <span className="mt-1 block">Save a Gemini API key below to enable Gemini.</span>
                        )}
                      </span>
                    </label>
                    {provider === "gemini" && (
                      <div className="pl-7">
                        <GeminiKey settings={settings} connection={connection} />
                      </div>
                    )}
                  </div>
                ))}
              </fieldset>
              <div role="status" className="text-muted-foreground text-sm">
                {busy
                  ? "Testing connection…"
                  : action.isError
                    ? action.error.message
                    : result && result.provider === draft.provider && result.version === draft.version
                      ? `Test passed · ${result.latency_ms} ms`
                      : "The connection is tested before saving."}
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="outline" disabled={!canRun} onClick={() => action.mutate({ ...draft, save: false })}>
                  Test
                </Button>
                <Button
                  disabled={!canRun || draft.provider === settings.provider}
                  onClick={() => action.mutate({ ...draft, save: true }, { onSuccess: () => setOpen(false) })}
                >
                  Test and save
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm">
                {settings
                  ? "Settings changed. Reload the current selection."
                  : "Check that Management and Papers support embedding configuration."}
              </p>
              <Button disabled={query.isFetching} onClick={async () => setDraft((await query.refetch()).data)}>
                Reload settings
              </Button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
