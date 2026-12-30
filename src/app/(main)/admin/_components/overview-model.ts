import type { StageRunCounts } from "@/components/runs-by-stage-chart";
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

/** What tokens are spent on. The ledger books them by the model's role; people know the work, not the role. */
export const PURPOSES = [
  { key: "assistant", label: "Assistant", roles: ["assistant", "explore"] },
  { key: "stage", label: "Stage work", roles: ["stage"] },
  { key: "review", label: "Review", roles: ["critic", "review"] },
  { key: "other", label: "Other", roles: [] as string[] },
] as const;

export type Purpose = (typeof PURPOSES)[number]["key"];

const purposeOf = (role: string): Purpose =>
  PURPOSES.find((purpose) => (purpose.roles as readonly string[]).includes(role))?.key ?? "other";

export type TokenBar = { start: string } & Record<Purpose, number>;

/** Above this many days a bar is a week: a year of single days is too thin to read. */
const MAX_DAY_BARS = 100;
const ROLE_SERIES = "token_usage:";

export function tokenBars(data: AdminOverviewData | undefined): { unit: "day" | "week"; bars: TokenBar[] } | null {
  const total = data?.series.find((item) => item.key === "token_usage");
  if (!data || !total?.available) return null;
  const days = total.points.map(
    (point): TokenBar => ({ start: point.timestamp, assistant: 0, stage: 0, review: 0, other: point.value ?? 0 }),
  );
  for (const series of data.series) {
    if (!series.key.startsWith(ROLE_SERIES)) continue;
    const purpose = purposeOf(series.key.slice(ROLE_SERIES.length));
    if (purpose === "other") continue;
    series.points.forEach((point, index) => {
      const day = days[index];
      if (!day) return;
      day[purpose] += point.value ?? 0;
      day.other = Math.max(0, day.other - (point.value ?? 0));
    });
  }
  if (days.length <= MAX_DAY_BARS) return { unit: "day", bars: days };
  const bars: TokenBar[] = [];
  days.forEach((day, index) => {
    if (index % 7 === 0) {
      bars.push({ ...day });
      return;
    }
    const week = bars[bars.length - 1];
    for (const { key } of PURPOSES) week[key] += day[key];
  });
  return { unit: "week", bars };
}

/** What each purpose used in the range, and the models that did it, largest first. */
export function tokenPurposes(data: AdminOverviewData | undefined) {
  const found = data?.breakdowns.find((item) => item.key === "token_usage_by_model" && item.available);
  const models = new Map<Purpose, Map<string, number>>();
  for (const item of found?.items ?? []) {
    if (item.value <= 0) continue;
    const at = item.id.indexOf(":");
    const purpose = purposeOf(item.id.slice(0, Math.max(0, at)));
    // "cx/gpt-6-luna": the part before the slash is the route to the model
    const name =
      item.id
        .slice(at + 1)
        .split("/")
        .at(-1) ?? item.id;
    const used = models.get(purpose) ?? new Map<string, number>();
    models.set(purpose, used.set(name, (used.get(name) ?? 0) + item.value));
  }
  return PURPOSES.flatMap(({ key, label }) => {
    const used = [...(models.get(key) ?? [])].sort((a, b) => b[1] - a[1]);
    if (used.length === 0) return [];
    return [{ key, label, tokens: used.reduce((sum, [, value]) => sum + value, 0), models: used.map(([n]) => n) }];
  });
}

const STAGE_KINDS = ["data", "question", "design", "execution"] as const;

/** The runs of the platform by stage and how they stand; null when the backend does not send them. */
export function stageCounts(data: AdminOverviewData | undefined): StageRunCounts[] | null {
  const found = data?.breakdowns.find((item) => item.key === "runs_by_stage" && item.available);
  if (!found) return null;
  const values = new Map(found.items.map((item) => [item.id, item.value]));
  const of = (kind: string, state: string) => values.get(`${kind}:${state}`) ?? 0;
  return STAGE_KINDS.map((kind) => ({
    kind,
    completed: of(kind, "completed"),
    working: of(kind, "working"),
    // open and nothing works in it
    waiting: of(kind, "open"),
    // the backend counts a failed run with those that were stopped
    failed: 0,
    ended: of(kind, "ended"),
  }));
}
