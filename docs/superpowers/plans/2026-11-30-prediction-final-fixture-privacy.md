# Prediction Final-Fixture Privacy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hide one persisted, randomly selected final-kickoff fixture per next gameweek from other users until that fixture is finished, across the app, Flex sharing, and the LINE Bot prediction flow.

**Architecture:** The sync transaction will persist the hidden fixture in a dedicated `prediction_visibility` table. Dashboard and bot server code will apply viewer-aware redaction before any JSON/Flex payload is created; the client will receive only its own hidden-fixture prediction and a safe visibility marker. The UI and Flex builders will render a hidden fixture without choice, highlight, predictor list, or percentage, while preserving the existing display after `finished`.

**Tech Stack:** Next.js 16 App Router, TypeScript, React 19, Supabase/Postgres RPC and migration, LINE Flex JSON, Node test runner.

**Spec:** `docs/superpowers/specs/2026-11-30-prediction-final-fixture-privacy-design.md`

## Global Constraints

- Do not change scoring, ranking rules, `gameweeks.is_current`, fixture status semantics, or prediction rows.
- Select only the next prediction gameweek; never pre-create visibility state for all future gameweeks.
- Selection happens after both automatic and admin manual FPL sync through the same server/Supabase path.
- A selected fixture remains fixed; only a fixture moved/postponed before kickoff may be replaced by the next sync.
- If visibility state cannot be read/created or no eligible fixture exists, fail closed for peer prediction details and percentages.
- The current user may see their own hidden-fixture prediction; other users may not.
- Do not expose raw peer predictions in browser JSON, DevTools-visible payloads, Flex payloads, or Bot output.
- Use `npm.cmd` on Windows and read the relevant Next.js guide under `node_modules/next/dist/docs/` before changing Next.js code.
- Use Supabase skill instructions for migration creation, SQL verification, and security review.
- Do not use Production data for testing; use unit tests, fake providers, and rollback-safe verification.
- Do not commit or push unless the user explicitly authorizes it.

## Review Focus

- Concurrent sync requests must create one stable visibility row: test the unique constraint/advisory lock path in the SQL migration test and repository contract.
- A tie at the latest kickoff must hide exactly one fixture: test one candidate, multiple candidates, and postponed candidates in the domain helper.
- Redaction must happen before the dashboard response is serialized: test that peer choices are absent while the current user's choice remains.
- A hidden fixture must not fall back to `draw`: test Flex JSON has no choice pill/highlight/percentage for the hidden fixture.
- A selected fixture moved before kickoff must be replaced, while a fixture moved after kickoff remains hidden: test both state transitions in the SQL/domain contract.

### Task 1: Define visibility state and database migration

**Files:**
- Create: `supabase/migrations/<generated>_prediction_visibility.sql` (create with `supabase migration new prediction_visibility`; do not invent the timestamp)
- Create: `lib/data/prediction-visibility.ts`
- Test: `tests/data/prediction-visibility.test.mts`
- Test: `tests/sql/prediction-visibility-migration.test.mts`

**Interfaces:**
- Produces `PredictionVisibilityState`, `selectHiddenFixture`, `redactPredictionBook`, and `isPredictionVisibilityOpen` for server/data/UI tasks.

- [ ] **Step 1: Write failing pure-domain tests**

  Add tests named `selects the only latest-kickoff eligible fixture`, `selects exactly one fixture when latest kickoff ties`, `ignores postponed fixtures as candidates`, `redacts peer choices but keeps the viewer choice`, `opens visibility only after the selected fixture is finished`, and `replaces a pre-kickoff postponed selection without replacing a started selection`.

- [ ] **Step 2: Run the focused domain tests and verify RED**

  Run: `node --experimental-strip-types --test tests/data/prediction-visibility.test.mts`

  Expected: FAIL because the visibility module and interfaces do not exist.

- [ ] **Step 3: Add the minimal visibility domain module**

  Implement pure functions with explicit inputs for fixture schedule, selected fixture, current viewer ID, and prediction book. Keep randomness injected as a function so tests use a deterministic selector and production can use database-selected state. Treat `finished` as the only release state; `scheduled`, `live`, and `postponed` remain hidden.

- [ ] **Step 4: Write the failing migration contract test**

  Assert the migration source defines `prediction_visibility`, a unique season/gameweek key, foreign keys to season/gameweek/fixture, `selected_at`, and the server-side function/RPC that creates or replaces state atomically after sync.

- [ ] **Step 5: Create the migration through the Supabase CLI and implement the schema/RPC**

  The migration must create the table, indexes, least-privilege grants, and an idempotent server-side selection function. The function must select only the next prediction GW, choose from the maximum kickoff cohort excluding postponed fixtures, preserve existing state, and replace only a selected fixture moved/postponed before kickoff. It must use a transaction/advisory lock so concurrent syncs cannot create different rows.

- [ ] **Step 6: Run migration contract and focused domain tests**

  Run: `node --experimental-strip-types --test tests/data/prediction-visibility.test.mts tests/sql/prediction-visibility-migration.test.mts`

  Expected: PASS.

### Task 2: Run visibility selection from both automatic and admin manual sync

