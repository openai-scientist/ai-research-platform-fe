import type { AdminOverviewData, MonitoringService } from "@/lib/api/services/admin-monitoring-types";
import type {
  EmbeddingSettings,
  IntegrationItem,
  ModelProfiles,
  ProviderMetrics,
} from "@/lib/api/services/fetch-admin";

export interface AttentionItem {
  id: string;
  tone: "critical" | "warning";
  title: string;
  detail: string;
  action: string;
  href: string;
}

/** From this share of failed AI requests on, runs visibly stop and wait. */
const FAILURE_WARNING = 0.1;
const FAILURE_CRITICAL = 0.5;

const INTEGRATION_LABEL: Record<string, string> = {
  huggingface: "Hugging Face",
  openalex: "OpenAlex",
  semantic_scholar: "Semantic Scholar",
  typesafe: "Typesafe",
};

const count = new Intl.NumberFormat("en-US");

/** "A", "A and B", "A, B and C". */
function listed(names: string[]) {
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

export function attentionItems(input: {
  models?: ModelProfiles | null;
  embedding?: EmbeddingSettings | null;
  integrations?: IntegrationItem[] | null;
  metrics?: ProviderMetrics | null;
  services?: MonitoringService[] | null;
}): AttentionItem[] {
  const items: AttentionItem[] = [];

  for (const service of input.services ?? []) {
    if (service.status !== "critical" && service.status !== "warning") continue;
    items.push({
      id: `service-${service.id}`,
      tone: service.status,
      title: service.status === "critical" ? `${service.name} is down` : `${service.name} is degraded`,
      detail: service.alerts.find((alert) => !alert.resolved_at)?.message ?? "Open System Health for its figures.",
      action: "System Health",
      href: "/admin/system",
    });
  }

  const failure = input.metrics?.failure_rate ?? null;
  if (failure !== null && failure >= FAILURE_WARNING) {
    items.push({
      id: "ai-requests",
      tone: failure >= FAILURE_CRITICAL ? "critical" : "warning",
      title: `${Math.round(failure * 100)}% of AI requests failed today`,
      detail: `Of ${count.format(input.metrics?.requests_today ?? 0)} requests. Runs pause until the model provider answers.`,
      action: "Models & Providers",
      href: "/admin/providers",
    });
  }

  if (input.models) {
    const missing = (["stage", "review"] as const).filter((role) => !input.models?.[role]?.has_api_key);
    if (missing.length > 0) {
      items.push({
        id: "models",
        tone: "critical",
        title: `No ${listed(missing.map((role) => (role === "stage" ? "Stage" : "Review")))} model is ready`,
        detail: "Choose a model and save its key, or runs cannot start.",
        action: "Models & Providers",
        href: "/admin/providers",
      });
    }
  }

  // Hugging Face's key is in both lists: it is the embedding provider's and the integration's.
  const unreadable = new Set([
    ...(input.embedding?.providers ?? []).filter((item) => item.key_unreadable).map((item) => item.label),
    ...(input.integrations ?? [])
      .filter((item) => item.unreadable)
      .map((item) => INTEGRATION_LABEL[item.name] ?? item.name),
  ]);
  if (unreadable.size > 0) {
    items.push({
      id: "keys",
      tone: "warning",
      title: `${unreadable.size} saved ${unreadable.size === 1 ? "key" : "keys"} can no longer be read`,
      detail: `Save ${listed([...unreadable])} again.`,
      action: "Models & Providers",
      href: "/admin/providers",
    });
  }

  const provider = input.embedding?.providers.find((item) => item.id === input.embedding?.provider);
  if (provider?.needs_key && !provider.key_configured && !provider.key_unreadable) {
    items.push({
      id: "embedding",
      tone: "warning",
      title: "Documents cannot be indexed",
      detail: `The embedding model needs a ${provider.label} key.`,
      action: "Models & Providers",
      href: "/admin/providers",
    });
  }

  return items.sort((a, b) => Number(b.tone === "critical") - Number(a.tone === "critical"));
}

/** Today against the period before: a percentage while it reads well, a multiple once it is many times more. */
export function changeText(value: number | null, previous: number | null | undefined, period: string) {
  if (value === null || !previous) return null;
  if (value >= previous * 3) return `${Math.round(value / previous)}× the ${period} before`;
  const percent = Math.round(((value - previous) / previous) * 100);
  return percent === 0
    ? `Same as the ${period} before`
    : `${percent > 0 ? "+" : "−"}${Math.abs(percent)}% on the ${period} before`;
}

export interface TokenBar {
  start: string;
  tokens: number;
}

/** Above this many days a bar is a week: a year of single days is too thin to read. */
const MAX_DAY_BARS = 100;

export function tokenBars(data: AdminOverviewData | undefined): { unit: "day" | "week"; bars: TokenBar[] } | null {
  const series = data?.series.find((item) => item.key === "token_usage");
  if (!series?.available) return null;
  const days = series.points.map((point) => ({ start: point.timestamp, tokens: point.value ?? 0 }));
  if (days.length <= MAX_DAY_BARS) return { unit: "day", bars: days };
  const bars: TokenBar[] = [];
  for (let index = 0; index < days.length; index += 7) {
    const week = days.slice(index, index + 7);
    bars.push({ start: week[0].start, tokens: week.reduce((sum, day) => sum + day.tokens, 0) });
  }
  return { unit: "week", bars };
}

/** "cx/gpt-6-luna (stage)" as the model and what it is used for. */
export function modelLabel(label: string) {
  const match = /^(.*) \(([^)]+)\)$/.exec(label);
  if (!match) return { model: label, role: null };
  const role = match[2].replaceAll("_", " ");
  return { model: match[1], role: role.charAt(0).toUpperCase() + role.slice(1) };
}
