"use client";

import { type ReactNode, useMemo, useState } from "react";

import { cn } from "cn";
import { Check, ChevronRight, Code2, Copy, LayoutGrid } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

type JsonRecord = Record<string, unknown>;

const KEY_LABELS: Record<string, string> = {
  hypothesis_id: "Hypothesis",
  hypothesis_ids: "Hypotheses",
  exposure: "Exposure",
  outcome: "Outcome",
  reference_level: "Reference level",
  alpha: "Significance threshold (α)",
  sesoi: "SESOI",
  standardized_sesoi: "Standardized SESOI",
  family: "Analysis method",
  role: "Analysis role",
  rows: "Rows used",
  covariates: "Adjustment variables",
  estimate: "Estimate",
  mean_estimate: "Mean estimate",
  power: "Statistical power",
  n_used: "Rows used",
  big_n: "Big twin rows",
  fit_seconds: "Fit time (s)",
  seconds: "Total time (s)",
  reps: "Replicates",
  replicates: "Replicates",
  mcse: "MCSE",
  mcse_bias: "Bias MCSE",
  false_positive_rate: "False-positive rate",
  measured_on: "Measured on",
  coverage: "CI coverage",
  bias: "Estimator bias",
  gamma: "Planted γ",
  theta: "Target θ",
  locked_at: "Locked at",
  locked_by: "Locked by",
  spec_hash: "Plan signature",
  plan_sha256: "Plan signature",
  program_sha256: "Program hash",
  stopped_by_time_cap: "Stopped by time cap",
  drawn_on: "Reproducibility note",
  sesoi_sensitivity: "SESOI sensitivity",
  closed_form: "Closed-form power",
  repeated_units: "Repeated units",
};

function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isScalar(value: unknown): value is string | number | boolean {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}

function isFlatRecordArray(value: unknown): value is JsonRecord[] {
  if (!Array.isArray(value) || value.length === 0) return false;
  if (!value.every(isRecord)) return false;
  const keys = new Set<string>();
  for (const row of value) {
    for (const [k, v] of Object.entries(row)) {
      if (v !== null && v !== undefined && !isScalar(v) && !(Array.isArray(v) && v.every(isScalar))) {
        return false;
      }
      keys.add(k);
    }
  }
  return keys.size > 0 && keys.size <= 8;
}

function humanizeKey(key: string): string {
  if (KEY_LABELS[key]) return KEY_LABELS[key];
  if (/^[A-Z]\d+$/.test(key)) return key;
  return key
    .replaceAll("_", " ")
    .replaceAll("-", " ")
    .replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  if (Number.isInteger(value)) return value.toLocaleString("en-US");
  if (Math.abs(value) < 0.001 && value !== 0) return value.toExponential(2);
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 }).format(value);
}

function looksLikeHash(value: string): boolean {
  return /^[a-f0-9]{24,}$/i.test(value) || /^sha256:[a-f0-9]{16,}$/i.test(value);
}

function ScalarValue({ value }: { value: string | number | boolean }) {
  const [copied, setCopied] = useState(false);

  if (typeof value === "boolean") {
    return (
      <span
        className={cn(
          "inline-flex h-5 items-center rounded-full px-2 font-medium text-[11px]",
          value ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground",
        )}
      >
        {value ? "Yes" : "No"}
      </span>
    );
  }

  if (typeof value === "number") {
    return <span className="font-medium font-mono text-xs tabular-nums">{formatNumber(value)}</span>;
  }

  if (looksLikeHash(value)) {
    const short = `${value.slice(0, 10)}…${value.slice(-6)}`;
    return (
      <button
        type="button"
        title={`${value} (click to copy)`}
        onClick={() => {
          void navigator.clipboard?.writeText(value);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1200);
        }}
        className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground/85 transition-colors hover:bg-muted/80"
      >
        <span>{short}</span>
        {copied ? (
          <Check className="size-3 text-emerald-600 dark:text-emerald-400" aria-hidden />
        ) : (
          <Copy className="size-2.5 text-muted-foreground" aria-hidden />
        )}
      </button>
    );
  }

  return <span className="break-words text-xs leading-relaxed">{value}</span>;
}

