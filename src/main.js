import "@fontsource-variable/archivo/wdth.css";
import "@fontsource/permanent-marker/400.css";
import "./styles.css";
import { createDiorama } from "./diorama.js";
import { bedroomLabel, lookupZip, medianFor } from "./lookup.js";
import { annualLine, billCount, colorForRatio, deltaLine, scamScore, scoreForRatio, shortStretch, stretchLine, tierForRatio, usd, verdictFor } from "./score.js";
import { cityOffers } from "./compare.js";
import { escapeHatch, nationalReach } from "./insights.js";
import { challengeUrl, encodeCheck, parseLocation, tweetText, tweetUrl } from "./links.js";
import { clipFormat, filmClip } from "./clip.js";
import { NEON, POSTER, download, drawPoster, makeCanvas, posterFonts } from "./poster.js";
import { loadDioramaModel } from "./osm.js";
import { sound } from "./sound.js";

const $ = (id) => document.getElementById(id);
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const phone = matchMedia("(max-width: 820px)");
const OPENING = { zip: "10014", city: "New York", state: "NY", lat: 40.7339, lon: -74.0054 };
const EXAMPLES = [
  { zip: "60614", rent: 4200, br: 1 },
  { zip: "94123", rent: 3300, br: 1 },
  { zip: "78704", rent: 2650, br: 1 },
  { zip: "11211", rent: 6900, br: 2 },
  { zip: "33139", rent: 3900, br: 1 },
];
const SKIES = ["day", "golden", "night", "rain", "snow"];

const diorama = createDiorama($("stage"), {
  reducedMotion,
  onSettle: () => $("slap").classList.remove("aside"),
});
const state = {
  data: null,
  phase: "ask",
  zip: "",
  rent: 0,
  br: 1,
  record: null,
  result: null,
  friend: null,
  sky: "day",
  place: "home",
  cityKey: "",
  drawn: "zip",
  example: 0,
};
/** What the score is showing right now, mid count-up or settled. */
const live = { ratio: 1, score: 50, sign: 0, landed: false };
let run = 0;
let card = null;

const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));

function tween(seconds, paint, mine) {
  return new Promise((done) => {
    const t0 = performance.now();
    const tick = () => {
      if (mine !== run) return done(false);
      const t = Math.min(1, (performance.now() - t0) / (seconds * 1000));
      paint(t);
      if (t < 1) requestAnimationFrame(tick);
      else done(true);
    };
    tick();
  });
}

/* ---------- layout ---------- */
function layout(snap = false) {
  // The unfolded sheet covers the city; leave the view as it was underneath.
  if (document.body.hasAttribute("data-open")) return;
  const box = $("sign").getBoundingClientRect();
  const tall = $("stage").clientHeight;
  const inset = phone.matches
    ? { left: 2, right: 2, top: state.phase === "ask" && !state.record ? 48 : 92, bottom: tall - box.top + (state.phase === "result" ? 16 : 6) }
    : { left: box.right + 12, right: 34, top: 44, bottom: tall - innerHeight + 74 };
  diorama.setInset(inset, snap);
  const css = document.documentElement.style;
  css.setProperty("--cx", `${(inset.left + innerWidth - inset.right) / 2}px`);
  css.setProperty("--cy", `${inset.top + (tall - inset.top - inset.bottom) * (phone.matches ? 0.93 : 0.76)}px`);
  css.setProperty("--cw", `${innerWidth - inset.left - inset.right}px`);
  css.setProperty("--cb", `${phone.matches ? inset.bottom + 2 : 26}px`);
}

// Phone keyboards cover fixed panels, so the sign rides up on top of them.
const view = window.visualViewport;
function rideKeyboard() {
  const covered = innerHeight - view.height - view.offsetTop;
  const typing = phone.matches && innerHeight - view.height > 120 && ["zip", "rent"].includes(document.activeElement?.id);
  document.documentElement.style.setProperty("--lift", typing ? `${Math.max(0, covered)}px` : "0px");
  document.body.toggleAttribute("data-typing", typing);
  layout();
}
if (view) {
  view.addEventListener("resize", rideKeyboard);
  view.addEventListener("scroll", rideKeyboard);
  document.addEventListener("focusout", () => setTimeout(rideKeyboard, 60));
}

