import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

async function migrationSource() {
  const names = (await readdir(new URL("../../supabase/migrations/", import.meta.url)))
    .filter((name) => name.endsWith("_prediction_visibility.sql"));
  assert.equal(names.length, 1, "expected exactly one prediction visibility migration");
  return readFile(new URL(`../../supabase/migrations/${names[0]}`, import.meta.url), "utf8");
}

test("prediction visibility migration creates an auditable one-row-per-gameweek state", async () => {
  const source = await migrationSource();

  assert.match(source, /create table public\.prediction_visibility/i);
  assert.match(source, /unique\s*\(\s*season_id\s*,\s*gameweek_id\s*\)/i);
  assert.match(source, /season_id[\s\S]*references public\.seasons/i);
  assert.match(source, /gameweek_id[\s\S]*references public\.gameweeks/i);
  assert.match(source, /hidden_fixture_id[\s\S]*references public\.fixtures/i);
  assert.match(source, /selected_at\s+timestamptz/i);
  assert.match(source, /selected_kickoff_at\s+timestamptz/i);
  assert.match(source, /alter table public\.prediction_visibility enable row level security/i);
});

test("prediction visibility migration exposes an atomic sync function", async () => {
  const source = await migrationSource();

  assert.match(source, /create or replace function public\.apply_fpl_sync_with_prediction_visibility/i);
  assert.match(source, /pg_advisory_xact_lock/i);
  assert.match(source, /order by[\s\S]*random\(\)/i);
  assert.match(source, /postponed/i);
  assert.match(source, /selected_kickoff_at[\s\S]*distinct from/i);
});
