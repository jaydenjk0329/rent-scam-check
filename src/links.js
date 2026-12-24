import { bedroomIndex, normalizeZip } from "./lookup.js";

/*
 * State lives in the URL fragment, which browsers never send to a server.
 *   #60614-4200-1      your own check, survives a refresh
 *   #vs=60614-4200-1   a challenge from someone else
 */
export function encodeCheck({ zip, rent, br }) {
  return `${zip}-${Math.round(rent)}-${bedroomIndex(br)}`;
}

function decodeCheck(text) {
  const m = /^(\d{5})-(\d{2,6})-([0-3])$/.exec(text || "");
  if (!m || !normalizeZip(m[1])) return null;
  return { zip: m[1], rent: Number(m[2]), br: Number(m[3]) };
}

export function parseLocation({ hash = "", search = "" } = {}) {
  const raw = hash.replace(/^#/, "");
  if (raw.startsWith("vs=")) return { mine: null, friend: decodeCheck(raw.slice(3)) };
  const mine = decodeCheck(raw);
  if (mine) return { mine, friend: null };
  // Links shared before the fragment format.
  const q = new URLSearchParams(search);
  const legacy = decodeCheck(`${q.get("zip")}-${Math.round(Number(q.get("rent")))}-${bedroomIndex(q.get("br") ?? 1)}`);
  return { mine: legacy, friend: null };
}

export function challengeUrl(base, check) {
  const url = new URL(base);
  url.search = "";
  url.hash = `vs=${encodeCheck(check)}`;
  return url.toString();
}

export function tweetText({ result, brLabel, city, bills }) {
  const head = `I pay $${result.rent.toLocaleString("en-US")} for a ${brLabel} in ${city}.\nRent scam score: ${result.score}/100.`;
  if (!bills) return `${head}\n\nPerfectly fair. I'm as surprised as you are. Your turn:`;
  const n = bills.toLocaleString("en-US");
  return result.annual > 0
    ? `${head}\n\nThat's ${n} extra $100 bills a year, straight to my landlord. Beat me:`
    : `${head}\n\nI'm saving ${n} $100 bills a year. Do not tell my landlord. Beat me:`;
}

export function tweetUrl(text, url) {
  const intent = new URL("https://x.com/intent/tweet");
  intent.searchParams.set("text", text);
  intent.searchParams.set("url", url);
  return intent.toString();
}
