#!/usr/bin/env python3
"""Fetch public rent datasets and bake a compact static lookup for the app."""

from __future__ import annotations

import csv
import io
import json
import math
import os
import sys
import urllib.request
import zipfile
from collections import defaultdict

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
CACHE = os.path.join(ROOT, "scripts", ".cache")
OUT = os.path.join(ROOT, "public", "data", "rents.json")

SOURCES = {
    "safmr": "https://www.huduser.gov/portal/datasets/fmr/fmr2027/FY27_safmrs.xlsx",
    "fmr": "https://www.huduser.gov/portal/datasets/fmr/fmr2027/FY27_FMRs.xlsx",
    "zori": "https://files.zillowstatic.com/research/public_csvs/zori/Zip_zori_uc_sfrcondomfr_sm_month.csv",
    "geonames": "https://download.geonames.org/export/zip/US.zip",
    "zcta_county": "https://www2.census.gov/geo/docs/maps-data/data/rel2020/zcta520/tab20_zcta520_county20_natl.txt",
    "zcta_gaz": "https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_Gaz_zcta_national.zip",
}

UA = "Mozilla/5.0 (compatible; rent-scam-check/1.0; research data bake)"

# ECB euro reference rate, 24 Dec 2026.
EUR_USD = 1.0695
# Spec conversion for Tokyo comparisons.
JPY_PER_USD = 155.0

# Paris arrêté IDF-2026-06-12-00003, loyer de référence, unfurnished, built before 1946.
# €/m² by sector. Prolonged through 30 June 2027 by IDF-2026-11-23-00002.
PARIS_REF = {
    # sector: {pieces: eur_per_m2}
    4: {1: 35.2, 2: 31.1, 3: 27.7, 4: 28.4},  # Marais / 3e is entirely sector 4
    10: {1: 32.3, 2: 28.1, 3: 26.7, 4: 24.8},  # Batignolles
    11: {1: 31.5, 2: 27.3, 3: 25.8, 4: 24.0},  # much of 11e
    13: {1: 29.6, 2: 24.9, 3: 22.7, 4: 21.4},  # outer north-east
}


def fetch(url: str, dest: str) -> str:
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    if os.path.exists(dest) and os.path.getsize(dest) > 1000:
        return dest
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=120) as resp:
        data = resp.read()
    if len(data) < 1000:
        raise RuntimeError(f"Download too small for {url}: {len(data)} bytes")
    with open(dest, "wb") as f:
        f.write(data)
    return dest


def ensure_sources() -> dict:
    os.makedirs(CACHE, exist_ok=True)
    paths = {
        "safmr": os.path.join(CACHE, "FY27_safmrs.xlsx"),
        "fmr": os.path.join(CACHE, "FY27_FMRs.xlsx"),
        "zori": os.path.join(CACHE, "Zip_zori.csv"),
        "geonames": os.path.join(CACHE, "US.zip"),
        "zcta_county": os.path.join(CACHE, "zcta_county.txt"),
        "zcta_gaz": os.path.join(CACHE, "zcta_gaz.zip"),
    }
    # Reuse files already downloaded in this environment when present.
    seeds = {
        "safmr": "/tmp/rent-data/FY27_safmrs.xlsx",
        "fmr": "/tmp/rent-data/FY27_FMRs.xlsx",
        "zori": "/tmp/rent-data/Zip_zori.csv",
        "geonames": "/tmp/rent-data/US.zip",
        "zcta_county": "/tmp/rent-data/zcta_county.txt",
        "zcta_gaz": "/tmp/rent-data/gaz.zip",
    }
    for key, dest in paths.items():
        seed = seeds[key]
        if (not os.path.exists(dest) or os.path.getsize(dest) < 1000) and os.path.exists(seed) and os.path.getsize(seed) > 1000:
            with open(seed, "rb") as src, open(dest, "wb") as out:
                out.write(src.read())
        fetch(SOURCES[key], dest)
    return paths