/* ---------- the city ---------- */
async function showPlace(place, record) {
  const key = place === "home" ? record.zip : place;
  if (state.cityKey === key) return true;
  state.cityKey = key;
  let model = null;
  try {
    model = await loadDioramaModel(place === "home" ? "reality" : place, record);
  } catch (err) {
    console.warn("Map tiles unavailable, using stand-in blocks", err);
  }
  if (state.cityKey !== key) return false;
  state.drawn = model && model.buildings.length >= 10 ? model.drawn : "stand-in";
  if (state.drawn === "zip" && model.sketched > model.buildings.length * 0.3) state.drawn = "sketched";
  const shown = await diorama.showCity(model, { place, state: record?.state });
  if (shown) sound.rise();
  return shown;
}

function caption() {
  const el = $("caption");
  const r = state.result;
  const abroad = state.place !== "home" && state.offers?.[state.place]?.city;
  $("where2").textContent = abroad || (state.record ? `${state.record.city}, ${state.record.state} ${state.record.zip}` : "");
  if (state.phase === "ask") {
    el.textContent = "";
    return;
  }
  if (!r || !live.landed) {
    el.textContent = "";
    return;
  }
  if (state.place !== "home") {
    const o = state.offers[state.place];
    const left = state.rent - o.usd;
    el.textContent = o.covers
      ? `${phone.matches ? "" : `${o.city}: `}${o.label}, ${usd(o.usd)} a month.${left > 50 ? ` You'd keep ${usd(left)}.` : ""}`
      : `Even ${o.city} wants ${usd(o.usd)} for a ${o.label}.`;
    return;
  }
  const notes = {
    sketched: " Many homes here aren't on the map, so we sketched them along the real streets.",
    town: ` ZIP ${r.zip} is mostly open land, so this is the center of ${state.record.city}.`,
    "stand-in": " The map didn't load, so these are stand-in blocks.",
  };
  const extra = (notes[state.drawn] || "").trim();
  $("note").textContent = extra;
  $("note").hidden = !extra;
  el.textContent = phone.matches ? shortStretch(r) : `${stretchLine(r)} ${extra}`.trim();
}

/* ---------- one number drives everything ---------- */
function showRatio(ratio, { snap = false } = {}) {
  live.ratio = ratio;
  live.score = scoreForRatio(ratio);
  $("score").textContent = live.score;
  $("score").classList.toggle("wide", live.score > 99);
  $("slide").value = ratio;
  document.body.style.setProperty("--tier", NEON[tierForRatio(ratio).id]);
  if (state.place === "home") {
    diorama.setRatio(ratio, snap);
    diorama.setPage(colorForRatio(ratio));
  }
}

function slap(on) {
  const el = $("slap");
  const { tier } = state.result;
  $("slapText").textContent = tier.sign;
  el.style.setProperty("--letters", tier.sign.length);
  el.classList.remove("on", "aside");
  if (on) {
    void el.offsetWidth;
    el.classList.add("on");
  }
}

function compute() {
  const r = scamScore(state.rent, medianFor(state.record, state.br));
  r.zip = state.record.zip;
  state.result = r;
  return r;
}

function check() {
  return { result: state.result, brLabel: bedroomLabel(state.br), record: state.record };
}

function paintWho() {
  const { city, state: st, zip } = state.record;
  const rent = usd(state.result.rent);
  $("who").textContent = `${rent} for a ${bedroomLabel(state.br)} in ${city}, ${st} ${zip}`;
  $("youPay").innerHTML = `You pay <b>${rent}</b>`;
  state.offers = cityOffers(state.data, state.rent, state.br);
}

