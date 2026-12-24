import "@fontsource/fraunces/500.css";
import "@fontsource/fraunces/600.css";
import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "@fontsource/outfit/400.css";
import "@fontsource/outfit/500.css";
import "@fontsource/outfit/600.css";
import "./styles.css";
import { createDiorama } from "./diorama.js";
import { bedroomIndex, bedroomLabel, lookupZip, medianFor } from "./lookup.js";
import { formatAnnual, formatDelta, scamScore, verdictFor } from "./score.js";
import { cityOffers, purchasingPower } from "./compare.js";
import { downloadPng, renderShareCard, shareUrl, tweetUrl } from "./share.js";
import { loadDioramaModel, loadNeighborhood } from "./osm.js";

const DEFAULTS = { zip: "10014", rent: 4200, br: 1 };

const els = {
  canvas: document.getElementById("stage"),
  zip: document.getElementById("zip"),
  rent: document.getElementById("rent"),
  zipPreview: document.getElementById("zipPreview"),
  place: document.getElementById("place"),
  score: document.getElementById("score"),
  tier: document.getElementById("tier"),
  delta: document.getElementById("delta"),
  annual: document.getElementById("annual"),
  verdict: document.getElementById("verdict"),
  buys: document.getElementById("buys"),
  grid: document.getElementById("grid"),
  sources: document.getElementById("sources"),
};

const state = {
  data: null,
  zip: DEFAULTS.zip,
  rent: DEFAULTS.rent,
  br: DEFAULTS.br,
  tab: "reality",
  userTab: "reality",
  weather: "clear",
  time: "day",
  record: null,
  result: null,
  offers: null,
  verdict: "",
  cityToken: 0,
};

const diorama = createDiorama(els.canvas);
window.__rentApp = { state, diorama, snapshotBoard, loadNeighborhood };

function readQuery() {
  const q = new URLSearchParams(location.search);
  const zip = q.get("zip");
  const rent = Number(q.get("rent"));
  const br = q.get("br");
  if (zip) state.zip = zip;
  if (Number.isFinite(rent) && rent > 0) state.rent = Math.round(rent);
  if (br !== null && br !== "") state.br = bedroomIndex(br);
}

function writeQuery() {
  const url = new URL(location.href);
  url.searchParams.set("zip", state.zip);
  url.searchParams.set("rent", String(state.rent));
  url.searchParams.set("br", String(state.br));
  history.replaceState(null, "", url);
}

function syncInputs() {
  els.zip.value = state.zip;
  els.rent.value = String(state.rent);
  document.querySelectorAll("#beds button").forEach((btn) => {
    btn.classList.toggle("on", Number(btn.dataset.br) === state.br);
  });
}

function currentPower() {
  if (!state.record || !state.result) return 1;
  if (state.tab === "reality") return purchasingPower(state.rent, state.result.median);
  const offer = state.offers?.[state.tab];
  if (!offer) return 1;
  return purchasingPower(state.rent, offer.usd);
}

async function applyDiorama() {
  const token = ++state.cityToken;
  diorama.setWeather(state.weather);
  diorama.setTime(state.time);
  await diorama.setCity({
    tab: state.tab,
    zip: state.record?.zip,
    state: state.record?.state,
    power: currentPower(),
    model: null,
  });
  if (state.tab === "reality" && !state.record) return diorama.getStatus();
  try {
    const model = await loadDioramaModel(state.tab, state.record);
    if (token !== state.cityToken) return diorama.getStatus();
    await diorama.setCity({
      tab: state.tab,
      zip: state.record?.zip,
      state: state.record?.state,
      power: currentPower(),
      model,
    });
  } catch (err) {
    if (err?.name !== "AbortError") console.warn("OSM diorama fallback", err);
  }
  return diorama.getStatus();
}

function renderHud() {
  const rec = state.record;
  if (!rec) {
    els.zipPreview.textContent = "ZIP not found";
    els.place.textContent = "Enter a valid US ZIP";
    els.score.textContent = "—";
    els.tier.textContent = "No block for that ZIP";
    els.delta.textContent = "";
    els.annual.textContent = "";
    els.verdict.textContent = "Try a 5-digit ZIP, including leading zeros.";
    els.buys.textContent = "";
    return;
  }
  const median = medianFor(rec, state.br);
  const result = scamScore(state.rent, median);
  const place = `${rec.city}, ${rec.state} ${rec.zip}`;
  const brLabel = bedroomLabel(state.br);
  const verdict = verdictFor({
    tierId: result.tier.id,
    zip: rec.zip,
    rent: state.rent,
    br: state.br,
    city: rec.city,
  });
  const offers = cityOffers(state.data, state.rent, state.br);
  state.result = result;
  state.offers = offers;
  state.verdict = verdict;

  els.zipPreview.textContent = `${rec.city}, ${rec.state}`;
  els.place.textContent = `${place} · ${brLabel}`;
  els.score.textContent = String(result.score);
  els.tier.textContent = result.tier.label;
  els.delta.textContent = formatDelta(result, `${rec.city}, ${rec.state} ${rec.zip}`, brLabel);
  els.annual.textContent = formatAnnual(result);
  els.verdict.textContent = verdict;

  const shown = state.tab === "reality" ? null : offers[state.tab];
  els.buys.textContent = shown
    ? `This rent buys ${shown.label} · about $${shown.usd.toLocaleString("en-US")}/mo there`
    : `Local ${brLabel} median $${median.toLocaleString("en-US")}`;
}