def load_safmr(path: str) -> dict:
    import openpyxl

    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb.active
    out = {}
    for i, row in enumerate(ws.iter_rows(values_only=True)):
        if i == 0:
            continue
        z = str(row[0]).strip().zfill(5)
        rents = [int(row[3]), int(row[6]), int(row[9]), int(row[12])]
        # Duplicate ZIP rows share identical rents; keep the first.
        if z not in out:
            out[z] = {"rents": rents, "area": row[2]}
    wb.close()
    return out


def load_fmr_counties(path: str) -> dict:
    import openpyxl

    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb["FY27_FMRs"]
    out = {}
    for i, row in enumerate(ws.iter_rows(values_only=True)):
        if i == 0:
            continue
        fips = str(row[7]).strip()
        county = fips[:5]
        rents = [int(row[9]), int(row[10]), int(row[11]), int(row[12])]
        town = row[4] or ""
        prev = out.get(county)
        # Prefer the county-wide row when HUD also lists towns.
        if prev is None or (prev["town"] and not town):
            out[county] = {
                "rents": rents,
                "name": row[6] or row[3],
                "town": town,
                "state": row[0],
            }
    wb.close()
    return out


def load_zori(path: str) -> tuple[dict, str]:
    latest = {}
    month = ""
    with open(path, newline="") as f:
        reader = csv.DictReader(f)
        month_cols = [c for c in reader.fieldnames if c[:2] == "20"]
        for row in reader:
            z = str(row["RegionName"]).strip().zfill(5)
            value = None
            used = ""
            for col in reversed(month_cols):
                raw = row.get(col) or ""
                if raw:
                    value = float(raw)
                    used = col
                    break
            if value:
                latest[z] = {
                    "zori": value,
                    "city": row.get("City") or "",
                    "state": row.get("State") or "",
                    "month": used,
                }
                if used > month:
                    month = used
    return latest, month


def load_geonames(path: str) -> dict:
    out = {}
    with zipfile.ZipFile(path) as zf:
        text = zf.read("US.txt").decode("utf-8")
    for line in text.splitlines():
        p = line.split("\t")
        if len(p) < 11:
            continue
        z = p[1].zfill(5)
        if z in out:
            continue
        out[z] = {
            "city": p[2],
            "state": p[4],
            "lat": float(p[9]) if p[9] else None,
            "lon": float(p[10]) if p[10] else None,
        }
    return out


def load_zcta_county(path: str) -> dict:
    best = {}
    with open(path, newline="") as f:
        reader = csv.DictReader(f, delimiter="|")
        for row in reader:
            z = (row.get("GEOID_ZCTA5_20") or "").strip()
            county = (row.get("GEOID_COUNTY_20") or "").strip()
            if not z or not county:
                continue
            try:
                land = float(row.get("AREALAND_PART") or 0)
            except ValueError:
                land = 0
            prev = best.get(z)
            if prev is None or land > prev[1]:
                best[z] = (county, land)
    return {z: county for z, (county, _) in best.items()}


def load_zcta_points(path: str) -> dict:
    out = {}
    with zipfile.ZipFile(path) as zf:
        name = [n for n in zf.namelist() if n.endswith(".txt")][0]
        text = zf.read(name).decode("utf-8")
    reader = csv.DictReader(io.StringIO(text), delimiter="\t")
    reader.fieldnames = [name.strip() for name in reader.fieldnames]
    for row in reader:
        z = row["GEOID"].strip().zfill(5)
        out[z] = (float(row["INTPTLAT"]), float(row["INTPTLONG"]))
    return out


def nearest_county(lat, lon, points, zcta_county):
    best = None
    best_d = 1e18
    for z, (plat, plon) in points.items():
        # Equirectangular approximation, fine for nearest-neighbor.
        dlat = lat - plat
        dlon = (lon - plon) * math.cos(math.radians(lat))
        d = dlat * dlat + dlon * dlon
        if d < best_d:
            best_d = d
            best = z
    if best is None:
        return None
    return zcta_county.get(best)


def calibrate(rents, zori, hud_2br):
    if not zori or not hud_2br:
        return rents, 1.0, False
    factor = zori / hud_2br
    # Keep the bedroom shape from HUD; shift the level to Zillow asking rents.
    # Winsorize only pathological ratios so a bad join cannot invent a market.
    factor = min(max(factor, 0.6), 2.2)
    calibrated = [max(1, int(round(v * factor))) for v in rents]
    return calibrated, factor, True


