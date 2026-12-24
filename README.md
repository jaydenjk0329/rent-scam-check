# Are you getting scammed on rent?

A zero-login rent check. Enter a ZIP, monthly rent, and bedrooms. The page opens on a live isometric miniature city and scores the rent against a local bedroom median.

## Data

`scripts/build_data.py` downloads public files and writes `public/data/rents.json`:

- HUD FY2027 Small Area Fair Market Rents
- HUD FY2027 county/metro Fair Market Rents, for ZIPs outside the SAFMR file
- Zillow Observed Rent Index (ZIP, all homes) to calibrate HUD rents toward current asking medians
- GeoNames postal names plus latitude/longitude (Census ZCTA gazetteer when a ZIP has no GeoNames point)
- Census ZCTA geography for county fallback
- Tokyo: Tokyo Kantei (Nov 2026), At Home (Nov 2026), Aonissin (Dec 2026), at ¥155/USD
- Paris: arrêté IDF-2026-06-12-00003 reference rents, converted at the ECB rate of 1.0695 USD per euro on 24 Dec 2026

The baked JSON is committed so the app runs without fetching those sources at request time.

The live diorama fetches OpenFreeMap vector tiles for the active ZIP (or Tokyo / Austin / Paris) and extrudes real OpenStreetMap building footprints, water, parks, and major roads. If a rural tile is sparse or the tiles fail, the procedural miniature stays on screen.

## Develop

```bash
npm install
npm test
npm run dev
```

Query params: `/?zip=10014&rent=4200&br=1`
