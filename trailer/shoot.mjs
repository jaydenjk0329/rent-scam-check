/**
 * Films the trailer from the running app, frame by frame, on a fake clock.
 *   npm run dev            (in another terminal)
 *   npm run trailer
 * Pass --draft for a fast low-frame-rate pass.
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const DRAFT = process.argv.includes("--draft");
const FPS = DRAFT ? 10 : 60;
const OUT = new URL("./build/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--hide-scrollbars"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 810 }, deviceScaleFactor: 4 / 3 });
// Saving a file mid-shoot must not reload the set.
await page.routeWebSocket(/.*/, () => {});
page.on("pageerror", (e) => console.error("page error:", e.message));

await page.addInitScript(() => {
  let now = 0;
  let nextId = 1;
  let queue = [];
  const timers = new Map();
  performance.now = () => now;
  window.requestAnimationFrame = (fn) => (queue.push(fn), nextId++);
  window.setTimeout = (fn, ms = 0, ...args) => (timers.set(nextId, { at: now + ms, fn: () => fn(...args) }), nextId++);
  window.clearTimeout = (id) => timers.delete(id);
  const breathe = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
  window.__advance = async (ms) => {
    now += ms;
    for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.fn(); }
    await breathe();
    const batch = queue;
    queue = [];
    batch.forEach((fn) => fn(now));
    await breathe();
    for (const a of document.getAnimations()) {
      if (a.playState === "running") a.pause();
      const end = a.effect.getComputedTiming().endTime;
      const next = (a.currentTime || 0) + ms;
      if (next >= end) a.finish();
      else a.currentTime = next;
    }
  };
  window.__events = [];
});

const pump = (ms, step = 1000 / 60) => page.evaluate(async ([total, dt]) => { for (let t = 0; t < total; t += dt) await window.__advance(dt); }, [ms, step]);
const settle = async (test, tries = 200) => {
  for (let i = 0; i < tries; i++) {
    await pump(100);
    if (await page.evaluate(test)) return;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`never settled: ${test}`);
};

/* ---------- camera roll ---------- */
const ffmpeg = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", String(FPS), "-i", "-", "-c:v", "libopenh264", "-b:v", "40M", "-pix_fmt", "yuv420p", `${OUT}picture.mp4`], { stdio: ["pipe", "inherit", "inherit"] });
const ended = new Promise((r) => ffmpeg.on("close", r));
let clock = 0;
const events = [];
const marks = {};

/** Film `seconds`. `each(t)` runs in the page before every frame with t in seconds. */
async function film(name, seconds, each, arg) {
  marks[name] = clock;
  await page.evaluate(() => (window.__events.length = 0));
  const frames = Math.round(seconds * FPS);
  for (let f = 0; f < frames; f++) {
    if (each) await page.evaluate(([src, t, a]) => (window.__each ??= {})[src]?.(t, a) ?? ((window.__each[src] = (0, eval)(`(${src})`)), window.__each[src](t, a)), [each.toString(), f / FPS, arg]);
    // The app always steps at 60 so a draft moves like the final.
    await page.evaluate(async (n) => { for (let i = 0; i < n; i++) await window.__advance(1000 / 60); }, 60 / FPS);
    const log = await page.evaluate(() => window.__events.splice(0));
    log.forEach(([kind, value]) => events.push([Number((clock + f / FPS).toFixed(3)), kind, value]));
    const shot = await page.screenshot({ type: "jpeg", quality: 97 });
    if (!ffmpeg.stdin.write(shot)) await new Promise((r) => ffmpeg.stdin.once("drain", r));
  }
  clock += frames / FPS;
  console.log(`${name}: ${seconds}s, ends ${clock.toFixed(2)}`);
}

