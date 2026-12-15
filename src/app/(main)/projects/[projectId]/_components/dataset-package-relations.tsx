"use client";
"use no memo";

import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";

import {
  Background,
  Controls,
  EdgeLabelRenderer,
  type EdgeProps,
  type EdgeTypes,
  getBezierPath,
  getStraightPath,
  Handle,
  MiniMap,
  type NodeProps,
  type NodeTypes,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useStore,
} from "@xyflow/react";
import { cn } from "cn";
import {
  AlertTriangle,
  ArrowDown,
  Check,
  Crown,
  FileText,
  KeyRound,
  Layers,
  Link2,
  Link2Off,
  Sparkles,
  Table2,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  availableJoinKeysForResource,
  buildRelationDiagramModel,
  type CombineReport,
  formatRelationSummary,
  type PackageRelationSuggestion,
  type PackageResourceRole,
  type RelationAsideItem,
  type RelationDiagramModel,
  type RelationDiagramNode,
  type RelationDiagramResourceInput,
  type RelationLookupBranch,
  type RelationSecondaryStackGroup,
  type RelationStackItem,
} from "@/lib/api/services/dataset-package-schemas";

import { ResourceRoleBadge } from "./dataset-package-badge";
import {
  buildRelationFlowLayout,
  type RelationFlowEdge,
  type RelationFlowLayout,
  type ResourceFlowNode,
  type ResourceFlowNodeData,
  type StackGroupFlowNode,
} from "./dataset-package-relations-layout";

export type RelationDiagramResource = RelationDiagramResourceInput;

export interface DatasetPackageRelationsProps {
  resources: readonly RelationDiagramResource[];
  suggestion?: PackageRelationSuggestion | null;
  combineReport?: CombineReport | null;
  detecting?: boolean;
  customized?: boolean;
  selectedResource?: string;
  onSelectResource?: (name: string) => void;
  /** When true, clicking a card, connector line, or aside row opens an inline edit popover. */
  editable?: boolean;
  disabled?: boolean;
  onChangeRole?: (resourceName: string, nextRole: PackageResourceRole, preferredKey?: string | null) => void;
  onChangeKey?: (resourceName: string, nextKey: string) => void;
  onApplySuggestion?: (resourceName: string, role: PackageResourceRole, key?: string | null) => void;
  /** Optional right-aligned header control (e.g. "Customize" toggle in the builder). */
  headerAction?: ReactNode;
  /** Omit outer Card wrapper when embedded inside the builder dialog. */
  compact?: boolean;
  /** Omit the one-line summary header when rendered as a secondary preview pane. */
  hideSummary?: boolean;
  /** Keep the advisory canvas legible in a horizontally scrollable area. */
  readableCanvas?: boolean;
}

interface RelationFlowInteraction {
  allResources: readonly RelationDiagramResource[];
  selectedResource?: string;
  editable: boolean;
  disabled: boolean;
  onSelectResource?: (name: string) => void;
  onChangeRole?: (resourceName: string, nextRole: PackageResourceRole, preferredKey?: string | null) => void;
  onChangeKey?: (resourceName: string, nextKey: string) => void;
  onApplySuggestion?: (resourceName: string, role: PackageResourceRole, key?: string | null) => void;
}

const RelationFlowInteractionContext = createContext<RelationFlowInteraction>({
  allResources: [],
  editable: false,
  disabled: false,
});

function useDesktopCanvasMedia(): boolean {
  const [isDesktop, setIsDesktop] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(min-width: 768px)");
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  return isDesktop;
}

function ResourceNodeIcon({ role, suggested = false }: { role: PackageResourceRole; suggested?: boolean }) {
  if (suggested) {
    return <Sparkles className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />;
  }
  if (role === "aside") {
    return <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />;
  }
  if (role === "stack") {
    return <Layers className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />;
  }
  return (
    <Table2
      className={cn(
        "size-3.5 shrink-0",
        role === "primary" ? "text-sky-600 dark:text-sky-400" : "text-violet-600 dark:text-violet-400",
      )}
      aria-hidden="true"
    />
  );
}

function formatNodeStats(node: RelationDiagramNode): string {
  const parts: string[] = [];
  if (node.row_count !== null) {
    parts.push(`${node.approximate ? "~" : ""}${node.row_count.toLocaleString("en-US")} rows`);
  }
  if (node.column_names.length > 0) {
    parts.push(`${node.column_names.length} ${node.column_names.length === 1 ? "col" : "cols"}`);
  }
  return parts.join(" · ");
}

interface RelationPopoverProps {
  node: RelationDiagramNode;
  allResources: readonly RelationDiagramResource[];
  suggested?: boolean;
  suggestedRole?: PackageResourceRole;
  suggestedKey?: string | null;
  edgeLabel?: string;
  reason?: string | null;
  disabled?: boolean;
  onChangeRole?: (resourceName: string, nextRole: PackageResourceRole, preferredKey?: string | null) => void;
  onChangeKey?: (resourceName: string, nextKey: string) => void;
  onApplySuggestion?: (resourceName: string, role: PackageResourceRole, key?: string | null) => void;
  children: ReactNode;
}

