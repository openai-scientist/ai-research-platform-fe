"use client";

import { useState } from "react";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useApiMutation } from "@/hooks/use-api";
import { useCompareQuery } from "@/hooks/use-design-query";
import { designKeys } from "@/lib/api/query-keys";
import { fetchDesign } from "@/lib/api/services/fetch-design";
import type { ProjectMemberItem } from "@/lib/api/services/fetch-members";
import { type ProjectDesign, runLabel } from "@/lib/design-runs";
import { NO_RUN } from "@/lib/projects/project-url";

import { settingWords, words } from "./design-labels";

const FIELD_LABELS: Record<string, string> = {
  sesoi: "Smallest difference that matters",
  sesoi_unknown: "Answered 'I don't know'",
  primary_metric: "Primary metric",
  arms: "What is compared",
  level: "Level",
  deviations: "Changes to the standard",
  matrix: "Configurations",
  limits: "Limits",
  outcome: "Outcome",
  features: "Variables",
  groups: "Groups",
  variables: "Variables to take into account",
};

function label(field: string): string {
  const key = field.split(".").at(-1) ?? field;
  return FIELD_LABELS[key] ?? words(key);
}

function shown(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string" || typeof value === "number") return words(String(value));
  if (Array.isArray(value)) {
    if (value.length === 0) return "None";
    return value.map((v) => shown(v)).join("; ");
  }
  if (typeof value === "object") {
    const o = value as Record<string, unknown>;
    if ("standard_value" in o && "field" in o)
      return `${label(String(o.field))}: ${settingWords(String(o.field), o.standard_value)} → ${settingWords(String(o.field), o.value)}`;
    if ("model" in o && "role" in o)
      return `${String(o.id)} ${words(String(o.model))} (${words(String(o.role))}${o.arm ? `, ${words(String(o.arm))}` : ""})`;
    return Object.entries(o)
      .filter(([, v]) => v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0))
      .map(([k, v]) => `${words(k)}: ${shown(v)}`)
      .join("; ");
  }
  return String(value);
}

/** Two designs of one question side by side: only what differs, the researcher's decisions first (spec, section 14). */
export function CompareDialog({
  open,
  onOpenChange,
  projectId,
  workspaceId,
  designs,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  workspaceId: string;
  /** Each shares its run with at least one other. */
  designs: ProjectDesign[];
}) {
  const [a, setA] = useState(designs[0]?.id ?? "");
  const [chosen, setB] = useState("");
  const run = designs.find((d) => d.id === a)?.run;
  // the backend reads one run at a time: the second design comes from the run of the first
  const others = designs.filter((d) => d.id !== a && d.run?.id === run?.id);
  const b = others.some((d) => d.id === chosen) ? chosen : (others[0]?.id ?? "");
  const compare = useCompareQuery(projectId, workspaceId, run?.id ?? NO_RUN, a, b);
  const title = (id: string) => designs.find((d) => d.id === id)?.title ?? "";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Compare two designs</DialogTitle>
          <DialogDescription>
            Choosing between designs happens before any result, so it is not p-hacking.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {(
            [
              ["compare-a", "First design", a, setA, designs],
              ["compare-b", "Second design", b, setB, others],
            ] as const
          ).map(([id, label, value, set, options]) => (
            <Field key={id} className="gap-1.5">
              <FieldLabel htmlFor={id}>{label}</FieldLabel>
              <NativeSelect id={id} value={value} onChange={(e) => set(e.target.value)}>
                {options.map((d) => (
                  <NativeSelectOption key={d.id} value={d.id}>
                    {d.title} (v{d.version}){d.run ? ` · ${runLabel(d.run)}` : ""}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          ))}
        </div>
        {compare.isFetching && <Spinner aria-label="Comparing" />}
        {compare.data && compare.data.differences.length === 0 && (
          <p className="text-muted-foreground text-sm">The two designs make the same plan.</p>
        )}
        {compare.data && compare.data.differences.length > 0 && (
          <div className="max-h-[50vh] overflow-y-auto rounded-lg border">
            <Table className="table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[28%]">What differs</TableHead>
                  <TableHead className="w-[36%]">{title(a)}</TableHead>
                  <TableHead className="w-[36%]">{title(b)}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {compare.data.differences.map((d) => (
                  <TableRow key={d.field}>
                    <TableCell className="whitespace-normal font-medium">{label(d.field)}</TableCell>
                    <TableCell className="whitespace-normal break-words text-muted-foreground">{shown(d.a)}</TableCell>
                    <TableCell className="whitespace-normal break-words text-muted-foreground">{shown(d.b)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Close</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The Project Manager gives a question to a member to design (EX-ED-22: a new assignment replaces the last). */
export function AssignDialog({
  open,
  onOpenChange,
  projectId,
  workspaceId,
  questionKey,
  questionText,
  members,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  workspaceId: string;
  questionKey: string;
  questionText: string;
  members: ProjectMemberItem[];
}) {
  const writers = members.filter((m) => m.status === "active");
  const [assignee, setAssignee] = useState(writers[0]?.user_id ?? "");
  const [due, setDue] = useState("");
  const assign = useApiMutation(
    () =>
      fetchDesign.assign(projectId, workspaceId, {
        question_key: questionKey,
        assignee_user_id: assignee,
        due: due || null,
      }),
    [designKeys.assignments(projectId, workspaceId)],
  );
  const name = (id: string) => {
    const m = writers.find((x) => x.user_id === id);
    return m?.display_name ?? m?.email ?? "the member";
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Assign the question</DialogTitle>
          <DialogDescription className="line-clamp-2">{questionText}</DialogDescription>
        </DialogHeader>
        <FieldGroup className="gap-4">
          <Field className="gap-1.5">
            <FieldLabel htmlFor="assignee">Member who designs it</FieldLabel>
            <NativeSelect id="assignee" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              {writers.map((m) => (
                <NativeSelectOption key={m.user_id} value={m.user_id}>
                  {m.display_name ?? m.email}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <FieldDescription>
              They may then change the designs of this question; a new assignment replaces this one.
            </FieldDescription>
          </Field>
          <Field className="gap-1.5">
            <FieldLabel htmlFor="due">Due (optional)</FieldLabel>
            <Input id="due" type="date" value={due} onChange={(e) => setDue(e.target.value)} className="w-44" />
          </Field>
        </FieldGroup>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button
            disabled={assign.isPending || !assignee}
            onClick={() =>
              assign.mutate(undefined, {
                onSuccess: () => {
                  toast.success("Question assigned", { description: name(assignee) });
                  onOpenChange(false);
                },
              })
            }
          >
            Assign
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
