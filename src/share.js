export function shareUrl({ zip, rent, br }) {
  const url = new URL(window.location.href);
  url.search = "";
  url.searchParams.set("zip", zip);
  url.searchParams.set("rent", String(rent));
  url.searchParams.set("br", String(br));
  return url.toString();
}

export function tweetUrl({ score, city, verdict, url }) {
  const text = `Rent scam score ${score}/100 in ${city}. ${verdict}`;
  const intent = new URL("https://x.com/intent/tweet");
  intent.searchParams.set("text", text);
  intent.searchParams.set("url", url);
  return intent.toString();
}

const W = 1600;
const H = 1200;
const SCALE = 2;
const SERIF = '"Instrument Serif", "Iowan Old Style", Palatino, serif';
const SANS = 'Outfit, "Avenir Next", sans-serif';

const MOODS = {
  day: {
    mat: "#f4f0e7",
    ink: "#1f1c18",
    mute: "#6e665c",
    hair: "rgba(45, 38, 30, 0.12)",
    rule: "rgba(45, 38, 30, 0.16)",
    accent: "#9a6232",
    grain: 18,
    glow: null,
  },
  golden: {
    mat: "#f4e7d4",
    ink: "#241a14",
    mute: "#7a5a42",
    hair: "rgba(92, 58, 32, 0.16)",
    rule: "rgba(92, 58, 32, 0.2)",
    accent: "#b06a32",
    grain: 20,
    glow: "rgba(214, 132, 64, 0.16)",
  },
  night: {
    mat: "#111a2e",
    ink: "#f4efe6",
    mute: "#c4b8a4",
    hair: "rgba(255, 240, 210, 0.14)",
    rule: "rgba(255, 240, 210, 0.18)",
    accent: "#f2c478",
    grain: 14,
    glow: "rgba(242, 196, 120, 0.2)",
  },
};

const TIER_DOT = {
  steal: "#7d9a6a",
  fair: "#c4a15a",
  taxed: "#c4924a",
  atm: "#c46a4a",
  scam: "#c4533a",
};

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

async function ensureShareFonts() {
  const faces = [
    `400 118px ${SERIF}`,
    `italic 400 44px ${SERIF}`,
    `italic 400 32px ${SERIF}`,
    `400 32px ${SERIF}`,
    `400 28px ${SERIF}`,
    `500 13px ${SANS}`,
    `500 15px ${SANS}`,
    `400 18px ${SANS}`,
  ];
  await Promise.all(faces.map((face) => document.fonts.load(face)));
  await document.fonts.ready;
}

function moodFor(time) {
  return MOODS[time] || MOODS.day;
}

function money(n) {
  return `$${Math.round(Number(n) || 0).toLocaleString("en-US")}`;
}

function shortOffer(offer) {
  const city = String(offer?.city || "");
  const label = String(offer?.label || "");
  if (city === "Tokyo") {
    const ldk = label.match(/(\dLDK|studio|1K|1R)/i);
    const hood = label.match(/in ([A-Za-z]+)/);
    if (ldk && hood) return `${ldk[1]} in ${hood[1]}`;
  }
  if (city === "Paris") {
    const size = label.match(/(\d+m²)/);
    const hood = label.match(/in ([^(]+)/);
    if (size && hood) return `${size[1]} in ${hood[1].trim()}`;
  }
  return label;
}

function formatShareDelta(result, brLabel) {
  const sign = result.delta > 0 ? "+" : result.delta < 0 ? "−" : "";
  const abs = Math.abs(result.delta).toLocaleString("en-US");
  const pctSign = result.pct > 0 ? "+" : result.pct < 0 ? "−" : "";
  return `${sign}$${abs}/mo (${pctSign}${Math.abs(result.pct)}%) vs. local ${brLabel} median`;
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function paintGrain(ctx, w, h, alpha) {
  const tile = document.createElement("canvas");
  tile.width = 128;
  tile.height = 128;
  const tctx = tile.getContext("2d");
  const img = tctx.createImageData(128, 128);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = 150 + Math.random() * 70;
    img.data[i] = n;
    img.data[i + 1] = n;
    img.data[i + 2] = n;
    img.data[i + 3] = alpha;
  }
  tctx.putImageData(img, 0, 0);
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = ctx.createPattern(tile, "repeat");
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

function drawCover(ctx, img, x, y, w, h) {
  const scale = Math.max(w / img.width, h / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  const dx = x + (w - dw) / 2;
  const dy = y + (h - dh) / 2;
  ctx.drawImage(img, dx, dy, dw, dh);
}

function wrapLines(ctx, text, maxWidth, maxLines) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
      if (lines.length === maxLines) break;
    } else {
      line = test;
    }
  }
  if (lines.length < maxLines && line) lines.push(line);
  if (lines.length === maxLines) {
    const used = lines.join(" ").split(/\s+/).length;
    if (used < words.length) {
      let last = lines[maxLines - 1];
      while (last && ctx.measureText(`${last}…`).width > maxWidth) {
        last = last.replace(/\s+\S+$/, "");
      }
      lines[maxLines - 1] = `${last}…`;
    }
  }
  return lines;
}

