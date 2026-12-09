"use client";

import { useMemo } from "react";

import { cn } from "cn";

import { tokenizeFormattedText } from "./explore-format";

/**
 * Renders prose with bolded key numbers, sensibly rounded floats/percentages
 * (e.g. `11.6984804583%` -> `11.7%`), and exact unrounded values in hover tooltips.
 */
export function FormattedRichText({ text, className }: { readonly text: string; readonly className?: string }) {
  const tokens = useMemo(() => tokenizeFormattedText(text), [text]);

  return (
    <span className={className}>
      {tokens.map((token, index) => {
        if (!token.bold) {
          // biome-ignore lint/suspicious/noArrayIndexKey: static token slice order from text
          return <span key={index}>{token.text}</span>;
        }
        return (
          <strong
            // biome-ignore lint/suspicious/noArrayIndexKey: static token slice order from text
            key={index}
            title={token.exact}
            className={cn(
              "font-semibold text-foreground tabular-nums",
              token.exact &&
                "cursor-help decoration-muted-foreground/45 decoration-dotted underline-offset-2 hover:underline",
            )}
          >
            {token.text}
          </strong>
        );
      })}
    </span>
  );
}