/* ---------- set dressing ---------- */
await page.goto("http://127.0.0.1:4173/");
await settle(() => Boolean(window.__rent?.state.data) && window.__rent.diorama.getStatus().source === "map");
await page.evaluate(async () => {
  document.head.insertAdjacentHTML("beforeend", `<style>
    body[data-film="city"] :is(.sign, .tools, .caption, .toast) { display: none !important; }
    .toast { display: none !important; }
    #line { position: fixed; z-index: 20; left: 0; right: 0; bottom: 46px; text-align: center; font: 900 66px/0.94 var(--block); font-stretch: 70%; letter-spacing: -0.01em; color: var(--board); pointer-events: none; }
    #line.night { color: var(--paper); }
    #line span { display: inline-block; padding: 12px 26px 15px; background: var(--board); color: var(--paper); border-radius: 8px; }
    #hand { position: fixed; z-index: 30; left: 0; top: 0; width: 34px; pointer-events: none; display: none; filter: drop-shadow(0 4px 5px rgba(0,0,0,.4)); }
    #end { position: fixed; z-index: 15; left: 50%; top: 47%; width: 690px; padding: 44px 40px 40px; background: var(--board); color: var(--paper); border-radius: 14px; display: none; box-shadow: 0 40px 80px -20px rgba(30,16,6,.65); }
    #end::before { content: ""; position: absolute; inset: 12px; border: 3px solid var(--paper); border-radius: 7px; }
    #end h1 span { font-size: 70px; } #end h1 strong { font-size: 152px; margin: 8px 0; }
    .slap { z-index: 14; }
    body[data-film="city"] .slap b { font-size: 176px; border-width: 5px; }
  </style>`);
  document.body.insertAdjacentHTML("beforeend", `<div id="line"></div>
  <svg id="hand" viewBox="0 0 24 24"><path d="M5 2l14 11.5-6.2.8 3.6 7-2.9 1.4-3.5-7.1L5 20z" fill="#16130f" stroke="#fbf6ea" stroke-width="1.6" stroke-linejoin="round"/></svg>
  <div id="end"><h1><span>Are you getting</span> <strong>Scammed</strong> <span>on rent?</span></h1></div>`);
  const { sound, diorama } = window.__rent;
  for (const kind of ["rise", "ratchet", "slam", "cash", "tap"]) sound[kind] = (v) => window.__events.push([kind, v ?? 0]);
  const $ = (id) => document.getElementById(id);
  const out = (t) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;
  Object.assign(window, {
    $, out,
    mix: (a, b, t) => a + (b - a) * t,
    ease: (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); },
    say(text, night) { $("line").innerHTML = text ? `<span>${text}</span>` : ""; $("line").className = night ? "night" : ""; window.__said = performance.now(); },
    pop() { const s = $("line").firstChild; if (s) { const t = (performance.now() - window.__said) / 1000; s.style.transform = `translateY(${(1 - out(t * 4)) * 60}px)`; s.style.opacity = Math.min(1, t * 9); } },
    set(ratio, snap) { diorama.setRatio(ratio, snap); diorama.setPage(window.__rent.colorForRatio(ratio)); },
    bigSign(on, text = "Rent scam", color = "#ff4b26") {
      const el = $("slap");
      el.classList.remove("on", "aside");
      if (!on) return;
      $("slapText").textContent = text;
      el.style.setProperty("--letters", text.length);
      document.body.style.setProperty("--tier", color);
      void el.offsetWidth;
      el.classList.add("on");
    },
    frameCity(ins, snap = true) {
      const i = { left: 60, right: 60, top: 40, bottom: 130, ...ins };
      diorama.setInset(i, snap);
      const css = document.documentElement.style;
      css.setProperty("--cx", `${(i.left + innerWidth - i.right) / 2}px`);
      css.setProperty("--cy", "560px");
      css.setProperty("--cw", "1300px");
    },
  });
  $("zip").focus();
  $("zip").blur();
  document.body.dataset.film = "city";
});

const LOOP = { zip: "60611", city: "Chicago", state: "IL", lat: 41.8925, lon: -87.6262 };
const place = async (record, key = "home") => {
  await page.evaluate(([k, r]) => { window.__shown = false; window.__rent.showPlace(k, r).then(() => (window.__shown = true)); }, [key, record]);
  await settle(() => window.__shown);
};

/* ---------- 1. your neighborhood ---------- */
await place(LOOP);
await page.evaluate(() => {
  const d = window.__rent.diorama;
  d.setBills(0);
  window.set(1, true);
  window.frameCity({ bottom: 40, top: 60 });
  d.shot({ az: 0.95, el: 0.3, zoom: 0.62, ease: 50 });
});
await pump(1500);
await page.evaluate(() => { window.__rent.diorama.replayRise(); window.__rent.diorama.shot({ az: 0.62, el: 0.38, zoom: 0.72, ease: 0.7 }); say("This is your neighborhood."); });
await pump(420);
await film("rise", 3, (t) => {
  if (t === 0) { window.__rent.sound.rise(); }
  pop();
});

