import assert from "node:assert/strict";
import test from "node:test";
import { applyPredictionVisibilityToFixture } from "../../lib/data/dashboard-core.ts";

const percentages = { home: 50, draw: 20, away: 30 };

test("hides percentages for the selected unfinished fixture", () => {
  const result = applyPredictionVisibilityToFixture({
    id: "hidden-fixture",
    status: "scheduled",
    predictionPercentages: percentages,
  }, { state: "selected", hiddenFixtureId: "hidden-fixture" });

  assert.equal(result.predictionVisibility, "hidden");
  assert.equal(result.predictionPercentages, null);
});

test("restores percentages when the selected fixture is finished", () => {
  const result = applyPredictionVisibilityToFixture({
    id: "hidden-fixture",
    status: "finished",
    predictionPercentages: percentages,
  }, { state: "selected", hiddenFixtureId: "hidden-fixture" });

  assert.equal(result.predictionVisibility, "visible");
  assert.deepEqual(result.predictionPercentages, percentages);
});

test("fails closed when visibility state is unavailable", () => {
  const result = applyPredictionVisibilityToFixture({
    id: "any-fixture",
    status: "finished",
    predictionPercentages: percentages,
  }, { state: "unavailable", reason: "visibility_lookup_failed" });

  assert.equal(result.predictionVisibility, "hidden");
  assert.equal(result.predictionPercentages, null);
});

test("keeps fixtures visible when no privacy state exists for their gameweek", () => {
  const result = applyPredictionVisibilityToFixture({
    id: "ordinary-fixture",
    status: "scheduled",
    predictionPercentages: percentages,
  });

  assert.equal(result.predictionVisibility, "visible");
  assert.deepEqual(result.predictionPercentages, percentages);
});