function RelationEditPopover({
  node,
  allResources,
  suggested = false,
  suggestedRole,
  suggestedKey,
  edgeLabel,
  reason,
  disabled = false,
  onChangeRole,
  onChangeKey,
  onApplySuggestion,
  children,
}: RelationPopoverProps) {
  const [open, setOpen] = useState(false);

  const joinKeyOptions = useMemo(
    () => (node.isTabular ? availableJoinKeysForResource(allResources, node.name) : []),
    [allResources, node.isTabular, node.name],
  );
  const otherTabularResources = useMemo(
    () => allResources.filter((item) => item.name !== node.name && item.column_names.length > 0),
    [allResources, node.name],
  );

  const isLookupLike = node.role === "lookup" || (suggested && suggestedRole === "lookup");
  const activeKey = node.role === "lookup" ? (node.key ?? "") : (suggestedKey ?? "");
  const primaryHasColumns = allResources.some((item) => item.role === "primary" && item.column_names.length > 0);
  const needsManualKey =
    isLookupLike && joinKeyOptions.length === 0 && (node.column_names.length === 0 || !primaryHasColumns);
  const statsText = formatNodeStats(node);

  let joinKeyControl: ReactNode = null;
  if (isLookupLike) {
    let inputEl: ReactNode;
    if (joinKeyOptions.length > 0) {
      inputEl = (
        <Select
          disabled={disabled}
          value={activeKey}
          onValueChange={(nextKey) => {
            if (suggested && onApplySuggestion) {
              onApplySuggestion(node.name, "lookup", nextKey);
            } else if (onChangeKey) {
              onChangeKey(node.name, nextKey);
            }
          }}
        >
          <SelectTrigger size="sm" className="w-full" aria-label={`Join key for ${node.name}`}>
            <SelectValue placeholder="Choose join key" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {joinKeyOptions.map((opt) => (
                <SelectItem key={opt.key} value={opt.key}>
                  <span>{opt.key}</span>
                  {opt.chained && <span className="ml-1 text-muted-foreground text-xs">via {opt.via}</span>}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      );
    } else if (needsManualKey) {
      inputEl = (
        <Input
          value={activeKey}
          disabled={disabled}
          placeholder="Join key column"
          aria-label={`Join key for ${node.name}`}
          className="h-7 text-xs"
          onChange={(event) => {
            if (onChangeKey) onChangeKey(node.name, event.target.value);
          }}
        />
      );
    } else {
      inputEl = <p className="text-muted-foreground text-xs">No shared columns with primary or joined lookups.</p>;
    }
    joinKeyControl = (
      <div className="flex flex-col gap-1">
        <span className="font-medium text-xs">Join key</span>
        {inputEl}
      </div>
    );
  }

  let popoverBody: ReactNode;
  if (!node.isTabular) {
    popoverBody = (
      <p className="text-muted-foreground text-xs">
        Non-tabular files stay with the package as Aside and are not combined into the analysis table.
      </p>
    );
  } else if (node.role === "primary") {
    popoverBody = (
      <div className="flex flex-col gap-2.5">
        <p className="text-muted-foreground text-xs">Primary table that other files stack onto or join into.</p>
        {otherTabularResources.length > 0 && onChangeRole && (
          <div className="flex flex-col gap-1">
            <span className="font-medium text-xs">Switch primary table</span>
            <Select
              disabled={disabled}
              value={node.name}
              onValueChange={(nextPrimaryName) => {
                if (nextPrimaryName && nextPrimaryName !== node.name) {
                  onChangeRole(nextPrimaryName, "primary");
                  setOpen(false);
                }
              }}
            >
              <SelectTrigger size="sm" className="w-full" aria-label="Switch primary table">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value={node.name}>{node.name} (Primary)</SelectItem>
                  {otherTabularResources.map((item) => (
                    <SelectItem key={item.name} value={item.name}>
                      {item.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        )}
      </div>
    );
  } else {
    popoverBody = (
      <div className="flex flex-col gap-2.5">
        {reason && <p className="text-muted-foreground text-xs leading-relaxed">{reason}</p>}
        {joinKeyControl}

        <Separator />

        <div className="flex flex-col gap-1.5">
          {suggested && onApplySuggestion && (
            <Button
              type="button"
              size="sm"
              className="w-full justify-start"
              disabled={disabled}
              onClick={() => {
                onApplySuggestion(node.name, suggestedRole ?? "lookup", suggestedKey ?? joinKeyOptions[0]?.key ?? null);
                setOpen(false);
              }}
            >
              <Check data-icon="inline-start" />
              Apply suggestion
            </Button>
          )}

          {node.role === "aside" && !suggested && onChangeRole && (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full justify-start"
                disabled={disabled}
                onClick={() => {
                  onChangeRole(node.name, "lookup", suggestedKey ?? joinKeyOptions[0]?.key ?? null);
                  setOpen(false);
                }}
              >
                <Link2 data-icon="inline-start" />
                Join as lookup
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full justify-start"
                disabled={disabled}
                onClick={() => {
                  onChangeRole(node.name, "stack");
                  setOpen(false);
                }}
              >
                <Layers data-icon="inline-start" />
                Stack under primary
              </Button>
            </>
          )}

          {node.role === "stack" && onChangeRole && joinKeyOptions.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="w-full justify-start"
              disabled={disabled}
              onClick={() => {
                onChangeRole(node.name, "lookup", joinKeyOptions[0]?.key ?? null);
                setOpen(false);
              }}
            >
              <Link2 data-icon="inline-start" />
              Join as lookup
            </Button>
          )}

          {onChangeRole && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="w-full justify-start"
              disabled={disabled}
              onClick={() => {
                onChangeRole(node.name, "primary");
                setOpen(false);
              }}
            >
              <Crown data-icon="inline-start" />
              Set as primary
            </Button>
          )}

          {(node.role === "lookup" || node.role === "stack") && onChangeRole && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="w-full justify-start text-muted-foreground hover:text-foreground"
              disabled={disabled}
              onClick={() => {
                onChangeRole(node.name, "aside");
                setOpen(false);
              }}
            >
              <Link2Off data-icon="inline-start" />
              {node.role === "lookup" ? "Remove relation (keep aside)" : "Remove from stack (keep aside)"}
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="center" className="w-72 gap-3 p-3">
        <PopoverHeader>
          <div className="flex items-start justify-between gap-2">
            <PopoverTitle className="break-words text-sm leading-snug">{node.name}</PopoverTitle>
            {suggested ? (
              <Badge
                variant="outline"
                className="shrink-0 border-amber-500/50 bg-amber-500/10 font-normal text-amber-900 dark:text-amber-200"
              >
                Suggested
              </Badge>
            ) : (
              <ResourceRoleBadge role={node.role} />
            )}
          </div>
          <PopoverDescription className="text-xs tabular-nums">
            <span className="uppercase">{node.format}</span>
            {statsText ? ` · ${statsText}` : ""}
            {edgeLabel && isLookupLike ? ` · ${edgeLabel}` : ""}
          </PopoverDescription>
        </PopoverHeader>

        {popoverBody}
      </PopoverContent>
    </Popover>
  );
}

interface TableNodeCardProps {
  node: RelationDiagramNode;
  allResources: readonly RelationDiagramResource[];
  selected: boolean;
  highlight?: boolean;
  suggested?: boolean;
  suggestedRole?: PackageResourceRole;
  suggestedKey?: string | null;
  edgeLabel?: string;
  reason?: string | null;
  editable?: boolean;
  disabled?: boolean;
  /** Hide the inline Apply button underneath the card when the edge label already hosts Apply. */
  showInlineApply?: boolean;
  onSelect?: (name: string) => void;
  onChangeRole?: (resourceName: string, nextRole: PackageResourceRole, preferredKey?: string | null) => void;
  onChangeKey?: (resourceName: string, nextKey: string) => void;
  onApplySuggestion?: (resourceName: string, role: PackageResourceRole, key?: string | null) => void;
}

function TableNodeCard({
  node,
  allResources,
  selected,
  highlight = false,
  suggested = false,
  suggestedRole,
  suggestedKey,
  edgeLabel,
  reason,
  editable = false,
  disabled = false,
  showInlineApply = true,
  onSelect,
  onChangeRole,
  onChangeKey,
  onApplySuggestion,
}: TableNodeCardProps) {
  const stats = formatNodeStats(node);
  const tooltipText = node.filename && node.filename !== node.name ? `${node.name} (${node.filename})` : node.name;
  const interactive = Boolean(editable) || onSelect !== undefined;

  const cardSurface = (
    <div
      data-slot="relation-card"
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-lg border px-3 py-2.5 text-left transition-colors",
        highlight && "border-sky-500/50 bg-sky-500/5 shadow-xs",
        suggested && "border-amber-500/55 border-dashed bg-amber-500/5",
        !highlight && !suggested && "border-border bg-card shadow-2xs",
        selected && "ring-2 ring-ring/50",
        interactive && "cursor-pointer hover:border-foreground/30 hover:bg-muted/40",
      )}
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <ResourceNodeIcon role={node.role} suggested={suggested} />
          {suggested ? (
            <Badge
              variant="outline"
              className="shrink-0 border-amber-500/50 bg-amber-500/10 font-normal text-amber-900 dark:text-amber-200"
            >
              Check
            </Badge>
          ) : (
            <ResourceRoleBadge role={node.role} />
          )}
        </div>
        <span className="shrink-0 font-mono text-[10px] text-muted-foreground uppercase">{node.format}</span>
      </div>

      <Tooltip>
        <TooltipTrigger asChild>
          <span className="block break-words font-medium text-foreground text-sm leading-snug">{node.name}</span>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs break-words">{tooltipText}</TooltipContent>
      </Tooltip>

      {stats && <span className="text-muted-foreground text-xs tabular-nums">{stats}</span>}
      {suggested && reason && <span className="text-amber-900 text-xs leading-snug dark:text-amber-200">{reason}</span>}
    </div>
  );

  let triggerElement: ReactNode = cardSurface;
  if (editable) {
    triggerElement = (
      <RelationEditPopover
        node={node}
        allResources={allResources}
        suggested={suggested}
        suggestedRole={suggestedRole}
        suggestedKey={suggestedKey}
        edgeLabel={edgeLabel}
        reason={reason}
        disabled={disabled}
        onChangeRole={onChangeRole}
        onChangeKey={onChangeKey}
        onApplySuggestion={onApplySuggestion}
      >
        <button
          type="button"
          disabled={disabled}
          aria-label={`Edit relationship for ${node.name}`}
          className="nodrag nopan w-full min-w-0 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {cardSurface}
        </button>
      </RelationEditPopover>
    );
  } else if (onSelect) {
    triggerElement = (
      <button
        type="button"
        onClick={() => onSelect(node.name)}
        aria-label={`Inspect ${node.name}`}
        className="nodrag nopan w-full min-w-0 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {cardSurface}
      </button>
    );
  } else {
    triggerElement = (
      <div
        // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users can focus diagram nodes to read details.
        tabIndex={0}
        className="w-full min-w-0 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {cardSurface}
      </div>
    );
  }

  if (!showInlineApply || !suggested || !editable || !onApplySuggestion) {
    return triggerElement;
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {triggerElement}
      <div className="flex items-center justify-end gap-1.5">
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={disabled}
          className="nodrag nopan"
          onClick={() => onApplySuggestion(node.name, suggestedRole ?? "lookup", suggestedKey ?? null)}
        >
          <Check data-icon="inline-start" />
          Apply
        </Button>
      </div>
    </div>
  );
}

interface EdgeConnectorPillProps {
  branch: RelationLookupBranch;
  /** Optional shortened chip text (e.g. `"order_id · N→1"`); full `branch.edgeLabel` appears on hover and in the popover. */
  displayLabel?: string;
  /** Keep icon, key, and cardinality on a single compact line (used on the React Flow canvas to prevent border overlap). */
  singleLine?: boolean;
  allResources: readonly RelationDiagramResource[];
  editable: boolean;
  disabled: boolean;
  onChangeRole?: (resourceName: string, nextRole: PackageResourceRole, preferredKey?: string | null) => void;
  onChangeKey?: (resourceName: string, nextKey: string) => void;
  onApplySuggestion?: (resourceName: string, role: PackageResourceRole, key?: string | null) => void;
}

function EdgeConnectorPill({
  branch,
  displayLabel,
  singleLine = false,
  allResources,
  editable,
  disabled,
  onChangeRole,
  onChangeKey,
  onApplySuggestion,
}: EdgeConnectorPillProps) {
  let pillToneClass = "border-amber-500/50 bg-amber-500/10 text-amber-900 dark:text-amber-200";
  if (branch.suggested) {
    pillToneClass = "border-amber-500/60 border-dashed bg-card text-amber-900 shadow-xs dark:text-amber-200";
  } else if (branch.key) {
    pillToneClass = "border-violet-500/35 bg-card text-foreground shadow-xs";
  }

  const shownLabel = displayLabel ?? branch.edgeLabel;
  const hasExpandedTooltip = shownLabel !== branch.edgeLabel || singleLine;
  const sepIndex = singleLine ? shownLabel.lastIndexOf(" · ") : -1;
  const primaryPart = sepIndex > 0 ? shownLabel.slice(0, sepIndex) : shownLabel;
  const trailingPart = sepIndex > 0 ? shownLabel.slice(sepIndex + 3) : null;

  const pillContent = (
    <span
      data-slot="relation-edge"
      title={hasExpandedTooltip ? branch.edgeLabel : undefined}
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] leading-none transition-colors",
        singleLine ? "flex-nowrap" : "flex-wrap leading-snug",
        pillToneClass,
        editable && "cursor-pointer hover:border-foreground/40 hover:bg-muted/80",
      )}
    >
      <KeyRound
        className={cn(
          "size-3 shrink-0",
          branch.suggested || !branch.key
            ? "text-amber-600 dark:text-amber-400"
            : "text-violet-600 dark:text-violet-400",
        )}
        aria-hidden="true"
      />
      {singleLine ? (
        <>
          <span className="min-w-0 truncate font-mono">{primaryPart}</span>
          {trailingPart && (
            <>
              <span className="shrink-0 text-muted-foreground/75" aria-hidden="true">
                ·
              </span>
              <span className="shrink-0 font-medium font-mono text-[10.5px] text-muted-foreground tabular-nums">
                {trailingPart}
              </span>
            </>
          )}
        </>
      ) : (
        <span className="break-words font-mono">{shownLabel}</span>
      )}
    </span>
  );

  const wrappedPill = hasExpandedTooltip ? (
    <Tooltip>
      <TooltipTrigger asChild>{pillContent}</TooltipTrigger>
      <TooltipContent className="font-mono text-xs">{branch.edgeLabel}</TooltipContent>
    </Tooltip>
  ) : (
    pillContent
  );

  if (!editable) return wrappedPill;

  return (
    <RelationEditPopover
      node={branch.node}
      allResources={allResources}
      suggested={branch.suggested}
      suggestedRole="lookup"
      suggestedKey={branch.key}
      edgeLabel={branch.edgeLabel}
      reason={branch.reason}
      disabled={disabled}
      onChangeRole={onChangeRole}
      onChangeKey={onChangeKey}
      onApplySuggestion={onApplySuggestion}
    >
      <button
        type="button"
        disabled={disabled}
        aria-label={`Edit join ${branch.edgeLabel} for ${branch.node.name}`}
        className="nodrag nopan max-w-full rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {wrappedPill}
      </button>
    </RelationEditPopover>
  );
}

// ---------- React Flow custom nodes & edges (desktop / md+) ----------

const HIDDEN_HANDLE_STYLE = { opacity: 0, border: 0, width: 4, height: 4, minWidth: 0, minHeight: 0 } as const;

function NodeHandles() {
  return (
    <>
      <Handle type="target" position={Position.Left} id="lt" style={HIDDEN_HANDLE_STYLE} isConnectable={false} />
      <Handle type="source" position={Position.Left} id="ls" style={HIDDEN_HANDLE_STYLE} isConnectable={false} />
      <Handle type="target" position={Position.Right} id="rt" style={HIDDEN_HANDLE_STYLE} isConnectable={false} />
      <Handle type="source" position={Position.Right} id="rs" style={HIDDEN_HANDLE_STYLE} isConnectable={false} />
      <Handle type="target" position={Position.Top} id="tt" style={HIDDEN_HANDLE_STYLE} isConnectable={false} />
      <Handle type="source" position={Position.Top} id="ts" style={HIDDEN_HANDLE_STYLE} isConnectable={false} />
      <Handle type="target" position={Position.Bottom} id="bt" style={HIDDEN_HANDLE_STYLE} isConnectable={false} />
      <Handle type="source" position={Position.Bottom} id="bs" style={HIDDEN_HANDLE_STYLE} isConnectable={false} />
    </>
  );
}

function ResourceFlowNodeView({ data }: NodeProps<ResourceFlowNode>) {
  const ctx = useContext(RelationFlowInteractionContext);
  // Lookup check-level suggestions put the Apply button directly on the dashed edge label;
  // stack check-level suggestions keep an inline Apply button on the card.
  const showInlineApply = data.suggested && data.suggestedRole === "stack";

  return (
    <div style={{ width: data.width }} className="pointer-events-auto relative min-w-0">
      <NodeHandles />
      <TableNodeCard
        node={data.node}
        allResources={ctx.allResources}
        selected={ctx.selectedResource === data.node.name}
        highlight={data.highlight}
        suggested={data.suggested}
        suggestedRole={data.suggestedRole}
        suggestedKey={data.suggestedKey}
        edgeLabel={data.edgeLabel}
        reason={data.reason}
        editable={ctx.editable}
        disabled={ctx.disabled}
        showInlineApply={showInlineApply}
        onSelect={ctx.onSelectResource}
        onChangeRole={ctx.onChangeRole}
        onChangeKey={ctx.onChangeKey}
        onApplySuggestion={ctx.onApplySuggestion}
      />
    </div>
  );
}

function StackGroupNodeView({ data }: NodeProps<StackGroupFlowNode>) {
  return (
    <div
      data-slot="relation-stack-group"
      style={{ width: data.width, height: data.height }}
      className="pointer-events-none rounded-xl border border-emerald-500/35 border-dashed bg-emerald-500/[0.04] dark:border-emerald-400/35 dark:bg-emerald-400/[0.05]"
    >
      <div className="flex items-center gap-1.5 px-3 py-2 text-emerald-800 text-xs dark:text-emerald-300">
        <Layers className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate font-medium">
          Stacked rows ({data.stackCount}) · head: {data.headName}
        </span>
      </div>
    </div>
  );
}

const TARGET_ARROW_ANGLE: Record<Position, number> = {
  [Position.Top]: Math.PI / 2,
  [Position.Bottom]: -Math.PI / 2,
  [Position.Left]: 0,
  [Position.Right]: Math.PI,
};

function arrowHeadPath(x: number, y: number, angle: number): string {
  const pt = (along: number, across: number) =>
    `${x - along * Math.cos(angle) + across * Math.sin(angle)} ${y - along * Math.sin(angle) - across * Math.cos(angle)}`;
  return `M ${x} ${y} L ${pt(9, 4.5)} L ${pt(9, -4.5)} Z`;
}

function RelationFlowEdgeView({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps<RelationFlowEdge>) {
  const ctx = useContext(RelationFlowInteractionContext);
  if (!data) return null;

  const isStack = data.kind === "stack";
  const [edgePath, labelX, labelY] = isStack
    ? getStraightPath({ sourceX, sourceY, targetX, targetY })
    : getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, curvature: 0.25 });

  let strokeClass = "stroke-violet-500/65 dark:stroke-violet-400/70";
  let fillClass = "fill-violet-500/75 dark:fill-violet-400/80";
  if (isStack) {
    strokeClass = data.suggested
      ? "stroke-amber-500/75 dark:stroke-amber-400/80"
      : "stroke-emerald-500/65 dark:stroke-emerald-400/70";
    fillClass = data.suggested
      ? "fill-amber-500/85 dark:fill-amber-400/90"
      : "fill-emerald-500/75 dark:fill-emerald-400/80";
  } else if (data.suggested) {
    strokeClass = "stroke-amber-500/80 dark:stroke-amber-400/85";
    fillClass = "fill-amber-500/90 dark:fill-amber-400/90";
  }

  return (
    <>
      <path
        id={id}
        d={edgePath}
        fill="none"
        strokeWidth={data.suggested ? 2 : 1.75}
        strokeDasharray={data.suggested ? "6 4" : undefined}
        strokeLinecap="round"
        className={cn("react-flow__edge-path", strokeClass)}
      />
      <path d={arrowHeadPath(targetX, targetY, TARGET_ARROW_ANGLE[targetPosition])} className={fillClass} />

      {!isStack && data.branch && (
        <EdgeLabelRenderer>
          <div
            data-slot="relation-edge-label"
            data-suggested={data.suggested ? "true" : undefined}
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            }}
            className="nodrag nopan pointer-events-auto absolute z-10 flex max-w-[236px] flex-col items-center gap-1"
          >
            <EdgeConnectorPill
              branch={data.branch}
              displayLabel={data.compactEdgeLabel}
              singleLine
              allResources={ctx.allResources}
              editable={ctx.editable}
              disabled={ctx.disabled}
              onChangeRole={ctx.onChangeRole}
              onChangeKey={ctx.onChangeKey}
              onApplySuggestion={ctx.onApplySuggestion}
            />
            {data.suggested && ctx.editable && ctx.onApplySuggestion && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={ctx.disabled}
                className="nodrag nopan bg-card shadow-xs hover:bg-muted"
                onClick={(event) => {
                  event.stopPropagation();
                  ctx.onApplySuggestion?.(data.resourceName, "lookup", data.key);
                }}
              >
                <Check data-icon="inline-start" />
                Apply
              </Button>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const RELATION_NODE_TYPES: NodeTypes = {
  resource: ResourceFlowNodeView,
  stackGroup: StackGroupNodeView,
};

const RELATION_EDGE_TYPES: EdgeTypes = {
  relation: RelationFlowEdgeView,
};

function FitViewOnChange({ fitKey }: { fitKey: string }) {
  const flow = useReactFlow();
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);

  useEffect(() => {
    void fitKey;
    if (!width || !height) return;
    const timer = window.setTimeout(() => {
      const nodes = flow.getNodes();
      if (!nodes.length) return;
      void flow.fitView({ padding: 0.12, maxZoom: 1, minZoom: 0.4, duration: 180 });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [fitKey, flow, width, height]);

  return null;
}

function RelationFlowCanvas({
  layout,
  interaction,
  readableCanvas = false,
}: {
  layout: RelationFlowLayout;
  interaction: RelationFlowInteraction;
  readableCanvas?: boolean;
}) {
  if (layout.nodes.length === 0) {
    return (
      <div className="rounded-lg border border-dashed px-3 py-6 text-center text-muted-foreground text-xs">
        No primary table selected
      </div>
    );
  }

  const bounds = layout.nodes.reduce(
    (result, node) => ({
      minX: Math.min(result.minX, node.position.x),
      minY: Math.min(result.minY, node.position.y),
      maxX: Math.max(result.maxX, node.position.x + node.data.width),
      maxY: Math.max(result.maxY, node.position.y + node.data.height),
    }),
    { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
  );
  const canvasWidth = Math.ceil((bounds.maxX - bounds.minX) * 1.35 + 80);
  const canvasHeight = Math.max(layout.canvasHeight, Math.ceil((bounds.maxY - bounds.minY) * 1.35 + 80));

  return (
    <RelationFlowInteractionContext.Provider value={interaction}>
      <section
        tabIndex={readableCanvas ? 0 : undefined}
        aria-label={readableCanvas ? "Scrollable suggested relationship graph" : "Relationship graph"}
        className={cn(
          readableCanvas && "overflow-x-auto rounded-lg focus-visible:outline-2 focus-visible:outline-ring",
        )}
      >
        <div
          data-slot="relations-flow-canvas"
          style={{
            height: readableCanvas ? canvasHeight : layout.canvasHeight,
            minWidth: readableCanvas ? canvasWidth : undefined,
          }}
          className="relative w-full overflow-hidden rounded-lg border bg-background/70"
        >
          <ReactFlowProvider>
            <ReactFlow
              nodes={layout.nodes}
              edges={layout.edges}
              nodeTypes={RELATION_NODE_TYPES}
              edgeTypes={RELATION_EDGE_TYPES}
              fitView
              fitViewOptions={{ padding: 0.12, maxZoom: 1, minZoom: 0.4 }}
              nodesDraggable={false}
              nodesConnectable={false}
              elementsSelectable={false}
              nodesFocusable={false}
              edgesFocusable={false}
              panOnDrag
              zoomOnPinch
              zoomOnDoubleClick
              zoomOnScroll={false}
              preventScrolling={false}
              minZoom={0.35}
              maxZoom={1.6}
              proOptions={{ hideAttribution: true }}
              className={cn(
                "[--xy-background-color:transparent]",
                "[--xy-controls-button-background-color-hover:var(--muted)] [--xy-controls-button-background-color:var(--card)]",
                "[--xy-controls-button-color-hover:var(--foreground)] [--xy-controls-button-color:var(--foreground)]",
                "[--xy-controls-button-border-color:var(--border)]",
                "[--xy-minimap-background-color:var(--card)]",
                "[--xy-minimap-mask-background-color:color-mix(in_oklch,var(--muted)_70%,transparent)]",
                "[--xy-attribution-background-color:transparent]",
              )}
            >
              <Background gap={18} size={1} className="[&_circle]:fill-foreground/15" />
              <Controls showInteractive={false} position="bottom-left" />
              {layout.showMiniMap && (
                <MiniMap
                  position="bottom-right"
                  pannable
                  zoomable
                  style={{ width: 132, height: 80 }}
                  className="overflow-hidden rounded-md border border-border"
                  nodeClassName={(node) => {
                    if (node.type === "stackGroup") return "fill-emerald-500/20 stroke-emerald-500/50";
                    const data = node.data as ResourceFlowNodeData | undefined;
                    if (data?.suggested) return "fill-amber-500/60";
                    if (data?.node.role === "primary") return "fill-sky-500/75";
                    if (data?.node.role === "stack") return "fill-emerald-500/70";
                    return "fill-violet-500/70";
                  }}
                />
              )}
              <FitViewOnChange fitKey={layout.fitKey} />
            </ReactFlow>
          </ReactFlowProvider>
        </div>
      </section>
    </RelationFlowInteractionContext.Provider>
  );
}

// ---------- Responsive vertical list (390px / < 768px & SSR fallback) ----------

interface LookupBranchViewProps {
  branch: RelationLookupBranch;
  allResources: readonly RelationDiagramResource[];
  selectedResource?: string;
  editable: boolean;
  disabled: boolean;
  onSelectResource?: (name: string) => void;
  onChangeRole?: (resourceName: string, nextRole: PackageResourceRole, preferredKey?: string | null) => void;
  onChangeKey?: (resourceName: string, nextKey: string) => void;
  onApplySuggestion?: (resourceName: string, role: PackageResourceRole, key?: string | null) => void;
}

function LookupBranchView({
  branch,
  allResources,
  selectedResource,
  editable,
  disabled,
  onSelectResource,
  onChangeRole,
  onChangeKey,
  onApplySuggestion,
}: LookupBranchViewProps) {
  return (
    <div
      className="flex min-w-0 flex-col gap-1.5"
      data-slot="relation-branch"
      data-suggested={branch.suggested ? "true" : undefined}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <EdgeConnectorPill
          branch={branch}
          allResources={allResources}
          editable={editable}
          disabled={disabled}
          onChangeRole={onChangeRole}
          onChangeKey={onChangeKey}
          onApplySuggestion={onApplySuggestion}
        />
      </div>

      <TableNodeCard
        node={branch.node}
        allResources={allResources}
        selected={selectedResource === branch.node.name}
        suggested={branch.suggested}
        suggestedRole="lookup"
        suggestedKey={branch.key}
        edgeLabel={branch.edgeLabel}
        reason={branch.reason}
        editable={editable}
        disabled={disabled}
        onSelect={onSelectResource}
        onChangeRole={onChangeRole}
        onChangeKey={onChangeKey}
        onApplySuggestion={onApplySuggestion}
      />

      {branch.children.length > 0 && (
        <div
          className={cn(
            "ml-3 flex min-w-0 flex-col gap-2.5 border-l-2 pt-1 pl-3",
            branch.children.every((child) => child.suggested)
              ? "border-amber-500/45 border-dashed"
              : "border-violet-500/30",
          )}
        >
          {branch.children.map((child) => (
            <LookupBranchView
              key={child.node.name}
              branch={child}
              allResources={allResources}
              selectedResource={selectedResource}
              editable={editable}
              disabled={disabled}
              onSelectResource={onSelectResource}
              onChangeRole={onChangeRole}
              onChangeKey={onChangeKey}
              onApplySuggestion={onApplySuggestion}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function PrimaryStackColumn({
  model,
  allResources,
  selectedResource,
  editable,
  disabled,
  onSelectResource,
  onChangeRole,
  onChangeKey,
  onApplySuggestion,
}: {
  model: RelationDiagramModel;
  allResources: readonly RelationDiagramResource[];
  selectedResource?: string;
  editable: boolean;
  disabled: boolean;
  onSelectResource?: (name: string) => void;
  onChangeRole?: (resourceName: string, nextRole: PackageResourceRole, preferredKey?: string | null) => void;
  onChangeKey?: (resourceName: string, nextKey: string) => void;
  onApplySuggestion?: (resourceName: string, role: PackageResourceRole, key?: string | null) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2" data-slot="relation-primary-column">
      {model.primary ? (
        <TableNodeCard
          node={model.primary}
          allResources={allResources}
          highlight
          selected={selectedResource === model.primary.name}
          editable={editable}
          disabled={disabled}
          onSelect={onSelectResource}
          onChangeRole={onChangeRole}
          onChangeKey={onChangeKey}
          onApplySuggestion={onApplySuggestion}
        />
      ) : (
        <div className="rounded-lg border border-dashed px-3 py-4 text-center text-muted-foreground text-xs">
          No primary table selected
        </div>
      )}

      {model.stacks.length > 0 && (
        <div className="flex min-w-0 flex-col items-center gap-2 pt-0.5" data-slot="relation-stacks">
          <div className="flex flex-wrap items-center justify-center gap-1.5 text-center text-muted-foreground text-xs">
            <ArrowDown className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>
              Stacked rows ({model.stacks.length}){model.primary ? ` · head: ${model.primary.name}` : ""}
            </span>
          </div>
          <div className="flex w-full min-w-0 flex-col gap-2">
            {model.stacks.map((stack: RelationStackItem) => (
              <TableNodeCard
                key={stack.node.name}
                node={stack.node}
                allResources={allResources}
                selected={selectedResource === stack.node.name}
                suggested={stack.suggested}
                suggestedRole="stack"
                reason={stack.reason}
                editable={editable}
                disabled={disabled}
                onSelect={onSelectResource}
                onChangeRole={onChangeRole}
                onChangeKey={onChangeKey}
                onApplySuggestion={onApplySuggestion}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function AsideItemRow({
  item,
  allResources,
  selected,
  editable,
  disabled,
  onSelectResource,
  onChangeRole,
  onChangeKey,
  onApplySuggestion,
}: {
  item: RelationAsideItem;
  allResources: readonly RelationDiagramResource[];
  selected: boolean;
  editable: boolean;
  disabled: boolean;
  onSelectResource?: (name: string) => void;
  onChangeRole?: (resourceName: string, nextRole: PackageResourceRole, preferredKey?: string | null) => void;
  onChangeKey?: (resourceName: string, nextKey: string) => void;
  onApplySuggestion?: (resourceName: string, role: PackageResourceRole, key?: string | null) => void;
}) {
  const rowContent = (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-0.5 rounded-md border border-transparent px-2.5 py-1.5 text-left transition-colors sm:flex-row sm:items-baseline sm:justify-between sm:gap-3",
        selected && "border-border bg-muted/60",
        (editable || onSelectResource) && "cursor-pointer hover:border-border hover:bg-muted/40",
      )}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="break-words font-medium text-foreground text-xs">{item.node.name}</span>
        <span className="shrink-0 font-mono text-[10px] text-muted-foreground uppercase">{item.node.format}</span>
      </div>
      <span className="min-w-0 break-words text-muted-foreground text-xs sm:text-right">{item.reason}</span>
    </div>
  );

  if (editable) {
    return (
      <RelationEditPopover
        node={item.node}
        allResources={allResources}
        suggestedKey={item.suggestedKey}
        reason={item.reason}
        disabled={disabled}
        onChangeRole={onChangeRole}
        onChangeKey={onChangeKey}
        onApplySuggestion={onApplySuggestion}
      >
        <button
          type="button"
          disabled={disabled}
          aria-label={`Configure ${item.node.name}`}
          className="w-full min-w-0 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {rowContent}
        </button>
      </RelationEditPopover>
    );
  }

  if (onSelectResource) {
    return (
      <button
        type="button"
        onClick={() => onSelectResource(item.node.name)}
        className="w-full min-w-0 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {rowContent}
      </button>
    );
  }

  return rowContent;
}

/**
 * Interactive Data Package relations diagram powered by React Flow + Dagre on desktop/tablet
 * and a clean vertical list at 390px:
 * - Short "Detecting relationships…" state while inspecting/suggesting
 * - One-line summary above the canvas
 * - Primary table in the centre with stacked members grouped under their head
 * - Lookups fanned out left/right with labelled edges pointing to the table providing their key
 * - Check-level suggestions as dashed animated edges with an Apply button on the edge label
 * - Quiet "Kept, not joined" aside list with plain-English reasons below the canvas
 */
export function DatasetPackageRelations({
  resources,
  suggestion = null,
  combineReport = null,
  detecting = false,
  customized = false,
  selectedResource,
  onSelectResource,
  editable = false,
  disabled = false,
  onChangeRole,
  onChangeKey,
  onApplySuggestion,
  headerAction,
  compact = false,
  hideSummary = false,
  readableCanvas = false,
}: DatasetPackageRelationsProps) {
  const isDesktop = useDesktopCanvasMedia();

  const model = useMemo(
    () => buildRelationDiagramModel(resources, suggestion, combineReport),
    [resources, suggestion, combineReport],
  );

  const flowLayout = useMemo(() => buildRelationFlowLayout(model), [model]);

  const summaryText = useMemo(
    () => formatRelationSummary(model, combineReport, { customized }),
    [model, combineReport, customized],
  );

  const interaction = useMemo<RelationFlowInteraction>(
    () => ({
      allResources: resources,
      selectedResource,
      editable,
      disabled,
      onSelectResource,
      onChangeRole,
      onChangeKey,
      onApplySuggestion,
    }),
    [resources, selectedResource, editable, disabled, onSelectResource, onChangeRole, onChangeKey, onApplySuggestion],
  );

  const refused = Boolean(combineReport && (combineReport.status === "refused" || combineReport.refusals.length > 0));
  const showInlineSummary = compact && !hideSummary;

  const diagramBody = (
    <TooltipProvider delayDuration={250}>
      <div className="flex min-w-0 flex-col gap-3">
        {showInlineSummary && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <p className="font-medium text-foreground text-sm tabular-nums" data-slot="relations-summary">
                {detecting ? "Detecting relationships…" : summaryText}
              </p>
              {!detecting && model.sampled && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Badge variant="secondary" className="font-normal text-[11px]">
                      Sampled
                    </Badge>
                  </TooltipTrigger>
                  <TooltipContent>Match rates were estimated from a sample of rows.</TooltipContent>
                </Tooltip>
              )}
              {!detecting && refused && (
                <Badge
                  variant="outline"
                  className="gap-1 border-amber-500/40 bg-amber-500/10 font-normal text-amber-900 dark:text-amber-200"
                >
                  <AlertTriangle data-icon="inline-start" aria-hidden="true" />
                  Combination refused
                </Badge>
              )}
            </div>
            {headerAction && <div className="shrink-0">{headerAction}</div>}
          </div>
        )}

        {detecting ? (
          <div
            role="status"
            aria-label="Detecting relationships"
            className="flex flex-col gap-3 rounded-xl border border-dashed bg-muted/20 p-4"
          >
            <div className="flex items-center gap-2 text-muted-foreground text-sm">
              <Spinner />
              <span>Detecting relationships…</span>
            </div>
            <p className="text-muted-foreground text-xs">
              Checking shared keys, uniqueness, and matching columns across files.
            </p>
            <div className="grid gap-3 md:grid-cols-3">
              <Skeleton className="h-20 w-full rounded-lg" />
              <Skeleton className="h-24 w-full rounded-lg" />
              <Skeleton className="h-20 w-full rounded-lg" />
            </div>
          </div>
        ) : (
          <div className="flex min-w-0 flex-col gap-4 rounded-xl border bg-muted/20 p-3 sm:p-4">
            {/* Interactive React Flow + Dagre canvas on desktop/tablet (md+) */}
            {isDesktop && (
              <div className="hidden md:block">
                <RelationFlowCanvas layout={flowLayout} interaction={interaction} readableCanvas={readableCanvas} />
              </div>
            )}

            {/* Vertical list on narrow screens (390px / < md) and SSR */}
            <div
              data-slot="relations-vertical-list"
              className={cn("flex min-w-0 flex-col gap-3", isDesktop && "md:hidden")}
            >
              <PrimaryStackColumn
                model={model}
                allResources={resources}
                selectedResource={selectedResource}
                editable={editable}
                disabled={disabled}
                onSelectResource={onSelectResource}
                onChangeRole={onChangeRole}
                onChangeKey={onChangeKey}
                onApplySuggestion={onApplySuggestion}
              />
              {model.branches.length > 0 && (
                <div className="flex min-w-0 flex-col gap-3">
                  {model.branches.map((branch) => (
                    <LookupBranchView
                      key={branch.node.name}
                      branch={branch}
                      allResources={resources}
                      selectedResource={selectedResource}
                      editable={editable}
                      disabled={disabled}
                      onSelectResource={onSelectResource}
                      onChangeRole={onChangeRole}
                      onChangeKey={onChangeKey}
                      onApplySuggestion={onApplySuggestion}
                    />
                  ))}
                </div>
              )}
            </div>

            {editable && (
              <p className="text-muted-foreground text-xs">
                Click any table card or join line to change the key, remove a relation, or pick a different primary
                table.
              </p>
            )}

            {model.secondaryStackGroups.length > 0 && (
              <div className="flex min-w-0 flex-col gap-2 border-t pt-3" data-slot="relations-secondary-stacks">
                <div className="flex items-center gap-1.5">
                  <Layers className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span className="font-medium text-muted-foreground text-xs">Stackable file groups</span>
                </div>
                <div className="flex min-w-0 flex-col gap-2">
                  {model.secondaryStackGroups.map((group: RelationSecondaryStackGroup) => (
                    <div
                      key={group.head.name}
                      className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-dashed bg-background/70 px-3 py-2 text-xs"
                    >
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="break-words font-medium text-foreground">{group.head.name}</span>
                          <Badge
                            variant="outline"
                            className="border-emerald-500/40 bg-emerald-500/10 font-normal text-[10px] text-emerald-900 dark:text-emerald-200"
                          >
                            Stack head
                          </Badge>
                          <span className="text-muted-foreground tabular-nums">{group.members.length + 1} files</span>
                        </div>
                        {editable && onChangeRole && (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={disabled}
                            onClick={() => onChangeRole(group.head.name, "primary")}
                          >
                            Set as primary
                          </Button>
                        )}
                      </div>
                      <p className="break-words text-muted-foreground">
                        Stacks with: {group.members.map((member) => member.name).join(", ")}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {model.asides.length > 0 && (
              <div className="flex min-w-0 flex-col gap-1.5 border-t pt-3" data-slot="relations-aside-list">
                <div className="flex items-center gap-1.5">
                  <span className="font-medium text-muted-foreground text-xs">Kept, not joined</span>
                  <Badge variant="secondary" className="h-4 px-1.5 text-[10px] tabular-nums">
                    {model.asides.length}
                  </Badge>
                </div>
                <div className="flex min-w-0 flex-col gap-0.5">
                  {model.asides.map((item) => (
                    <AsideItemRow
                      key={item.node.name}
                      item={item}
                      allResources={resources}
                      selected={selectedResource === item.node.name}
                      editable={editable}
                      disabled={disabled}
                      onSelectResource={onSelectResource}
                      onChangeRole={onChangeRole}
                      onChangeKey={onChangeKey}
                      onApplySuggestion={onApplySuggestion}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </TooltipProvider>
  );

  if (compact) return diagramBody;

  return (
    <Card size="sm">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>Package relations</CardTitle>
          {!detecting && model.sampled && (
            <Badge variant="secondary" className="font-normal text-[11px]">
              Sampled
            </Badge>
          )}
        </div>
        <CardDescription className="tabular-nums">
          {detecting ? "Detecting relationships…" : summaryText}
        </CardDescription>
        {headerAction && <CardAction>{headerAction}</CardAction>}
      </CardHeader>
      <CardContent>{diagramBody}</CardContent>
    </Card>
  );
}
