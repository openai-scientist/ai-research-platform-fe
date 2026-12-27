"use client";

import { type FormEvent, useEffect, useState } from "react";

import { useQuery } from "@tanstack/react-query";
import { CircleAlert, PenLine } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  type ApprovedStudy,
  fetchWriting,
  type NamedStudy,
  type StudiesCheck,
  type StudiesChoice,
} from "@/lib/api/services/fetch-writing";

/** What one paper holds, as the server checks it. */
const FEWEST = 2;
const MOST = 5;

const QUESTIONS = [
  {
    key: "question",
    label: "Question the studies answer together",
    short: "the question",
    hint: "One question every study chosen has tested. It opens the paper.",
  },
  {
    key: "purpose",
    label: "Who needs the answer, and for what",
    short: "who needs the answer",
    hint: "The decision or the work the answer helps with.",
  },
  {
    key: "reason",
    label: "Why these studies belong in one paper",
    short: "why these studies",
    hint: "Give a reason that does not depend on what they found. The paper prints it.",
  },
] as const;

const day = (at: string) =>
  new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** Which packages a check was asked about, whatever the paper calls them. */
const packagesOf = (asked: string) =>
  (JSON.parse(asked) as NamedStudy[]).map((s) => `${s.object_id} ${s.version}`).join();

/** `value` once it has stood still for a moment, so that a name is not sent at every key. */
function useSettled(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), 400);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

type Told = Record<(typeof QUESTIONS)[number]["key"], string>;

/**
 * Choosing the approved studies one paper is written from. The list says what each study compares and never what it
 * found: a paper that picked its studies by their results would mislead whoever reads it.
 */
