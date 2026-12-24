"use client";

import Link from "next/link";

import { ArrowUpRight, Lock } from "lucide-react";

import { Button } from "@/components/ui/button";

import { configName, keptAside, keptAsideText, memberLabel, metricOf } from "../execution-model";
import { Facts, Note, Panel } from "../step-parts";
import type { StepProps } from "./step-props";

/** The locked plan in plain words. Read only. */
export function ReceiveStep({
  state,
  contents,
  designHref,
}: StepProps & { designHref(designId: string): string | null }) {
  const family = state.family;
  if (!family) return null;
  const rows = contents?.data.rows;
  const sealed = family.data.sealed?.rows ?? 0;
  return (
    <>
      <Panel title="The data" note="The same rows the design was made on.">
        <Facts
          facts={[
            ["rows", rows?.toLocaleString("en-US") ?? "–"],
            ["for development", rows === undefined ? "–" : (rows - sealed).toLocaleString("en-US")],
            ["kept aside", sealed.toLocaleString("en-US")],
            ["what is predicted", contents?.data.outcome ?? "–"],
          ]}
        />
        {sealed > 0 && (
          <p className="text-muted-foreground text-xs leading-relaxed">{keptAsideText(keptAside(state))}</p>
        )}
      </Panel>
      {family.members.map((member) => {
        const design = contents?.designs.find((d) => d.design === member.design_id);
        const base = design?.configs.find((c) => c.role === "baseline");
        const others = design?.configs.filter((c) => c !== base) ?? [];
        const href = designHref(member.design_id);
        const metric = design ? metricOf(design.metric) : null;
        const margin = design?.rule.smallest_difference;
        return (
          <Panel
            key={member.design_id}
            // the whole sentence is under "What is tested"
            title={memberLabel(member, family.members, contents)}
            note={
              <span className="inline-flex items-center gap-1">
                <Lock className="size-3" aria-hidden /> Locked design, version {member.version}
              </span>
            }
            aside={
              href && (
                <Button asChild variant="outline" size="xs">
                  <Link href={href}>
                    Open design <ArrowUpRight data-icon="inline-end" />
                  </Link>
                </Button>
              )
            }
          >
            {design ? (
              <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[10rem_minmax(0,1fr)]">
                <dt className="text-muted-foreground text-xs sm:pt-0.5">What is tested</dt>
                <dd>{design.question}</dd>
                <dt className="text-muted-foreground text-xs sm:pt-0.5">Baseline to beat</dt>
                <dd>{base ? configName(base, design.configs) : "–"}</dd>
                <dt className="text-muted-foreground text-xs sm:pt-0.5">Compared with it</dt>
                <dd>{others.map((c) => configName(c, design.configs)).join(", ") || "–"}</dd>
                <dt className="text-muted-foreground text-xs sm:pt-0.5">Measured by</dt>
                <dd>
                  {metric?.short}: {metric?.meaning}
                </dd>
                <dt className="text-muted-foreground text-xs sm:pt-0.5">What counts</dt>
                <dd>
                  {margin
                    ? `A difference of at least ${margin} in ${metric?.short}. Anything smaller does not matter.`
                    : design.rule.text}
                </dd>
                <dt className="text-muted-foreground text-xs sm:pt-0.5">Inputs used</dt>
                <dd>{design.features.join(", ") || "–"}</dd>
              </dl>
            ) : (
              <p className="text-muted-foreground text-sm">Loading the plan…</p>
            )}
            <details className="text-muted-foreground text-xs">
              <summary className="cursor-pointer">Proof that the plan did not change</summary>
              <p className="mt-1 break-all font-mono">{member.lock_hash}</p>
            </details>
          </Panel>
        );
      })}
      {state.data_readable === false && <Note tone="warn">The data cannot be read right now, so nothing can run.</Note>}
    </>
  );
}
