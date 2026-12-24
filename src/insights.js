import { bedroomIndex } from "./lookup.js";

const MILES = 3958.8;
const rad = (d) => (d * Math.PI) / 180;

export function milesBetween(a, b) {
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * MILES * Math.asin(Math.sqrt(h));
}

/** Share of US ZIPs whose typical rent for this size is at or below the rent paid. */
export function nationalReach(data, rent, br) {
  const col = 2 + bedroomIndex(br);
  let total = 0;
  let covered = 0;
  for (const row of Object.values(data.zips)) {
    if (!(row[col] > 0)) continue;
    total += 1;
    if (row[col] <= rent) covered += 1;
  }
  return total ? covered / total : 0;
}

/** A nearby ZIP with a meaningfully lower typical rent. Zillow-observed ZIPs only, so PO boxes never win. */
export function escapeHatch(data, record, rent, br, maxMiles = 12) {
  if (!record || !Number.isFinite(record.lat)) return null;
  const col = 2 + bedroomIndex(br);
  let best = null;
  for (const [zip, row] of Object.entries(data.zips)) {
    if (zip === record.zip || !String(row[6]).includes("zori")) continue;
    if (!Number.isFinite(row[7]) || Math.abs(row[7] - record.lat) > 0.2) continue;
    const saves = rent - row[col];
    if (saves < Math.max(100, rent * 0.1)) continue;
    const miles = milesBetween(record, { lat: row[7], lon: row[8] });
    if (miles > maxMiles) continue;
    const value = saves / (2.5 + miles);
    if (!best || value > best.value) best = { zip, city: row[0], state: row[1], typical: row[col], saves, miles, value };
  }
  return best;
}
