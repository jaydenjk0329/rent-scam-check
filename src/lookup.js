export function normalizeZip(value) {
  const zip = String(value ?? "").trim();
  if (!/^\d{5}$/.test(zip)) return null;
  return zip;
}

export function bedroomIndex(br) {
  const n = Number(br);
  if (n <= 0) return 0;
  if (n === 1) return 1;
  if (n === 2) return 2;
  return 3;
}

export function bedroomLabel(br) {
  const i = bedroomIndex(br);
  return ["Studio", "1BR", "2BR", "3BR+"][i];
}

export function lookupZip(data, zip) {
  const z = normalizeZip(zip);
  if (!z || !data?.zips) return null;
  const row = data.zips[z];
  if (!row) return null;
  return {
    zip: z,
    city: row[0],
    state: row[1],
    medians: [row[2], row[3], row[4], row[5]],
    source: row[6],
    lat: Number.isFinite(row[7]) ? row[7] : null,
    lon: Number.isFinite(row[8]) ? row[8] : null,
  };
}

export function medianFor(record, br) {
  if (!record) return null;
  return record.medians[bedroomIndex(br)];
}
