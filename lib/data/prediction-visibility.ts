import type { PredictionChoice, PredictionMap } from "../predictions.ts";

export type PredictionVisibilityFixture = {
  id: string;
  gameweekId: string;
  kickoffAt: string;
  status: "scheduled" | "live" | "finished" | "postponed";
};

export type PredictionVisibilityState = {
  gameweekId: string;
  hiddenFixtureId: string;
};

export type PredictionVisibilityRead = {
  state: "selected" | "unavailable";
  hiddenFixtureId?: string;
  reason?: string;
};

type PredictionBook = Record<number, Record<string, PredictionMap>>;

export function selectHiddenFixture(
  fixtures: readonly PredictionVisibilityFixture[],
  chooseIndex: (candidateCount: number) => number = (candidateCount) => Math.floor(Math.random() * candidateCount),
): string | null {
  const eligible = fixtures.filter((fixture) => fixture.status !== "postponed" && Number.isFinite(Date.parse(fixture.kickoffAt)));
  if (eligible.length === 0) return null;

  const latestKickoff = Math.max(...eligible.map((fixture) => Date.parse(fixture.kickoffAt)));
  const candidates = eligible.filter((fixture) => Date.parse(fixture.kickoffAt) === latestKickoff);
  const requestedIndex = chooseIndex(candidates.length);
  const index = Number.isInteger(requestedIndex) && requestedIndex >= 0 && requestedIndex < candidates.length ? requestedIndex : 0;
  return candidates[index]?.id ?? null;
}

export function isPredictionVisibilityOpen(
  state: PredictionVisibilityState,
  fixture: PredictionVisibilityFixture | undefined,
): boolean {
  return fixture?.id === state.hiddenFixtureId && fixture.status === "finished";
}

export function getPredictionVisibilityMarker(
  fixture: { id: string; status: string },
  state: PredictionVisibilityRead,
): "visible" | "hidden" {
  if (state.state === "unavailable") return "hidden";
  if (fixture.id !== state.hiddenFixtureId) return "visible";
  return fixture.status === "finished" ? "visible" : "hidden";
}

export function shouldReplaceHiddenFixture(
  state: PredictionVisibilityState,
  fixture: PredictionVisibilityFixture | undefined,
  hasStarted: boolean,
): boolean {
  return fixture?.id === state.hiddenFixtureId && fixture.status === "postponed" && !hasStarted;
}

export function redactPredictionBook(
  book: PredictionBook,
  hiddenFixtureByGameweek: Record<number, string | null>,
  viewerId: string,
  fixtureStatusByGameweek: Record<number, Record<string, string>> = {},
): PredictionBook {
  return Object.fromEntries(Object.entries(book).map(([gameweekValue, users]) => {
    const gameweek = Number(gameweekValue);
    const hiddenFixtureId = hiddenFixtureByGameweek[gameweek];
    if (hiddenFixtureId === undefined) return [gameweek, users];
    if (hiddenFixtureId !== null && fixtureStatusByGameweek[gameweek]?.[hiddenFixtureId] === "finished") return [gameweek, users];

    const redactedUsers = Object.fromEntries(Object.entries(users).map(([userId, predictions]) => {
      if (userId === viewerId) return [userId, predictions];
      if (hiddenFixtureId === null) return [userId, {}];
      const visiblePredictions = Object.fromEntries(Object.entries(predictions).filter(([fixtureId]) => fixtureId !== hiddenFixtureId)) as PredictionMap;
      return [userId, visiblePredictions];
    }));
    return [gameweek, redactedUsers];
  }));
}

export function isPredictionChoice(value: string): value is PredictionChoice {
  return value === "home" || value === "draw" || value === "away";
}