function writeCopy() {
  const r = state.result;
  const { city, zip, source } = state.record;
  const br = bedroomLabel(state.br);
  paintWho();
  $("typical").textContent = usd(r.typical);
  $("tier").textContent = r.tier.label;
  $("delta").textContent = deltaLine(r);
  $("annual").textContent = annualLine(r);
  $("roast").textContent = verdictFor({ tierId: r.tier.id, zip, br: state.br });
  $("slide").setAttribute("aria-valuetext", `${usd(r.rent)} a month, score ${r.score}`);
  $("basis").textContent = source.includes("zori")
    ? `For ${zip} we take HUD's ${br} rent and scale it to the asking rents Zillow observes in that ZIP.`
    : `Zillow doesn't publish asking rents for ${zip}, so we use HUD's Fair Market Rent alone. That figure sits a little under the true median, so scores here run slightly harsh.`;

  const reach = nationalReach(state.data, r.rent, state.br);
  const pct = reach > 0.99 ? "over 99" : Math.floor(reach * 100);
  $("reach").innerHTML = `Covers a typical ${br} in <b>${pct}%</b> of US ZIPs.`;
  const hatch = r.ratio >= 0.9 && escapeHatch(state.data, state.record, r.rent, state.br);
  $("hatch").hidden = !hatch;
  if (hatch) {
    $("hatch").innerHTML = `Escape hatch: <button type="button" class="link" data-zip="${hatch.zip}">${hatch.city} ${hatch.zip}</button>, ${hatch.miles.toFixed(1)} miles away, typically <b>${usd(hatch.typical)}</b>. That's ${usd(hatch.saves)} less a month.`;
  }

  const f = state.friend;
  $("versus").hidden = !f;
  if (f) {
    const gap = r.score - f.result.score;
    $("versus").textContent =
      gap > 0 ? `Your friend scored ${f.result.score}. You're being scammed ${gap} points harder.` : gap < 0 ? `Your friend scored ${f.result.score}. They're the one being robbed. Be kind.` : `Your friend also scored ${f.result.score}. Unionize.`;
  }

  const { offers } = state;
  const rows = ["tokyo", "paris", "austin"].filter((k) => !(k === "austin" && city === "Austin"));
  $("abroad").innerHTML = rows
    .map((k) => {
      const o = offers[k];
      const what = o.covers ? o.label.replace(/ in core Austin$/, " in central Austin").replace(/ \(.*\)$/, "").replace(/^./, (c) => c.toUpperCase()) : "Not even a studio";
      return `<button type="button" data-place="${k}" aria-pressed="${state.place === k}"><b>${o.city}</b><span>${what}</span></button>`;
    })
    .join("");
}

function setPhase(phase) {
  state.phase = phase;
  document.body.dataset.phase = phase;
  openSheet(false);
  $("ask").hidden = phase !== "ask";
  $("result").hidden = phase === "ask";
  $("sign").scrollTop = 0;
  layout();
}

/** The count-up, the pause, the sign. Used live and again on camera. */
async function perform({ mine, lead = 0.5, tail = 0, zoom = 0.86 }) {
  const target = state.result.ratio;
  live.sign = 0;
  live.landed = false;
  slap(false);
  diorama.setBills(0);
  showRatio(0.5);
  diorama.shot({ el: 0.4, zoom, ease: 1.1 });
  await wait(lead);
  if (mine !== run) return false;
  let shown = -1;
  const span = 1.5 + Math.min(1.5, Math.abs(target - 0.5) * 1.1);
  const done = await tween(span, (t) => {
    const e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
    showRatio(0.5 + (target - 0.5) * e);
    if (live.score !== shown) {
      shown = live.score;
      sound.ratchet(live.ratio);
    }
  }, mine);
  if (!done) return false;
  await wait(0.42);
  if (mine !== run) return false;
  land();
  await tween(0.16, (t) => (live.sign = t), mine);
  await wait(tail);
  return mine === run;
}

