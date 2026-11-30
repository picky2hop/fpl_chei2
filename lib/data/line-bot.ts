import "server-only";

import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type { PredictionChoice, FlexTeam } from "@/lib/line/flex";
import { buildLeagueLeaderboard, getLeaderboardManagerName } from "@/lib/fantasy/league-scoring";
import { countLeaderboardAwards, type LeaderboardAward } from "@/lib/leaderboard-awards";
import { getFantasyMyTeamData } from "./fantasy.ts";
import { derivePredictionAwardSelections, formatBangkokDateRangeLabel, formatBangkokFullDate, getBangkokTwoDayRange, mapFantasyAwards, mapPredictionAwards, selectActiveGameweek, selectCompleteParticipantIds, selectLatestAwardedGameweek, selectUserPredictionGameweek, type FantasyAwardsData, type FantasyMyTeamData, type FantasyTopBottomData, type PredictionAwardsData } from "./line-bot-core";

const BANGKOK_TIME_ZONE = "Asia/Bangkok";
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;

export type StandingsData = {
  gameweek: number;
  rows: Array<{
    rank: number;
    userId: string;
    displayName: string;
    avatarUrl: string;
    points: number;
    championCount: number;
    woodenSpoonCount: number;
  }>;
};

export type TodayFixturesData = {
  dateLabel: string;
  fixtures: Array<{
    dayLabel: string;
    kickoffLabel: string;
    scoreLabel?: string;
    statusLabel: string;
    homeTeam: FlexTeam;
    awayTeam: FlexTeam;
  }>;
};

export type UserPredictionData = {
  gameweek: number;
  displayName: string;
  avatarUrl: string;
  fixtures: Array<{
    homeTeam: FlexTeam;
    awayTeam: FlexTeam;
    choice: PredictionChoice;
    kickoffAt: string;
    status: string;
    homeScore: number | null;
    awayScore: number | null;
    predictionVisibility?: "visible" | "hidden";
  }>;
};

type StandingsRowInput = {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  points: number | null;
  championCount?: number;
  woodenSpoonCount?: number;
};

type TodayFixtureRowInput = {
  id: string;
  kickoffAt: string;
  dayLabel?: string;
  status?: string;
  homeScore?: number | null;
  awayScore?: number | null;
  homeTeam: FlexTeam;
  awayTeam: FlexTeam;
};

type UserPredictionRowInput = {
  kickoffAt: string;
  homeTeam: FlexTeam;
  awayTeam: FlexTeam;
  outcome: string;
  status: string;
  homeScore: number | null;
  awayScore: number | null;
  predictionVisibility?: "visible" | "hidden";
};

function datePartsInBangkok(value: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BANGKOK_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}

