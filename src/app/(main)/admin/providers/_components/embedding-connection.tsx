"use client";

import { useState } from "react";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Network } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { adminKeys } from "@/lib/api/query-keys";
import { type EmbeddingSettings, type EmbeddingTestResult, fetchAdmin } from "@/lib/api/services/fetch-admin";

import { ConnectionCard, StatusChip } from "./connection-card";

/** A Hugging Face model id: "organisation/name". */
const MODEL_ID = /^[A-Za-z0-9][\w.-]{0,95}\/[\w.-]{1,96}$/;

export function isModelId(value: string) {
  return MODEL_ID.test(value.trim());
}

/** The model documents are embedded with now: the saved one, else the default Papers uses. */
export function currentModel(settings: EmbeddingSettings): string {
  // An older server may omit both; the draft input must stay a string.
  return settings.model ?? settings.default_model ?? "";
}

/** Whether the draft can be saved: a model id, a key (saved or new), and something changed. */
export function canSaveEmbedding(settings: EmbeddingSettings, model: string, key: string) {
  const trimmed = model.trim();
  if (!isModelId(trimmed) || !(settings.token_configured || key.trim())) return false;
  return trimmed !== settings.model || Boolean(key.trim());
}

export function useEmbeddingConnection() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["admin", "document-embedding"],
    queryFn: ({ signal }) => fetchAdmin.getEmbedding(signal),
    retry: false,
  });
  const action = useMutation({
    mutationFn: async ({
      model,
      key,
      version,
      save,
    }: {
      model: string;
      key?: string;
      version: number;
      save: boolean;
    }): Promise<EmbeddingTestResult & { version: number }> => {
      if (save) {
        const result = await fetchAdmin.saveEmbedding(model, version, key);
        await query.refetch();
        // The key is the platform's Hugging Face integration key: its card shows the new one.
        if (key) await queryClient.invalidateQueries({ queryKey: adminKeys.integrations() });
        toast.success(
          result.reindexing > 0
            ? `Embedding model saved. Reindexing ${result.reindexing} document${result.reindexing === 1 ? "" : "s"}.`
            : "Embedding model saved.",
        );
        return { latency_ms: result.latency_ms, model: result.model, version: result.version };
      }
      return { ...(await fetchAdmin.testEmbedding(model, key)), version };
    },
    onError: (error) => toast.error(error.message || "Embedding test failed."),
  });
  const testSaved = async () => {
    if (!query.data || query.isError) {
      toast.error("Embedding settings unavailable.");
      return false;
    }
    try {
      await action.mutateAsync({ model: currentModel(query.data), version: query.data.version, save: false });
      return true;
    } catch {
      return false;
    }
  };
  return { query, action, testSaved, busy: action.isPending };
}

function cardStatus(settings: EmbeddingSettings, verified: boolean) {
  if (!settings.token_configured) return { tone: "warn" as const, label: "Key required" };
  if (verified) return { tone: "ok" as const, label: "Hugging Face · Tested" };
  return { tone: "muted" as const, label: "Hugging Face" };
}

function statusText(
  busy: boolean,
  error: Error | null,
  result: (EmbeddingTestResult & { version: number }) | undefined,
  model: string,
) {
  if (busy) return "Testing on Hugging Face…";
  if (error) return error.message;
  if (result && result.model === model.trim()) return `Test passed · ${result.latency_ms} ms`;
  return "The model and key are tested before saving.";
}

