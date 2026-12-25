"use client";

import Link from "next/link";

import { cn } from "cn";
import { ArrowRight, CircleAlert, CircleCheck, TriangleAlert } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import { useMonitoringServices } from "@/hooks/use-admin-monitoring-query";
import { useApiQuery } from "@/hooks/use-api";
import { adminKeys } from "@/lib/api/query-keys";
import { fetchAdmin } from "@/lib/api/services/fetch-admin";

import { type AttentionItem, attentionItems } from "./overview-model";

const TONE = {
  critical: { icon: CircleAlert, text: "text-rose-600 dark:text-rose-400" },
  warning: { icon: TriangleAlert, text: "text-amber-600 dark:text-amber-400" },
} satisfies Record<AttentionItem["tone"], unknown>;

/** What an admin has to act on now, each row leading to the screen where it is fixed. */
export function OverviewAttention({ enabled }: { readonly enabled: boolean }) {
  // Same keys and shapes as on Models & Providers, which reads these from the cache.
  const models = useApiQuery(adminKeys.models(), async (signal) => (await fetchAdmin.getModels(signal)).data, {
    enabled,
  });
  const embedding = useApiQuery(["admin", "document-embedding"], fetchAdmin.getEmbedding, { enabled });
  const integrations = useApiQuery(
    adminKeys.integrations(),
    async (signal) => (await fetchAdmin.getIntegrations(signal)).data,
    { enabled },
  );
  const metrics = useApiQuery(adminKeys.providerMetrics(), fetchAdmin.getProviderMetrics, { enabled, staleTime: 0 });
  const services = useMonitoringServices({}, enabled);
  const queries = [models, embedding, integrations, metrics, services];

  if (!enabled || queries.some((query) => query.isPending)) return <Skeleton className="h-12 w-full rounded-xl" />;

  const items = attentionItems({
    models: models.data,
    embedding: embedding.data,
    integrations: integrations.data,
    metrics: metrics.data,
    services: services.data?.data,
  });
  const unread = queries.some((query) => query.isError);

  if (items.length === 0) {
    return (
      <p
        className={cn(
          "flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl px-4 py-3 text-sm ring-1",
          unread ? "bg-card ring-foreground/10" : "bg-emerald-500/10 ring-emerald-500/25",
        )}
      >
        {unread ? (
          <TriangleAlert className="size-4 text-muted-foreground" aria-hidden="true" />
        ) : (
          <CircleCheck className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        )}
        <span className="font-medium">{unread ? "Some checks could not be read" : "Nothing needs you"}</span>
        <span className="text-muted-foreground">
          {unread
            ? "Refresh to try again."
            : "Models are set up, saved keys can be read and no service reports a problem."}
        </span>
      </p>
    );
  }

  return (
    <section aria-label="Needs attention" className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
      <ul className="divide-y">
        {items.map((item) => {
          const { icon: Icon, text } = TONE[item.tone];
          return (
            <li key={item.id}>
              <Link
                href={item.href}
                className="group flex items-start gap-3 px-4 py-3 text-sm outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 sm:items-center"
              >
                <Icon className={cn("mt-0.5 size-4 shrink-0 sm:mt-0", text)} aria-hidden="true" />
                <span className="flex min-w-0 flex-1 flex-col gap-x-2.5 sm:flex-row sm:flex-wrap">
                  <span className="font-medium">{item.title}</span>
                  <span className="text-muted-foreground">{item.detail}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-muted-foreground text-xs group-hover:text-foreground">
                  {item.action}
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