function renderBoard() {
  if (!state.record || !state.offers) {
    els.grid.innerHTML = "";
    return;
  }
  const cards = [
    { key: "reality", title: "Your Reality", label: `${bedroomLabel(state.br)} in ${state.record.city}`, usd: state.rent },
    { key: "tokyo", title: "Tokyo", label: state.offers.tokyo.label, usd: state.offers.tokyo.usd },
    { key: "austin", title: "Austin", label: state.offers.austin.label, usd: state.offers.austin.usd },
    { key: "paris", title: "Paris", label: state.offers.paris.label, usd: state.offers.paris.usd },
  ];
  els.grid.innerHTML = cards
    .map(
      (card) => `<figure class="card" data-card="${card.key}">
        <img alt="${card.title} diorama" />
        <figcaption><strong>${card.title}</strong><span>${card.label} · $${Number(card.usd).toLocaleString("en-US")}</span></figcaption>
      </figure>`,
    )
    .join("");
  snapshotBoard();
}

async function snapshotBoard() {
  if (!state.record) return;
  const token = state.cityToken;
  for (const key of ["reality", "tokyo", "austin", "paris"]) {
    state.tab = key;
    await applyDiorama();
    const img = els.grid.querySelector(`[data-card="${key}"] img`);
    if (img) img.src = diorama.snapshot();
  }
  state.tab = state.userTab;
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === state.tab));
  if (token === state.cityToken || state.tab === state.userTab) await applyDiorama();
}

async function recompute({ syncUrl = true } = {}) {
  state.record = lookupZip(state.data, state.zip);
  renderHud();
  renderBoard();
  if (syncUrl && state.record) writeQuery();
}

function bind() {
  els.zip.addEventListener("input", () => {
    const raw = els.zip.value.replace(/\D/g, "").slice(0, 5);
    els.zip.value = raw;
    if (!state.data) return;
    if (raw.length === 5) {
      state.zip = raw;
      recompute();
    } else {
      const preview = raw.length ? lookupZip(state.data, raw.padEnd(5, "0")) : null;
      els.zipPreview.textContent = raw.length === 5 ? "" : "City, ST";
      if (preview && raw.length >= 3) els.zipPreview.textContent = "Keep typing";
    }
  });
  els.rent.addEventListener("input", () => {
    const n = Number(String(els.rent.value).replace(/[^\d]/g, ""));
    if (n > 0) {
      state.rent = n;
      if (state.data) recompute();
    }
  });
  document.getElementById("beds").addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    state.br = Number(btn.dataset.br);
    syncInputs();
    if (state.data) recompute();
  });
  document.getElementById("chips").addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    state.zip = btn.dataset.zip;
    state.rent = Number(btn.dataset.rent);
    state.br = Number(btn.dataset.br);
    syncInputs();
    if (state.data) recompute();
  });
  document.getElementById("weather").addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    state.weather = btn.dataset.weather;
    document.querySelectorAll("#weather button").forEach((b) => b.classList.toggle("on", b === btn));
    diorama.setWeather(state.weather);
    document.body.dataset.weather = state.weather;
  });
  document.getElementById("tod").addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    state.time = btn.dataset.time;
    document.querySelectorAll("#tod button").forEach((b) => b.classList.toggle("on", b === btn));
    diorama.setTime(state.time);
    document.body.dataset.time = state.time;
  });
  document.getElementById("tabs").addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    state.tab = btn.dataset.tab;
    state.userTab = state.tab;
    document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b === btn));
    if (!state.data) return;
    renderHud();
    applyDiorama();
  });
  document.getElementById("download").addEventListener("click", async () => {
    if (!state.result || !state.record) return;
    const png = await renderShareCard({
      snapshot: diorama.snapshot({ frame: { width: 1488, height: 640, scale: 2 } }),
      score: state.result.score,
      tier: state.result.tier.label,
      tierId: state.result.tier.id,
      result: state.result,
      verdict: state.verdict,
      offers: state.offers,
      city: state.record.city,
      state: state.record.state,
      zip: state.record.zip,
      brLabel: bedroomLabel(state.br),
      rent: state.rent,
      median: state.result.median,
      time: state.time,
    });
    downloadPng(png, `rent-scam-${state.zip}.png`);
    window.__lastSharePng = png;
  });
  document.getElementById("tweet").addEventListener("click", () => {
    if (!state.result || !state.record) return;
    const url = shareUrl({ zip: state.zip, rent: state.rent, br: state.br });
    const href = tweetUrl({
      score: state.result.score,
      city: state.record.city,
      verdict: state.verdict,
      url,
    });
    window.open(href, "_blank", "noopener");
  });
}

async function boot() {
  readQuery();
  syncInputs();
  document.body.dataset.time = state.time;
  document.body.dataset.weather = state.weather;
  bind();
  const res = await fetch("/data/rents.json");
  state.data = await res.json();
  els.sources.textContent = `${state.data.meta.sources.join(" · ")} · Map tiles © OpenFreeMap © OpenMapTiles © OpenStreetMap`;
  await recompute();
}

boot().catch((err) => {
  console.error(err);
  els.tier.textContent = "Could not load rent data";
});
