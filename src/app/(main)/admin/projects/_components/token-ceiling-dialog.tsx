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
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { useSetTokenCeilingMutation } from "@/hooks/use-admin-query";
import type { AdminProjectDetails } from "@/lib/api/services/fetch-admin";

import { formatTokens } from "../../_components/admin-api-utils";
import { CEILING_PROBLEM, parseCeiling } from "../../_components/platform-settings/platform-settings-model";

/** The most tokens one project may use in a month: its own number, or the platform's default. */
export function TokenCeilingDialog({ project }: { project: AdminProjectDetails }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const change = useSetTokenCeilingMutation();
  const own = project.own_token_ceiling !== null;

  const save = (ceiling: number | null) =>
    change.mutate(
      { projectId: project.project_id, ceiling },
      {
        onSuccess: () => {
          toast.success(ceiling === null ? "Token ceiling back to the default" : "Token ceiling changed", {
            description: project.project_name,
          });
          setOpen(false);
        },
      },
    );
  const submit = () => {
    const ceiling = parseCeiling(text);
    if (ceiling === null) toast.error(CEILING_PROBLEM);
    else save(ceiling);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (change.isPending) return;
        setText(String(project.token_ceiling));
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" aria-label={`Change the token ceiling of ${project.project_name}`}>
          Change ceiling
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md" showCloseButton={!change.isPending}>
        <DialogHeader>
          <DialogTitle>Token ceiling</DialogTitle>
          <DialogDescription className="[overflow-wrap:anywhere]">
            The most tokens {project.project_name} may use in a month. Its Project Manager sets the limit under it.
          </DialogDescription>
        </DialogHeader>
        <form
          id="token-ceiling-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <Field>
            <FieldLabel htmlFor="token-ceiling">Ceiling</FieldLabel>
            <InputGroup>
              <InputGroupInput
                id="token-ceiling"
                inputMode="numeric"
                autoComplete="off"
                // read with its commas, kept without them
                value={text ? formatTokens(Number(text)) : ""}
                disabled={change.isPending}
                onChange={(event) => setText(event.target.value.replace(/\D/g, "").slice(0, 10))}
              />
              <InputGroupAddon align="inline-end">
                <InputGroupText>tokens a month</InputGroupText>
              </InputGroupAddon>
            </InputGroup>
            <FieldDescription>
              {own
                ? "This project has its own ceiling."
                : "The project follows the platform's default. A number here applies to this project only."}
            </FieldDescription>
          </Field>
        </form>
        <DialogFooter className="flex-row justify-end">
          {own ? (
            <Button variant="outline" disabled={change.isPending} onClick={() => save(null)}>
              Use the default
            </Button>
          ) : (
            <DialogClose asChild>
              <Button variant="outline" disabled={change.isPending}>
                Cancel
              </Button>
            </DialogClose>
          )}
          <Button
            type="submit"
            form="token-ceiling-form"
            disabled={change.isPending || Number(text) === (project.own_token_ceiling ?? 0)}
          >
            {change.isPending && <Spinner data-icon="inline-start" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
