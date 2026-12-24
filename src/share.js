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

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export async function renderShareCard({ snapshot, score, tier, delta, verdict, offers, place }) {
  const W = 1200;
  const H = 1500;
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  ctx.fillStyle = "#070b16";
  ctx.fillRect(0, 0, W, H);

  const img = await loadImage(snapshot);
  const crop = Math.min(img.width, img.height) * 0.78;
  const sx = (img.width - crop) / 2;
  const sy = (img.height - crop) / 2 - img.height * 0.02;
  ctx.drawImage(img, sx, Math.max(0, sy), crop, crop, 0, 0, W, 760);

  const fade = ctx.createLinearGradient(0, 620, 0, 780);
  fade.addColorStop(0, "rgba(7,11,22,0)");
  fade.addColorStop(1, "#070b16");
  ctx.fillStyle = fade;
  ctx.fillRect(0, 620, W, 160);

  ctx.fillStyle = "#f0c27a";
  ctx.font = "600 18px Outfit, sans-serif";
  ctx.fillText("ARE YOU GETTING SCAMMED ON RENT?", 56, 820);

  ctx.fillStyle = "#f6f1e8";
  ctx.font = "560 92px Fraunces, Palatino, serif";
  ctx.fillText(String(score), 56, 920);
  ctx.fillStyle = "#c9c0b2";
  ctx.font = "500 28px Outfit, sans-serif";
  ctx.fillText("/ 100", 210, 908);

  ctx.fillStyle = "#f6f1e8";
  ctx.font = "560 40px Fraunces, Palatino, serif";
  ctx.fillText(tier, 56, 978);
  ctx.fillStyle = "#c9c0b2";
  ctx.font = "400 22px Outfit, sans-serif";
  ctx.fillText(place, 56, 1014);
  ctx.fillText(delta, 56, 1046);

  const cols = [offers.tokyo, offers.austin, offers.paris];
  cols.forEach((offer, i) => {
    const x = 56 + i * 370;
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    roundRect(ctx, x, 1080, 346, 150, 18);
    ctx.fill();
    ctx.fillStyle = "#f0c27a";
    ctx.font = "600 16px Outfit, sans-serif";
    ctx.fillText(offer.city.toUpperCase(), x + 18, 1112);
    ctx.fillStyle = "#f6f1e8";
    ctx.font = "560 24px Fraunces, Palatino, serif";
    wrapText(ctx, offer.label, x + 18, 1148, 310, 28);
    ctx.fillStyle = "#c9c0b2";
    ctx.font = "400 16px Outfit, sans-serif";
    ctx.fillText(`about $${offer.usd.toLocaleString("en-US")}/mo there`, x + 18, 1204);
  });

  ctx.fillStyle = "#f6f1e8";
  ctx.font = "560 28px Fraunces, Palatino, serif";
  wrapText(ctx, verdict, 56, 1288, 1080, 34);

  ctx.fillStyle = "#8d867c";
  ctx.font = "400 14px Outfit, sans-serif";
  ctx.fillText("HUD FY2027 SAFMR · Zillow ZORI · Tokyo Kantei · At Home · Aonissin · Paris OLAP 2026", 56, 1458);
  ctx.fillStyle = "rgba(246,241,232,0.8)";
  ctx.font = "500 18px Outfit, sans-serif";
  ctx.fillText("@hightechnormie", 980, 1458);

  return canvas.toDataURL("image/png");
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
  const words = String(text).split(" ");
  let line = "";
  let yy = y;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, yy);
      line = word;
      yy += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, yy);
}

export function downloadPng(dataUrl, filename) {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  a.click();
}
