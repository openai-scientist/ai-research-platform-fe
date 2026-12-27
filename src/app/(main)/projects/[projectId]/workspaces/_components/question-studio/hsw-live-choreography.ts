import type { QuestionPhaseKey } from "@/lib/api/services/hsw";

import type {
  LiveActorKind,
  LiveAgentChoreography,
  LivePipelineStage,
} from "../data-studio/sheet/live-agent-choreography";
import { pipelineStates } from "../data-studio/sheet/pipeline-states";
import type { LiveThinkingStep, TimelineActor } from "../data-studio/timeline-reducer";

interface StageBlueprint {
  id: string;
  label: string;
  match: RegExp;
}

const HSW_PHASE_PIPELINES: Record<QuestionPhaseKey, readonly StageBlueprint[]> = {
  context: [
    {
      id: "data_card",
      label: "Read the data",
      match: /context\s*index|read_input|data\s*card|pin|contract|schema|role|holdout|dataset|handoff/i,
    },
    { id: "problem", label: "Set the goal", match: /intake|problem|scope|charter/i },
    { id: "purpose", label: "Use of the findings", match: /purpose|decision|stakes|if_a|if_b|fork/i },
    { id: "ethics", label: "Ethics & privacy", match: /ethic|privacy|warning|consent|bias|fair|sensitive/i },
  ],
  question: [
    {
      id: "leads",
      label: "Read the data",
      match: /read_input|data_handoff|lead|analyse_data|exploration|pattern|finding|column/i,
    },
    { id: "draft", label: "Propose questions", match: /draft|propos|question|candidat|formulat|withdraw|take\s*back/i },
    { id: "grounds", label: "Link to sources", match: /ref|ground|source|document|evidence|replaces|revise/i },
    { id: "threats", label: "Find weak points", match: /threat|rival|confound|leak|ceiling|claim|done_when/i },
  ],
  literature: [
    { id: "protocol", label: "Plan the review", match: /protocol|criteri|query|plan|review/i },
    { id: "search", label: "Search sources", match: /search|arxiv|semantic|openalex|pubmed|fetch|retriev|paper/i },
    { id: "screen", label: "Screen papers", match: /screen|includ|exclud|triage|abstract|full[- ]text/i },
    { id: "verify", label: "Verify quotes", match: /verif|quote|extract|evidence|card/i },
  ],
  synthesis: [
    { id: "collect", label: "Gather evidence", match: /evidence|source|entry|study|data|matrix|compar/i },
    {
      id: "gaps",
      label: "Find what is missing",
      match: /gap|missing|open|unexplored|tension|contradict|theor|mechanism/i,
    },
    {
      id: "challenge",
      label: "Question each one",
      match: /challenge|score|review|withdraw|take\s*back|revis|propos/i,
    },
    { id: "choose", label: "Choose the main one", match: /choos|select|primary|main\s*question|lock|confirm/i },
  ],
  hypothesis: [
    { id: "claim", label: "Write claims", match: /hypothes|claim|statement|propos|write/i },
    { id: "variables", label: "Pick columns", match: /column|variable|predictor|outcome|feature|data/i },
    {
      id: "falsify",
      label: "Set what proves it wrong",
      match: /falsif|refut|threshold|test|bar|metric|auc|effect|sesoi/i,
    },
    { id: "rivals", label: "Other explanations", match: /rival|alternat|null|control|robust/i },
  ],
  critique: [
    { id: "audit", label: "Check the work", match: /critique|audit|check|evaluat|feasib/i },
    { id: "objections", label: "Find weak points", match: /objection|challenge|skeptic|weak|risk|flaw/i },
    { id: "resolve", label: "Answer and fix", match: /answer|resolv|fix|revis|address|limitation/i },
    { id: "verdict", label: "Say if it is ready", match: /readi|exit|verdict|pass|sign/i },
  ],
  handoff: [
    { id: "exits", label: "Last checks", match: /exit|gate|check|blocker|readi/i },
    { id: "limits", label: "Note the limits", match: /limitation|constraint|warning|carry/i },
    { id: "brief", label: "Write the brief", match: /brief|handoff|package|design|summary/i },
    { id: "deliver", label: "Hand off", match: /hand\s*off|publish|deliver|complete|done/i },
  ],
};

const OBJECT_LABELS: Record<string, string> = {
  purpose: "decision purpose & stakes",
  intake: "research problem & scope",
  question: "research question",
  hypothesis: "hypothesis specification",
  gap: "research gap",
  card: "verified source card",
  critique: "independent critique",
  challenge: "independent challenge",
  decision: "recorded decision",
  handoff: "handoff package",
  data_handoff: "pinned Data Card",
  ethics: "ethics checklist",
  protocol: "review protocol",
  search: "literature search",
  screening: "screening decision",
};