/* ---------- 2. on your rent ---------- */
await page.evaluate(() => window.__rent.diorama.shot({ az: 0.5, el: 0.36, zoom: 0.98, ease: 0.9 }));
await film("stretch", 5, (t) => {
  if (t === 0) say("This is your neighborhood on your rent.");
  pop();
  const k = ease((t - 0.45) / 2.35);
  if (t < 3) {
    const r = mix(1, 2.3, k);
    set(r);
    const tick = Math.round(k * 34);
    if (tick !== window.lastTick) { window.lastTick = tick; window.__rent.sound.ratchet(r); }
  }
  if (t >= 3 && !window.s2) {
    window.s2 = 1;
    say("");
    bigSign(true);
    window.__rent.sound.slam();
    window.__rent.sound.cash(320);
    window.__rent.diorama.slam();
    window.__rent.diorama.setBills(420, 1, true);
  }
});

/* ---------- 3. the form ---------- */
await page.evaluate(() => {
  bigSign(false);
  document.body.dataset.film = "app";
  document.documentElement.style.setProperty("--cw", "940px");
  window.__rent.diorama.setBills(0);
  window.__rent.diorama.home(60);
  set(1, true);
  window.dispatchEvent(new Event("resize"));
  const box = $("sign").getBoundingClientRect();
  window.panel = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  window.zoomPanel = (k) => { const s = mix(1, 1.4, k); document.body.style.transformOrigin = "0 0"; document.body.style.transform = k ? `translate(${mix(0, 720 - panel.x * 1.4, k)}px, ${mix(0, 405 - panel.y * 1.4 , k)}px) scale(${s})` : ""; document.body.style.height = "810px"; };
  window.type = (id, text) => { const el = $(id); if (document.activeElement !== el) el.focus(); if (el.value.replace(",", "") !== text) { el.value = text; el.dispatchEvent(new Event("input", { bubbles: true })); window.__rent.sound.tap(); } };
  window.point = (id, from, k, dx = 0) => { const b = $(id).getBoundingClientRect(); const h = $("hand"); const s = document.body.style.transform ? 1.4 : 1; h.style.display = k === null ? "none" : "block"; if (k === null) return; const ox = document.body.style.transform ? 720 - panel.x * 1.4 : 0; const oy = document.body.style.transform ? 405 - panel.y * 1.4 : 0; const tx = (b.left + b.width / 2 + dx - ox) / s; const ty = (b.top + b.height * 0.55 - oy) / s; h.style.transform = `translate(${mix(from[0], tx, ease(k))}px, ${mix(from[1], ty, ease(k))}px) scale(${window.down ? 0.86 : 1})`; };
  zoomPanel(1);
});
await pump(1200);
await film("type", 4, (t) => {
  const zip = "60611";
  const rent = "4900";
  if (t > 0.35) type("zip", zip.slice(0, Math.min(5, Math.floor((t - 0.35) / 0.13) + 1)));
  if (t > 1.4) type("rent", rent.slice(0, Math.min(4, Math.floor((t - 1.4) / 0.15) + 1)));
  point("ask", [panel.x + 190, panel.y + 60], null);
  const go = document.querySelector("#ask .go");
  go.id = "go";
  if (t > 2.3) point("go", [panel.x + 190, panel.y + 240], (t - 2.3) / 0.9, 60);
  window.down = t > 3.4 && t < 3.56;
  go.style.transform = down ? "translateY(3px)" : "";
});

/* ---------- 4. the verdict ---------- */
// perform() slams after 0.5 + span + 0.42 seconds; trim the head so it lands on the beat.
await page.evaluate(() => { point("go", [0, 0], null); zoomPanel(0); document.activeElement?.blur(); document.querySelector("#ask .go").click(); });
const span = await page.evaluate(() => 0.92 + 1.5 + Math.min(1.5, Math.abs(window.__rent.state.result.ratio - 0.5) * 1.1));
await pump(Math.max(0, (span - 3) * 1000 - 20));
await film("verdict", 6);