function land() {
  live.landed = true;
  live.sign = 1;
  showRatio(state.result.ratio);
  slap(true);
  sound.slam();
  diorama.slam();
  const n = billCount(state.result.annual);
  diorama.setBills(n, state.result.annual >= 0 ? 1 : -1, true);
  sound.cash(n);
  diorama.home(1.5);
  caption();
}

async function reveal() {
  const mine = ++run;
  card = null;
  state.place = "home";
  compute();
  writeCopy();
  history.replaceState(null, "", `${location.pathname}#${encodeCheck(state)}`);
  setPhase("reveal");
  const city = showPlace("home", state.record);
  if (reducedMotion) {
    await city;
    if (mine !== run) return;
    land();
  } else {
    showRatio(0.5);
    await Promise.race([city, wait(6)]);
    if (mine !== run || !(await perform({ mine }))) return;
  }
  setPhase("result");
  $("say").textContent = `Score ${state.result.score} out of 100. ${state.result.tier.label}. ${deltaLine(state.result)}.`;
  setTimeout(() => mine === run && makeCard(), 1400);
}

/* ---------- asking ---------- */
function note(id, message, bad = false) {
  $(id).textContent = message;
  $(id).classList.toggle("bad", bad);
}

function setZip(raw) {
  state.zip = raw;
  $("zip").value = raw;
  state.record = raw.length === 5 && state.data ? lookupZip(state.data, raw) : null;
  if (state.record) {
    note("where", `${state.record.city}, ${state.record.state}`);
    calm();
    showPlace("home", state.record);
    layout();
  } else note("where", raw.length === 5 && state.data ? "We don't have that one" : "Where you live", raw.length === 5 && Boolean(state.data));
  caption();
}

function setRent(n) {
  state.rent = Math.min(99999, n);
  $("rent").value = state.rent ? state.rent.toLocaleString("en-US") : "";
}

function setBeds(br) {
  state.br = br;
  document.querySelector(`#beds input[value="${br}"]`).checked = true;
}

$("zip").addEventListener("input", (e) => {
  setZip(e.target.value.replace(/\D/g, "").slice(0, 5));
  if (state.record) $("rent").focus();
});
$("rent").addEventListener("input", (e) => {
  setRent(Number(e.target.value.replace(/\D/g, "")));
  note("rentNote", "The whole place");
});
$("beds").addEventListener("change", (e) => {
  state.br = Number(e.target.value);
  sound.tap();
});
$("ask").addEventListener("submit", (e) => {
  e.preventDefault();
  sound.tap();
  if (!state.data) return toast("Still loading the rents. One second.");
  if (!state.record) {
    note("where", state.zip.length === 5 ? "We don't have that one" : "Five digits, please", true);
    return $("zip").focus();
  }
  if (state.rent < 100) {
    note("rentNote", "What do you pay?", true);
    return $("rent").focus();
  }
  document.activeElement?.blur();
  reveal();
});
$("example").addEventListener("click", () => {
  if (!state.data) return;
  sound.tap();
  const ex = EXAMPLES[state.example++ % EXAMPLES.length];
  setBeds(ex.br);
  setRent(ex.rent);
  setZip(ex.zip);
  reveal();
});
$("again").addEventListener("click", () => {
  run += 1;
  state.place = "home";
  live.landed = false;
  slap(false);
  diorama.setBills(0);
  setZip("");
  setRent(0);
  showRatio(1);
  diorama.home();
  history.replaceState(null, "", location.pathname);
  setPhase("ask");
  $("zip").focus();
});

