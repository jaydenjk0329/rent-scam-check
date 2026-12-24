import test from "node:test";
import assert from "node:assert/strict";
import { annualLine, billCount, colorForRatio, scamScore, scoreForRatio, tierForRatio, verdictFor } from "../src/score.js";

test("tier boundaries are exact", () => {
  assert.equal(tierForRatio(0.899).id, "steal");
  assert.equal(tierForRatio(0.9).id, "fair");
  assert.equal(tierForRatio(1.079).id, "fair");
  assert.equal(tierForRatio(1.08).id, "taxed");
  assert.equal(tierForRatio(1.249).id, "taxed");
  assert.equal(tierForRatio(1.25).id, "atm");
  assert.equal(tierForRatio(1.549).id, "atm");
  assert.equal(tierForRatio(1.55).id, "scam");
});

test("score is clamped and rises with the rent ratio", () => {
  const low = scamScore(500, 2000);
  const mid = scamScore(2000, 2000);
  const high = scamScore(5000, 2000);
  assert.equal(low.score, 0);
  assert.ok(mid.score > low.score);
  assert.ok(high.score > mid.score);
  assert.equal(high.score, 100);
  assert.equal(mid.delta, 0);
  assert.equal(scamScore(2500, 2000).annual, 6000);
});

test("verdicts are deterministic", () => {
  const a = verdictFor({ tierId: "scam", zip: "10014", rent: 6200, br: 1, city: "New York" });
  const b = verdictFor({ tierId: "scam", zip: "10014", rent: 6200, br: 1, city: "New York" });
  assert.equal(a, b);
  assert.ok(a.length > 20);
});

test("a perfectly fair rent scores exactly 50", () => {
  assert.equal(scoreForRatio(1), 50);
  assert.equal(scoreForRatio(0.5), 0);
  assert.equal(scoreForRatio(2), 100);
});

test("one bill per $100 a year, and the copy agrees", () => {
  const r = scamScore(4200, 2606);
  assert.equal(r.annual, 19128);
  assert.equal(billCount(r.annual), 191);
  assert.match(annualLine(r), /\$19,128 a year.*191 hundred-dollar bills flying off/);
  assert.match(annualLine(scamScore(2000, 2000)), /Not one bill/);
});

test("page colour moves from green to red", () => {
  const [r0, g0] = colorForRatio(0.5);
  const [r1, g1] = colorForRatio(3);
  assert.ok(g0 > r0);
  assert.ok(r1 > g1);
});
