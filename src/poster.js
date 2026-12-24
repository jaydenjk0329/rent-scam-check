import { billCount, usd } from "./score.js";

export const POSTER = { w: 1080, h: 1350, inset: { left: 30, right: 30, top: 350, bottom: 270 } };
/** Whatever address the site is running on gets printed on every export. */
const SITE = /^(localhost|127\.|\[)/.test(globalThis.location?.hostname ?? "") ? "" : (globalThis.location?.host ?? "").replace(/^www\./, "");
export const HANDLE = "@hightechnormie";

const SIGN = "#16130f";
const PAPER = "#fbf6ea";
export const NEON = { steal: "#7be07a", fair: "#9fdcf2", taxed: "#ffd43d", atm: "#ff9a3d", scam: "#ff4b26" };

const block = (px) => `900 ${px}px "Archivo Block", "Arial Narrow", sans-serif`;
const text = (px, weight = 600) => `${weight} ${px}px "Archivo Variable", Arial, sans-serif`;
const marker = (px) => `400 ${px}px "Permanent Marker", cursive`;

export async function posterFonts() {
  await Promise.all([block(300), text(30), text(30, 800), marker(60)].map((f) => document.fonts.load(f, "$0123 Aa")));
}

function fitted(ctx, str, make, px, max) {
  let size = px;
  ctx.font = make(size);
  while (ctx.measureText(str).width > max && size > 12) {
    size -= 2;
    ctx.font = make(size);
  }
  return size;
}

/** The slapped-on yard sign, drawn around its own centre. */
export function drawSign(ctx, label, color, cx, cy, maxW, { scale = 1, rot = -0.085 } = {}) {
  const str = label.toUpperCase();
  const px = fitted(ctx, str, block, 190, maxW - 90);
  const w = ctx.measureText(str).width + 90;
  const h = px * 0.74 + 74;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.scale(scale, scale);
  ctx.shadowColor = "rgba(20,14,8,0.42)";
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = SIGN;
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, 12);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.strokeStyle = PAPER;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(-w / 2 + 13, -h / 2 + 13, w - 26, h - 26, 6);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.font = block(px);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(str, 0, px * 0.365);
  ctx.restore();
}

/**
 * One layout for the still card and every frame of the clip.
 * `live` carries what the count-up is showing; the still passes the final result.
 */
export function drawPoster(ctx, city, { check, live, night }) {
  const { w, h } = POSTER;
  const ink = night ? PAPER : SIGN;
  const { result, brLabel, record } = check;
  ctx.drawImage(city, 0, 0, w, h);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = ink;

  ctx.font = text(30, 800);
  ctx.fillText("Rent scam score", 58, 86);
  ctx.font = block(330);
  ctx.fillText(String(live.score), 48, 336);
  const scoreW = ctx.measureText(String(live.score)).width;
  ctx.font = block(76);
  ctx.globalAlpha = 0.62;
  ctx.fillText("/100", 62 + scoreW, 336);
  ctx.globalAlpha = 1;

  const rx = w - 58;
  ctx.textAlign = "right";
  ctx.font = marker(92);
  ctx.fillText(usd(result.rent), rx, 146);
  ctx.font = text(32, 700);
  ctx.fillText(`a month for a ${brLabel}`, rx, 196);
  fitted(ctx, `${record.city}, ${record.state} ${record.zip}`, (p) => text(p, 700), 32, 520);
  ctx.fillText(`${record.city}, ${record.state} ${record.zip}`, rx, 238);
  if (live.landed) {
    ctx.font = text(32, 500);
    ctx.fillText(`Typical there: ${usd(result.typical)}`, rx, 280);
  }

  if (live.sign > 0) {
    const k = live.sign;
    ctx.globalAlpha = Math.min(1, k * 3);
    drawSign(ctx, result.tier.sign, NEON[result.tier.id], w / 2, 1056, 800, { scale: 1 + (1 - k) ** 2 * 1.5 });
    ctx.globalAlpha = 1;
  }

  ctx.fillStyle = SIGN;
  ctx.fillRect(0, h - 150, w, 150);
  ctx.textAlign = "left";
  const n = billCount(result.annual);
  const line = live.landed && n ? `${n.toLocaleString("en-US")} × $100 a year ${result.annual > 0 ? "too much" : "saved"}` : "Are you getting scammed on rent?";
  ctx.fillStyle = PAPER;
  fitted(ctx, line, block, 68, 960);
  ctx.fillText(line, 58, h - 76);
  ctx.font = text(27, 600);
  ctx.fillStyle = NEON.scam;
  ctx.fillText(SITE, 58, h - 32);
  ctx.textAlign = "right";
  ctx.fillStyle = "rgba(251,246,234,0.66)";
  ctx.fillText(HANDLE, rx, h - 32);
}

export function makeCanvas() {
  return Object.assign(document.createElement("canvas"), { width: POSTER.w, height: POSTER.h });
}

export function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
