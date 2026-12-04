import assert from "node:assert/strict";
import test from "node:test";
import {
  isPredictionVisibilityOpen,
  getPredictionVisibilityMarker,
  redactPredictionBook,
  selectHiddenFixture,
  shouldReplaceHiddenFixture,
  type PredictionVisibilityFixture,
} from "../../lib/data/prediction-visibility.ts";

const fixture = (id: string, kickoffAt: string, status: PredictionVisibilityFixture["status"] = "scheduled") => ({
  id,
  gameweekId: "gw-1",
  kickoffAt,
  status,
});

test("selects the only fixture with the latest kickoff", () => {
  const selected = selectHiddenFixture([
    fixture("early", "2026-12-01T12:00:00.000Z"),
    fixture("latest", "2026-12-01T19:00:00.000Z"),
  ], () => 0);

  assert.equal(selected, "latest");
});

test("selects exactly one fixture when the latest kickoff ties", () => {
  const selected = selectHiddenFixture([
    fixture("latest-a", "2026-12-01T19:00:00.000Z"),
    fixture("latest-b", "2026-12-01T19:00:00.000Z"),
  ], () => 1);

  assert.equal(selected, "latest-b");
});

test("ignores postponed fixtures when selecting the latest kickoff", () => {
  const selected = selectHiddenFixture([
    fixture("postponed", "2026-12-01T21:00:00.000Z", "postponed"),
    fixture("eligible", "2026-12-01T19:00:00.000Z"),
  ], () => 0);

  assert.equal(selected, "eligible");
});

test("redacts peer choices but keeps the viewer choice", () => {
  const book = {
    1: {
      viewer: { "hidden-fixture": "home" as const, "visible-fixture": "away" as const },
      peer: { "hidden-fixture": "draw" as const, "visible-fixture": "home" as const },
    },
  };

  assert.deepEqual(redactPredictionBook(book, { 1: "hidden-fixture" }, "viewer", {
    1: { "hidden-fixture": "scheduled" },
  }), {
    1: {
      viewer: { "hidden-fixture": "home", "visible-fixture": "away" },
      peer: { "visible-fixture": "home" },
    },
  });
});

test("restores peer choices when the selected fixture is finished", () => {
  const book = {
    1: {
      viewer: { "hidden-fixture": "home" as const, "visible-fixture": "away" as const },
      peer: { "hidden-fixture": "draw" as const, "visible-fixture": "home" as const },
    },
  };

  assert.deepEqual(redactPredictionBook(book, { 1: "hidden-fixture" }, "viewer", {
    1: { "hidden-fixture": "finished" },
  }), book);
});

test("fails closed for every peer prediction when visibility state is unavailable", () => {
  const book = {
    1: {
      viewer: { "fixture-a": "home" as const, "fixture-b": "away" as const },
      peer: { "fixture-a": "draw" as const, "fixture-b": "home" as const },
    },
  };

  assert.deepEqual(redactPredictionBook(book, { 1: null }, "viewer"), {
    1: {
      viewer: { "fixture-a": "home", "fixture-b": "away" },
      peer: {},
    },
  });
});

test("marks a selected unfinished fixture hidden and a finished fixture visible", () => {
  const state = { state: "selected" as const, hiddenFixtureId: "hidden-fixture" };

  assert.equal(getPredictionVisibilityMarker({ id: "hidden-fixture", status: "scheduled" }, state), "hidden");
  assert.equal(getPredictionVisibilityMarker({ id: "hidden-fixture", status: "finished" }, state), "visible");
  assert.equal(getPredictionVisibilityMarker({ id: "other-fixture", status: "scheduled" }, state), "visible");
});

test("marks every fixture hidden when the visibility state is unavailable", () => {
  const state = { state: "unavailable" as const, reason: "no_eligible_fixture" };

  assert.equal(getPredictionVisibilityMarker({ id: "any-fixture", status: "scheduled" }, state), "hidden");
});

test("opens visibility only after the selected fixture is finished", () => {
  const state = { gameweekId: "gw-1", hiddenFixtureId: "hidden-fixture" };

  assert.equal(isPredictionVisibilityOpen(state, fixture("hidden-fixture", "2026-12-01T19:00:00.000Z", "scheduled")), false);
  assert.equal(isPredictionVisibilityOpen(state, fixture("hidden-fixture", "2026-12-01T19:00:00.000Z", "live")), false);
  assert.equal(isPredictionVisibilityOpen(state, fixture("hidden-fixture", "2026-12-01T19:00:00.000Z", "finished")), true);
});

test("replaces a pre-kickoff postponed selection without replacing a started selection", () => {
  const state = { gameweekId: "gw-1", hiddenFixtureId: "hidden-fixture" };

  assert.equal(shouldReplaceHiddenFixture(state, fixture("hidden-fixture", "2026-12-01T19:00:00.000Z", "postponed"), false), true);
  assert.equal(shouldReplaceHiddenFixture(state, fixture("hidden-fixture", "2026-12-01T19:00:00.000Z", "postponed"), true), false);
});
