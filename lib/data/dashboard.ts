import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { applyPredictionVisibilityToFixture, mapPredictionBook, type DashboardPredictionBook } from "@/lib/data/dashboard-core";
import { sortFixturesForFplOrder } from "@/lib/data/fixture-order";
import { redactPredictionBook, type PredictionVisibilityRead } from "@/lib/data/prediction-visibility";
import { buildDashboardLeaderboardRows, selectPredictionDefaultGameweek } from "@/lib/data/dashboard-view";

export type DashboardData = {
  season: { id: string; name: string };
  gameweeks: Array<{ id: string; number: number; label: string; state: "current" | "past" | "future"; fixtureCount: number }>;
  fixtures: Array<{
    id: string;
    gameweekId: string;
    gameweekNumber: number;
    kickoffAt: string;
    status: string;
    homeScore: number | null;
    awayScore: number | null;
    homeTeam: { id: string; name: string; shortName: string; crest: string };
    awayTeam: { id: string; name: string; shortName: string; crest: string };
    predictionPercentages: { home: number; draw: number; away: number } | null;
    predictionVisibility: "visible" | "hidden";
  }>;
  predictions: Array<{ fixtureId: string; choice: string; status: string }>;
  predictionBookByGameweek: DashboardPredictionBook;
  predictionDefaultGameweek: number;
  leaderboardByGameweek: Record<number, Array<{
    id: string;
    displayName: string;
    avatarUrl: string;
    gameweekPoints: number;
    seasonPoints: number;
  }>>;
};

function percentages(choices: string[]) {
  const total = choices.length;
  const count = (choice: string) => choices.filter((value) => value === choice).length;
  return {
    home: total ? Math.round((count("home") / total) * 100) : 0,
    draw: total ? Math.round((count("draw") / total) * 100) : 0,
    away: total ? Math.round((count("away") / total) * 100) : 0,
  };
}

function selectPredictionVisibilityTargetNumber(
  gameweeks: Array<{ id: string; number: number; status: string; is_current: boolean }>,
  fixtures: Array<{ gameweek_id: string | null; status: string }>,
): number | null {
  const current = gameweeks.find((gameweek) => gameweek.is_current);
  if (!current) return null;
  const hasOpenFixture = fixtures.some((fixture) => {
    const gameweek = gameweeks.find((item) => item.number === current.number && item.id === fixture.gameweek_id);
    return Boolean(gameweek) && (fixture.status === "scheduled" || fixture.status === "live");
  });
  if (current.status !== "closed" || hasOpenFixture) return current.number;
  return gameweeks
    .filter((gameweek) => gameweek.number > current.number && ["open", "upcoming", "reopened"].includes(gameweek.status))
    .sort((left, right) => left.number - right.number)[0]?.number ?? null;
}

