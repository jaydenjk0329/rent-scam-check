import { bedroomIndex } from "./lookup.js";

export function austinOffer(data, rent, br) {
  const medians = data.meta.austinMedian;
  const want = bedroomIndex(br);
  let best = 0;
  for (let i = 0; i < medians.length; i++) {
    if (rent >= medians[i] * 0.92) best = i;
  }
  // If the rent cannot clear a studio, still show the studio and the gap.
  const beds = Math.max(best, 0);
  const labels = ["studio", "1BR", "2BR", "3BR+"];
  return {
    city: "Austin",
    label: `${labels[beds]} in core Austin`,
    usd: medians[beds],
    detail: `Median of ZIPs ${data.meta.austinZips.join(", ")}`,
    covers: rent >= medians[0],
    sameBedsUsd: medians[want],
  };
}

function bestTier(tiers, rent) {
  let chosen = tiers[0];
  for (const tier of tiers) {
    if (rent + 1 >= tier.usd) chosen = tier;
  }
  return chosen;
}

export function tokyoOffer(data, rent) {
  const tier = bestTier(data.tokyo, rent);
  return {
    city: "Tokyo",
    label: tier.label,
    usd: tier.usd,
    detail: tier.source,
    covers: rent >= data.tokyo[0].usd,
  };
}

export function parisOffer(data, rent) {
  const tier = bestTier(data.paris, rent);
  return {
    city: "Paris",
    label: tier.label,
    usd: tier.usd,
    detail: `€${tier.eur.toLocaleString("en-US")} · €${tier.eurPerM2}/m² reference rent`,
    covers: rent >= data.paris[0].usd,
  };
}

export function cityOffers(data, rent, br) {
  return {
    tokyo: tokyoOffer(data, rent),
    austin: austinOffer(data, rent, br),
    paris: parisOffer(data, rent),
  };
}

export function purchasingPower(rent, localMedian) {
  if (!localMedian) return 1;
  return Math.max(0.45, Math.min(1.8, rent / localMedian));
}