function StructuredTable({ rows }: { rows: JsonRecord[] }) {
  const columns = useMemo(() => {
    const seen = new Set<string>();
    for (const row of rows) {
      for (const [key, val] of Object.entries(row)) {
        if (val !== null && val !== undefined && val !== "") seen.add(key);
      }
    }
    return [...seen];
  }, [rows]);

  return (
    <div className="min-w-0 overflow-x-auto rounded-lg border border-border/60 bg-background/60">
      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr className="border-border/60 border-b bg-muted/40 text-muted-foreground">
            {columns.map((col) => (
              <th key={col} className="whitespace-nowrap px-3 py-2 font-medium text-[11px]">
                {humanizeKey(col)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/50">
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="align-top">
              {columns.map((col) => {
                const cell = row[col];
                return (
                  <td key={col} className="px-3 py-2">
                    {cell === null || cell === undefined || cell === "" ? (
                      <span className="text-muted-foreground">—</span>
                    ) : isScalar(cell) ? (
                      <ScalarValue value={cell} />
                    ) : Array.isArray(cell) ? (
                      <div className="flex flex-wrap gap-1">
                        {cell.map((item, i) => (
                          <span key={i} className="inline-flex rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">
                            {String(item)}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="font-mono text-[11px] text-muted-foreground">{JSON.stringify(cell)}</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function sectionPreview(value: unknown): string {
  if (Array.isArray(value)) return `${value.length} ${value.length === 1 ? "item" : "items"}`;
  if (isRecord(value)) {
    const count = Object.values(value).filter((v) => v !== null && v !== undefined && v !== "").length;
    return `${count} ${count === 1 ? "field" : "fields"}`;
  }
  return "";
}

function StructuredNode({ value, depth = 0 }: { value: JsonRecord; depth?: number }) {
  const entries = Object.entries(value).filter(([, child]) => child !== null && child !== undefined && child !== "");
  if (!entries.length) {
    return <p className="text-muted-foreground text-xs">No fields recorded.</p>;
  }

  const scalars: [string, string | number | boolean][] = [];
  const shortLists: [string, (string | number | boolean)[]][] = [];
  const complex: [string, unknown][] = [];

  for (const [key, child] of entries) {
    if (isScalar(child)) {
      scalars.push([key, child]);
    } else if (
      Array.isArray(child) &&
      child.length > 0 &&
      child.every(isScalar) &&
      child.every((item) => String(item).length <= 40)
    ) {
      shortLists.push([key, child]);
    } else if (Array.isArray(child) && child.length === 0) {
      // Omit empty arrays from cluttering the structured view
    } else {
      complex.push([key, child]);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {(scalars.length > 0 || shortLists.length > 0) && (
        <dl
          className={cn(
            "grid grid-cols-1 gap-2",
            scalars.length + shortLists.length >= 2 && "sm:grid-cols-2",
            scalars.length + shortLists.length >= 4 && depth === 0 && "lg:grid-cols-3",
          )}
        >
          {scalars.map(([key, child]) => {
            const isLongText = typeof child === "string" && child.length > 72 && !looksLikeHash(child);
            return (
              <div
                key={key}
                className={cn("min-w-0 rounded-lg bg-muted/35 px-3 py-2", isLongText && "sm:col-span-2 lg:col-span-3")}
              >
                <dt className="text-[11px] text-muted-foreground">{humanizeKey(key)}</dt>
                <dd className="mt-0.5 min-w-0">
                  <ScalarValue value={child} />
                </dd>
              </div>
            );
          })}
          {shortLists.map(([key, items]) => (
            <div key={key} className="min-w-0 rounded-lg bg-muted/35 px-3 py-2">
              <dt className="text-[11px] text-muted-foreground">{humanizeKey(key)}</dt>
              <dd className="mt-1 flex flex-wrap gap-1">
                {items.map((item, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center rounded-md bg-background/80 px-1.5 py-0.5 font-mono text-[11px] text-foreground ring-1 ring-border/60"
                  >
                    {typeof item === "number" ? formatNumber(item) : String(item)}
                  </span>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {complex.length > 0 && (
        <div className="flex min-w-0 flex-col gap-2">
          {complex.map(([key, child]) => (
            <CollapsibleSection key={key} label={humanizeKey(key)} meta={sectionPreview(child)} defaultOpen={depth < 1}>
              {isFlatRecordArray(child) ? (
                <StructuredTable rows={child} />
              ) : isRecord(child) ? (
                <StructuredNode value={child} depth={depth + 1} />
              ) : Array.isArray(child) ? (
                <ul className="flex flex-col gap-2">
                  {child.map((item, idx) => (
                    <li key={idx} className="min-w-0 rounded-lg bg-muted/25 px-3 py-2 text-xs">
                      {isRecord(item) ? (
                        <StructuredNode value={item} depth={depth + 1} />
                      ) : isScalar(item) ? (
                        <ScalarValue value={item} />
                      ) : (
                        <pre className="whitespace-pre-wrap break-words font-mono text-[11px]">
                          {JSON.stringify(item, null, 2)}
                        </pre>
                      )}
                    </li>
                  ))}
                </ul>
              ) : null}
            </CollapsibleSection>
          ))}
        </div>
      )}
    </div>
  );
}

function CollapsibleSection({
  label,
  meta,
  defaultOpen,
  children,
}: {
  label: string;
  meta: string;
  defaultOpen: boolean;
  children: ReactNode;
}) {
  return (
    <Collapsible defaultOpen={defaultOpen} className="min-w-0 rounded-lg border border-border/60 bg-background/40">
      <CollapsibleTrigger className="group flex w-full items-center gap-2 px-3 py-2 text-left text-xs outline-none transition-colors hover:bg-muted/40">
        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-90" />
        <span className="font-medium text-foreground">{label}</span>
        {meta && <span className="ml-auto font-mono text-[11px] text-muted-foreground">{meta}</span>}
      </CollapsibleTrigger>
      <CollapsibleContent className="border-border/50 border-t px-3 py-2.5">{children}</CollapsibleContent>
    </Collapsible>
  );
}

function HighlightedJson({ value }: { value: unknown }) {
  const formatted = useMemo(() => JSON.stringify(value, null, 2), [value]);

  const tokens = useMemo(() => {
    const regex =
      /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g;
    const parts: ReactNode[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null = regex.exec(formatted);
    let keyIndex = 0;

    while (match !== null) {
      if (match.index > lastIndex) {
        parts.push(formatted.slice(lastIndex, match.index));
      }
      const token = match[0];
      let className = "text-amber-700 dark:text-amber-300"; // number
      if (token.startsWith('"')) {
        if (match[2]) {
          className = "text-sky-700 dark:text-sky-300"; // key
        } else {
          className = "text-emerald-700 dark:text-emerald-300"; // string
        }
      } else if (token === "true" || token === "false") {
        className = "text-violet-700 dark:text-violet-300"; // boolean
      } else if (token === "null") {
        className = "text-muted-foreground italic"; // null
      }
      parts.push(
        <span key={keyIndex++} className={className}>
          {token}
        </span>,
      );
      lastIndex = regex.lastIndex;
      match = regex.exec(formatted);
    }

    if (lastIndex < formatted.length) {
      parts.push(formatted.slice(lastIndex));
    }
    return parts;
  }, [formatted]);

  return (
    <pre className="min-w-0 max-h-[56vh] overflow-auto rounded-lg border border-border/60 bg-muted/35 p-3.5 font-mono text-[12px] leading-relaxed text-foreground">
      <code>{tokens}</code>
    </pre>
  );
}

export function JsonArtifactViewer({
  value,
  omit,
  compact = false,
  className,
}: {
  value: JsonRecord;
  omit?: Set<string>;
  compact?: boolean;
  className?: string;
}) {
  const [mode, setMode] = useState<"structured" | "raw">("structured");
  const [copied, setCopied] = useState(false);

  const filtered = useMemo(() => {
    if (!omit || omit.size === 0) return value;
    const next: JsonRecord = {};
    for (const [k, v] of Object.entries(value)) {
      if (!omit.has(k)) next[k] = v;
    }
    return next;
  }, [value, omit]);

  const hasContent = Object.values(filtered).some((v) => v !== null && v !== undefined && v !== "");
  if (!hasContent) return null;

  const handleCopy = () => {
    void navigator.clipboard?.writeText(JSON.stringify(filtered, null, 2));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  if (compact) {
    return (
      <div className={cn("min-w-0", className)}>
        <StructuredNode value={filtered} />
      </div>
    );
  }

  return (
    <div className={cn("flex min-w-0 flex-col gap-3", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Artifact view mode"
          className="inline-flex items-center rounded-lg bg-muted/70 p-0.5 text-xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "structured"}
            onClick={() => setMode("structured")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors",
              mode === "structured"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <LayoutGrid className="size-3" aria-hidden />
            Structured
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "raw"}
            onClick={() => setMode("raw")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors",
              mode === "raw"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Code2 className="size-3" aria-hidden />
            Raw JSON
          </button>
        </div>

        <Button type="button" variant="ghost" size="xs" onClick={handleCopy}>
          {copied ? <Check className="text-emerald-600 dark:text-emerald-400" aria-hidden /> : <Copy aria-hidden />}
          {copied ? "Copied" : "Copy JSON"}
        </Button>
      </div>

      {mode === "structured" ? <StructuredNode value={filtered} /> : <HighlightedJson value={filtered} />}
    </div>
  );
}
