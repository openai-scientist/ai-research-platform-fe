"use client";

import type { FormEvent } from "react";

import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { SaveBar, SettingsGroup, SettingsRow } from "../../projects/[projectId]/_components/settings-panel";
import { AdminPageHeader } from "./admin-primitives";
import { DomainsInput } from "./platform-settings/domains-input";
import { usePlatformSettings } from "./platform-settings/use-platform-settings";

export function AdminSettings() {
  const settings = usePlatformSettings("sign-up");
  const { form, query } = settings;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    settings.save();
  };

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <AdminPageHeader
        eyebrow="System"
        title="Settings"
        description="Who can create an account on the platform."
        actions={settings.dirty && <Badge variant="outline">Unsaved changes</Badge>}
      />
      <p className="text-muted-foreground text-sm">
        Models, keys, the token price and the token ceiling are managed in{" "}
        <Link href="/admin/providers" className="font-medium text-foreground underline underline-offset-4">
          Models &amp; Providers
        </Link>
        .
      </p>

      {!form ? (
        <LoadState failed={query.isError} fetching={query.isFetching} retry={() => void query.refetch()} />
      ) : (
        <form
          id="platform-settings"
          noValidate
          aria-label="Platform settings"
          onSubmit={submit}
          className="@container/settings flex min-w-0 max-w-5xl flex-col gap-6"
        >
          <SettingsGroup title="Sign-up">
            <SettingsRow
              label="Allowed sign-up domains"
              htmlFor="platform-allowed-domains"
              hint="Only addresses on these domains can sign up. Leave the list empty to allow any domain. A person who already has an account can still sign in, whatever the list says."
            >
              <DomainsInput
                id="platform-allowed-domains"
                value={form.domains}
                onChange={(domains) => settings.edit({ domains })}
              />
            </SettingsRow>
          </SettingsGroup>
          <SaveBar
            dirty={settings.dirty}
            pending={settings.pending}
            form="platform-settings"
            onDiscard={settings.discard}
          />
        </form>
      )}
    </div>
  );
}

function LoadState({ failed, fetching, retry }: { failed: boolean; fetching: boolean; retry(): void }) {
  if (failed) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed p-6">
        <p className="text-muted-foreground text-sm">The platform settings could not be loaded.</p>
        <Button variant="outline" size="sm" disabled={fetching} onClick={retry}>
          Retry
        </Button>
      </div>
    );
  }
  return (
    <div role="status" aria-label="Loading platform settings" className="flex max-w-5xl flex-col gap-4">
      <Skeleton className="h-6 w-32" />
      <Skeleton className="h-40 w-full rounded-xl" />
    </div>
  );
}