/* ---------- the toy ---------- */
// iOS only moves a range input when the finger lands exactly on its thumb. Let the whole bar drag.
{
  const bar = $("slide");
  const follow = (e) => {
    const box = bar.getBoundingClientRect();
    const t = Math.min(1, Math.max(0, (e.clientX - box.left - 11) / (box.width - 22)));
    bar.value = Number(bar.min) + t * (bar.max - bar.min);
    bar.dispatchEvent(new Event("input", { bubbles: true }));
  };
  bar.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" || state.phase !== "result") return;
    e.preventDefault();
    bar.setPointerCapture(e.pointerId);
    follow(e);
  });
  bar.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse" && bar.hasPointerCapture(e.pointerId)) follow(e);
  });
  bar.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
}
let settle = 0;
$("slide").addEventListener("input", (e) => {
  if (state.phase !== "result") return;
  run += 1;
  card = null;
  const before = state.result.tier.id;
  const raw = Number(e.target.value) * state.result.typical;
  state.rent = Math.max(100, Math.round(raw / 10) * 10);
  if (state.place !== "home") goPlace("home");
  const r = compute();
  live.landed = true;
  showRatio(r.ratio);
  $("slide").value = e.target.value;
  sound.ratchet(r.ratio);
  diorama.setBills(billCount(r.annual), r.annual >= 0 ? 1 : -1);
  if (r.tier.id !== before) {
    slap(true);
    sound.slam();
    diorama.slam();
  }
  paintWho();
  $("tier").textContent = r.tier.label;
  $("delta").textContent = deltaLine(r);
  $("annual").textContent = annualLine(r);
  $("roast").textContent = verdictFor({ tierId: r.tier.id, zip: r.zip, br: state.br });
  caption();
  clearTimeout(settle);
  settle = setTimeout(() => {
    writeCopy();
    setRent(state.rent);
    history.replaceState(null, "", `${location.pathname}#${encodeCheck(state)}`);
    makeCard();
  }, 450);
});

function goPlace(place) {
  state.place = place;
  labelMore();
  document.querySelectorAll("#abroad button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.place === place)));
  const r = state.result;
  if (place === "home") {
    showRatio(r.ratio);
    slap(true);
    diorama.setBills(billCount(r.annual), r.annual >= 0 ? 1 : -1, true);
  } else {
    slap(false);
    diorama.setBills(0);
    diorama.setRatio(1);
    diorama.setPage(colorForRatio(1));
  }
  diorama.home();
  caption();
  showPlace(place, state.record);
}
$("abroad").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || state.phase !== "result") return;
  sound.tap();
  goPlace(state.place === b.dataset.place ? "home" : b.dataset.place);
  if (phone.matches) openSheet(false);
});
$("hatch").addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  sound.tap();
  setZip(b.dataset.zip);
  reveal();
});

/** On a phone the result is a short sheet. This unfolds the rest of it. */
function openSheet(open) {
  document.body.toggleAttribute("data-open", open);
  $("more").setAttribute("aria-expanded", String(open));
  labelMore();
  $("sign").scrollTop = 0;
}
function labelMore() {
  const open = document.body.hasAttribute("data-open");
  $("more").textContent = open ? "Back to the city" : state.place !== "home" ? "Back to my block" : "More about this rent";
}
$("more").addEventListener("click", () => {
  sound.tap();
  if (state.place !== "home" && !document.body.hasAttribute("data-open")) return goPlace("home");
  openSheet(!document.body.hasAttribute("data-open"));
});

// Grabbing the model takes the sign down so nothing is in the way.
$("stage").addEventListener("pointerdown", () => {
  if (state.phase !== "result") return;
  $("slap").classList.add("aside");
  if (phone.matches) openSheet(false);
});

/* ---------- sharing ---------- */
let toastTimer = 0;
function toast(message, seconds = 4) {
  $("toast").textContent = message;
  $("toast").classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("on"), seconds * 1000);
}

function makeCard() {
  if (card || state.phase !== "result" || state.place !== "home") return card;
  const c = makeCanvas();
  const settled = { score: state.result.score, sign: 1, landed: true };
  card = posterFonts().then(() => {
    diorama.still(POSTER.w, POSTER.h, POSTER.inset, (city) => drawPoster(c.getContext("2d"), city, { check: check(), live: settled, night: state.sky === "night" }));
    return new Promise((r) => c.toBlob(r, "image/png"));
  });
  return card;
}