export function StudyChooser({
  projectId,
  workspaceId,
  onBack,
  onStart,
}: {
  projectId: string;
  workspaceId: string;
  onBack: () => void;
  /** Starts the writing; answers why it could not start, null when it did. */
  onStart: (choice: StudiesChoice) => Promise<string | null>;
}) {
  const key = ["projects", "detail", projectId, "workspaces", workspaceId, "writing", "studies"];
  const list = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => fetchWriting.studies(projectId, workspaceId, signal),
  });
  /** The studies chosen and the name the paper gives each, by package. */
  const [names, setNames] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [told, setTold] = useState<Told>({ question: "", purpose: "", reason: "" });
  const [starting, setStarting] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  const studies = list.data ?? [];
  const chosen: NamedStudy[] = studies
    .filter((s) => s.object_id in names)
    .map((s) => ({ object_id: s.object_id, version: s.version, name: names[s.object_id].trim() }));
  const nameError = (s: NamedStudy) => {
    if (!s.name) return "Give the study a name.";
    const same = chosen.filter((other) => other.name.toLowerCase() === s.name.toLowerCase()).length > 1;
    return same ? "Two studies have this name. Give each its own." : null;
  };
  const named = chosen.every((s) => !nameError(s));
  const comparable = chosen.length >= FEWEST && named;
  const asked = JSON.stringify(chosen);
  const settled = useSettled(asked);
  const check = useQuery({
    queryKey: [...key, "check", settled],
    queryFn: ({ signal }) => fetchWriting.checkStudies(projectId, workspaceId, JSON.parse(settled), signal),
    enabled: comparable && settled === asked,
    // a new name keeps the answer on the page; another choice of studies does not
    placeholderData: (before, query) =>
      query && packagesOf(String(query.queryKey.at(-1))) === packagesOf(settled) ? before : undefined,
  });
  const found = comparable && packagesOf(settled) === packagesOf(asked) ? check.data : undefined;
  const leftOut = (found?.left_out ?? []).filter((s) => !(s.object_id in names));

  const missing = [
    chosen.length < FEWEST && `at least ${FEWEST} studies`,
    !named && "a name for each study",
    ...QUESTIONS.map((q) => told[q.key].trim().length < 10 && q.short),
    leftOut.some((s) => (reasons[s.object_id] ?? "").trim().length < 5) && "why the other studies are left out",
  ].filter((x): x is string => Boolean(x));
  const ready =
    missing.length === 0 && settled === asked && check.isSuccess && !check.isPlaceholderData && !found?.problems.length;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready || starting) return;
    setStarting(true);
    void onStart({
      studies: chosen,
      question: told.question.trim(),
      purpose: told.purpose.trim(),
      reason: told.reason.trim(),
      left_out: leftOut.map((s) => ({
        object_id: s.object_id,
        version: s.version,
        reason: reasons[s.object_id].trim(),
      })),
    })
      .then(setRefused)
      .finally(() => setStarting(false));
  };

  const toggle = (study: ApprovedStudy, on: boolean) =>
    setNames((before) => {
      const { [study.object_id]: _, ...rest } = before;
      return on ? { ...rest, [study.object_id]: study.name } : rest;
    });

  return (
    <div className="flex-1 overflow-y-auto">
      <form onSubmit={submit} className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-8">
        <div className="flex flex-col gap-1.5">
          <h1 className="font-heading text-2xl tracking-tight">One paper from several studies</h1>
          <p className="text-muted-foreground text-sm">
            Each study keeps its own plan, numbers and answer. The paper sets them side by side.
          </p>
        </div>

        <section aria-labelledby="studies-heading" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h2 id="studies-heading" className="font-medium">
              Studies
            </h2>
            <p className="text-muted-foreground text-sm">
              Choose {FEWEST} to {MOST}
              {chosen.length > 0 && `, ${chosen.length} chosen`}
            </p>
          </div>
          <StudyList
            pending={list.isPending}
            failed={list.isError}
            studies={studies}
            names={names}
            full={chosen.length >= MOST}
            error={(id) => {
              const study = chosen.find((s) => s.object_id === id);
              return study ? nameError(study) : null;
            }}
            onRetry={() => void list.refetch()}
            onToggle={toggle}
            onName={(id, name) => setNames((before) => ({ ...before, [id]: name }))}
          />
          <Shared found={found} checking={check.isFetching} error={comparable && check.isError ? check.error : null} />
        </section>

        {leftOut.length > 0 && !found?.problems.length && (
          <section aria-labelledby="left-out-heading" className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h2 id="left-out-heading" className="font-medium">
                Approved, tests the same comparison, not chosen
              </h2>
              <p className="text-muted-foreground text-sm">Say why each is left out. The paper prints the reason.</p>
            </div>
            <FieldGroup>
              {leftOut.map((s) => (
                <Field key={s.object_id}>
                  <FieldLabel htmlFor={`left-out-${s.object_id}`}>{s.name || s.title}</FieldLabel>
                  <Input
                    id={`left-out-${s.object_id}`}
                    value={reasons[s.object_id] ?? ""}
                    maxLength={400}
                    onChange={(e) => setReasons((before) => ({ ...before, [s.object_id]: e.target.value }))}
                  />
                </Field>
              ))}
            </FieldGroup>
          </section>
        )}

        <FieldGroup>
          {QUESTIONS.map((q) => (
            <Field key={q.key}>
              <FieldLabel htmlFor={`studies-${q.key}`}>{q.label}</FieldLabel>
              <FieldDescription>{q.hint}</FieldDescription>
              <Textarea
                id={`studies-${q.key}`}
                rows={2}
                maxLength={q.key === "purpose" ? 500 : 600}
                value={told[q.key]}
                onChange={(e) => setTold((before) => ({ ...before, [q.key]: e.target.value }))}
              />
            </Field>
          ))}
        </FieldGroup>

        <div className="flex flex-wrap items-center gap-3 border-t pt-5">
          <Button type="submit" disabled={!ready || starting}>
            {starting ? <Spinner data-icon="inline-start" /> : <PenLine data-icon="inline-start" />}
            Write the paper
          </Button>
          <Button type="button" variant="ghost" disabled={starting} onClick={onBack}>
            Back
          </Button>
          {missing.length > 0 && <p className="text-muted-foreground text-sm">Still needed: {missing.join("; ")}.</p>}
          {refused && missing.length === 0 && <FieldError className="basis-full">{refused}.</FieldError>}
        </div>
      </form>
    </div>
  );
}

