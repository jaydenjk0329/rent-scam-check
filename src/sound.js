/** Every sound is synthesised here: card stock, a ratchet, a slammed sign, loose cash. */
let ctx = null;
let bus = null;
let noise = null;
let muted = false;
try {
  muted = localStorage.getItem("muted") === "1";
} catch {
  // Private mode: default to sound on.
}

function ready() {
  if (!ctx) {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return false;
    ctx = new Ctor();
    bus = ctx.createGain();
    bus.gain.value = muted ? 0 : 0.8;
    const limit = ctx.createDynamicsCompressor();
    bus.connect(limit).connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") ctx.resume();
  return true;
}

function hiss(at, { dur, freq, q = 1, gain, type = "bandpass", to = freq }) {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(freq, at);
  f.frequency.exponentialRampToValueAtTime(Math.max(30, to), at + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(f).connect(g).connect(bus);
  src.start(at, Math.random() * 0.5, dur + 0.02);
}

function tone(at, { dur, freq, to = freq, gain, type = "sine" }) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(bus);
  o.start(at);
  o.stop(at + dur + 0.02);
}

let lastTick = 0;

export const sound = {
  get muted() {
    return muted;
  },
  setMuted(next) {
    muted = next;
    try {
      localStorage.setItem("muted", next ? "1" : "0");
    } catch {
      // Not remembered, still applied.
    }
    if (ready()) bus.gain.setTargetAtTime(next ? 0 : 0.8, ctx.currentTime, 0.02);
  },
  /** A tap so the audio context starts inside a user gesture. */
  tap() {
    if (!ready()) return;
    hiss(ctx.currentTime, { dur: 0.035, freq: 2400, q: 1.4, gain: 0.25 });
  },
  rise() {
    if (!ctx || !ready()) return;
    const t = ctx.currentTime + 0.05;
    for (let i = 0; i < 46; i++) {
      const k = i / 46;
      const at = t + k * 1.7 + Math.random() * 0.05;
      hiss(at, { dur: 0.05, freq: 700 + k * 1500 + Math.random() * 500, q: 5, gain: 0.32 * (1 - k * 0.6) });
    }
    hiss(t, { dur: 1.1, freq: 260, to: 1500, q: 0.7, gain: 0.1 });
  },
  ratchet(ratio) {
    if (!ctx || !ready()) return;
    const now = ctx.currentTime;
    if (now - lastTick < 0.024) return;
    lastTick = now;
    const f = 180 * 2 ** (ratio * 1.25);
    tone(now, { dur: 0.05, freq: f, to: f * 0.92, gain: 0.13, type: "triangle" });
    hiss(now, { dur: 0.02, freq: 3200, q: 2, gain: 0.12 });
  },
  slam() {
    if (!ctx || !ready()) return;
    const t = ctx.currentTime;
    tone(t, { dur: 0.42, freq: 150, to: 38, gain: 0.95 });
    hiss(t, { dur: 0.13, freq: 1300, to: 260, q: 0.6, gain: 0.85, type: "lowpass" });
    hiss(t + 0.015, { dur: 0.32, freq: 420, q: 1.6, gain: 0.35 });
    hiss(t + 0.13, { dur: 0.07, freq: 900, q: 3, gain: 0.2 });
  },
  cash(count) {
    if (!ctx || !ready() || !count) return;
    const t = ctx.currentTime + 0.1;
    const n = Math.min(60, 8 + Math.round(count / 6));
    for (let i = 0; i < n; i++) {
      const k = i / n;
      hiss(t + k * 2.2 + Math.random() * 0.07, { dur: 0.055, freq: 3000 + Math.random() * 2800, q: 1.1, gain: 0.12 * (1 - k * 0.8) });
    }
  },
  /** Audio track for the saved clip. Follows the same mix, and the mute button. */
  stream() {
    if (!ready()) return null;
    const out = ctx.createMediaStreamDestination();
    bus.connect(out);
    return { track: out.stream.getAudioTracks()[0], stop: () => bus.disconnect(out) };
  },
};