export function getBangkokDayRange(now: Date) {
  const parts = datePartsInBangkok(now);
  const start = new Date(Date.UTC(parts.year, parts.month - 1, parts.day) - BANGKOK_OFFSET_MS);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return {
    startIso: start.toISOString(),
    endIso: end.toISOString(),
    dateLabel: new Intl.DateTimeFormat("th-TH", {
      timeZone: BANGKOK_TIME_ZONE,
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(now),
  };
}

function formatKickoff(value: string) {
  return new Intl.DateTimeFormat("th-TH", {
    timeZone: BANGKOK_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function statusLabel(row: TodayFixtureRowInput) {
  const hasScore = typeof row.homeScore === "number" && typeof row.awayScore === "number";
  if (row.status === "live") return "Live";
  if (row.status === "finished") return "จบแล้ว";
  if (row.status === "postponed") return "เลื่อนแข่ง";
  if (hasScore) return "อัปเดตสกอร์";
  return "เริ่มแข่ง";
}

function scoreLabel(row: TodayFixtureRowInput) {
  if (typeof row.homeScore !== "number" || typeof row.awayScore !== "number") return undefined;
  return `${row.homeScore} - ${row.awayScore}`;
}

export function mapStandingsRows(gameweek: number, rows: StandingsRowInput[]): StandingsData {
  const sorted = [...rows].sort((left, right) =>
    (right.points ?? 0) - (left.points ?? 0) || left.displayName.localeCompare(right.displayName, "th"));
  return {
    gameweek,
    rows: sorted.map((row, index) => ({
      rank: index + 1,
      userId: row.userId,
      displayName: row.displayName,
      avatarUrl: row.avatarUrl ?? "",
      points: row.points ?? 0,
      championCount: row.championCount ?? 0,
      woodenSpoonCount: row.woodenSpoonCount ?? 0,
    })),
  };
}

export function mapTodayFixtureRows(rows: TodayFixtureRowInput[]): TodayFixturesData["fixtures"] {
  return rows.map((row) => ({
    dayLabel: row.dayLabel ?? "วันนี้",
    kickoffLabel: formatKickoff(row.kickoffAt),
    scoreLabel: scoreLabel(row),
    statusLabel: statusLabel(row),
    homeTeam: row.homeTeam,
    awayTeam: row.awayTeam,
  }));
}

export function mapUserPredictionRows(input: {
  gameweek: number;
  displayName: string;
  avatarUrl: string | null;
  rows: UserPredictionRowInput[];
}): UserPredictionData {
  return {
    gameweek: input.gameweek,
    displayName: input.displayName,
    avatarUrl: input.avatarUrl ?? "",
    fixtures: input.rows.flatMap((row) => {
      if (row.outcome !== "home" && row.outcome !== "draw" && row.outcome !== "away") return [];
      return [{
        kickoffAt: row.kickoffAt,
        homeTeam: row.homeTeam,
        awayTeam: row.awayTeam,
        choice: row.outcome,
        status: row.status ?? "scheduled",
        homeScore: row.homeScore ?? null,
        awayScore: row.awayScore ?? null,
        ...(row.predictionVisibility ? { predictionVisibility: row.predictionVisibility } : {}),
      }];
    }),
  };
}

async function activeSeasonContext() {
  const admin = getSupabaseAdmin();
  const { data: season, error: seasonError } = await admin
    .from("seasons")
    .select("id")
    .eq("status", "active")
    .maybeSingle();
  if (seasonError || !season) throw new Error("Active season is unavailable");

  return { admin, season };
}

async function activeContext() {
  const { admin, season } = await activeSeasonContext();

  const { data: gameweeks, error: gameweekError } = await admin
    .from("gameweeks")
    .select("id,number,is_current")
    .eq("season_id", season.id)
    .order("number");
  if (gameweekError) throw new Error("Gameweeks are unavailable");
  const gameweek = selectActiveGameweek((gameweeks ?? []).map((row) => ({ id: row.id, number: row.number, isCurrent: row.is_current })));
  if (!gameweek) throw new Error("Current gameweek is unavailable");
  return { admin, season, gameweek, gameweeks: gameweeks ?? [] };
}

function teamById(teams: Array<{ id: string; name: string; logo_url: string | null }>) {
  return new Map(teams.map((team) => [team.id, { name: team.name, logoUrl: team.logo_url ?? "" }]));
}

export type LineBotDataReader = {
  getCurrentStandings(): Promise<StandingsData>;
  getTodayFixtures(now: Date): Promise<TodayFixturesData>;
  getUserPredictions(lineUserId: string): Promise<UserPredictionData | null>;
  getPredictionAwards(): Promise<PredictionAwardsData | null>;
  getFantasyAwards(leagueFplId: 819498 | 819502): Promise<FantasyAwardsData | null>;
  getFantasyTopBottom(leagueFplId: 819498): Promise<FantasyTopBottomData | null>;
  getFantasyTeam(lineUserId: string): Promise<FantasyMyTeamData | null>;
};

export function createLineBotDataReader(): LineBotDataReader {
  return {
    async getCurrentStandings() {
      const { admin, gameweek, gameweeks } = await activeContext();
      const [{ data: participants, error: participantError }, { data: scores, error: scoreError }, { data: users, error: userError }, { data: fixtures, error: fixtureError }, { data: awards, error: awardError }] = await Promise.all([
        admin.from("gameweek_participants").select("user_id").eq("gameweek_id", gameweek.id).eq("status", "active"),
        admin.from("gameweek_scores").select("user_id,points").eq("gameweek_id", gameweek.id),
        admin.from("app_users").select("id,display_name,avatar_url,status").eq("status", "active"),
        admin.from("fixtures").select("id").eq("gameweek_id", gameweek.id),
        admin.from("gameweek_awards").select("user_id,award").in("gameweek_id", gameweeks.map((item) => item.id)),
      ]);
      if (participantError || scoreError || userError || fixtureError || awardError) throw new Error("Standings are unavailable");

      const fixtureIds = (fixtures ?? []).map((fixture) => fixture.id);
      const { data: predictions, error: predictionError } = fixtureIds.length
        ? await admin.from("predictions").select("user_id,fixture_id").in("fixture_id", fixtureIds).eq("status", "active")
        : { data: [], error: null };
      if (predictionError) throw new Error("Standings are unavailable");

      const participantIds = selectCompleteParticipantIds(
        (participants ?? []).map((row) => row.user_id),
        fixtureIds,
        (predictions ?? []).map((row) => ({ userId: row.user_id, fixtureId: row.fixture_id })),
      );
      const participantIdSet = new Set(participantIds);
      const points = new Map((scores ?? []).map((row) => [row.user_id, row.points]));
      const validAwards = (awards ?? []).flatMap((award): Array<{ user_id: string; award: LeaderboardAward }> => award.award === "champion" || award.award === "wooden_spoon" ? [{ user_id: award.user_id, award: award.award as LeaderboardAward }] : []);
      const awardCounts = countLeaderboardAwards(validAwards, (award) => award.user_id);
      const rows = (users ?? [])
        .filter((user) => participantIdSet.has(user.id))
        .map((user) => ({ userId: user.id, displayName: user.display_name, avatarUrl: user.avatar_url, points: points.get(user.id) ?? 0, ...awardCounts.get(user.id) }));
      return mapStandingsRows(gameweek.number, rows);
    },

    async getTodayFixtures(now) {
      const { admin, season } = await activeContext();
      const range = getBangkokTwoDayRange(now);
      const [{ data: fixtures, error: fixtureError }, { data: teams, error: teamError }] = await Promise.all([
        admin.from("fixtures").select("id,kickoff_at,status,home_score,away_score,home_team_id,away_team_id").eq("season_id", season.id).gte("kickoff_at", range.startIso).lt("kickoff_at", range.endIso).order("kickoff_at"),
        admin.from("teams").select("id,name,logo_url"),
      ]);
      if (fixtureError || teamError) throw new Error("Today fixtures are unavailable");

      const teamsById = teamById(teams ?? []);
      const rows = (fixtures ?? []).flatMap((fixture) => {
        const homeTeam = teamsById.get(fixture.home_team_id);
        const awayTeam = teamsById.get(fixture.away_team_id);
        if (!homeTeam || !awayTeam) return [];
        return [{ id: fixture.id, kickoffAt: fixture.kickoff_at, dayLabel: formatBangkokFullDate(new Date(fixture.kickoff_at)), status: fixture.status, homeScore: fixture.home_score, awayScore: fixture.away_score, homeTeam, awayTeam }];
      });
      return { dateLabel: formatBangkokDateRangeLabel(now), fixtures: mapTodayFixtureRows(rows) };
    },

    async getUserPredictions(lineUserId) {
      const { admin, season } = await activeSeasonContext();
      const { data: user, error: userError } = await admin.from("app_users").select("id,display_name,avatar_url,status").eq("line_user_id", lineUserId).eq("status", "active").maybeSingle();
      if (userError) throw new Error("User prediction lookup is unavailable");
      if (!user) return null;

      const [{ data: gameweeks, error: gameweekError }, { data: fixtures, error: fixtureError }, { data: predictions, error: predictionError }, { data: teams, error: teamError }, { data: visibilityRows, error: visibilityError }] = await Promise.all([
        admin.from("gameweeks").select("id,number,status,is_current").eq("season_id", season.id).order("number"),
        admin.from("fixtures").select("id,gameweek_id,external_fixture_id,kickoff_at,status,home_score,away_score,home_team_id,away_team_id").eq("season_id", season.id).order("kickoff_at").order("external_fixture_id"),
        admin.from("predictions").select("fixture_id,outcome,status").eq("user_id", user.id).eq("status", "active"),
        admin.from("teams").select("id,name,logo_url"),
        admin.from("prediction_visibility").select("gameweek_id,hidden_fixture_id").eq("season_id", season.id),
      ]);
      if (gameweekError) throw new Error("Gameweeks are unavailable");
      if (fixtureError || predictionError || teamError || visibilityError) throw new Error("User predictions are unavailable");

      const currentGameweek = selectActiveGameweek((gameweeks ?? []).map((gameweek) => ({
        id: gameweek.id,
        number: gameweek.number,
        isCurrent: gameweek.is_current,
      })));
      if (!currentGameweek) throw new Error("Current gameweek is unavailable");

      const gameweekById = new Map((gameweeks ?? []).map((gameweek) => [gameweek.id, gameweek]));
      const fixtureGameweekById = new Map((fixtures ?? []).flatMap((fixture) => {
        if (!fixture.gameweek_id) return [];
        const gameweekNumber = gameweekById.get(fixture.gameweek_id)?.number;
        return gameweekNumber === undefined ? [] : [[fixture.id, gameweekNumber] as const];
      }));
      const predictionsByGameweek = new Map<number, string[]>();
      for (const prediction of predictions ?? []) {
        const gameweekNumber = fixtureGameweekById.get(prediction.fixture_id);
        if (gameweekNumber === undefined) continue;
        const fixtureIds = predictionsByGameweek.get(gameweekNumber) ?? [];
        fixtureIds.push(prediction.fixture_id);
        predictionsByGameweek.set(gameweekNumber, fixtureIds);
      }
      const selectedGameweekNumber = selectUserPredictionGameweek({
        currentGameweek: currentGameweek.number,
        gameweeks: (gameweeks ?? []).map((gameweek) => ({ number: gameweek.number, status: gameweek.status })),
        fixtures: (fixtures ?? []).flatMap((fixture) => {
          if (!fixture.gameweek_id) return [];
          const gameweekNumber = gameweekById.get(fixture.gameweek_id)?.number;
          return gameweekNumber === undefined ? [] : [{ id: fixture.id, gameweekNumber, status: fixture.status }];
        }),
        predictionsByGameweek: Object.fromEntries(predictionsByGameweek),
      });
      const selectedGameweek = (gameweeks ?? []).find((gameweek) => gameweek.number === selectedGameweekNumber) ?? currentGameweek;
      const hiddenFixtureId = (visibilityRows ?? []).find((row) => row.gameweek_id === selectedGameweek.id)?.hidden_fixture_id;
      const visibilityStateMissing = hiddenFixtureId === undefined;

      const teamsById = teamById(teams ?? []);
      const predictionsByFixture = new Map((predictions ?? []).map((prediction) => [prediction.fixture_id, prediction.outcome]));
      const rows = (fixtures ?? []).filter((fixture) => fixture.gameweek_id === selectedGameweek.id).flatMap((fixture) => {
        const homeTeam = teamsById.get(fixture.home_team_id);
        const awayTeam = teamsById.get(fixture.away_team_id);
        const outcome = predictionsByFixture.get(fixture.id);
        if (!homeTeam || !awayTeam || !outcome) return [];
        return [{ externalFixtureId: fixture.external_fixture_id, kickoffAt: fixture.kickoff_at, homeTeam, awayTeam, outcome, status: fixture.status, homeScore: fixture.home_score, awayScore: fixture.away_score, predictionVisibility: visibilityStateMissing || (fixture.id === hiddenFixtureId && fixture.status !== "finished") ? "hidden" as const : "visible" as const }];
      });
      return mapUserPredictionRows({ gameweek: selectedGameweek.number, displayName: user.display_name, avatarUrl: user.avatar_url, rows });
    },

    async getPredictionAwards() {
      const { admin, season } = await activeSeasonContext();
      const { data: gameweeks, error: gameweekError } = await admin
        .from("gameweeks")
        .select("id,number,status")
        .eq("season_id", season.id)
        .eq("status", "closed")
        .order("number", { ascending: false });
      if (gameweekError) throw new Error("Prediction awards are unavailable");

      const closedGameweekIds = (gameweeks ?? []).map((gameweek) => gameweek.id);
      if (closedGameweekIds.length === 0) return null;

      const { data: awards, error: awardError } = await admin
        .from("gameweek_awards")
        .select("gameweek_id,user_id,award,points")
        .in("gameweek_id", closedGameweekIds);
      if (awardError) throw new Error("Prediction awards are unavailable");

      const selectedGameweek = selectLatestAwardedGameweek(
        (gameweeks ?? []).map((gameweek) => ({ id: gameweek.id, number: gameweek.number, status: gameweek.status as "closed" })),
        (awards ?? []).map((award) => ({ gameweekId: award.gameweek_id })),
      );
      if (!selectedGameweek) return null;

      const [{ data: scores, error: scoreError }, { data: fixtures, error: fixtureError }, { data: participants, error: participantError }] = await Promise.all([
        admin.from("gameweek_scores").select("user_id,points").eq("gameweek_id", selectedGameweek.id),
        admin.from("fixtures").select("id").eq("gameweek_id", selectedGameweek.id),
        admin.from("gameweek_participants").select("user_id").eq("gameweek_id", selectedGameweek.id).eq("status", "active"),
      ]);
      if (scoreError || fixtureError || participantError) throw new Error("Prediction awards are unavailable");

      const fixtureIds = (fixtures ?? []).map((fixture) => fixture.id);
      const { data: predictions, error: predictionError } = fixtureIds.length
        ? await admin.from("predictions").select("user_id").eq("status", "active").in("fixture_id", fixtureIds)
        : { data: [], error: null };
      if (predictionError) throw new Error("Prediction awards are unavailable");

      const activeParticipantIds = new Set((participants ?? []).map((participant) => participant.user_id));
      const predictionUserIds = new Set((predictions ?? []).map((prediction) => prediction.user_id));
      const eligibleUserIds = new Set([...activeParticipantIds].filter((userId) => predictionUserIds.has(userId)));
      const selections = derivePredictionAwardSelections({
        gameweekId: selectedGameweek.id,
        gameweek: selectedGameweek.number,
        scores: (scores ?? []).map((score) => ({ userId: score.user_id, points: score.points })),
        eligibleUserIds,
      });
      if (selections.length === 0) return null;

      const userIds = [...eligibleUserIds];
      const { data: users, error: userError } = userIds.length
        ? await admin.from("app_users").select("id,line_user_id,display_name,avatar_url").in("id", userIds)
        : { data: [], error: null };
      if (userError) throw new Error("Prediction awards are unavailable");

      const usersById = new Map((users ?? []).map((user) => [user.id, user]));
      const participantRecipients = userIds.flatMap((userId) => {
        const user = usersById.get(userId);
        if (!user) return [];
        return [{
          userId: user.id,
          lineUserId: user.line_user_id,
          displayName: user.display_name,
          avatarUrl: user.avatar_url ?? "",
          points: (scores ?? []).find((score) => score.user_id === user.id)?.points ?? 0,
        }];
      });
      return mapPredictionAwards(selections.flatMap((selection) => {
        const user = usersById.get(selection.userId);
        if (!user) return [];
        return [{
          gameweekId: selection.gameweekId,
          gameweek: selectedGameweek.number,
          award: selection.award,
          userId: user.id,
          lineUserId: user.line_user_id,
          displayName: user.display_name,
          avatarUrl: user.avatar_url,
          points: selection.points,
        }];
      }), participantRecipients);
    },

    async getFantasyAwards(leagueFplId) {
      const { admin, season } = await activeSeasonContext();
      const { data: league, error: leagueError } = await admin
        .from("fantasy_leagues")
        .select("id,fpl_league_id,official_name")
        .eq("season_id", season.id)
        .eq("fpl_league_id", leagueFplId)
        .eq("status", "active")
        .maybeSingle();
      if (leagueError) throw new Error("Fantasy awards are unavailable");
      if (!league) return null;

      const [{ data: gameweeks, error: gameweekError }, { data: awards, error: awardError }] = await Promise.all([
        admin.from("gameweeks").select("id,number,status").eq("season_id", season.id).eq("status", "closed").order("number", { ascending: false }),
        admin.from("fantasy_league_awards").select("gameweek_id,fpl_entry_id,award").eq("season_id", season.id).eq("league_id", league.id),
      ]);
      if (gameweekError || awardError) throw new Error("Fantasy awards are unavailable");

      const selectedGameweek = selectLatestAwardedGameweek(
        (gameweeks ?? []).map((gameweek) => ({ id: gameweek.id, number: gameweek.number, status: gameweek.status as "closed" })),
        (awards ?? []).map((award) => ({ gameweekId: award.gameweek_id })),
      );
      if (!selectedGameweek) return null;

      const selectedAwards = (awards ?? []).filter((award) => award.gameweek_id === selectedGameweek.id && (award.award === "champion" || award.award === "wooden_spoon"));
      const entryIds = [...new Set(selectedAwards.map((award) => award.fpl_entry_id))];
      if (entryIds.length === 0) return null;

      const [{ data: memberships, error: membershipError }, { data: scores, error: scoreError }, { data: mappings, error: mappingError }] = await Promise.all([
        admin.from("fantasy_league_membership_snapshots").select("fpl_entry_id,fpl_team_name,fpl_manager_name").eq("season_id", season.id).eq("league_id", league.id).eq("gameweek_id", selectedGameweek.id).in("fpl_entry_id", entryIds),
        admin.from("fantasy_entry_gameweek_scores").select("fpl_entry_id,points").eq("season_id", season.id).eq("gameweek_id", selectedGameweek.id).in("fpl_entry_id", entryIds),
        admin.from("fantasy_entry_mappings").select("fpl_entry_id,app_user_id").eq("season_id", season.id).eq("mapping_status", "active").in("fpl_entry_id", entryIds),
      ]);
      if (membershipError || scoreError || mappingError) throw new Error("Fantasy awards are unavailable");

      const userIds = [...new Set((mappings ?? []).map((mapping) => mapping.app_user_id))];
      const { data: users, error: userError } = userIds.length
        ? await admin.from("app_users").select("id,line_user_id,display_name,avatar_url").in("id", userIds)
        : { data: [], error: null };
      if (userError) throw new Error("Fantasy awards are unavailable");

      const membershipByEntry = new Map((memberships ?? []).map((membership) => [membership.fpl_entry_id, membership]));
      const scoreByEntry = new Map((scores ?? []).map((score) => [score.fpl_entry_id, score.points]));
      const mappingByEntry = new Map((mappings ?? []).map((mapping) => [mapping.fpl_entry_id, mapping]));
      const userById = new Map((users ?? []).map((user) => [user.id, user]));
      return mapFantasyAwards(selectedAwards.map((award) => {
        const membership = membershipByEntry.get(award.fpl_entry_id);
        const mapping = mappingByEntry.get(award.fpl_entry_id);
        const user = mapping ? userById.get(mapping.app_user_id) : undefined;
        const managerName = membership?.fpl_manager_name ?? `FPL ${award.fpl_entry_id}`;
        return {
          leagueFplId: league.fpl_league_id,
          leagueName: league.official_name,
          gameweek: selectedGameweek.number,
          award: award.award as "champion" | "wooden_spoon",
          entryId: award.fpl_entry_id,
          lineUserId: user?.line_user_id ?? null,
          displayName: user?.display_name ?? managerName,
          avatarUrl: user?.avatar_url ?? null,
          teamName: membership?.fpl_team_name ?? `FPL ${award.fpl_entry_id}`,
          managerName,
          points: scoreByEntry.get(award.fpl_entry_id) ?? 0,
        };
      }));
    },

    async getFantasyTopBottom(leagueFplId) {
      const { admin, season } = await activeSeasonContext();
      const { data: league, error: leagueError } = await admin
        .from("fantasy_leagues")
        .select("id,fpl_league_id,official_name")
        .eq("season_id", season.id)
        .eq("fpl_league_id", leagueFplId)
        .eq("status", "active")
        .maybeSingle();
      if (leagueError) throw new Error("Fantasy leaderboard is unavailable");
      if (!league) return null;

      const { data: gameweeks, error: gameweekError } = await admin
        .from("gameweeks")
        .select("id,number,is_current,status")
        .eq("season_id", season.id)
        .order("number");
      if (gameweekError) throw new Error("Fantasy leaderboard is unavailable");
      const currentGameweek = (gameweeks ?? []).find((gameweek) => gameweek.is_current)
        ?? [...(gameweeks ?? [])].filter((gameweek) => gameweek.status === "closed" || gameweek.status === "reopened").sort((left, right) => right.number - left.number)[0]
        ?? (gameweeks ?? [])[0];
      if (!currentGameweek) return null;

      const [{ data: memberships, error: membershipError }, { data: scores, error: scoreError }, { data: mappings, error: mappingError }, { data: awards, error: awardError }] = await Promise.all([
        admin.from("fantasy_league_membership_snapshots").select("league_id,gameweek_id,fpl_entry_id,fpl_team_name,fpl_manager_name").eq("season_id", season.id).eq("league_id", league.id).eq("gameweek_id", currentGameweek.id),
        admin.from("fantasy_entry_gameweek_scores").select("fpl_entry_id,gameweek_id,points").eq("season_id", season.id).eq("gameweek_id", currentGameweek.id),
        admin.from("fantasy_entry_mappings").select("fpl_entry_id,app_user_id").eq("season_id", season.id).eq("mapping_status", "active"),
        admin.from("fantasy_league_awards").select("fpl_entry_id,award").eq("season_id", season.id).eq("league_id", league.id),
      ]);
      if (membershipError || scoreError || mappingError || awardError) throw new Error("Fantasy leaderboard is unavailable");

      const userIds = [...new Set((mappings ?? []).map((mapping) => mapping.app_user_id))];
      const { data: users, error: userError } = userIds.length
        ? await admin.from("app_users").select("id,display_name,avatar_url").in("id", userIds)
        : { data: [], error: null };
      if (userError) throw new Error("Fantasy leaderboard is unavailable");

      const usersById = new Map((users ?? []).map((user) => [user.id, user]));
      const leaderboard = buildLeagueLeaderboard({
        members: (memberships ?? []).map((membership) => ({
          league_id: membership.league_id,
          gameweek_id: membership.gameweek_id,
          fpl_entry_id: membership.fpl_entry_id,
          fpl_team_name: membership.fpl_team_name,
          fpl_manager_name: membership.fpl_manager_name,
        })),
        scores: (scores ?? []).map((score) => ({
          fpl_entry_id: score.fpl_entry_id,
          gameweek_id: score.gameweek_id,
          gameweek_number: currentGameweek.number,
          points: score.points,
        })),
        mappings: (mappings ?? []).map((mapping) => ({
          fpl_entry_id: mapping.fpl_entry_id,
          app_user_id: mapping.app_user_id,
          display_name: usersById.get(mapping.app_user_id)?.display_name ?? "ไม่ทราบชื่อ",
          avatar_url: usersById.get(mapping.app_user_id)?.avatar_url ?? null,
        })),
        selectedGameweekId: currentGameweek.id,
        selectedGameweekNumber: currentGameweek.number,
        mode: "gameweek",
        awards: (awards ?? []).flatMap((award) => award.award === "champion" || award.award === "wooden_spoon" ? [{ fpl_entry_id: award.fpl_entry_id, award: award.award as LeaderboardAward }] : []),
      });
      return {
        leagueFplId: league.fpl_league_id,
        leagueName: league.official_name,
        gameweek: currentGameweek.number,
        rows: leaderboard.map((row) => ({
          rank: row.rank,
          managerName: getLeaderboardManagerName(row),
          teamName: row.teamName,
          points: row.points,
          avatarUrl: row.avatarUrl,
          championCount: row.championCount,
          woodenSpoonCount: row.woodenSpoonCount,
        })),
      };
    },

    async getFantasyTeam(lineUserId) {
      return getFantasyMyTeamData({ lineUserId });
    },
  };
}