/**
 * Turns raw backend tool/object labels like `Read object purpose-4638bd654bbea9c9`
 * into clear, human-readable research actions.
 */
export function humanizeHswAction(raw: string): string {
  const trimmed = raw
    .trim()
    .replace(/^Done:\s*/i, "")
    .replace(/\s*\(\d+(?:\.\d+)?\s*(?:ms|s)\)\.?$/i, "")
    .trim();
  if (!trimmed) return "";

  const readInput = trimmed.match(/^read\s+object\s+input:[a-f0-9-]+(?:@\d+)?$/i);
  if (readInput) return "Reading pinned Data Card";

  const readObj = trimmed.match(/^read\s+object\s+([a-z_]+)(?:[:-][a-f0-9-]+(?:@\d+)?)?$/i);
  if (readObj) {
    const kind = (readObj[1] ?? "").toLowerCase();
    const friendly = OBJECT_LABELS[kind] ?? kind.replaceAll("_", " ");
    return `Reading ${friendly}`;
  }

  const readRecPage = trimmed.match(/^read\s+record:(\d+)\s+from\s+page\s+(\d+)$/i);
  if (readRecPage) {
    return `Reading Page ${readRecPage[2]} · Record #${readRecPage[1]}`;
  }

  // Strip opaque UUIDs or hex suffixes on any embedded object IDs (e.g. `input:2a8172aa-...` or `question-9f2a1c4b8e`).
  return trimmed
    .replace(/\b([a-z_]+):[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}(?:@\d+)?\b/gi, (_, prefix: string) => {
      const kind = prefix.toLowerCase();
      return kind === "input" ? "pinned Data Card" : (OBJECT_LABELS[kind] ?? kind.replaceAll("_", " "));
    })
    .replace(/\b([a-z_]+)-[a-f0-9]{8,}\b/gi, (_, prefix: string) => {
      const kind = prefix.toLowerCase();
      return OBJECT_LABELS[kind] ?? kind.replaceAll("_", " ");
    })
    .replace(/\s+/g, " ")
    .trim();
}

function extractFocusedColumns(haystack: string, columns: readonly string[]): string[] {
  if (!haystack || columns.length === 0) return [];
  const lower = haystack.toLowerCase();
  const hits: string[] = [];
  const ordered = [...columns].sort((a, b) => b.length - a.length);
  for (const col of ordered) {
    if (col.length < 2) continue;
    const escaped = col.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(^|[^a-z0-9_])${escaped}([^a-z0-9_]|$)`, "i").test(lower)) {
      hits.push(col);
      if (hits.length >= 3) break;
    }
  }
  return hits;
}

export function deriveHswLiveChoreography({
  activePhase,
  working,
  activeLiveStep,
  liveSteps,
  activeActor,
  fallbackAction,
  columns = [],
}: {
  activePhase: QuestionPhaseKey;
  working: boolean;
  activeLiveStep: LiveThinkingStep | null | undefined;
  liveSteps?: readonly LiveThinkingStep[];
  activeActor?: TimelineActor | null;
  fallbackAction: string;
  columns?: readonly string[];
}): LiveAgentChoreography {
  const rawAction = activeLiveStep?.label?.trim() || fallbackAction;
  const rawDetail = activeLiveStep?.detail?.trim() || null;
  const action = humanizeHswAction(rawAction) || fallbackAction;
  const detail = rawDetail ? humanizeHswAction(rawDetail) : null;
  const combined = `${rawAction} ${rawDetail ?? ""}`.trim();

  const isCritic =
    activeActor === "critic" ||
    (activePhase === "critique" &&
      /\b(critic|skeptic|critique|objection|audit|challenge|independent review)\b/i.test(combined)) ||
    /\b(critic|skeptic|independent critique|conclude the check of an answer)\b/i.test(combined);
  const actor: LiveActorKind = isCritic ? "critic" : "agent";

  const blueprint = HSW_PHASE_PIPELINES[activePhase] ?? HSW_PHASE_PIPELINES.context;
  let activeIndex = working ? 0 : -1;
  if (working) {
    for (let i = blueprint.length - 1; i >= 0; i -= 1) {
      if (blueprint[i].match.test(combined)) {
        activeIndex = i;
        break;
      }
    }
  }

  const stages = pipelineStates(blueprint, activeIndex, liveSteps);

  return {
    working,
    actor,
    actorCode: isCritic ? "CR" : "HA",
    actorName: isCritic ? "Critic" : "Hypothesis agent",
    action,
    detail,
    stages,
    activeStageId: activeIndex >= 0 ? (blueprint[activeIndex]?.id ?? null) : null,
    focusedColumns: working ? extractFocusedColumns(combined, columns) : [],
    focusedIssueHint: null,
  };
}