function fitVerdict(ctx, text, maxWidth) {
  for (const size of [34, 32, 30, 28]) {
    ctx.font = `400 ${size}px ${SERIF}`;
    const lines = wrapLines(ctx, text, maxWidth, 3);
    const joined = lines.join(" ");
    if (!joined.endsWith("…") || size === 28) return { size, lines, lineHeight: Math.round(size * 1.22) };
  }
  return { size: 28, lines: wrapLines(ctx, text, maxWidth, 3), lineHeight: 34 };
}

function drawTracked(ctx, text, x, y, tracking) {
  const prev = ctx.letterSpacing;
  ctx.letterSpacing = tracking;
  ctx.fillText(text, x, y);
  ctx.letterSpacing = prev || "0px";
}

export async function renderShareCard({
  snapshot,
  score,
  tier,
  tierId,
  result,
  verdict,
  offers,
  city,
  state,
  zip,
  brLabel,
  rent,
  median,
  time = "day",
}) {
  await ensureShareFonts();
  const mood = moodFor(time);
  const hi = document.createElement("canvas");
  hi.width = W * SCALE;
  hi.height = H * SCALE;
  const ctx = hi.getContext("2d");
  ctx.scale(SCALE, SCALE);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  ctx.fillStyle = mood.mat;
  ctx.fillRect(0, 0, W, H);
  paintGrain(ctx, W, H, mood.grain);

  if (mood.glow) {
    const glow = ctx.createRadialGradient(W / 2, 430, 40, W / 2, 430, 620);
    glow.addColorStop(0, mood.glow);
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, 820);
  }

  ctx.strokeStyle = mood.hair;
  ctx.lineWidth = 1;
  ctx.strokeRect(18.5, 18.5, W - 37, H - 37);

  const headerY = 62;
  ctx.fillStyle = mood.mute;
  ctx.font = `500 13px ${SANS}`;
  ctx.textBaseline = "alphabetic";
  const leftHead = `/ ZIP RENT CHECK  ·  ${String(city).toUpperCase()}, ${state} ${zip}  ·  ${String(brLabel).toUpperCase()}  ·  ${money(rent)}/MO`;
  drawTracked(ctx, leftHead, 56, headerY, "0.16em");
  const stamp = `MEDIAN ${money(median)}/MO`;
  ctx.letterSpacing = "0.16em";
  const stampW = ctx.measureText(stamp).width;
  ctx.fillText(stamp, W - 56 - stampW, headerY);
  ctx.letterSpacing = "0px";

  const heroX = 56;
  const heroY = 96;
  const heroW = W - 112;
  const heroH = 640;
  const img = await loadImage(snapshot);

  ctx.save();
  ctx.shadowColor = time === "night" ? "rgba(0, 0, 0, 0.38)" : "rgba(45, 38, 30, 0.16)";
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  roundRect(ctx, heroX, heroY, heroW, heroH, 18);
  ctx.fillStyle = mood.mat;
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRect(ctx, heroX, heroY, heroW, heroH, 18);
  ctx.clip();
  drawCover(ctx, img, heroX, heroY, heroW, heroH);
  ctx.restore();

  ctx.strokeStyle = mood.hair;
  ctx.lineWidth = 1;
  roundRect(ctx, heroX + 0.5, heroY + 0.5, heroW - 1, heroH - 1, 18);
  ctx.stroke();

  const placardTop = 768;
  ctx.strokeStyle = mood.rule;
  ctx.beginPath();
  ctx.moveTo(56, placardTop);
  ctx.lineTo(W - 56, placardTop);
  ctx.stroke();

  const leftX = 56;
  const splitX = 628;
  const rightX = 660;
  const rightW = W - 56 - rightX;

  ctx.fillStyle = mood.ink;
  ctx.font = `400 118px ${SERIF}`;
  const scoreText = String(score);
  ctx.fillText(scoreText, leftX, 900);
  const scoreW = ctx.measureText(scoreText).width;
  ctx.fillStyle = mood.mute;
  ctx.font = `italic 400 44px ${SERIF}`;
  ctx.fillText("/100", leftX + scoreW + 10, 888);

  const dot = TIER_DOT[tierId] || mood.accent;
  ctx.fillStyle = dot;
  ctx.beginPath();
  ctx.arc(leftX + 7, 938, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = mood.ink;
  ctx.font = `italic 400 30px ${SERIF}`;
  ctx.fillText(tier, leftX + 22, 946);

  ctx.fillStyle = mood.mute;
  ctx.font = `400 18px ${SANS}`;
  ctx.fillText(formatShareDelta(result, brLabel), leftX, 986);

  ctx.strokeStyle = mood.rule;
  ctx.beginPath();
  ctx.moveTo(splitX + 0.5, 800);
  ctx.lineTo(splitX + 0.5, 1076);
  ctx.stroke();

  ctx.fillStyle = mood.mute;
  ctx.font = `500 13px ${SANS}`;
  drawTracked(ctx, "/ VERDICT", rightX, 812, "0.16em");

  ctx.fillStyle = mood.ink;
  const fitted = fitVerdict(ctx, verdict, rightW);
  ctx.font = `400 ${fitted.size}px ${SERIF}`;
  fitted.lines.forEach((line, i) => {
    ctx.fillText(line, rightX, 856 + i * fitted.lineHeight);
  });

  const swapTop = 968;
  ctx.strokeStyle = mood.rule;
  ctx.beginPath();
  ctx.moveTo(rightX, swapTop);
  ctx.lineTo(W - 56, swapTop);
  ctx.stroke();

  const cols = [offers.tokyo, offers.austin, offers.paris];
  const colW = rightW / 3;
  cols.forEach((offer, i) => {
    const x = rightX + i * colW;
    if (i > 0) {
      ctx.strokeStyle = mood.rule;
      ctx.beginPath();
      ctx.moveTo(x + 0.5, swapTop + 16);
      ctx.lineTo(x + 0.5, 1072);
      ctx.stroke();
    }
    ctx.fillStyle = mood.mute;
    ctx.font = `500 12px ${SANS}`;
    drawTracked(ctx, String(offer.city).toUpperCase(), x + (i ? 16 : 0), 998, "0.16em");
    ctx.fillStyle = mood.ink;
    ctx.font = `400 22px ${SERIF}`;
    const label = shortOffer(offer);
    const max = colW - (i ? 28 : 16);
    const lines = wrapLines(ctx, label, max, 2);
    lines.forEach((line, li) => ctx.fillText(line, x + (i ? 16 : 0), 1030 + li * 26));
  });

  ctx.strokeStyle = mood.rule;
  ctx.beginPath();
  ctx.moveTo(56, 1108);
  ctx.lineTo(W - 56, 1108);
  ctx.stroke();

  ctx.fillStyle = mood.mute;
  ctx.font = `500 13px ${SANS}`;
  drawTracked(ctx, "rent-scam.apps.grok.bot", 56, 1154, "0.14em");
  const mark = "✦  @hightechnormie";
  ctx.letterSpacing = "0.12em";
  const markW = ctx.measureText(mark).width;
  ctx.fillStyle = time === "night" ? mood.accent : mood.mute;
  ctx.fillText(mark, W - 56 - markW, 1154);
  ctx.letterSpacing = "0px";

  const out = document.createElement("canvas");
  out.width = W;
  out.height = H;
  const octx = out.getContext("2d");
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = "high";
  octx.drawImage(hi, 0, 0, W, H);
  return out.toDataURL("image/png");
}

export function downloadPng(dataUrl, filename) {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  a.click();
}
