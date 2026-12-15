"use client";

import { Loader2, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { ExploreChartInsight } from "@/lib/api/services/fetch-explore";

import { FormattedRichText } from "./explore-rich-text";

/**
 * Displays a chart's stored insight (`Insight: <title>` + takeaways) directly below a chart,
 * or offers an "Explain this chart" action when `insight` is null.
 * Renders a quiet muted note (never an error card) on 422 `INSIGHT_UNAVAILABLE`, and hides
 * the action defensively if the backend `/insight` route returned 404.
 */
export function ChartInsightSection({
  insight,
  loading = false,
  unavailable = false,
  featureAvailable = true,
  canExplain = true,
  onExplain,
}: {
  insight: ExploreChartInsight | null | undefined;
  loading?: boolean;
  unavailable?: boolean;
  featureAvailable?: boolean;
  canExplain?: boolean;
  onExplain?: () => void;
}) {
  if (insight && (insight.title.trim() || insight.takeaways.length > 0)) {
    const title = insight.title.trim();
    const takeaways = insight.takeaways.map((item) => item.trim()).filter(Boolean);

    return (
      <div className="flex min-w-0 flex-col gap-1.5 border-t pt-3 text-xs leading-relaxed">
        {title && (
          <p className="text-foreground/95">
            <strong className="font-semibold text-foreground">Insight: </strong>
            <FormattedRichText text={title} />
          </p>
        )}
        {takeaways.length > 0 && (
          <ul className="flex list-disc flex-col gap-1 pl-4 text-muted-foreground marker:text-muted-foreground/70">
            {takeaways.map((item, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: static takeaway order from insight response
              <li key={index} className="min-w-0">
                <FormattedRichText text={item} />
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  if (unavailable) {
    return (
      <p className="border-t pt-2.5 text-muted-foreground text-xs">Chart insight is not available for this chart.</p>
    );
  }

  if (!featureAvailable || !canExplain || !onExplain) {
    return null;
  }

  return (
    <div className="flex items-center border-t pt-2.5">
      <Button
        type="button"
        variant="ghost"
        size="xs"
        disabled={loading}
        onClick={onExplain}
        className="h-7 gap-1.5 px-2 text-muted-foreground text-xs hover:text-foreground"
      >
        {loading ? (
          <Loader2 data-icon="inline-start" className="animate-spin" />
        ) : (
          <Sparkles data-icon="inline-start" />
        )}
        <span>{loading ? "Explaining…" : "Explain this chart"}</span>
      </Button>
    </div>
  );
}