def paris_benchmarks():
    # Concrete units named in the product brief, priced from official reference rents.
    units = [
        {"id": "studio-11", "label": "25m² studio in 11e", "m2": 25, "pieces": 1, "sector": 11, "beds": 0},
        {"id": "marais-1", "label": "42m² 1BR in Le Marais (3e)", "m2": 42, "pieces": 2, "sector": 4, "beds": 1},
        {"id": "batignolles-2", "label": "68m² Haussmann 2BR in Batignolles (17e)", "m2": 68, "pieces": 3, "sector": 10, "beds": 2},
        {"id": "marais-3", "label": "92m² 3BR in Le Marais (3e)", "m2": 92, "pieces": 4, "sector": 4, "beds": 3},
        {"id": "outer-studio", "label": "22m² studio in the 19e", "m2": 22, "pieces": 1, "sector": 13, "beds": 0},
    ]
    out = []
    for u in units:
        eur_m2 = PARIS_REF[u["sector"]][u["pieces"]]
        eur = round(eur_m2 * u["m2"])
        usd = int(round(eur * EUR_USD))
        out.append({**u, "eurPerM2": eur_m2, "eur": eur, "usd": usd})
    out.sort(key=lambda x: x["usd"])
    return out


def tokyo_benchmarks():
    # Aonissin Dec 2026 ward studio / typical rents, At Home Nov 2026 size bands,
    # Tokyo Kantei Nov 2026 23-ward ¥5,264/m². USD at ¥155.
    rows = [
        {"id": "edogawa-1k", "label": "1K studio in Edogawa", "yen": 67000, "beds": 0, "source": "Aonissin Dec 2026 studio median, Edogawa"},
        {"id": "setagaya-1k", "label": "1K in Setagaya", "yen": 82000, "beds": 0, "source": "Aonissin Dec 2026 studio median, Setagaya"},
        {"id": "ward-studio", "label": "23-ward studio condo", "yen": 115210, "beds": 0, "source": "At Home Nov 2026, 30m² or less"},
        {"id": "shibuya-1k", "label": "1K studio in Shibuya", "yen": 119000, "beds": 0, "source": "Aonissin Dec 2026 studio median, Shibuya"},
        {"id": "shibuya-1ldk", "label": "1LDK in Shibuya", "yen": 187087, "beds": 1, "source": "At Home Nov 2026 couple-size condo, 30–50m²"},
        {"id": "meguro-2ldk", "label": "2LDK in Meguro w/ balcony", "yen": 268183, "beds": 2, "source": "At Home Nov 2026 family-size condo, 50–70m²"},
        {"id": "minato-3ldk", "label": "3LDK luxury tower in Minato", "yen": 431790, "beds": 3, "source": "At Home Nov 2026 large-family condo, over 70m²"},
    ]
    out = []
    for r in rows:
        usd = int(round(r["yen"] / JPY_PER_USD))
        out.append({**r, "usd": usd})
    return out


