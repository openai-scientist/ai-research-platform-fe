"use client";

import { memo, useState } from "react";

import { cn } from "cn";
import { X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { ConfigurationSetting } from "@/lib/api/services/workspace-configuration";

import { UNSET_SENTINEL } from "../../../projects/[projectId]/workspaces/_components/config-drafts-model";
import { ConfigOriginAndReset } from "../../../projects/[projectId]/workspaces/_components/config-settings-shared";
import type { PlatformDrafts } from "./platform-config-card";
import { addModelName, CLEANING_CONSEQUENCES, maxNameLength, numberRule, parseNumber } from "./platform-config-model";

interface RowState {
  setting: ConfigurationSetting;
  modified: boolean;
  willUnset: boolean;
  saving: boolean;
  onReset: (key: string) => void;
}

function RowOrigin({ setting, modified, willUnset, saving, onReset }: RowState) {
  return (
    <ConfigOriginAndReset
      setting={setting}
      modified={modified}
      willUnset={willUnset}
      canWrite
      saving={saving}
      onReset={onReset}
    />
  );
}

export function rowState(config: PlatformDrafts, setting: ConfigurationSetting): RowState {
  return {
    setting,
    modified: config.isKeyDirty(setting.key),
    willUnset: config.drafts[setting.key] === UNSET_SENTINEL,
    saving: config.saving,
    onReset: config.markKeyReset,
  };
}

/** A number setting. Memoised: 150 of them share one form. */
export const NumberRow = memo(function NumberRow({
  text,
  value,
  showHelp,
  showKey,
  setKeyValue,
  dropDraft,
  setTextDrafts,
  ...row
}: RowState & {
  /** What is in the field while it is being typed; undefined: the value shows. */
  text: string | undefined;
  value: unknown;
  showHelp: boolean;
  showKey?: boolean;
  setKeyValue: PlatformDrafts["setKeyValue"];
  dropDraft: PlatformDrafts["dropDraft"];
  setTextDrafts: PlatformDrafts["setTextDrafts"];
}) {
  const { setting, modified } = row;
  const rule = numberRule(setting.value_schema);
  if (!rule) return null;
  const id = `platform-cfg-${setting.key}`;
  return (
    <div
      className={cn(
        "flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4",
        modified && "bg-amber-500/[0.05]",
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={id} className="font-medium text-[13px] text-foreground">
            {setting.title}
          </label>
          <RowOrigin {...row} />
        </div>
        {showKey && <p className="break-all font-mono text-[11px] text-muted-foreground">{setting.key}</p>}
        {showHelp && <p className="mt-0.5 text-muted-foreground text-xs leading-relaxed">{setting.help}</p>}
      </div>
      <Input
        id={id}
        inputMode={rule.integer ? "numeric" : "decimal"}
        autoComplete="off"
        placeholder={rule.nullable ? "Default" : undefined}
        value={text ?? (value === null || value === undefined ? "" : String(value))}
        onChange={(event) => {
          const raw = event.target.value;
          setTextDrafts((current) => ({ ...current, [setting.key]: raw }));
          const parsed = parseNumber(raw, rule);
          // Text that is not a value yet keeps the saved one; saving refuses it while it is shown.
          setKeyValue(setting.key, parsed.ok ? parsed.value : setting.value);
        }}
        onBlur={() => {
          if (text === undefined) return;
          const parsed = parseNumber(text, rule);
          if (parsed.ok) return;
          toast.error(`${setting.title}: ${parsed.message}`);
          dropDraft(setting.key);
        }}
        className={cn(
          "h-8 w-full text-right font-mono text-xs tabular-nums sm:w-32",
          modified && "border-amber-500/60 focus-visible:border-amber-500",
        )}
      />
    </div>
  );
});

export function CleaningRow({
  checked,
  onChange,
  ...row
}: RowState & { checked: boolean; onChange: (checked: boolean) => void }) {
  const { setting, modified, saving } = row;
  const consequence = CLEANING_CONSEQUENCES[setting.key];
  const id = `platform-cfg-${setting.key}`;
  return (
    <div className={cn("flex items-start justify-between gap-4 px-4 py-3", modified && "bg-amber-500/[0.05]")}>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={id} className="font-medium text-[13px] text-foreground">
            {setting.title}
          </label>
          <RowOrigin {...row} />
        </div>
        <p className="mt-0.5 text-muted-foreground text-xs leading-relaxed">{setting.help}</p>
        {consequence && (
          <p
            id={`${id}-consequence`}
            className={cn(
              "mt-1 text-xs leading-relaxed",
              checked === consequence.loosenedWhen
                ? "font-medium text-amber-800 dark:text-amber-300"
                : "text-muted-foreground",
            )}
          >
            {consequence.text}
          </p>
        )}
      </div>
      <Switch
        id={id}
        checked={checked}
        disabled={saving}
        aria-describedby={consequence ? `${id}-consequence` : undefined}
        onCheckedChange={onChange}
      />
    </div>
  );
}

/** A list of model names: added with Enter or the button, removed one by one. */
export function ModelListRow({
  names,
  onChange,
  ...row
}: RowState & { names: string[]; onChange: (names: string[]) => void }) {
  const { setting, modified } = row;
  const [text, setText] = useState("");
  const id = `platform-cfg-${setting.key}`;

  const add = () => {
    const added = addModelName(names, text, maxNameLength(setting.value_schema));
    if (!added.ok) {
      toast.error(added.message);
      return;
    }
    if (added.names.length !== names.length) onChange(added.names);
    setText("");
  };

  return (
    <div className={cn("flex min-w-0 flex-col gap-2 px-4 py-3", modified && "bg-amber-500/[0.05]")}>
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={id} className="font-medium text-[13px] text-foreground">
            {setting.title}
          </label>
          <RowOrigin {...row} />
        </div>
        <p className="mt-0.5 text-muted-foreground text-xs leading-relaxed">{setting.help}</p>
      </div>
      {names.length > 0 ? (
        <ul className="flex min-w-0 flex-wrap gap-1.5">
          {names.map((name) => (
            <li key={name} className="flex max-w-full items-center gap-1 rounded-md bg-muted py-0.5 pr-0.5 pl-2">
              <span className="truncate font-mono text-xs">{name}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Remove ${name}`}
                onClick={() => onChange(names.filter((item) => item !== name))}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground text-xs">No extra model: only the model of the connection is offered.</p>
      )}
      <div className="flex min-w-0 gap-2">
        <Input
          id={id}
          value={text}
          placeholder="Model name"
          autoComplete="off"
          className="h-8 min-w-0 max-w-sm font-mono text-xs"
          onChange={(event) => setText(event.target.value)}
          onBlur={add}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            add();
          }}
        />
        <Button type="button" variant="outline" size="sm" disabled={!text.trim()} onClick={add}>
          Add
        </Button>
      </div>
    </div>
  );
}
