# Data Workspace (DSW) API Contract

> **Scope:** Every HTTP endpoint of the Data Workspace (`kind = "data"`) in `services/management/src/management/workspace/data/` (`routes.py`, `threads_routes.py`, `lifecycle_routes.py`).
>
> **Base URL (browser):** `/api/v1` (Next.js rewrites `/api/v1/*` to the backend via `getApiBaseUrl()`).
>
> **Common path prefix:**
> - Data routes: `/projects/{projectId}/workspaces/{workspaceId}/data`
> - Thread routes: `/projects/{projectId}/workspaces/{workspaceId}/data/threads`
> - Dataset version lifecycle routes: `/projects/{projectId}/datasets/{datasetId}/versions/{versionId}`

---

## Envelope, Authentication & Common Errors

All JSON routes return the standard platform envelope:

```ts
// Success
{ success: true, message: string, data: T, meta?: { request_id?: string } }

// Error
{
  success: false,
  message: string,
  error: {
    code: string,
    reason?: string | null,
    details?: Array<{ field?: string; message: string }>
  },
  meta?: { request_id?: string }
}
```

- **Auth (reads):** Active session cookie (`platform_session`).
- **Auth (writes):** Active session cookie + `Origin` allow-list + `X-CSRF-Token` header (handled automatically by `apiService` in `src/lib/api/core.ts`).
- **Common refusal codes across all DSW routes:**
  - `401 UNAUTHENTICATED` / `SESSION_EXPIRED` / `USER_SUSPENDED`
  - `403 FORBIDDEN` (not a project member, or read-only role calling a write route) / `PROJECT_NOT_WRITABLE` / `CSRF_INVALID` / `ORIGIN_NOT_ALLOWED`
  - `404 NOT_FOUND` (project, workspace, dataset version, job, run, thread, step, revision, or skill not found)
  - `409 NOT_A_DATA_WORKSPACE` (workspace `kind !== "data"`)
  - `409 DATASET_FILE_MISSING` (stored raw dataset file missing from platform storage; affects routes that load the raw version including `GET /progress` and `GET /schema`)
  - `409 PARENT_UNREADABLE` (non-raw version's parent table cannot be rebuilt; `error.reason` has detail code)
  - `409 DATA_REFUSED` (core `CleaningError`, `SealError`, `SealBroken`, `ReadError`, `RebuildError`, or `KeyError` — message is safe to display verbatim; never contains raw cell data)
  - `409 NOT_SEALED` (action requires a seal decision first)
  - `422 VALIDATION_ERROR` (Pydantic request validation failure)
  - `422 STEP_REFUSED` (cleaning step refused by core; `error.reason` names the rule)
  - `422 PREDICTION_REQUIRED` (`POST /eda/outcome` called without `expected` or `note`)

**DSW Privacy / Disclosure Invariant:** Only column-level summaries, counts, hashes, findings, and Vega-Lite summary specs leave the backend. Never render raw source rows anywhere in the Workflow UI.

---

## Verification Status Legend

- **Live-checked (2026-12-09):** Verified HTTP 200 against `http://127.0.0.1:8080/api/v1` on project `5445cfa5-5819-4bee-ab3b-00ef39ae9181` (active E2E workspaces `96fb2371-9581-4f86-b635-c798e6a57669` and `dace5d9b-cf52-4b56-9690-fdd91e430bdc`; also observed `409 DATASET_FILE_MISSING` on legacy workspaces `3851941d-c462-402e-a6de-1bcb114f43ec` and `aecccf85-2456-481e-a426-7e5460062fde`).
- **Derived from code:** Shapes and error codes derived directly from `routes.py`, `lifecycle_routes.py`, `threads_routes.py`, `service.py`, `lifecycle.py`, `critic.py`, `dossier.py`, `jobs.py`, and `packages/data/src/logos_data/*.py`.

---

## 1. Progress, Phase, Intake, Schema, Checks, Outcome & Seal

Service module: [`src/lib/api/services/dsw/progress-phase.ts`](./progress-phase.ts)

### `GET .../data/progress` — Sync · **Live-checked**
Returns the 9-phase progress array (phase `0` = `choose`, phases `1..8` = `intake`..`handoff`), critique state, constraints, readiness, verification, quality label, coverage summary, and active `clean_version` id.

- **Response `data`:**
  ```ts
  {
    phases: Array<{
      phase: number; // 0..8
      key: "choose" | "intake" | "understand" | "survey" | "diagnose" | "treat" | "explore" | "verify" | "handoff";
      name: string;  // Vietnamese label from backend (UI maps key -> English title)
      goal: string;  // One-sentence English purpose
      state: "not_started" | "in_progress" | "done";
      current: boolean;
      exit: Array<{ key: string; text: string; met: boolean }>;
      // Phase-specific counts (present once checked; absent before checks):
      // choose:     data_version?: string
      // intake:     sealed?: boolean
      // understand: columns?: number; outcome?: string | null
      // survey:     findings?: number
      // diagnose:   problems?: number; unclassified?: number; coverage_card?: boolean
      // treat:      steps?: number; pending?: number; clean_versions?: number
      // explore:    predictions?: number; outcome_looks?: number
      // verify:     verifications?: number; critique?: "running" | "done" | "not_independent" | "stale" | null
      // handoff:    views?: number; answers?: number; open?: number; published?: boolean
    }>;
    critique: "running" | "done" | "not_independent" | "stale" | null;
    critique_limitations: string[];
    constraints: HandedConstraint[];
    readiness: Readiness | null;
    verification: HandedVerification | null;
    label: string | null;
    coverage: CoverageCard | null;
    clean_version: string | null; // null until checks have run on a dataset version
  }
  ```
- **Errors:** `409 DATASET_FILE_MISSING`, `409 NOT_A_DATA_WORKSPACE`, `404 NOT_FOUND`.

### `POST .../data/phase` — Sync (201) · **Derived from code**
Moves the workspace's active phase. Going forward with unmet exit conditions records each as a `phase_exit_unmet` limitation. Going backward requires `reason`.

- **Request body:** `{ to: PhaseKey; summary: string; reason?: string | null }` (`summary` 1..4000 chars, `reason` max 4000 chars).
- **Response `data`:** `{ summary: PhaseSummary; entered: PhaseEntered; limitations: Limitation[] }`.
- **Errors:** `409 DATA_REFUSED` (unknown phase, already in phase, empty summary, going back without reason, or no data version yet), `422 VALIDATION_ERROR`.

### `GET .../data/schema?dataset_version_id={uuid}` — Sync · **Live-checked**
Schema-only preview of a project dataset version before or after loading. Never returns rows.

- **Response `data`:**
  ```ts
  {
    dataset_version_id: string;
    columns: Array<{ name: string; type: "integer" | "number" | "boolean" | "datetime" | "text" }>;
    rows: number;
    column_count: number;
  }
  ```
- **Errors:** `404 NOT_FOUND`, `409 DATASET_FILE_MISSING`, `409 PARENT_UNREADABLE`, `409 DATA_REFUSED`, `422 PLATFORM_STORAGE_REQUIRED`.

### `POST .../data/checks` — Async Job (202) · **Derived from code**
Ingests a dataset version into layers 0 & 1 and runs the deterministic check suite. Poll `GET .../data/jobs/{id}` until `finished` or `failed`.

- **Request body:** `{ dataset_version_id: string; outcome?: string | null; positive?: string | null }`.
- **Response `data` (202):** `JobItem` (`kind: "checks"`, `status: "queued"`).
- **Finished `job.result`:**
  ```ts
  {
    dataset_version: string; // core id, e.g. "datasetversion-..."
    findings: number;        // non-clear, non-skipped finding count
    skipped: number;
    looks: number;
    recommendation: {
      method: SealMethod;
      fraction: number | null;
      columns: string[];
      reason: string;
    };
    seal: SealObject | null;
  }
  ```
- **Errors (sync before queueing):** `404 NOT_FOUND`, `409 DATASET_FILE_MISSING`, `409 PARENT_UNREADABLE`, `422 PLATFORM_STORAGE_REQUIRED`. Failure during execution appears in `job.status === "failed"` with `job.error`.

### `POST .../data/outcome` — Sync (200) · **Derived from code**
Declares the outcome column on an already-checked workspace before sealing.

- **Request body:** `{ outcome: string }` (1..200 chars).
- **Response `data`:** `{ dataset_version: string; outcome: string }`.
- **Errors:** `409 DATA_REFUSED` (no checks yet, column not in table, or outcome already declared).

### `POST .../data/seal` — Async Job (202) · **Derived from code**
Decides the confirmation holdout seal (once per content hash) and re-runs outcome checks on exploration rows only.

- **Request body:**
  ```ts
  {
    method: "none" | "random" | "tail_by_order" | "by_time" | "by_group";
    fraction?: number | null; // 0 <= fraction < 1 (default null -> backend uses params.seal_fraction)
    columns?: string[];       // ordering column (by_time/tail_by_order) or grouping columns (by_group)
  }
  ```
- **Response `data` (202):** `JobItem` (`kind: "seal"`, `status: "queued"`).
- **Finished `job.result`:** Same shape as `POST /checks` finished result, with populated `seal`.
- **Errors:** `409 OUTCOME_REQUIRED` (no outcome declared yet — call `POST /outcome` first), `409 DATA_REFUSED` (already sealed or invalid seal parameters), `422 VALIDATION_ERROR`.

### `POST .../data/open` (lifecycle) — Sync (201) · **Derived from code**
Opens a workspace from an `intake` or `published` dataset version with a declared study purpose, committing recipe revision 1. Never opens a `raw` version directly.

- **Request body:**
  ```ts
  {
    version_id: string; // UUID of an intake or published dataset version
    purpose: "explore" | "predict_or_test" | "describe" | "prepare_for_others";
    outcome?: string | null;
  }
  ```
- **Response `data` (201):**
  ```ts
  {
    revision: RevisionItem;
    claim_level: "exploratory" | "confirmatory";
    seal_suggestion: { suggested: true; reason: string } | null;
    warnings: Array<{ code: "withdrawn" | "superseded"; message: string; reason: string | null; replaced_by?: string | null }>;
  }
  ```
- **Errors:** `404 NOT_FOUND`, `409 VERSION_NOT_OPENABLE` (version is `raw`), `409 WORKSPACE_ALREADY_OPENED`.

---

## 2. Jobs

Service module: [`src/lib/api/services/dsw/jobs.ts`](./jobs.ts) · Hook: [`src/hooks/use-dsw-job.ts`](../../../../hooks/use-dsw-job.ts)

### `GET .../data/jobs/{jobId}` — Sync · **Derived from code**
Reads the latest state of an async job (`checks`, `seal`, `preview`, `compare`, `verify`, `eda`).

- **Response `data`:**
  ```ts
  {
    id: string;
    kind: string | null; // "checks" | "seal" | "preview" | "compare" | "verify" | "eda"
    status: "queued" | "finished" | "failed";
    result: T | null;    // populated when status === "finished"
    error: string | null; // populated when status === "failed" (safe message or bare Python exception type name)
  }
  ```
- **Errors:** `404 NOT_FOUND`.

---

## 3. Dictionary, Context & Source Documents

Service module: [`src/lib/api/services/dsw/dictionary-context-documents.ts`](./dictionary-context-documents.ts)

### `GET .../data/dictionary` — Sync · **Live-checked**
Returns column meanings (only columns with a `ColumnMeaning` recorded so far; empty array right after checks), attached source documents, and checked document extracts.

- **Response `data`:**
  ```ts
  {
    columns: Array<{
      type: "ColumnMeaning";
      id: string;
      version: number;
      based_on: string[];
      column: string;
      meaning: string;
      unit: string | null;
      role: "outcome" | "measure" | "unit" | "time" | "weight" | "stratum" | "cluster" | "identifier" | "other";
      document: string | null; // source document sha256
      quote: string | null;
      sourced: boolean;
      proposed_by: string;
      confirmed_by: string | null;
      label: "có nguồn" | "chưa có nguồn";
    }>;
    documents: Array<{
      name: string;
      sha256: string;
      source: string; // e.g. "upload"
      characters: number;
      file_sha256: string | null;
    }>;
    extracts: Array<{
      type: "DocumentExtract";
      id: string;
      version: number;
      based_on: string[];
      kind: "column_meaning" | "unit" | "code" | "timing" | "sampling" | "collection" | "other";
      columns: string[];
      content: string;
      code: string | null;
      document: string;
      quote: string;
      start: number | null;
      by: string;
    }>;
  }
  ```
- **Errors:** `409 DATA_REFUSED` (no data version yet), `409 DATASET_FILE_MISSING`.

### `POST .../data/dictionary/{column}/confirm` — Sync (200) · **Derived from code**
Confirms or changes a column's role. Re-runs profile & checks if roles changed and marks superseded findings stale.

- **Request body:** `{ role: ColumnRole }`.
- **Response `data`:** `ColumnMeaningItem & { stale: string[] }` (`stale` = core IDs marked stale).
- **Errors:** `409 DATA_REFUSED` (invalid role, or `"no meaning of {column} yet"` if column has no `ColumnMeaning` record yet).

### `POST .../data/documents` — Sync (201, `multipart/form-data`) · **Derived from code**
Uploads a codebook/data dictionary/paper describing the dataset (`.txt`, `.md`, `.markdown`, `.html`, `.htm`, `.pdf`). Scanned PDFs with no extractable text are refused.

- **Request body:** `FormData` with field `file`. Max size = `params.document_max_bytes` (default 10 MiB).
- **Response `data` (201):** `{ name: string; sha256: string; source: string; characters: number; file_sha256: string | null }`.
- **Errors:** `413 FILE_TOO_LARGE`, `409 DATA_REFUSED` (unsupported extension, damaged/encrypted/scanned PDF, or document text > 2,000,000 chars).

### `GET .../data/context` — Sync · **Live-checked**
Returns the latest `DataContext` settled by the agent or corrected by a researcher, or `null` if none has been settled yet.

- **Response `data`:** `DataContextItem | null`
  ```ts
  {
    type: "DataContext";
    id: string;
    version: number;
    based_on: string[];
    domain: string;
    evidence: Array<{ ref: string; quote?: string; said?: string; [k: string]: unknown }>;
    alternatives: Array<{ reading: string; why_not: string }>;
    certainty: "settled" | "uncertain";
    datasheet: {
      creator?: string;
      purpose?: string;
      funding?: string;
      unit_of_observation?: string;
      sampling?: string;
      collection?: string;
      time_and_place?: string;
      intended_uses?: string;
    };
    by: string;
    reason: string | null;
  }
  ```

### `POST .../data/context` — Sync (200) · **Derived from code**
Corrects an existing `DataContext` with a required reason. Marks dependents of the previous context stale.

- **Request body:** `{ reason: string; domain?: string | null; datasheet?: Partial<Record<DatasheetKey, string>> }`.
- **Response `data`:** `DataContextItem`.
- **Errors:** `409 DATA_REFUSED` (`"no context to correct yet"`, unknown datasheet key, or empty reason), `422 VALIDATION_ERROR`.

---

## 4. Findings, Coverage, Cards, Runs & Independent Critique

Service module: [`src/lib/api/services/dsw/findings-coverage-cards-critique.ts`](./findings-coverage-cards-critique.ts)

### `GET .../data/findings` — Sync · **Live-checked**
- **Query param:** `source?: "library" | "agent" | "rejected"`.
- **Response `data`:** `FindingItem[]`. Note: `outcome_association` findings are withheld until `POST /eda/outcome` opens the outcome chart. With `source="agent"` or `source="rejected"` (or `version > 1`), items include `history: FindingItem[]`; items explained by a `code` document extract include `documented: DocumentExtractItem[]`.
- **Item fields:** `{ type: "Finding", id, version, based_on, check, check_version, kind, params, seed, columns, counts, statistics, status: "error" | "signal" | "unknown", part: "all" | "exploration", reads_outcome, source: "library" | "agent" | "rejected", reason, attempts: Record<string, number>, documented?, history? }`.

### `POST .../data/findings/{findingId}/classification` — Sync (200) · **Derived from code**
- **Request body:** `{ status: "error" | "signal" | "unknown"; reason: string }`.
- **Response `data`:** New `FindingItem` version.
- **Errors:** `409 DATA_REFUSED` (finding not found, rejected, or empty reason).

### `POST .../data/findings/{findingId}/restore` — Sync (200) · **Derived from code**
Restores a finding rejected by the agent, preserving both opinions in `history`.
- **Request body:** `{ reason?: string }`.
- **Response `data`:** `FindingItem & { history: FindingItem[] }`.
- **Errors:** `409 DATA_REFUSED` (finding not rejected).

### `GET .../data/coverage` — Sync · **Live-checked**
Computes the coverage card (not persisted, so `id: null`).
- **Response `data`:**
  ```ts
  {
    type: "Coverage";
    id: null;
    version: number;
    based_on: string[];
    target: string;
    suite_version: string;
    entries: Array<{
      kind: string;
      name: string;
      checks: string[];
      state: "checked" | "not_applicable" | "unchecked";
      reasons: string[];
      findings: Array<{ id: string; check: string; kind: string; columns: string[]; status: string; readings: string[]; skill: string | null }>;
      skill: string | null;
    }>;
    see_also: Array<Record<string, unknown>>;
  }
  ```

### `GET .../data/cards` — Sync · **Live-checked**
Returns three-level explanation cards for every finding and proposal cards for every step of the latest Working Revision.
- **Response `data`:** `{ findings: FindingCard[]; proposals: ProposalCard[]; missing: string | null }`.
  - `FindingCard`: `{ id, kind, columns, observed, numbers, readings: string[] | null, status, status_basis, explanation: { short, paragraph, technical: { text, sources } }, missing: Record<string, string> }`.
  - `ProposalCard`: `{ id, source: "working_revision", state, what, tier, why, impact, risk, alternatives, question_effect, missing }`.

### `GET .../data/runs/{runId}` — Sync · **Derived from code**
Returns a sandbox code run's metadata and disclosed summary output (never rows).
- **Response `data`:** `{ type: "Run", id, version, based_on, command, tables, image, execution_status: "succeeded" | "failed", output_status: "shown" | "partial" | "withheld", reason_code, exit_code, output, output_sha256, reads_outcome, sequence }`.
- **Errors:** `404 NOT_FOUND`.

### `GET .../data/critique` — Sync · **Live-checked**
Returns the latest independent critique (`null` if none ran, `{ state: "running" }` while running, or full critique envelope).
- **Response `data`:** `null | { state: "running" } | { object_id: string; version: number; state: "done" | "not_independent" | "stale"; dataset_version: string | null; limitations: string[]; critique: Record<string, unknown> }`.

### `POST .../data/critique` — Async (202, poll `GET /critique`) · **Derived from code**
Starts the independent blind critique + comparison in the background.
- **Response `data` (202):** `{ state: "running" }`.
- **Errors:** `409 CRITIQUE_RUNNING`.

### `POST .../data/critique/disagreements/{index}/decision` — Sync (200) · **Derived from code**
Resolves an open reproduced disagreement (`index` is 0-based).
- **Request body:** `{ choice: "assistant" | "critic" | "neither"; reason: string }`.
- **Response `data`:** Updated critique payload with `version: number`.
- **Errors:** `409 NO_CRITIQUE`, `404 NOT_FOUND`, `409 ALREADY_DECIDED`.

---

## 5. Steps, Working Revisions, Threshold Params & Clean Versions

Service module: [`src/lib/api/services/dsw/steps-params-versions.ts`](./steps-params-versions.ts)

### `GET .../data/steps` — Sync · **Live-checked**
Returns the steps of the latest Working Revision (`StepItem[]`).

### `POST .../data/steps/{stepId}/preview` — Async Job (202) · **Derived from code**
Measures step impact on exploration rows (or all rows if unsealed) and runs the row-locality test.
- **Response `data` (202):** `JobItem` (`kind: "preview"`).
- **Finished `job.result`:** `{ step: string; locality: Record<string, unknown>; part: "exploration" | "all"; [impact fields] }`.

### Working Revision Step Mutations (`lifecycle_routes.py`) — Sync · **Derived from code**
All require `number` to equal the latest revision number (`409 REVISION_NOT_LATEST` or `409 WORKSPACE_NOT_OPENED` otherwise):
- `POST .../data/revisions/{number}/steps` (201): Body `{ kind, columns?, params?, findings?, derived_from?, reason }` → `RevisionItem`. Errors: `422 STEP_REFUSED`, `409 REVISION_NOT_LATEST`.
- `DELETE .../data/revisions/{number}/steps/{stepId}` (200) → `RevisionItem`.
- `POST .../data/revisions/{number}/steps/{stepId}/undo` (200): Body `{ reason }` → `{ revision: RevisionItem, removed: string[], dependents: string[] }`.
- `POST .../data/revisions/{number}/steps/{stepId}/approve` (200): Body `{ reason?: string | null }` → `RevisionItem`. (Requires `reason` when proposed after seeing outcome.)
- `POST .../data/revisions/{number}/steps/{stepId}/reject` (200): Body `{ reason }` → `RevisionItem`.

### `GET .../data/versions` — Sync · **Live-checked**
Returns clean versions (`CleanVersionItem[]`) of the latest data version: `{ type: "CleanVersion", id, version, based_on, dataset_version, tier1_sha256, recipe, recipe_sha256, suite_version, tier2_sha256, number, branch, outcome, rows, columns }`.

### `GET .../data/params` — Sync · **Live-checked**
Returns the workspace's check-suite thresholds, change audit log, and non-negotiable integrity bounds.
- **Response `data`:**
  ```ts
  {
    params: Record<string, number | string | unknown>;
    changes: Array<{ type: "ParamsChange"; id: string; version: number; based_on: string[]; field: string; old: unknown; new: unknown; reason: string; by: string; number: number }>;
    integrity: Record<string, { side: "min" | "max"; limit: number }>;
  }
  ```

### `POST .../data/params` — Sync (200) · **Derived from code**
Changes one threshold with a required reason and marks previously computed objects stale.
- **Request body:** `{ field: string; value: unknown; reason: string }`.
- **Response `data`:** `{ change: ParamsChangeItem; stale: number }`.
- **Errors:** `409 DATA_REFUSED` (unknown field, invalid value, crosses `integrity` bound, same value, or empty reason).

---

## 6. EDA, Outcome Gate, Features & Patterns

Service module: [`src/lib/api/services/dsw/eda-features-patterns-outcome.ts`](./eda-features-patterns-outcome.ts)

### `POST .../data/eda` — Async Job (202) · **Derived from code**
Generates the 7-layer Vega-Lite 5 picture story (excluding the outcome chart, which stays behind `eda/outcome`).
- **Response `data` (202):** `JobItem` (`kind: "eda"`).
- **Finished `job.result`:** `{ vega_lite: string; layers: Array<{ layer: string; state: string; reason: string }>; items: EdaItem[]; more: EdaItem[] }`.

### `POST .../data/eda/outcome` — Sync (200) · **Derived from code**
Opens the outcome relation chart against the permutation noise bar after recording a prediction (`expected` and/or `note`) and a `Look`.
- **Request body:** `{ expected?: string[]; note?: string | null }`.
- **Response `data`:** `{ item: EdaItem; prediction: PredictionItem; look: string; above_noise: Array<Record<string, unknown>>; against_prediction: { beat_the_bar: string[]; did_not: string[]; not_expected: string[] }; questions: Array<{ text: string; form: string; columns: string[]; based_on: string[]; note: string }> }`.
- **Errors:** `409 NOT_SEALED`, `422 PREDICTION_REQUIRED`, `409 DATA_REFUSED` (no outcome declared, or unknown column in `expected`).

### `GET .../data/features` — Sync · **Live-checked**
Returns `FeatureItem[]` (latest state of each engineered feature with `claim_label` and `attempts: { runs, looks }`).

### `GET .../data/patterns` — Sync · **Live-checked**
Returns `PatternItem[]` (latest state of each exploration pattern with `claim_label`, `attempts`, and optional `question_label`).

---

## 7. Verify & Compare

Service module: [`src/lib/api/services/dsw/verify-compare.ts`](./verify-compare.ts)

### `POST .../data/verify` — Async Job (202) · **Derived from code**
Verifies the 5 conditions on a clean version (rebuilding in a clean process) and automatically triggers the independent critique (`GET /critique`) when needed.
- **Request body:** `{ version?: string | null }` (defaults to current head clean version).
- **Response `data` (202):** `JobItem` (`kind: "verify"`).
- **Finished `job.result`:** `{ type: "Verification", id, version, based_on, clean_version, conditions: Array<{ name: string; holds: boolean; [k: string]: unknown }>, rebuilt_sha256: string | null, limitations: Array<Record<string, unknown>>, clean: boolean, label: string }`.

### `POST .../data/compare` — Async Job (202) · **Derived from code**
Compares two clean versions (`a`, `b`): differing steps, measured impact on exploration rows, reasons, and approvals.
- **Request body:** `{ a: string; b: string }`.
- **Response `data` (202):** `JobItem` (`kind: "compare"`).
- **Finished `job.result`:** `{ a, b, steps: { a: unknown[]; b: unknown[] }, impact: Record<string, unknown>, why: unknown[], who: unknown[], text: string }`.

### `GET .../data/revisions/{a}/compare/{b}` (lifecycle) — Sync · **Derived from code**
Compares two Working Revisions (`a`, `b`: integers).
- **Response `data`:** `{ a: number; b: number; what: Record<string, unknown>; impact: Record<string, unknown>; why: unknown[]; who: unknown[] }`.

---

## 8. Handoff, Publish, Exports & Lineage

Service module: [`src/lib/api/services/dsw/handoff.ts`](./handoff.ts)

### `GET .../data/handoff` — Sync · **Live-checked**
Returns the versioned handoff document (`schema_version: "1.2"`): `schema`, `schema_version`, `suite_version`, `dataset_version`, `clean_version`, `outcome`, `positive_class`, `constraints`, `views`, `readiness` (`level`, `levels`, `scoped`), `verification`, `open_questions`, `candidate_questions`.

### `GET .../data/handoff/questions` — Sync · **Live-checked**
Returns timing questions for every non-outcome column (withheld placeholders until `POST /eda/outcome` opens the outcome chart). Each item: `{ id, column: string | null, question: string | null, why: string, based_on: string[], answer: { id, known_before, reason } | null, withheld: boolean, hints: DocumentExtractItem[] }`.

### `POST .../data/handoff/answers` — Sync (201) · **Derived from code**
- **Request body:** `{ column: string; known_before: boolean; reason: string }`.
- **Response `data` (201):** `{ answer: TimingAnswerItem; constraint: ConstraintItem | null }` (`constraint` is `forbidden_column` when `known_before === false`).

### `POST .../data/handoff/views` — Sync (201) · **Derived from code**
Creates a Layer 3 purpose view.
- **Request body:** `{ name: string; purpose: string; columns: string[]; filters?: Array<{ column: string; op: "==" | "!=" | "<" | "<=" | ">" | ">=" | "in" | "not_in" | "not_missing"; value?: unknown; reason: string }>; reason: string }`.
- **Response `data` (201):** `PurposeViewItem`.
- **Errors:** `409 DATA_REFUSED` (outcome in filter, forbidden predictor in view with outcome, unknown column, etc.).

### `GET .../data/handoff/schema` — Sync · **Live-checked**
Returns the Draft 2020-12 JSON Schema of the handoff document.

### Lifecycle Publish, Review Pack & Lineage (`lifecycle_routes.py`) — Sync · **Derived from code**
- `GET .../data/revisions/{number}/publish-preview` → `PublishPreview` (`revision`, `output_sha256`, `integrity_errors`, `limitations`, `claim_level`, `seal`, `looks`, `looks_before_seal`, `label`).
- `POST .../data/revisions/{number}/publish` (201): Body `{ restatement?: string | null }` → `DatasetVersionItem`. Errors: `409 PUBLISH_BLOCKED` (`error.details` lists each integrity error), `422 RESTATEMENT_REQUIRED` (guided mode).
- `GET .../data/revisions/{number}/explained-handoff` → `{ revision, handoff, handoff_missing, methods: Sentence[], defence_questions: DefenceQuestion[], limitations }`.
- `GET .../data/revisions/{number}/notebook` → binary download (`application/x-ipynb+json`, `revision-{number}.ipynb`).
- `GET .../data/revisions/{number}/review-pack` → binary download (`application/zip`, `revision-{number}-review.zip`).
- `POST /projects/{projectId}/datasets/{datasetId}/versions/{versionId}/withdraw` → Body `{ reason }` → `DatasetVersionItem`. Error: `409 VERSION_WITHDRAWN`.
- `GET /projects/{projectId}/datasets/{datasetId}/versions/{versionId}/lineage` → `{ version, parent, children, workspaces }`.

---

## 9. Skills

Service module: [`src/lib/api/services/dsw/skills.ts`](./skills.ts)

### `GET .../data/skills` — Sync · **Live-checked**
Returns `SkillEntryItem[]`: `{ name, description, when, scope: "platform" | "project", source, version, sha256, status, pinned, upgrade: { version: number } | null }`. Empty list when `LOGOS_AGENT_SKILLS=off`.

### `POST .../data/skills/{name}/upgrade` — Sync (200) · **Derived from code**
Pins the offered newer version of a skill.
- **Response `data`:** `{ name: string; from: number; version: number; sha256: string }`.
- **Errors:** `404 NOT_FOUND`, `409 NO_UPGRADE`.

---

## 10. Side Branch: Data Formulator (Explore Mode)

Already implemented in `src/lib/api/services/fetch-data-ask.ts` and `src/lib/api/services/fetch-data-threads.ts` (unchanged by the Workflow UI):

- `POST .../data/ask` — stateless ask (200; `{ status: "ok" | "error", question, code, rows, rows_hidden, row_count, columns, chart, refined_goal, explanation, part, rows_read, with_outcome, label, df_version, message }`). Errors: `503 FORMULATOR_OFF`, `409 NOT_SEALED`, `409 DATA_REFUSED`.
- `GET .../data/threads` — **Live-checked** (`Thread[]`).
- `POST .../data/threads` (201) — `{ title? }` → `Thread`.
- `GET .../data/threads/{threadId}` — `{ thread, steps }`.
- `PATCH .../data/threads/{threadId}` — `{ title }` → `Thread`.
- `DELETE .../data/threads/{threadId}` (204).
- `POST .../data/threads/{threadId}/ask` (201) — `{ question, parent_step_id? }` → `Step`. Errors: `409 PARENT_NOT_ANSWERED`, `503 FORMULATOR_OFF`, `409 NOT_SEALED`, `409 DATA_REFUSED`.

---

## Guide for Next Workers (Phases 3–8)

1. **Services:** Import typed functions and types from `@/lib/api/services/dsw` (or the area file under `src/lib/api/services/dsw/`).
2. **Async Jobs:** Use `useDswJob` from `@/hooks/use-dsw-job` to start any 202 job (`checks`, `seal`, `preview`, `compare`, `verify`, `eda`) and poll `GET /jobs/{id}` with abort cleanup and typed results.
3. **Query Keys:** Use the factories in `@/hooks/use-dsw-workflow` (and `@/hooks/use-data-studio`) so invalidation stays consistent across phases.
4. **Adding your Phase UI:**
   - Create your folder under `src/app/(main)/projects/[projectId]/workspaces/_components/data-studio/workflow/phase-<n>-<slug>/`.
   - Implement a component accepting `WorkflowPhaseProps` (defined in `workflow/types.ts`).
   - Replace the single placeholder entry in `PHASE_COMPONENTS` in `workflow/phases.ts`!
   - Keep every write guarded by `canWrite`, display inline errors via `StudioErrorAlert` + `describeDswError` (never generic toasts), include loading skeletons and empty states, and never render raw source rows.