def main():
    paths = ensure_sources()
    safmr = load_safmr(paths["safmr"])
    counties = load_fmr_counties(paths["fmr"])
    zori, zori_month = load_zori(paths["zori"])
    places = load_geonames(paths["geonames"])
    zcta_county = load_zcta_county(paths["zcta_county"])
    points = load_zcta_points(paths["zcta_gaz"])

    all_zips = set(safmr) | set(places)
    records = {}
    factors = []
    fallback_example = None
    missing = 0

    for z in sorted(all_zips):
        place = places.get(z, {})
        zori_row = zori.get(z)
        city = (zori_row or {}).get("city") or place.get("city") or ""
        state = (zori_row or {}).get("state") or place.get("state") or ""
        source = "safmr"
        area = ""
        base = None

        if z in safmr:
            base = safmr[z]["rents"]
            area = safmr[z]["area"]
        else:
            county = zcta_county.get(z)
            if county is None and place.get("lat") is not None:
                county = nearest_county(place["lat"], place["lon"], points, zcta_county)
            fmr = counties.get(county) if county else None
            if not fmr:
                missing += 1
                continue
            base = fmr["rents"]
            area = fmr["name"]
            source = "county-fmr"
            if fallback_example is None and z not in safmr:
                fallback_example = z
            if not city:
                city = fmr["name"]
            if not state:
                state = fmr["state"]

        hud_2br = base[2]
        zori_val = zori_row["zori"] if zori_row else None
        rents, factor, used_zori = calibrate(base, zori_val, hud_2br)
        if used_zori:
            factors.append(factor)
            source = source + "+zori"

        if not city:
            city = area.split(",")[0] if area else "Unknown"
        lat = place.get("lat")
        lon = place.get("lon")
        if (lat is None or lon is None) and z in points:
            lat, lon = points[z]
        if lat is None or lon is None:
            lat, lon = 39.8283, -98.5795
        records[z] = [city, state, rents[0], rents[1], rents[2], rents[3], source, round(float(lat), 4), round(float(lon), 4)]

    # Austin core benchmark from the same calibrated ZIP records.
    austin_zips = ["78701", "78702", "78704", "78751"]
    austin = []
    for br in range(4):
        vals = [records[z][2 + br] for z in austin_zips]
        austin.append(int(round(sum(vals) / len(vals))))

    factors_sorted = sorted(factors)
    def pct(p):
        if not factors_sorted:
            return None
        i = min(len(factors_sorted) - 1, int(round((len(factors_sorted) - 1) * p)))
        return round(factors_sorted[i], 4)

    payload = {
        "meta": {
            "generated": "2026-12-24",
            "zipCount": len(records),
            "safmrZips": len(safmr),
            "zoriMonth": zori_month,
            "zoriZips": len(factors),
            "fallbackExample": fallback_example,
            "unresolvedZips": missing,
            "calibration": {
                "method": "Where Zillow ZORI exists, bedroom rents = HUD rent × (ZORI / HUD 2BR), with the ratio limited to 0.6–2.2.",
                "factorP10": pct(0.10),
                "factorP50": pct(0.50),
                "factorP90": pct(0.90),
            },
            "fx": {"eurUsd": EUR_USD, "eurUsdSource": "ECB euro reference rate, 24 Dec 2026", "jpyPerUsd": JPY_PER_USD},
            "austinZips": austin_zips,
            "austinMedian": austin,
            "tokyoKanteiYenPerM2": 5264,
            "sources": [
                "HUD FY2027 Small Area Fair Market Rents (FY27_safmrs.xlsx)",
                "HUD FY2027 Fair Market Rents, county/metro (FY27_FMRs.xlsx)",
                "Zillow Observed Rent Index, ZIP, all homes, through " + zori_month,
                "GeoNames US postal codes for city, state, latitude, and longitude",
                "OpenFreeMap / OpenMapTiles / OpenStreetMap building footprints for the live 3D diorama",
                "Census 2020 ZCTA-county relationship and 2024 ZCTA gazetteer for county fallback",
                "Tokyo Kantei, November 2026, Tokyo 23 wards ¥5,264/m²",
                "At Home, November 2026, Tokyo 23-ward condo asking rents by size",
                "Aonissin, December 2026, Tokyo 23-ward median and studio rents",
                "Ville de Paris / OLAP, arrêté IDF-2026-06-12-00003, loyers de référence, prolonged through June 2027",
                "ECB EUR/USD reference rate, 24 December 2026: 1.0695",
            ],
        },
        "tokyo": tokyo_benchmarks(),
        "paris": paris_benchmarks(),
        "zips": records,
    }

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(payload, f, separators=(",", ":"))
    size = os.path.getsize(OUT)
    print(f"wrote {OUT} ({size} bytes), zips={len(records)}, fallback={fallback_example}, unresolved={missing}")
    for z in ("02139", "10014", "94123", "78704"):
        print(z, records.get(z))
    print("austin", austin)
    print("zori month", zori_month, "calibrated", len(factors), "p50", pct(0.5))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        if os.path.exists(OUT):
            print(f"data bake failed ({exc}); keeping existing {OUT}", file=sys.stderr)
            sys.exit(0)
        raise