/** The approved studies, each with what it compares; one that cannot be written from says why. */
function StudyList({
  pending,
  failed,
  studies,
  names,
  full,
  error,
  onRetry,
  onToggle,
  onName,
}: {
  pending: boolean;
  failed: boolean;
  studies: ApprovedStudy[];
  names: Record<string, string>;
  full: boolean;
  error: (id: string) => string | null;
  onRetry: () => void;
  onToggle: (study: ApprovedStudy, on: boolean) => void;
  onName: (id: string, name: string) => void;
}) {
  if (pending)
    return (
      <p className="flex items-center gap-2 py-4 text-muted-foreground text-sm">
        <Spinner /> Reading the approved studies
      </p>
    );
  if (failed)
    return (
      <Button type="button" variant="outline" className="self-start" onClick={onRetry}>
        Reload the studies
      </Button>
    );
  if (studies.length === 0)
    return (
      <p className="py-4 text-muted-foreground text-sm">
        No study is approved for writing yet. A study appears here once a project manager approves its research package.
      </p>
    );
  return (
    <ul className="divide-y border-y">
      {studies.map((study) => {
        const id = study.object_id;
        const on = id in names;
        const wrong = error(id);
        return (
          <li key={id} className="flex gap-3 py-4">
            <Checkbox
              id={`study-${id}`}
              className="mt-0.5"
              checked={on}
              disabled={Boolean(study.problem) || (full && !on)}
              onCheckedChange={(value) => onToggle(study, value === true)}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-2 text-sm">
              <div className="flex flex-col gap-0.5">
                <label htmlFor={`study-${id}`} className="font-medium">
                  {study.data ?? study.title}
                </label>
                <p className="text-muted-foreground">
                  {[
                    study.rows !== null && study.rows !== undefined && `${study.rows.toLocaleString("en-US")} rows`,
                    study.locked_at && `plan locked ${day(study.locked_at)}`,
                    study.project.own ? "this project" : study.project.name,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              {study.compares.length === 0 && study.question && <p>{study.question}</p>}
              {study.compares.length > 0 && (
                <ul className="flex list-disc flex-col gap-0.5 pl-4">
                  {study.compares.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              )}
              {study.problem && <p className="text-destructive">{study.problem}</p>}
              {on && (
                <Field data-invalid={Boolean(wrong)} className="max-w-xs">
                  <FieldLabel htmlFor={`name-${id}`}>Name in the paper</FieldLabel>
                  <Input
                    id={`name-${id}`}
                    value={names[id]}
                    maxLength={60}
                    aria-invalid={Boolean(wrong)}
                    onChange={(e) => onName(id, e.target.value)}
                  />
                  {wrong && <FieldError>{wrong}</FieldError>}
                </Field>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** What the studies chosen share, or why they make no single paper. */
function Shared({
  found,
  checking,
  error,
}: {
  found: StudiesCheck | undefined;
  checking: boolean;
  error: Error | null;
}) {
  const problems = error ? [error.message] : (found?.problems ?? []);
  if (problems.length > 0)
    return (
      <Alert variant="destructive">
        <CircleAlert />
        <AlertTitle>These studies do not make one paper</AlertTitle>
        <AlertDescription>
          {problems.map((problem) => (
            <p key={problem}>{problem}.</p>
          ))}
        </AlertDescription>
      </Alert>
    );
  if (!found)
    return checking ? (
      <p className="flex items-center gap-2 text-muted-foreground text-sm">
        <Spinner /> Comparing the studies
      </p>
    ) : null;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>What they compare</TableHead>
          <TableHead>Tested in</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {found.shared.map((row) => (
          <TableRow key={row.compares}>
            <TableCell className="whitespace-normal">{row.compares}</TableCell>
            <TableCell className="whitespace-normal">{row.studies.join(", ")}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
