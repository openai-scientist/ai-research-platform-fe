"use client";

import { PlatformConfigCard, type PlatformDrafts, PlatformHistory } from "./platform-config-card";
import { CleaningRow, ModelListRow, NumberRow, rowState } from "./platform-config-fields";
import { CLEANING_CONSEQUENCES, isLimitKey, isModelListKey, isThresholdKey } from "./platform-config-model";
import { PlatformThresholds } from "./platform-thresholds";

const BLOCK = "divide-y overflow-hidden rounded-xl border bg-card";

function ModelLists({ config }: { config: PlatformDrafts }) {
  return (
    <>
      <div className={BLOCK}>
        {["agent.allowed_models", "critic.allowed_models"].map((key) => {
          const setting = config.settingsByKey.get(key);
          if (!setting) return null;
          const value = config.effectiveValue(key);
          return (
            <ModelListRow
              key={key}
              {...rowState(config, setting)}
              names={Array.isArray(value) ? (value as string[]) : []}
              onChange={(names) => config.setKeyValue(key, names)}
            />
          );
        })}
      </div>
      <PlatformHistory config={config} includes={isModelListKey} />
    </>
  );
}

function Limits({ config }: { config: PlatformDrafts }) {
  return (
    <>
      <div className={BLOCK}>
        {["execution.run_minutes_limit", "design.alpha"].map((key) => {
          const setting = config.settingsByKey.get(key);
          if (!setting) return null;
          return (
            <NumberRow
              key={key}
              {...rowState(config, setting)}
              text={config.textDrafts[key]}
              value={config.effectiveValue(key)}
              showHelp
              setKeyValue={config.setKeyValue}
              dropDraft={config.dropDraft}
              setTextDrafts={config.setTextDrafts}
            />
          );
        })}
        {Object.keys(CLEANING_CONSEQUENCES).map((key) => {
          const setting = config.settingsByKey.get(key);
          if (!setting) return null;
          return (
            <CleaningRow
              key={key}
              {...rowState(config, setting)}
              checked={config.effectiveValue(key) === true}
              onChange={(checked) => config.setKeyValue(key, checked)}
            />
          );
        })}
      </div>
      <PlatformHistory config={config} includes={isLimitKey} />
    </>
  );
}

/** The settings of the Platform's configuration that have no project or Workspace screen to come from. */
export function PlatformConfig() {
  return (
    <>
      <PlatformConfigCard
        title="Offered models"
        description="Projects and workspaces choose the agent's and the reviewer's model from these lists, beside the model of each connection. One that chose a removed model cannot start a new run until it chooses another."
        includes={isModelListKey}
      >
        {(config) => <ModelLists config={config} />}
      </PlatformConfigCard>
      <PlatformConfigCard
        title="Runs, tests & cleaning"
        description="The limit of a sandbox run, the level of each statistical test and what the agent may clean without you."
        includes={isLimitKey}
      >
        {(config) => <Limits config={config} />}
      </PlatformConfigCard>
      <PlatformConfigCard
        title="Data check thresholds"
        description="The values every data workspace starts from, unless its project sets its own."
        includes={isThresholdKey}
      >
        {(config) => <PlatformThresholds config={config} />}
      </PlatformConfigCard>
    </>
  );
}
