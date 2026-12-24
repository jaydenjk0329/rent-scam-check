# Are you getting scammed on rent?

Type a ZIP and a rent. The real neighborhood pops up in paper, then stretches as far as the landlord did.

- **Your rent is the physics.** Buildings are drawn at rent ÷ typical rent, so 61% over means 61% taller. One bill in the air is $100 a year above (flying off) or below (raining down) typical.
- **The background is the verdict.** Green, blue, yellow, orange, red.
- **The score:** 50 is exactly typical, 100 is double, 0 is half.

## Run it

```bash
npm install
npm test
npm run dev        # http://127.0.0.1:4173
npm run build      # SITE_URL=https://your.domain npm run build sets the link preview URLs
```

Saved pictures and videos print whatever address the site is running on. Only the link preview needs `SITE_URL` at build time; Vercel sets it for you.

## Links

State lives in the URL fragment, so a rent never reaches a server.

- `/#60614-4200-1` is a result: ZIP, rent, bedrooms
- `/#vs=60614-4200-1` is a dare: shows a friend's score, then asks for yours
- `/?zip=10014&rent=4200&br=1` still opens

## Where things are

| File | Job |
| --- | --- |
| `src/main.js` | The flow: ask, count up, slam, play, share |
| `src/diorama.js` | Scene, light, camera, bills, cars, weather, tilt-shift lens |
| `src/citygeo.js` | Map footprints to paper buildings and trees |
| `src/osm.js` | OpenFreeMap tiles, centering on where people live, sketching unmapped homes |
| `src/score.js` | Score, tiers, verdict copy, page color |
| `src/insights.js` | National reach and the cheaper ZIP nearby |
| `src/poster.js`, `src/clip.js` | The 1080×1350 picture and video |
| `src/sound.js` | Synthesised sound effects |
| `trailer/` | `npm run trailer` films the running dev server and scores it. Needs Chrome, ffmpeg and numpy. `trailer/voice.py` reads the voiceover through Fish Audio (needs `FISH_API_KEY`); run it first if you change the script |

## Data

`npm run data` downloads public files and writes `public/data/rents.json`, which is committed.

- HUD FY2027 Small Area Fair Market Rents, with county Fair Market Rents as a fallback
- Zillow Observed Rent Index by ZIP, used to scale HUD rents toward asking rents. ZIPs without it use HUD alone, which sits a little under the median, and the page says so
- GeoNames and Census for places and coordinates
- Tokyo Kantei, At Home and Aonissin for Tokyo; the Paris reference-rent order for Paris

Buildings, streets, water and parks are OpenStreetMap data through OpenFreeMap. Heights nobody recorded are estimated. Residential streets with no recorded houses get sketched ones, and the caption says so when that is a large share.
