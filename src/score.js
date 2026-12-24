export const TIERS = [
  { id: "steal", label: "Absolute steal", sign: "Steal" },
  { id: "fair", label: "Fair rent", sign: "Fair rent" },
  { id: "taxed", label: "Mildly taxed", sign: "Mildly taxed" },
  { id: "atm", label: "Landlord's favorite ATM", sign: "Human ATM" },
  { id: "scam", label: "Certified rent scam", sign: "Rent scam" },
];

const VERDICTS = {
  steal: [
    "Tell no one. Especially not your landlord.",
    "This lease is a clerical error in your favor. Frame it.",
    "You found the one landlord who has never opened Zillow.",
    "Never move. Never get married. Never leave this apartment.",
  ],
  fair: [
    "Boring, legal, and almost suspicious.",
    "You pay the going rate. No heist, no miracle.",
    "Congratulations on the most normal rent in the city.",
    "Your landlord is a regular person. Weird.",
  ],
  taxed: [
    "Not a crime scene. More of a personality surcharge.",
    "You're not being robbed. You're being lightly invoiced.",
    "That's the “recently renovated” tax. They painted a door.",
    "Someone wrote “cozy” in the listing and you paid for it.",
  ],
  atm: [
    "You are funding someone's boat, and they named it after themselves.",
    "This isn't housing. It's a subscription with a shower.",
    "Your landlord says your name fondly at dinner.",
    "The unit is real. The price is a donation.",
  ],
  scam: [
    "Your landlord has a framed photo of you.",
    "The listing was a dare. You took it.",
    "Even the broker felt bad. Briefly.",
    "The mice are paying less and they have the kitchen.",
  ],
};

export function tierForRatio(ratio) {
  if (ratio < 0.9) return TIERS[0];
  if (ratio < 1.08) return TIERS[1];
  if (ratio < 1.25) return TIERS[2];
  if (ratio < 1.55) return TIERS[3];
  return TIERS[4];
}

/** 0 at half the typical rent, 50 at exactly typical, 100 at double. */
export function scoreForRatio(ratio) {
  const raw = ratio <= 1 ? (ratio - 0.5) * 100 : 50 + (ratio - 1) * 50;
  return Math.max(0, Math.min(100, Math.round(raw)));
}

export function scamScore(rent, typical) {
  const base = Math.max(1, Number(typical) || 1);
  const paid = Math.max(0, Number(rent) || 0);
  const ratio = paid / base;
  const delta = Math.round(paid - base);
  return {
    ratio,
    score: scoreForRatio(ratio),
    tier: tierForRatio(ratio),
    delta,
    pct: Math.round((ratio - 1) * 100),
    annual: delta * 12,
    typical: base,
    rent: paid,
  };
}

/** One bill in the air per $100 a year above or below typical. */
export function billCount(annual) {
  return Math.round(Math.abs(annual) / 100);
}

function hashKey(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function verdictFor({ tierId, zip, br }) {
  const list = VERDICTS[tierId] || VERDICTS.fair;
  return list[hashKey(`${tierId}|${zip}|${br}`) % list.length];
}

const STOPS = [
  [0.72, [139, 200, 134]],
  [0.95, [176, 209, 220]],
  [1.03, [176, 209, 220]],
  [1.16, [244, 207, 94]],
  [1.4, [243, 148, 66]],
  [1.62, [236, 80, 48]],
];

/** The page colour is the verdict: green, blue, yellow, orange, red. */
export function colorForRatio(ratio) {
  if (ratio <= STOPS[0][0]) return STOPS[0][1];
  for (let i = 1; i < STOPS.length; i++) {
    const [r1, c1] = STOPS[i];
    if (ratio > r1) continue;
    const [r0, c0] = STOPS[i - 1];
    const t = (ratio - r0) / (r1 - r0);
    return c0.map((v, k) => Math.round(v + (c1[k] - v) * t));
  }
  return STOPS.at(-1)[1];
}

export const usd = (n) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;

export function deltaLine(result) {
  if (Math.abs(result.pct) < 1) return "Bang on the typical rent here";
  return `${usd(result.delta)} a month ${result.delta > 0 ? "over" : "under"} typical`;
}

export function annualLine(result) {
  const n = billCount(result.annual);
  if (!n) return "Nothing extra leaves the block. Not one bill in the air.";
  const bills = `${n.toLocaleString("en-US")} hundred-dollar ${n === 1 ? "bill" : "bills"}`;
  return result.annual > 0
    ? `${usd(result.annual)} a year. That's the ${bills} flying off your block.`
    : `${usd(result.annual)} a year. That's the ${bills} raining on your block.`;
}

export function stretchLine(result) {
  if (Math.abs(result.pct) < 2) return "Buildings at normal height. So is your rent.";
  return result.pct > 0
    ? `Buildings stretched ${result.pct}% taller, because your rent is ${result.pct}% higher.`
    : `Buildings squashed ${-result.pct}%, because your rent is ${-result.pct}% lower.`;
}

/** The same claim, short enough for one line on a phone. */
export function shortStretch(result) {
  if (Math.abs(result.pct) < 2) return "Normal height. So is your rent.";
  return result.pct > 0 ? `${result.pct}% taller, like your rent.` : `${-result.pct}% shorter, like your rent.`;
}