function comeHome() {
  if (state.place !== "home") goPlace("home");
}
const fileName = (ext) => `rent-score-${state.result.score}-${state.zip || state.record.zip}.${ext}`;
const dareUrl = () => challengeUrl(location.origin + location.pathname, { zip: state.record.zip, rent: state.rent, br: state.br });

$("post").addEventListener("click", async () => {
  sound.tap();
  comeHome();
  const text = tweetText({ result: state.result, brLabel: bedroomLabel(state.br), city: state.record.city, bills: billCount(state.result.annual) });
  const blob = await makeCard();
  const file = blob && new File([blob], fileName("png"), { type: "image/png" });
  if (phone.matches && file && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text: `${text} ${dareUrl()}` });
    } catch (err) {
      if (err.name !== "AbortError") window.open(tweetUrl(text, dareUrl()), "_blank", "noopener");
    }
    return;
  }
  let copied = false;
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    copied = true;
  } catch {
    // Clipboard images are blocked in some browsers. The post still opens.
  }
  toast(copied ? "Your picture is copied. Paste it into the post." : "Save the picture and add it to your post.", 8);
  window.open(tweetUrl(text, dareUrl()), "_blank", "noopener");
});
/** Phones save through the share sheet, which offers Photos and X. Returns false if it isn't available. */
async function shareSheet(blob, ext) {
  const file = new File([blob], fileName(ext), { type: blob.type });
  if (!phone.matches || !navigator.canShare?.({ files: [file] })) return false;
  try {
    await navigator.share({ files: [file] });
  } catch (err) {
    if (err.name !== "AbortError") return false;
  }
  return true;
}

$("card").addEventListener("click", async () => {
  sound.tap();
  comeHome();
  const blob = await makeCard();
  if (!blob) return toast("That didn't save. Try once more.");
  if (await shareSheet(blob, "png")) return;
  download(blob, fileName("png"));
  toast("Picture saved.");
});
$("dare").addEventListener("click", async () => {
  sound.tap();
  try {
    await navigator.clipboard.writeText(dareUrl());
    toast("Link copied. It shows them your score, rent and ZIP, then asks for theirs.", 6);
  } catch {
    prompt("Copy this link", dareUrl());
  }
});
$("clip").addEventListener("click", async () => {
  sound.tap();
  if (!clipFormat()) return toast("This browser can't record video. Save the picture instead.");
  const mine = ++run;
  if (state.place !== "home") {
    state.place = "home";
    labelMore();
    writeCopy();
    await showPlace("home", state.record);
  }
  await posterFonts();
  $("filmNote").textContent = "Filming your block. Ten seconds, keep this tab open.";
  $("filmReady").hidden = true;
  $("film").hidden = false;
  let waiting = false;
  try {
    const blob = await filmClip({
      diorama,
      stage: $("filmStage"),
      check: check(),
      live: () => live,
      night: state.sky === "night",
      perform: async () => {
        diorama.replayRise();
        sound.rise();
        await perform({ mine, lead: 1.7, tail: 3.6, zoom: 0.97 });
      },
    });
    const ext = blob.type.includes("mp4") ? "mp4" : "webm";
    if (phone.matches && navigator.canShare?.({ files: [new File([blob], fileName(ext), { type: blob.type })] })) {
      // The share sheet needs a fresh tap; the one that started filming has expired.
      waiting = true;
      $("filmNote").textContent = "Your video is ready.";
      $("filmReady").hidden = false;
      $("filmShare").onclick = async () => {
        if (!(await shareSheet(blob, ext))) download(blob, fileName(ext));
        $("film").hidden = true;
      };
      return;
    }
    download(blob, fileName(ext));
    toast("Video saved. Post it and tag your landlord. Or don't.", 6);
  } catch (err) {
    console.error(err);
    toast("The video didn't record. Save the picture instead.");
  } finally {
    $("film").hidden = !waiting;
    if (!live.landed) land();
  }
});

