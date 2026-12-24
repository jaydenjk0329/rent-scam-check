import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { challengeUrl, encodeCheck, parseLocation, tweetText } from "../src/links.js";
import { escapeHatch, nationalReach } from "../src/insights.js";
import { lookupZip } from "../src/lookup.js";
import { scamScore } from "../src/score.js";

const data = JSON.parse(readFileSync(new URL("../public/data/rents.json", import.meta.url)));
const check = { zip: "02139", rent: 3100, br: 1 };

test("checks round-trip through the fragment, leading zeros included", () => {
  assert.deepEqual(parseLocation({ hash: `#${encodeCheck(check)}` }).mine, check);
  const url = new URL(challengeUrl("https://example.com/?utm=x", check));
  assert.equal(url.search, "");
  assert.deepEqual(parseLocation(url), { mine: null, friend: check });
});

test("old query links still open and junk is ignored", () => {
  assert.deepEqual(parseLocation({ search: "?zip=10014&rent=4200&br=1" }).mine, { zip: "10014", rent: 4200, br: 1 });
  assert.equal(parseLocation({ hash: "#vs=<script>" }).friend, null);
  assert.equal(parseLocation({}).mine, null);
});

test("tweets fit in 280 characters with a link", () => {
  for (const [rent, bills] of [[99999, 9999], [900, 9999], [2000, 0]]) {
    const text = tweetText({ result: scamScore(rent, 2000), brLabel: "Studio", city: "Rancho Santa Margarita", bills });
    assert.ok(text.length + 24 <= 280, text);
  }
});

test("national reach rises with rent", () => {
  assert.equal(nationalReach(data, 0, 1), 0);
  assert.ok(nationalReach(data, 1500, 1) < nationalReach(data, 3000, 1));
  assert.equal(nationalReach(data, 1e6, 1), 1);
});

test("escape hatch is close, cheaper, and never your own ZIP", () => {
  const home = lookupZip(data, "10014");
  const out = escapeHatch(data, home, 5200, 1);
  assert.ok(out && out.zip !== "10014" && out.miles <= 12 && out.saves > 500);
  assert.equal(escapeHatch(data, home, 300, 1), null);
});
