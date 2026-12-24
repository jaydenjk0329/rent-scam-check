export const TIERS = [
  { id: "steal", label: "Steal", minRatio: 0, maxRatio: 0.9 },
  { id: "fair", label: "Fair Market", minRatio: 0.9, maxRatio: 1.08 },
  { id: "taxed", label: "Mildly Taxed", minRatio: 1.08, maxRatio: 1.25 },
  { id: "atm", label: "Landlord's Favorite ATM", minRatio: 1.25, maxRatio: 1.55 },
  { id: "scam", label: "Certified Rent Scam", minRatio: 1.55, maxRatio: Infinity },
];

const VERDICTS = {
  steal: [
    "This lease is a clerical error in your favor. Frame it.",
    "You found the one landlord who has not opened Zillow.",
    "Steal. The neighborhood group chat will not believe the number.",
    "Under market, under drama. Enjoy it quietly.",
  ],
  fair: [
    "Fair market. Boring, legal, and almost suspicious.",
    "You are paying the going rate. No heist, no miracle.",
    "The comps shrugged. So should you.",
    "Market rent. The rare listing that matches the spreadsheet.",
  ],
  taxed: [
    "Mildly taxed. Not a crime scene, just a personality surcharge.",
    "Close to fair, plus a fee for the privilege of asking.",
    "The apartment is fine. The markup has a point of view.",
    "You are not being robbed. You are being lightly invoiced.",
  ],
  atm: [
    "Landlord's favorite ATM. Insert lease, dispense rent.",
    "This is not housing. This is a subscription with a view.",
    "The unit is real. The price is a recurring donation.",
    "You are funding someone's boat payment with impressive consistency.",
  ],
  scam: [
    "Certified rent scam. The ZIP code would like a word.",
    "This rent needs a lawyer, a spreadsheet, and a group chat.",
    "Quote-tweet this: the listing is priced like a dare.",
    "Certified. If the walls could talk, they would ask for a discount.",
  ],
};

export function tierForRatio(ratio) {
  if (ratio < 0.9) return TIERS[0];
  if (ratio < 1.08) return TIERS[1];
  if (ratio < 1.25) return TIERS[2];
  if (ratio < 1.55) return TIERS[3];
  return TIERS[4];
}

export function scamScore(rent, median) {
  const safeMedian = Math.max(1, Number(median) || 1);
  const safeRent = Math.max(0, Number(rent) || 0);
  const ratio = safeRent / safeMedian;
  const raw = ((ratio - 0.5) / 1.5) * 100;
  const score = Math.max(0, Math.min(100, Math.round(raw)));
  const tier = tierForRatio(ratio);
  const delta = Math.round(safeRent - safeMedian);
  const pct = Math.round((ratio - 1) * 100);
  const annual = delta * 12;
  return { ratio, score, tier, delta, pct, annual, median: safeMedian, rent: safeRent };
}

function hashKey(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function verdictFor({ tierId, zip, rent, br, city }) {
  const list = VERDICTS[tierId] || VERDICTS.fair;
  const idx = hashKey(`${tierId}|${zip}|${rent}|${br}|${city}`) % list.length;
  const line = list[idx];
  if (tierId === "scam" && city) {
    return `${line} ${city} rent has left the chat.`;
  }
  if (tierId === "steal" && br === 0) {
    return `${line} A studio, priced like a rumor.`;
  }
  return line;
}

export function formatDelta(result, place, brLabel) {
  const sign = result.delta > 0 ? "+" : result.delta < 0 ? "−" : "";
  const abs = Math.abs(result.delta).toLocaleString("en-US");
  const pctSign = result.pct > 0 ? "+" : result.pct < 0 ? "−" : "";
  const pctAbs = Math.abs(result.pct);
  return `${sign}$${abs}/mo (${pctSign}${pctAbs}%) vs. ${place} ${brLabel} median`;
}

export function formatAnnual(result) {
  const abs = Math.abs(result.annual).toLocaleString("en-US");
  if (result.annual > 0) return `$${abs}/yr over the local median`;
  if (result.annual < 0) return `$${abs}/yr under the local median`;
  return "Even with the local median";
}