$("filmClose").addEventListener("click", () => ($("film").hidden = true));

/* ---------- small controls ---------- */
$("sky").addEventListener("click", () => {
  sound.tap();
  state.sky = SKIES[(SKIES.indexOf(state.sky) + 1) % SKIES.length];
  const name = state.sky[0].toUpperCase() + state.sky.slice(1);
  $("sky").textContent = name;
  $("sky").setAttribute("aria-label", `Change the sky. Now: ${state.sky}`);
  diorama.setSky(state.sky);
  card = null;
});
function paintMute() {
  $("mute").textContent = sound.muted ? "Sound off" : "Sound on";
  $("mute").setAttribute("aria-pressed", String(sound.muted));
}
$("mute").addEventListener("click", () => {
  sound.setMuted(!sound.muted);
  paintMute();
});
$("how").addEventListener("click", () => $("about").showModal());
$("about").addEventListener("click", (e) => e.target === $("about") && $("about").close());

/* ---------- opening ---------- */
let teasing = true;
function calm() {
  if (!teasing) return;
  teasing = false;
  diorama.setBills(0);
  showRatio(1);
}
/** Until someone types, the opening city breathes through the whole price range. */
function tease() {
  const t0 = performance.now();
  const tick = () => {
    if (!teasing) return;
    const t = (performance.now() - t0) / 1000 - 3.4;
    if (t > 0) {
      const wave = 0.5 - 0.5 * Math.cos((t / 11) * Math.PI * 2);
      const ratio = 1 + wave * 1.1;
      live.ratio = ratio;
      diorama.setRatio(ratio);
      diorama.setPage(colorForRatio(ratio));
      diorama.setBills(Math.round(Math.max(0, ratio - 1.1) * 190), 1);
    }
    requestAnimationFrame(tick);
  };
  tick();
}

async function boot() {
  paintMute();
  layout(true);
  new ResizeObserver(() => layout()).observe($("sign"));
  addEventListener("resize", () => layout());
  $("ask").addEventListener("focusin", (e) => e.target.matches("input") && calm(), { once: false });
  document.fonts.ready.then(() => layout(true));

  const { mine, friend } = parseLocation(location);
  const rents = fetch("/data/rents.json").then((r) => {
    if (!r.ok) throw new Error(`rents ${r.status}`);
    return r.json();
  });
  if (!mine && !friend) {
    showPlace("home", OPENING);
    if (!reducedMotion) tease();
  }
  state.data = await rents;
  $("sources").innerHTML = [...state.data.meta.sources, "Map tiles by OpenFreeMap, © OpenMapTiles, © OpenStreetMap contributors"].map((s) => `<li>${s}</li>`).join("");
  if (state.zip.length === 5) setZip(state.zip);

  if (mine && lookupZip(state.data, mine.zip)) {
    teasing = false;
    setBeds(mine.br);
    setRent(mine.rent);
    setZip(mine.zip);
    reveal();
  } else if (friend && lookupZip(state.data, friend.zip)) {
    teasing = false;
    const record = lookupZip(state.data, friend.zip);
    const result = scamScore(friend.rent, medianFor(record, friend.br));
    state.friend = { ...friend, record, result };
    $("friend").hidden = false;
    $("friend").innerHTML = `Your friend pays <b>${usd(friend.rent)}</b> for a ${bedroomLabel(friend.br)} in ${record.city}. They scored <b>${result.score}</b>. Your turn.`;
    await showPlace("home", record);
    diorama.setRatio(result.ratio);
    diorama.setPage(colorForRatio(result.ratio));
    diorama.setBills(billCount(result.annual), result.annual >= 0 ? 1 : -1, true);
  } else if (mine || friend) {
    showPlace("home", OPENING);
    tease();
  }
}

if (import.meta.env.DEV) window.__rent = { state, live, diorama, sound, showPlace, colorForRatio };

boot().catch((err) => {
  console.error(err);
  toast("The rent data didn't load. Refresh to try again.", 20);
});