export function EmbeddingConnection({
  connection,
}: {
  readonly connection: ReturnType<typeof useEmbeddingConnection>;
}) {
  const { query, action, busy } = connection;
  const [open, setOpen] = useState(false);
  const [version, setVersion] = useState<number>();
  const [model, setModel] = useState("");
  const [key, setKey] = useState("");
  const settings = query.isError ? undefined : query.data;
  const verified = Boolean(
    settings && action.data && action.data.version === settings.version && action.data.model === currentModel(settings),
  );
  const status = settings ? cardStatus(settings, verified) : undefined;
  const fresh = settings !== undefined && version === settings.version;
  // A first save also reindexes what the earlier local or Gemini embedding indexed.
  const changed = settings !== undefined && model.trim() !== settings.model;
  const run = (save: boolean) =>
    settings &&
    action.mutate(
      { model: model.trim(), key: key.trim() || undefined, version: settings.version, save },
      {
        onSuccess: () => {
          if (save) {
            setKey("");
            setOpen(false);
          }
        },
      },
    );
  const reset = (next: EmbeddingSettings | undefined) => {
    action.reset();
    setVersion(next?.version);
    setModel(next ? currentModel(next) : "");
    setKey("");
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
              Documents and search questions are embedded on Hugging Face. Changing the model reindexes the documents
              indexed with another one.
            </DialogDescription>
          </DialogHeader>
          {settings && fresh ? (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (canSaveEmbedding(settings, model, key)) run(true);
              }}
            >
              <fieldset disabled={busy} className="space-y-2">
                <label htmlFor="embedding-model" className="block font-medium text-sm">
                  Hugging Face model
                </label>
                <Input
                  id="embedding-model"
                  list="embedding-model-suggestions"
                  autoComplete="off"
                  spellCheck={false}
                  className="font-mono"
                  placeholder={settings.default_model}
                  value={model}
                  aria-invalid={model.trim() !== "" && !isModelId(model)}
                  onChange={(event) => {
                    action.reset();
                    setModel(event.target.value);
                  }}
                />
                <datalist id="embedding-model-suggestions">
                  {(settings.suggested_models ?? []).map((item) => (
                    <option key={item} value={item} />
                  ))}
                </datalist>
                <div className="flex flex-wrap gap-1.5">
                  {(settings.suggested_models ?? []).map((item) => (
                    <button
                      key={item}
                      type="button"
                      className="rounded-full border px-2 py-0.5 font-mono text-xs hover:bg-muted aria-pressed:border-primary aria-pressed:bg-primary/10"
                      aria-pressed={model.trim() === item}
                      onClick={() => {
                        action.reset();
                        setModel(item);
                      }}
                    >
                      {item}
                    </button>
                  ))}
                </div>
                <p className="text-muted-foreground text-xs">
                  Any feature-extraction model on Hugging Face that gives {settings.dimensions} dimensions.
                </p>
              </fieldset>
              <fieldset disabled={busy} className="space-y-2">
                <label htmlFor="embedding-key" className="block font-medium text-sm">
                  Hugging Face key
                  {settings.token_configured && settings.token_updated_at && (
                    <span className="font-normal text-muted-foreground">
                      {" "}
                      · saved {new Date(settings.token_updated_at).toLocaleDateString()}
                    </span>
                  )}
                </label>
                <Input
                  id="embedding-key"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={settings.token_configured ? "Leave empty to keep the saved key" : "hf_…"}
                  value={key}
                  onChange={(event) => {
                    action.reset();
                    setKey(event.target.value);
                  }}
                />
                <p className="text-muted-foreground text-xs">
                  The platform's Hugging Face integration key; research runs use it too.{" "}
                  <a
                    className="underline underline-offset-2"
                    href="https://huggingface.co/settings/tokens"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Create access token
                  </a>
                </p>
              </fieldset>
              {changed && (
                <p className="rounded-lg bg-muted px-3 py-2 text-xs">
                  Saving reindexes every document indexed with another model. Until then they cannot be searched.
                </p>
              )}
              <div role="status" className="text-muted-foreground text-sm">
                {statusText(busy, action.error, action.data, model)}
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || !isModelId(model) || !(settings.token_configured || key.trim())}
                  onClick={() => run(false)}
                >
                  Test
                </Button>
                <Button type="submit" disabled={busy || !canSaveEmbedding(settings, model, key)}>
                  Test and save
                </Button>
              </div>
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