**Files:**
- Modify: `lib/sync/supabase-sync-repository.ts`
- Modify: `tests/sync/supabase-sync-repository.test.mts`
- Modify: `tests/sync/sync-service.test.mts` only if the public sync result contract needs coverage
- Modify: `supabase/migrations/<generated>_prediction_visibility.sql` if the RPC contract requires a follow-up migration adjustment

**Interfaces:**
- Consumes the visibility RPC from Task 1.
- Produces a single atomic sync repository call that applies the snapshot and finalizes prediction visibility for both `scheduled` and `manual` modes.

- [ ] **Step 1: Add failing repository tests**

  Assert the repository calls the new atomic RPC once, passes the complete snapshot/job parameters, accepts the visibility metadata in the sync result, and rejects malformed visibility results as `SYNC_DATABASE_ERROR`.

- [ ] **Step 2: Run the focused repository tests and verify RED**

  Run: `node --experimental-strip-types --test tests/sync/supabase-sync-repository.test.mts`

  Expected: FAIL against the current `apply_fpl_sync`-only contract.

- [ ] **Step 3: Implement the minimal repository/RPC integration**

  Keep the existing scheduler and admin route entry points unchanged; both already call `syncFplData(mode)`. Change only the shared repository RPC contract so automatic and manual sync use the same transaction and visibility selection path. Preserve safe `job_runs` failure handling.

- [ ] **Step 4: Run focused sync tests**

  Run: `node --experimental-strip-types --test tests/sync/supabase-sync-repository.test.mts tests/sync/sync-service.test.mts`

  Expected: PASS, including the existing atomic sync and idempotent rerun cases.

### Task 3: Redact dashboard data on the server

**Files:**
- Modify: `lib/data/dashboard.ts`
- Modify: `lib/data/dashboard-core.ts`
- Modify: `lib/data/dashboard-view.ts`
- Modify: `lib/mock-data.ts` to add an optional visibility marker/nullable percentages without breaking fixtures
- Modify: `tests/data/dashboard-prediction-book.test.mts`
- Modify: `tests/data/dashboard-view.test.mts`
- Create: `tests/data/dashboard-prediction-visibility.test.mts`

**Interfaces:**
- Consumes persisted visibility rows from Supabase and the current authenticated user ID.
- Produces dashboard fixtures with `predictionVisibility: "visible" | "hidden"` and nullable/omitted prediction percentages, a redacted peer `predictionBookByGameweek`, and unchanged own `predictions`.

- [ ] **Step 1: Write failing redaction tests**

  Cover: peer hidden choice absent, viewer hidden choice retained, hidden percentages absent, finished fixture fully visible, failed/missing visibility state fails closed, and leaderboard source rows remain present.

- [ ] **Step 2: Run focused dashboard tests and verify RED**

  Run: `node --experimental-strip-types --test tests/data/dashboard-prediction-visibility.test.mts tests/data/dashboard-prediction-book.test.mts tests/data/dashboard-view.test.mts`

  Expected: FAIL because dashboard currently maps all active predictions and always returns percentages.

- [ ] **Step 3: Implement server-side dashboard redaction**

  Query visibility state with dashboard data, apply the pure redaction helpers before constructing the response, and never send raw peer choices for the hidden fixture. Keep the viewer's own prediction path unchanged. Mark hidden fixtures explicitly so the client and share builders can render a safe state. Use fail-closed handling when state is unavailable.

- [ ] **Step 4: Preserve current leaderboard behavior without sending hidden choices**

  Keep the existing visible rows/ranking contract. If client-side completeness filtering needs hidden-fixture metadata, pass only a derived non-choice completion signal or move that filtering server-side; do not expose the hidden outcome. Add a regression test for the current filtering/ranking result.

- [ ] **Step 5: Run focused dashboard tests**

  Expected: all tests in Step 2 PASS.

### Task 4: Hide the final fixture in the app and friend popup

**Files:**
- Modify: `app/components/prediction-app-final.tsx`
- Modify: `lib/predictions.ts` only if helper signatures need hidden fixture IDs
- Modify: `tests/prediction-app-ui.test.mts`
- Modify: `tests/data/dashboard-view.test.mts` for fixture marker conversion

**Interfaces:**
- Consumes fixture `predictionVisibility`, redacted prediction book, and the viewer's own prediction map from Task 3.
- Produces safe rendering in the `ผลแข่ง`, friend detail popup, own detail popup, and share callbacks.

- [ ] **Step 1: Write failing UI source/behavior tests**

  Assert the results tab checks `predictionVisibility`, friend detail receives no hidden peer choice, own detail still renders the hidden choice, and hidden percentages are replaced by a neutral privacy state rather than `0%`.

- [ ] **Step 2: Run focused UI tests and verify RED**

  Run: `node --experimental-strip-types --test tests/prediction-app-ui.test.mts`

  Expected: FAIL because `Results`, `FixtureDetail`, and share callbacks currently always consume percentages/predictors.

- [ ] **Step 3: Implement the minimal UI redaction**

  Keep team names, kickoff, score, and status visible. Hide only prediction-sensitive data. Ensure friend popup cannot reconstruct the hidden choice from an absent map entry, and ensure own prediction remains available when the selected player is the current user. Do not change the existing edit/lock/scoring behavior.

