import { getFixtureOutcome } from "./domain/fixtures.ts";

export type PredictionChoice = "home" | "draw" | "away";

export type PredictionMap = Record<string, PredictionChoice>;

export type PredictionResultStatus = "pending" | "correct" | "incorrect";

export type PredictionResult = {
  status: PredictionResultStatus;
  points: 0 | 3;
};

type PredictionResultFixture = {
  status?: string;
  homeScore?: number | null;
  awayScore?: number | null;
};

export function getPredictionResult(fixture: PredictionResultFixture, choice: PredictionChoice | undefined): PredictionResult {
  if (choice === undefined || fixture.status !== "finished" || typeof fixture.homeScore !== "number" || typeof fixture.awayScore !== "number") {
    return { status: "pending", points: 0 };
  }

  return getFixtureOutcome(fixture.homeScore, fixture.awayScore) === choice
    ? { status: "correct", points: 3 }
    : { status: "incorrect", points: 0 };
}

export function getCurrentPredictionPoints(
  fixtures: Array<{ id: string } & PredictionResultFixture>,
  predictions: PredictionMap,
): number {
  return fixtures.reduce((total, fixture) => total + getPredictionResult(fixture, predictions[fixture.id]).points, 0);
}

export type PredictionEditableFixture = {
  id: string;
  status: "scheduled" | "upcoming" | "live" | "finished" | "postponed";
  kickoffAt: string;
};

export type PredictionFixture = {
  id: string;
  homeTeam: string;
  awayTeam: string;
};

export type UserPredictionDetail = {
  fixtureId: string;
  homeTeam: string;
  awayTeam: string;
  choice: PredictionChoice;
};

export type FixturePredictor = {
  name: string;
  avatarUrl: string;
  choice: PredictionChoice;
};

export type GroupedFixturePredictionDetails = Record<PredictionChoice, FixturePredictor[]>;

export function canEditPrediction(fixture: PredictionEditableFixture, now: Date): boolean {
  const kickoffAt = new Date(fixture.kickoffAt);
  return (fixture.status === "scheduled" || fixture.status === "upcoming")
    && Number.isFinite(kickoffAt.getTime())
    && now.getTime() < kickoffAt.getTime();
}

export function getEditablePredictionIds(
  fixtures: PredictionEditableFixture[],
  now: Date,
  predictions: PredictionMap = {},
): string[] {
  const firstFixture = fixtures.find((fixture) => fixture.status !== "postponed");
  if (firstFixture && !canEditPrediction(firstFixture, now) && !predictions[firstFixture.id]) return [];
  return fixtures.filter((fixture) => canEditPrediction(fixture, now)).map((fixture) => fixture.id);
}

export function getEditablePredictions(
  fixtures: PredictionEditableFixture[],
  predictions: PredictionMap,
  now: Date,
): PredictionMap {
  const editableIds = new Set(getEditablePredictionIds(fixtures, now, predictions));
  return Object.fromEntries(Object.entries(predictions).filter(([fixtureId]) => editableIds.has(fixtureId)));
}

export function getFixtureScoreText(fixture: { homeScore?: number; awayScore?: number }): string | null {
  return typeof fixture.homeScore === "number" && typeof fixture.awayScore === "number"
    ? `${fixture.homeScore} - ${fixture.awayScore}`
    : null;
}

export function applyPrediction(
  current: PredictionMap,
  fixtureId: string,
  choice: PredictionChoice,
): PredictionMap {
  return { ...current, [fixtureId]: choice };
}

export function isPredictionComplete(
  fixtureIds: string[],
  predictions: PredictionMap,
): boolean {
  return fixtureIds.length > 0 && fixtureIds.every((fixtureId) => Boolean(predictions[fixtureId]));
}

export function getCompleteLeaderboardEntries<T extends { id: string }>(
  entries: T[],
  fixtureIds: string[],
  predictionBook: Record<number, Record<string, PredictionMap>>,
  gameweek: number,
  ignoredFixtureIds: string[] = [],
): T[] {
  const requiredFixtureIds = fixtureIds.filter((fixtureId) => !ignoredFixtureIds.includes(fixtureId));
  return entries
    .filter((entry) => isPredictionComplete(requiredFixtureIds, predictionBook[gameweek]?.[entry.id] ?? {}))
    .map((entry, index) => "rank" in entry ? { ...entry, rank: index + 1 } : entry);
}

