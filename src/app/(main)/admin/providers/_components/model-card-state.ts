import type { ModelProfile, ModelRole } from "@/lib/api/services/fetch-admin";

import { RUN_MODEL_DETAILS } from "../../_components/run-models";
import type { ChipTone } from "./connection-card";
import { hostOf } from "./provider-data";

export interface ModelTestOutcome {
  ok: boolean;
  latency: number | null;
  message: string;
  version: string;
}

export interface ModelStatusChip {
  tone: ChipTone;
  label: string;
  spinning?: boolean;
  tooltip?: string;
}

export type ModelCardMeta =
  | { kind: "configured"; model: string; host: string }
  | { kind: "unconfigured"; text: string; ctaLabel: string | null };

export interface ModelCardViewState {
  configured: boolean;
  chips: ModelStatusChip[];
  meta: ModelCardMeta;
  actionLabel: string;
}

/** A test result belongs to the profile it ran against; a later save makes it stale. */
export const modelProfileVersion = (profile: ModelProfile): string =>
  `${profile.base_url}\n${profile.model}\n${profile.updated_at}`;

/** True when a profile has both a base URL and a model saved and can be tested. */
export function isModelProfileConfigured(profile: ModelProfile | null | undefined): profile is ModelProfile {
  return Boolean(profile?.base_url && profile.model);
}

/**
 * Pure presentation state for one Model connections card (`stage`, `review`, or `explore`):
 * - Configured: Key saved / No key badge + optional Testing or Connected / Test failed badge + `model · host`
 * - Explore not set: `Not set · uses the Stage model` + quiet `Set up` callout
 * - Stage / Review not configured: `Not configured` warning + `Runs cannot start until it is saved.`
 */
export function deriveModelCardState(
  role: ModelRole,
  profile: ModelProfile | null | undefined,
  outcome: ModelTestOutcome | undefined,
  testing: boolean,
): ModelCardViewState {
  const details = RUN_MODEL_DETAILS[role];

  if (!isModelProfileConfigured(profile)) {
    if (role === "explore") {
      return {
        configured: false,
        chips: [{ tone: "muted", label: "Not set · uses the Stage model" }],
        meta: {
          kind: "unconfigured",
          text: "Separate key for Explore & workspace answers",
          ctaLabel: "Set up",
        },
        actionLabel: "Set up the explore model",
      };
    }

    return {
      configured: false,
      chips: [{ tone: "warn", label: "Not configured" }],
      meta: {
        kind: "unconfigured",
        text: "Runs cannot start until it is saved.",
        ctaLabel: null,
      },
      actionLabel: `Configure the ${details.title.toLowerCase()}`,
    };
  }

  const freshOutcome = outcome?.version === modelProfileVersion(profile) ? outcome : undefined;
  const chips: ModelStatusChip[] = [
    profile.has_api_key ? { tone: "ok", label: "Key saved" } : { tone: "warn", label: "No key" },
  ];

  if (testing) {
    chips.push({ tone: "muted", label: "Testing", spinning: true });
  } else if (freshOutcome) {
    chips.push(
      freshOutcome.ok
        ? {
            tone: "ok",
            label: freshOutcome.latency === null ? "Connected" : `Connected · ${freshOutcome.latency} ms`,
          }
        : {
            tone: "error",
            label: "Test failed",
            tooltip: freshOutcome.message,
          },
    );
  }

  return {
    configured: true,
    chips,
    meta: {
      kind: "configured",
      model: profile.model,
      host: profile.base_url ? hostOf(profile.base_url) : "",
    },
    actionLabel: `Edit the ${details.title.toLowerCase()}`,
  };
}