/* ---------- 5. the toy ---------- */
await film("drag", 5, (t) => {
  const s = $("slide");
  const lo = Number(s.min);
  const hi = Number(s.max);
  if (t === 0) { window.fromRatio = Number(s.value); }
  const legs = [[0.5, 1.9, fromRatio, 2.5], [1.9, 3.5, 2.5, 0.62], [3.5, 4.6, 0.62, 1.55]];
  let v = t < 0.5 ? fromRatio : 1.55;
  for (const [a, b, from, to] of legs) if (t >= a && t < b) v = mix(from, to, ease((t - a) / (b - a)));
  window.down = t > 0.4 && t < 4.7;
  if (down && Math.abs(Number(s.value) - v) > 0.004) { s.value = v; s.dispatchEvent(new Event("input", { bubbles: true })); }
  const b = s.getBoundingClientRect();
  const x = b.left + 11 + ((v - lo) / (hi - lo)) * (b.width - 22);
  const k = ease(t / 0.4);
  $("hand").style.display = "block";
  $("hand").style.transform = `translate(${mix(620, x - 2, k)}px, ${mix(560, b.top + 17, k)}px) scale(${down ? 0.86 : 1})`;
});

/* ---------- 6. everywhere ---------- */
await page.evaluate(() => { $("hand").style.display = "none"; document.body.dataset.film = "city"; bigSign(false); });
const stops = [
  { r: { zip: "94123", city: "San Francisco", state: "CA", lat: 37.7999, lon: -122.4342 }, ratio: 1.24, sky: "day", az: 0.9, line: "San Francisco." },
  { r: { zip: "33139", city: "Miami Beach", state: "FL", lat: 25.7873, lon: -80.1564 }, ratio: 0.72, sky: "day", az: 0.4, line: "Miami Beach." },
  { r: { zip: "10014", city: "New York", state: "NY", lat: 40.7339, lon: -74.0054 }, ratio: 1.7, sky: "night", az: 0.55, line: "New York." },
  { r: { zip: "96815", city: "Honolulu", state: "HI", lat: 21.2811, lon: -157.8266 }, ratio: 1.4, sky: "golden", az: 0.8, line: "Honolulu." },
];
for (const [i, s] of stops.entries()) {
  await place(s.r);
  await page.evaluate((s) => {
    const d = window.__rent.diorama;
    d.setSky(s.sky);
    frameCity({ bottom: 70 });
    d.setBills(s.ratio > 1 ? 150 : 110, s.ratio > 1 ? 1 : -1, true);
    set(s.ratio, true);
    d.shot({ az: s.az, el: 0.46, zoom: 0.8, ease: 50 });
  }, s);
  await pump(3600);
  await page.evaluate((s) => { window.__rent.diorama.replayRise(); window.__rent.diorama.shot({ az: s.az - 0.35, el: 0.42, zoom: 0.72, ease: 0.8 }); say(s.line, s.sky === "night"); }, s);
  await pump(900);
  await film(`stop${i}`, 1, () => pop());
}

/* ---------- 7. end card ---------- */
await place(LOOP);
await page.evaluate(() => {
  const d = window.__rent.diorama;
  d.setSky("day");
  say("");
  frameCity({ bottom: 40, top: 40 });
  d.setBills(500, 1, true);
  set(2.2, true);
  d.shot({ az: 0.7, el: 0.44, zoom: 0.74, ease: 50 });
});
await pump(5000);
await page.evaluate(() => { window.__rent.diorama.shot({ az: 0.45, el: 0.42, zoom: 0.8, ease: 0.35 }); });
await film("end", 5, (t) => {
  if (t === 0) { window.__rent.sound.slam(); window.__rent.sound.cash(300); window.__rent.diorama.slam(); }
  const k = Math.min(1, t / 0.16);
  const settleK = Math.exp(-Math.max(0, t - 0.16) * 11) * Math.cos(Math.max(0, t - 0.16) * 26) * 0.05;
  const e = $("end");
  e.style.display = "block";
  e.style.opacity = Math.min(1, k * 3);
  e.style.transform = `translate(-50%, -50%) rotate(-3deg) scale(${mix(2.4, 1, 1 - (1 - k) ** 2) - (k === 1 ? settleK : 0)})`;
  if (t >= 1 && !window.s9) { window.s9 = 1; say("rent-scam.apps.grok.bot"); $("line").style.fontSize = "50px"; }
  pop();
});

ffmpeg.stdin.end();
await ended;
writeFileSync(`${OUT}cues.json`, JSON.stringify({ length: clock, marks, events }));
await browser.close();
