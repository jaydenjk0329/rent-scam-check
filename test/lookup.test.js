import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lookupZip, medianFor, normalizeZip } from "../src/lookup.js";

const data = JSON.parse(readFileSync(new URL("../public/data/rents.json", import.meta.url)));

test("leading-zero ZIP 02139 resolves to Cambridge", () => {
  assert.equal(normalizeZip("02139"), "02139");
  const row = lookupZip(data, "02139");
  assert.ok(row);
  assert.equal(row.city, "Cambridge");
  assert.equal(row.state, "MA");
  assert.ok(medianFor(row, 1) > 1000);
});

test("NYC 10014, SF 94123, and Austin 78704 resolve", () => {
  const nyc = lookupZip(data, "10014");
  const sf = lookupZip(data, "94123");
  const austin = lookupZip(data, "78704");
  assert.equal(nyc.city, "New York");
  assert.equal(nyc.state, "NY");
  assert.equal(sf.city, "San Francisco");
  assert.equal(austin.city, "Austin");
  assert.equal(austin.state, "TX");
  assert.ok(medianFor(nyc, 1) > medianFor(austin, 1));
  assert.ok(Math.abs(nyc.lat - 40.7339) < 0.02);
  assert.ok(Math.abs(nyc.lon + 74.0054) < 0.02);
  assert.ok(Math.abs(sf.lat - 37.8) < 0.05);
  assert.ok(Number.isFinite(lookupZip(data, "48104").lat));
});

test("rural or non-SAFMR ZIP falls back to a real county FMR", () => {
  const zip = data.meta.fallbackExample;
  assert.ok(zip);
  const row = lookupZip(data, zip);
  assert.ok(row);
  assert.match(row.source, /county-fmr/);
  assert.ok(medianFor(row, 2) > 0);
});

test("invalid ZIPs return null", () => {
  assert.equal(lookupZip(data, "1234"), null);
  assert.equal(lookupZip(data, "abcde"), null);
  assert.equal(lookupZip(data, "00000"), null);
  assert.equal(normalizeZip("1001"), null);
});