export async function getDashboardData(userId: string): Promise<DashboardData> {
  const admin = getSupabaseAdmin();
  const { data: season, error: seasonError } = await admin.from("seasons").select("id,name").eq("status", "active").maybeSingle();
  if (seasonError || !season) throw new Error("Active season is unavailable");

  const [{ data: gameweeks, error: gameweekError }, { data: teams, error: teamError }] = await Promise.all([
    admin.from("gameweeks").select("id,number,name,status,is_current").eq("season_id", season.id).order("number"),
    admin.from("teams").select("id,name,short_name,logo_url"),
  ]);
  if (gameweekError || teamError) throw new Error("Competition data is unavailable");

  const gameweekIds = gameweeks.map((gameweek) => gameweek.id);
  const { data: fixtureRows, error: fixtureError } = await admin
    .from("fixtures")
    .select("id,external_fixture_id,gameweek_id,kickoff_at,status,home_score,away_score,home_team_id,away_team_id")
    .eq("season_id", season.id)
    .order("kickoff_at")
    .order("external_fixture_id");
  if (fixtureError) throw new Error("Fixtures are unavailable");
  const fixtures = sortFixturesForFplOrder(fixtureRows, (fixture) => fixture.kickoff_at, (fixture) => fixture.external_fixture_id);

  const fixtureIds = fixtures.map((fixture) => fixture.id);
  const currentGameweek = gameweeks.find((gameweek) => gameweek.is_current)?.number ?? gameweeks[0]?.number ?? 0;
  const [{ data: participants, error: participantError }, { data: predictions, error: predictionError }, { data: users, error: userError }, { data: scores, error: scoreError }, { data: awards, error: awardError }, { data: visibilityRows, error: visibilityError }] = await Promise.all([
    admin.from("gameweek_participants").select("gameweek_id,user_id,status").in("gameweek_id", gameweekIds).eq("status", "active"),
    fixtureIds.length ? admin.from("predictions").select("fixture_id,user_id,outcome,status").in("fixture_id", fixtureIds).eq("status", "active") : Promise.resolve({ data: [], error: null }),
    admin.from("app_users").select("id,display_name,avatar_url,status").eq("status", "active"),
    gameweekIds.length ? admin.from("gameweek_scores").select("gameweek_id,user_id,points").in("gameweek_id", gameweekIds) : Promise.resolve({ data: [], error: null }),
    gameweekIds.length ? admin.from("gameweek_awards").select("user_id,award").in("gameweek_id", gameweekIds) : Promise.resolve({ data: [], error: null }),
    admin.from("prediction_visibility").select("gameweek_id,hidden_fixture_id").eq("season_id", season.id),
  ]);
  if (participantError || predictionError || userError || scoreError || awardError) throw new Error("Dashboard data is unavailable");

  const teamById = new Map(teams.map((team) => [team.id, team]));
  const gameweekById = new Map(gameweeks.map((gameweek) => [gameweek.id, gameweek]));
  const visibilityByGameweek = new Map<number, PredictionVisibilityRead>();
  if (visibilityError) {
    for (const gameweek of gameweeks) visibilityByGameweek.set(gameweek.number, { state: "unavailable", reason: "visibility_lookup_failed" });
  } else {
    for (const row of visibilityRows ?? []) {
      const gameweekNumber = gameweekById.get(row.gameweek_id)?.number;
      if (gameweekNumber === undefined || !row.hidden_fixture_id) continue;
      visibilityByGameweek.set(gameweekNumber, { state: "selected", hiddenFixtureId: row.hidden_fixture_id });
    }
    const targetGameweekNumber = selectPredictionVisibilityTargetNumber(gameweeks, fixtures);
    if (targetGameweekNumber !== null && !visibilityByGameweek.has(targetGameweekNumber)) {
      visibilityByGameweek.set(targetGameweekNumber, { state: "unavailable", reason: "visibility_state_missing" });
    }
  }
  const predictionBook = mapPredictionBook({
    gameweeks: gameweeks.map((gameweek) => ({ id: gameweek.id, number: gameweek.number })),
    fixtures: fixtures.map((fixture) => ({ id: fixture.id, gameweekId: fixture.gameweek_id })),
    predictions: predictions.map((prediction) => ({ userId: prediction.user_id, fixtureId: prediction.fixture_id, outcome: prediction.outcome, status: prediction.status })),
  });
  const hiddenFixtureByGameweek: Record<number, string | null> = {};
  const fixtureStatusByGameweek: Record<number, Record<string, string>> = {};
  for (const fixture of fixtures) {
    const gameweekNumber = fixture.gameweek_id ? gameweekById.get(fixture.gameweek_id)?.number : undefined;
    if (gameweekNumber === undefined) continue;
    fixtureStatusByGameweek[gameweekNumber] ??= {};
    fixtureStatusByGameweek[gameweekNumber][fixture.id] = fixture.status;
  }
  for (const [gameweek, state] of visibilityByGameweek.entries()) {
    hiddenFixtureByGameweek[gameweek] = state.state === "selected" && state.hiddenFixtureId ? state.hiddenFixtureId : null;
  }
  const redactedPredictionBook = redactPredictionBook(predictionBook, hiddenFixtureByGameweek, userId, fixtureStatusByGameweek);
  const predictionDefaultGameweek = selectPredictionDefaultGameweek(
    currentGameweek,
    gameweeks.map((gameweek) => ({ number: gameweek.number, status: gameweek.status })),
    fixtures.map((fixture) => ({
      gameweekNumber: fixture.gameweek_id ? gameweekById.get(fixture.gameweek_id)?.number ?? 0 : 0,
      status: fixture.status,
    })),
  );
  const leaderboardByGameweek = buildDashboardLeaderboardRows(gameweeks, participants, scores, users, (awards ?? []).flatMap((award) => award.award === "champion" || award.award === "wooden_spoon" ? [{ user_id: award.user_id, award: award.award }] : []));

  return {
    season,
    gameweeks: gameweeks.map((gameweek) => ({
      id: gameweek.id,
      number: gameweek.number,
      label: gameweek.name ?? `GW ${gameweek.number}`,
      state: gameweek.number < currentGameweek ? "past" : gameweek.number === currentGameweek ? "current" : "future",
      fixtureCount: fixtures.filter((fixture) => fixture.gameweek_id === gameweek.id).length,
    })),
    fixtures: fixtures.flatMap((fixture) => {
      const gameweek = fixture.gameweek_id ? gameweekById.get(fixture.gameweek_id) : undefined;
      const home = teamById.get(fixture.home_team_id);
      const away = teamById.get(fixture.away_team_id);
      if (!gameweek || !home || !away) return [];
      const fixtureChoices = predictions.filter((prediction) => prediction.fixture_id === fixture.id).map((prediction) => prediction.outcome);
      return [applyPredictionVisibilityToFixture({
        id: fixture.id,
        gameweekId: gameweek.id,
        gameweekNumber: gameweek.number,
        kickoffAt: fixture.kickoff_at,
        status: fixture.status,
        homeScore: fixture.home_score,
        awayScore: fixture.away_score,
        homeTeam: { id: home.id, name: home.name, shortName: home.short_name ?? home.name.slice(0, 3).toUpperCase(), crest: home.logo_url ?? "" },
        awayTeam: { id: away.id, name: away.name, shortName: away.short_name ?? away.name.slice(0, 3).toUpperCase(), crest: away.logo_url ?? "" },
        predictionPercentages: percentages(fixtureChoices),
      }, visibilityByGameweek.get(gameweek.number))];
    }),
    predictions: predictions.filter((prediction) => prediction.user_id === userId).map((prediction) => ({ fixtureId: prediction.fixture_id, choice: prediction.outcome, status: prediction.status })),
    predictionDefaultGameweek,
    predictionBookByGameweek: redactedPredictionBook,
    leaderboardByGameweek,
  };
}
