"use client";

import { type ReactNode, useMemo, useState } from "react";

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
}

function countBranchNodes(branch: RelationLookupBranch): number {
  let count = 1;
  for (const child of branch.children) count += countBranchNodes(child);
  return count;
}

/** Splits top-level lookup branches into balanced left and right groups around the centre Primary card. */
function splitBranchesAroundCenter(branches: readonly RelationLookupBranch[]): {
  left: RelationLookupBranch[];
  right: RelationLookupBranch[];
} {
  const left: RelationLookupBranch[] = [];
  const right: RelationLookupBranch[] = [];
  let leftWeight = 0;
  let rightWeight = 0;

  for (const branch of branches) {
    const weight = countBranchNodes(branch);
    if (leftWeight <= rightWeight) {
      left.push(branch);
      leftWeight += weight;
    } else {
      right.push(branch);
      rightWeight += weight;
    }
  }
  return { left, right };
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
        !highlight && !suggested && "border-border bg-background",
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
          className="w-full min-w-0 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
        className="w-full min-w-0 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {cardSurface}
      </button>
    );
  }

  if (!suggested || !editable || !onApplySuggestion) {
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
  allResources: readonly RelationDiagramResource[];
  editable: boolean;
  disabled: boolean;
  onChangeRole?: (resourceName: string, nextRole: PackageResourceRole, preferredKey?: string | null) => void;
  onChangeKey?: (resourceName: string, nextKey: string) => void;
  onApplySuggestion?: (resourceName: string, role: PackageResourceRole, key?: string | null) => void;
}

function EdgeConnectorPill({
  branch,
  allResources,
  editable,
  disabled,
  onChangeRole,
  onChangeKey,
  onApplySuggestion,
}: EdgeConnectorPillProps) {
  let pillToneClass = "border-amber-500/50 bg-amber-500/10 text-amber-900 dark:text-amber-200";
  if (branch.suggested) {
    pillToneClass = "border-amber-500/60 border-dashed bg-amber-500/10 text-amber-900 dark:text-amber-200";
  } else if (branch.key) {
    pillToneClass = "border-violet-500/35 bg-background text-foreground";
  }

  const pillContent = (
    <span
      data-slot="relation-edge"
      className={cn(
        "inline-flex max-w-full flex-wrap items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] leading-snug transition-colors",
        pillToneClass,
        editable && "cursor-pointer hover:border-foreground/40 hover:bg-muted/60",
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
      <span className="break-words font-mono">{branch.edgeLabel}</span>
    </span>
  );

  if (!editable) return pillContent;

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
        className="max-w-full rounded-full text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {pillContent}
      </button>
    </RelationEditPopover>
  );
}

interface LookupBranchViewProps {
  branch: RelationLookupBranch;
  side: "left" | "right" | "chain";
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
  side,
  allResources,
  selectedResource,
  editable,
  disabled,
  onSelectResource,
  onChangeRole,
  onChangeKey,
  onApplySuggestion,
}: LookupBranchViewProps) {
  const lineTone = branch.suggested ? "border-amber-500/55 border-dashed" : "border-violet-500/35";

  return (
    <div
      className="flex min-w-0 flex-col gap-1.5"
      data-slot="relation-branch"
      data-suggested={branch.suggested ? "true" : undefined}
    >
      <div className={cn("flex min-w-0 items-center gap-1.5", side === "left" ? "lg:flex-row-reverse" : "flex-row")}>
        <span className={cn("hidden h-0 w-4 shrink-0 border-t-2 md:block", lineTone)} aria-hidden="true" />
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
              side="chain"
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
 * Interactive Data Package relations diagram inspired by Power BI model view & Tableau relationships:
 * - Short "Detecting relationships…" state while inspecting/suggesting
 * - One-line summary above the canvas
 * - Primary table in the centre with stacked files underneath and lookups fanning out with labelled lines
 * - Chained lookups attached directly to the card providing their join key
 * - Check-level suggestions shown dashed with an inline "Apply" button
 * - Quiet "Kept, not joined" aside list with plain-English reasons
 * - Collapses into a clean vertical list at 390px with no horizontal scroll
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
}: DatasetPackageRelationsProps) {
  const model = useMemo(
    () => buildRelationDiagramModel(resources, suggestion, combineReport),
    [resources, suggestion, combineReport],
  );

  const summaryText = useMemo(
    () => formatRelationSummary(model, combineReport, { customized }),
    [model, combineReport, customized],
  );

  const { left: leftBranches, right: rightBranches } = useMemo(
    () => splitBranchesAroundCenter(model.branches),
    [model.branches],
  );

  const refused = Boolean(combineReport && (combineReport.status === "refused" || combineReport.refusals.length > 0));
  const useThreeColumnHub = model.branches.length >= 2;

  const showInlineSummary = compact && !hideSummary;

  let canvasGrid: ReactNode;
  if (useThreeColumnHub) {
    canvasGrid = (
      <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-[minmax(14rem,16.5rem)_minmax(0,1fr)] md:items-start lg:grid-cols-[minmax(0,1fr)_minmax(14rem,16.5rem)_minmax(0,1fr)]">
        {/* Centre Primary (+ Stacks) renders first on mobile & md, centred on lg+ */}
        <div className="min-w-0 lg:order-2">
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
        </div>

        {/* Left lookups on lg+, stacked into right column on md, vertical list on 390px */}
        <div className="flex min-w-0 flex-col gap-3 lg:order-1">
          {leftBranches.map((branch) => (
            <LookupBranchView
              key={branch.node.name}
              branch={branch}
              side="left"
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

        {/* Right lookups on lg+, below left lookups on md/mobile */}
        <div className="flex min-w-0 flex-col gap-3 md:col-start-2 lg:order-3 lg:col-start-auto">
          {rightBranches.map((branch) => (
            <LookupBranchView
              key={branch.node.name}
              branch={branch}
              side="right"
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
      </div>
    );
  } else if (model.branches.length === 1) {
    canvasGrid = (
      <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-[minmax(14rem,17rem)_minmax(0,1fr)] md:items-start">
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
        <div className="flex min-w-0 flex-col gap-3">
          {model.branches.map((branch) => (
            <LookupBranchView
              key={branch.node.name}
              branch={branch}
              side="right"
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
      </div>
    );
  } else {
    canvasGrid = (
      <div className="mx-auto w-full max-w-md">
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
      </div>
    );
  }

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
            {canvasGrid}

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
