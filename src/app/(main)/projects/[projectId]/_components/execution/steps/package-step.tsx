"use client";

import { type FormEvent, useState } from "react";

import { useIsMutating, useMutation, useQuery } from "@tanstack/react-query";
import { Download, LoaderCircle, PackageCheck } from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { showApiError } from "@/hooks/use-api";
import { fetchExecution } from "@/lib/api/services/fetch-execution";
import { ApiError } from "@/types/api";

import { anyRunning, byHypothesis, fileSize, missingConclusions, plain, zipEntries } from "../execution-model";
import { HypothesisGroup } from "../hypothesis-group";
import { Chip, Facts, Note, Panel } from "../step-parts";
import type { StepProps } from "./step-props";

/** The request gave up, not the server: the package is still being made. */
const stillWorking = (error: unknown) =>
  error instanceof ApiError && (error.code === "TIMEOUT" || error.status === 504);

/** Assemble the files of the run, download them and close the run. */
export function PackageStep({
  projectId,
  workspaceId,
  runId,
  runTitle,
  state,
  contents,
  canWrite,
  refresh,
  refreshRun,
  finished,
  reviewing,
}: StepProps & {
  runTitle: string;
  finished: boolean;
  refreshRun(): Promise<unknown>;
  /** The independent reviewer is reading the work now, whoever asked for it. */
  reviewing: boolean;
}) {
  const pack = state.package;
  const [title, setTitle] = useState<string | null>(null);
  // the version asked for when the request timed out: it is waited for, never asked twice
  const [awaited, setAwaited] = useState<number | null>(null);
  const [confirm, setConfirm] = useState(false);
  const name = title ?? pack?.title ?? contents?.title ?? "";

  const assemble = useMutation({
    // the studio's header reads this too, also while another step is shown
    mutationKey: ["execution-assemble", runId],
    mutationFn: () => fetchExecution.assemble(projectId, workspaceId, runId, name.trim()),
    onSuccess: (made) => toast.success(`Package version ${made.version} assembled.`),
    onError: (error) => {
      if (stillWorking(error)) setAwaited((pack?.version ?? 0) + 1);
      else showApiError(error);
    },
    onSettled: refresh,
  });
  const elsewhere = useIsMutating({ mutationKey: ["execution-assemble", runId] }) > 0;
  const own = assemble.isPending || elsewhere || (awaited !== null && (pack?.version ?? 0) < awaited);
  // before the conclusions are written the reviewer reads the drafts: assembling is not offered twice after
  const waiting = own || (reviewing && missingConclusions(state).length === 0);
  useQuery({
    queryKey: ["execution", projectId, workspaceId, runId, "package-wait", awaited],
    queryFn: async () => {
      await refresh();
      return null;
    },
    enabled: waiting && !assemble.isPending && !elsewhere,
    refetchInterval: 5000,
  });

  // the server gives the files only as a zip: it is read once, and the download reuses it
  const zip = useQuery({
    queryKey: ["execution-zip", projectId, workspaceId, runId, pack?.version],
    queryFn: async ({ signal }) => {
      const blob = await fetchExecution.packageZip(projectId, workspaceId, runId, signal);
      return { blob, files: zipEntries(new Uint8Array(await blob.arrayBuffer())) };
    },
    enabled: Boolean(pack) && !waiting,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const download = useMutation({
    mutationFn: async () => zip.data?.blob ?? (await fetchExecution.packageZip(projectId, workspaceId, runId)),
    onSuccess: (blob) => {
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "research-package.zip";
      link.click();
      URL.revokeObjectURL(url);
    },
    onError: showApiError,
  });
  const finish = useMutation({
    mutationFn: () => fetchExecution.finish(projectId, workspaceId, runId),
    onSuccess: () => toast.success("Run finished.", { description: runTitle }),
    onError: showApiError,
    onSettled: () => Promise.all([refresh(), refreshRun()]),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const length = name.trim().length;
    if (length < 3 || length > 300) return void toast.error("Give the package a title of 3 to 300 characters.");
    assemble.mutate();
  }

  if (!state.reading)
    return (
      <Panel title="Not ready yet">
        <p className="text-muted-foreground text-sm">A package is assembled once the results have been read.</p>
      </Panel>
    );
  const open = missingConclusions(state).length;
  const figures = contents?.figures ?? [];
  const running = anyRunning(state);
  const reviewFailed = state.reviews.at(-1)?.state === "failed";
  return (
    <>
      {waiting && (
        <Note tone="info">
          <span className="flex items-start gap-2.5" role="status">
            <LoaderCircle className="mt-0.5 size-4 shrink-0 animate-spin" aria-hidden />
            {own
              ? "Assembling the package. This takes about a minute: a reviewer reads the conclusions first. You can stay or come back later."
              : "A reviewer is reading the work, as happens before the package is assembled. This screen updates by itself."}
          </span>
        </Note>
      )}

      {pack && (
        <Panel
          title={pack.title}
          note="Everything needed to check or repeat this work."
          aside={
            pack.stale.length ? (
              <Chip tone="amber">Out of date</Chip>
            ) : (
              <Chip tone="emerald">Version {pack.version}</Chip>
            )
          }
        >
          {pack.stale.length > 0 && (
            <Note tone="warn">
              Something changed after version {pack.version} was made. Assemble a new version so the files match.
            </Note>
          )}
          {reviewFailed && !waiting && (
            <Note tone="warn">
              The independent review did not finish, so the work is not reviewed. Assemble a new version to ask for it
              again. If the AI service was busy, wait a few minutes first.
            </Note>
          )}
          <Facts
            facts={[
              ["version", pack.version],
              ["files", zip.data?.files ?? "–"],
              ["size", zip.data ? fileSize(zip.data.blob.size) : "–"],
              ["figures", figures.length || "–"],
            ]}
          />
          <Button className="self-start" disabled={download.isPending || waiting} onClick={() => download.mutate()}>
            <Download data-icon="inline-start" /> Download
          </Button>
        </Panel>
      )}

      {figures.length > 0 && (
        <Panel title="Figures in the package">
          {byHypothesis(figures, (f) => f.design, state.family?.members ?? [], contents).map((group) => (
            <HypothesisGroup key={group.tag ?? "all"} tag={group.tag} title={group.title}>
              <ul className="grid gap-2 sm:grid-cols-2">
                {group.items.map((f) => (
                  <li key={`${f.design}-${f.id}`} className="rounded-xl bg-muted/45 p-3">
                    <p className="font-medium text-sm">
                      <span className="mr-1.5 text-muted-foreground tabular-nums">
                        {group.tag && `${group.tag} · `}
                        {f.id}
                      </span>
                      {plain(f.title)}
                    </p>
                    <p className="mt-0.5 text-muted-foreground text-xs leading-relaxed">{plain(f.shows)}</p>
                  </li>
                ))}
              </ul>
            </HypothesisGroup>
          ))}
        </Panel>
      )}

      {canWrite && (!pack || pack.stale.length > 0 || reviewFailed || title !== null) && !waiting && (
        <Panel title={pack ? "Assemble a new version" : "Assemble the package"}>
          {open > 0 && (
            <Note tone="warn">
              {open === 1 ? "One hypothesis has" : `${open} hypotheses have`} no conclusion yet. You can write it first,
              in Read the results.
            </Note>
          )}
          <form onSubmit={submit} noValidate>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="package-title">Title</FieldLabel>
                <Input id="package-title" value={name} maxLength={300} onChange={(e) => setTitle(e.target.value)} />
                <FieldDescription>It takes about a minute.</FieldDescription>
              </Field>
              <Button type="submit" className="self-start" disabled={assemble.isPending}>
                <PackageCheck data-icon="inline-start" /> Assemble package
              </Button>
            </FieldGroup>
          </form>
        </Panel>
      )}

      {pack && canWrite && !finished && (
        <Panel title="Finish the run" note="When nothing more is needed. The run becomes read only and cannot reopen.">
          {running && <Note>This waits until every run has stopped.</Note>}
          <Button
            variant="outline"
            className="self-start"
            disabled={running || waiting || finish.isPending}
            onClick={() => setConfirm(true)}
          >
            Finish run
          </Button>
          <ConfirmDialog
            open={confirm}
            onOpenChange={setConfirm}
            title="Finish this run?"
            description="The run becomes read only. This cannot be undone, and no other run can take the same designs."
            confirmLabel="Finish run"
            onConfirm={() => finish.mutate()}
          />
        </Panel>
      )}
    </>
  );
}