- [ ] **Step 4: Run focused UI tests**

  Expected: PASS.

### Task 5: Make prediction Flex payloads privacy-aware

**Files:**
- Modify: `lib/line/flex.ts`
- Modify: `lib/line/share-payload.ts`
- Modify: `app/components/prediction-app-final.tsx`
- Modify: `tests/line/flex.test.mts`
- Modify: `tests/line/share-payload.test.mts`

**Interfaces:**
- `PredictionFlexInput` accepts an optional hidden/redacted fixture state and optional choice.
- `FixturePredictionFlexInput` can omit prediction percentages/predictors for a hidden fixture.
- Share payload builders preserve existing visible behavior and render hidden fixtures without defaulting to `draw`.

- [ ] **Step 1: Write failing Flex tests**

  Add tests asserting a hidden final fixture has team/score/status but no selected background, choice pill, `home/draw/away` percentages, progress bars, or predictor names; add a finished-fixture regression asserting the current highlight/percentage behavior remains.

- [ ] **Step 2: Run focused Flex/share tests and verify RED**

  Run: `node --experimental-strip-types --test tests/line/flex.test.mts tests/line/share-payload.test.mts`

  Expected: FAIL because the builder currently requires a choice and always emits prediction groups.

- [ ] **Step 3: Implement privacy-aware Flex rendering**

  Make hidden fixtures render as neutral match rows. For hidden match-detail shares, omit percentages and predictor groups. Preserve the previously implemented correct/incorrect icon and highlight behavior for visible fixtures. Keep Flex validation and size limits intact.

- [ ] **Step 4: Wire app share flows to the visibility marker**

  Pass the hidden state into both whole-GW prediction sharing and single-fixture sharing. The shared whole-GW Flex must never receive the viewer's hidden choice as a normal choice.

- [ ] **Step 5: Run focused Flex/share tests**

  Expected: PASS.

### Task 6: Audit and lock the LINE Bot `ผลทาย` path

**Files:**
- Inspect/modify: `lib/data/line-bot.ts`
- Inspect/modify: `lib/line/share-payload.ts`
- Test: `tests/data/line-bot.test.mts`
- Test: `tests/line/commands.test.mts` if command routing needs coverage

**Interfaces:**
- Consumes the same visibility state and viewer identity rules.
- Produces only the requesting user's own prediction view; no peer prediction data may be introduced.

- [ ] **Step 1: Write a regression test for the Bot `ผลทาย` command**

  Assert the requesting user can still see their own hidden-fixture choice, while the Bot data path never queries or emits another user's prediction book, predictors, or hidden percentage.

- [ ] **Step 2: Run the focused Bot tests and verify RED if behavior needs changing**

  Run: `node --experimental-strip-types --test tests/data/line-bot.test.mts tests/line/commands.test.mts`

- [ ] **Step 3: Apply only the minimal change required**

  The current command is requester-scoped, so retain own-choice visibility. If the audit finds a shared/global path, apply the same server-side redaction before Flex construction.

- [ ] **Step 4: Run focused Bot tests**

  Expected: PASS.

### Task 7: Verification, documentation, and handoff

**Files:**
- Modify: `docs/project-status.md` only after deployment/read-only verification confirms the new behavior
- Modify: `README.md` only if the documented privacy behavior changes user-facing instructions

- [ ] **Step 1: Run all focused tests across visibility, sync, dashboard, UI, Flex, and Bot paths**

- [ ] **Step 2: Run the required verification suite**

  Run:

  ```powershell
  npm.cmd run test
  npm.cmd run lint
  npm.cmd run build
  git diff --check
  ```

  Record exact pass/fail output; do not claim completion from an earlier run.

- [ ] **Step 3: Run read-only Supabase verification**

  Verify migration history, table constraints/indexes, visibility rows for the next prediction GW, and that no prediction rows or scoring rows changed. Run security/performance advisors as appropriate.

- [ ] **Step 4: Perform safe live smoke checks**

  Check dashboard JSON does not contain peer hidden choices, own choice remains available, results/Flex/Bot hide sensitive fields before `finished`, and the same selected fixture is returned across repeated reads. Do not mutate Production data to create test scenarios.

- [ ] **Step 5: Update status documentation only for verified changes**

- [ ] **Step 6: Stop before commit/push and report changed files, tests, database evidence, live checks, risks, and the remaining approval needed for commit/deployment.**

## Plan self-review

- Spec coverage: selection, schedule changes, deployment backfill, fail-closed behavior, server redaction, app/popup, Flex, Bot, leaderboard preservation, migration, tests, and verification each have an owning task.
- Type consistency: dashboard visibility markers flow from the server payload into `Fixture`, then into Results/share builders; redacted prediction books remain `PredictionMap` values with absent keys rather than fabricated choices.
- Scope: no scoring, ranking algorithm, fixture status, `is_current`, auto-sync frequency, or existing prediction rows are changed.
- Production safety: the migration and RPC are the only database behavior changes; all test data uses fakes or read-only checks.