export function getLeaderboardEntriesWithPrediction<T extends { id: string }>(
  entries: T[],
  fixtureIds: string[],
  predictionBook: Record<number, Record<string, PredictionMap>>,
  gameweek: number,
): T[] {
  const predictions = predictionBook[gameweek] ?? {};
  return entries.filter((entry) => fixtureIds.some((fixtureId) => Boolean(predictions[entry.id]?.[fixtureId])));
}

export function getSeasonLeaderboardEntries<T extends { id: string; displayName: string; gameweekPoints: number; seasonPoints: number; rank: number }>(
  entriesByGameweek: Record<number, T[]>,
  predictionBook: Record<number, Record<string, PredictionMap>>,
  selectedGameweek: number,
): T[] {
  const latestEntries = new Map<string, { gameweek: number; entry: T }>();
  for (const [gameweekValue, entries] of Object.entries(entriesByGameweek)) {
    const gameweek = Number(gameweekValue);
    if (!Number.isFinite(gameweek) || gameweek > selectedGameweek) continue;
    for (const entry of entries) {
      const previous = latestEntries.get(entry.id);
      if (!previous || gameweek >= previous.gameweek) latestEntries.set(entry.id, { gameweek, entry });
    }
  }

  const hasPredictionThroughSelectedGameweek = (entryId: string): boolean => Object.entries(predictionBook)
    .some(([gameweekValue, users]) => Number(gameweekValue) <= selectedGameweek && Object.keys(users[entryId] ?? {}).length > 0);

  return [...latestEntries.values()]
    .map(({ entry }) => entry)
    .filter((entry) => entry.seasonPoints > 0 || hasPredictionThroughSelectedGameweek(entry.id))
    .sort((left, right) => right.seasonPoints - left.seasonPoints || right.gameweekPoints - left.gameweekPoints || left.displayName.localeCompare(right.displayName))
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

export function normalizePredictionPercentage(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function getPredictionPercentages(choices: PredictionChoice[]) {
  const total = choices.length;
  const counts: Record<PredictionChoice, number> = { home: 0, draw: 0, away: 0 };

  choices.forEach((choice) => {
    counts[choice] += 1;
  });

  return {
    home: total ? Math.round((counts.home / total) * 100) : 0,
    draw: total ? Math.round((counts.draw / total) * 100) : 0,
    away: total ? Math.round((counts.away / total) * 100) : 0,
  };
}

export function getUserPredictionDetails(
  fixtures: PredictionFixture[],
  predictions: PredictionMap,
): UserPredictionDetail[] {
  return fixtures.flatMap((fixture) => {
    const choice = predictions[fixture.id];
    return choice
      ? [{
          fixtureId: fixture.id,
          homeTeam: fixture.homeTeam,
          awayTeam: fixture.awayTeam,
          choice,
        }]
      : [];
  });
}

export function getFixturePredictors(
  entries: Array<{ id: string; displayName: string; avatarUrl: string }>,
  predictionBook: Record<number, Record<string, PredictionMap>>,
  gameweek: number,
  fixtureId: string,
): FixturePredictor[] {
  return entries.flatMap((entry) => {
    const choice = predictionBook[gameweek]?.[entry.id]?.[fixtureId];
    return choice
      ? [{ name: entry.displayName, avatarUrl: entry.avatarUrl, choice }]
      : [];
  });
}

export function getFixturePredictionDetails(
  predictors: FixturePredictor[],
): GroupedFixturePredictionDetails {
  return predictors.reduce<GroupedFixturePredictionDetails>(
    (groups, predictor) => {
      groups[predictor.choice].push(predictor);
      return groups;
    },
    { home: [], draw: [], away: [] },
  );
}

export function getPredictionTeamHighlights(choice: PredictionChoice) {
  return {
    home: choice === "home",
    away: choice === "away",
  };
}
