"""Scores and mixes the trailer. Every sound is synthesised; cues come from the shoot."""
import json
import pathlib
import subprocess
import wave

import numpy as np
from scipy.ndimage import minimum_filter1d
from scipy.signal import fftconvolve, resample_poly

ROOT = pathlib.Path(__file__).parent
BUILD = ROOT / "build"
SR = 48000
cues = json.loads((BUILD / "cues.json").read_text())
LENGTH = cues["length"]
N = int(LENGTH * SR)
rng = np.random.default_rng(7)
music = np.zeros((N, 2))
fx = np.zeros((N, 2))


def put(bus, at, sig, gain=1.0, pan=0.0):
    i = int(at * SR)
    if i >= N or i < 0:
        return
    sig = sig[: N - i] * gain
    bus[i : i + len(sig), 0] += sig * np.cos((pan + 1) * np.pi / 4)
    bus[i : i + len(sig), 1] += sig * np.sin((pan + 1) * np.pi / 4)


def t_(dur):
    return np.arange(int(dur * SR)) / SR


def band(sig, lo, hi):
    f = np.fft.rfft(sig)
    hz = np.fft.rfftfreq(len(sig), 1 / SR)
    f *= 1 / (1 + (lo / np.maximum(hz, 1)) ** 4) / (1 + (hz / hi) ** 4)
    return np.fft.irfft(f, len(sig))


def hiss(dur, lo, hi, decay=5):
    t = t_(dur)
    s = band(rng.standard_normal(len(t)), lo, hi)
    return s / (np.abs(s).max() + 1e-9) * np.exp(-t / dur * decay)


def sweep(f0, f1, dur, decay=5):
    t = t_(dur)
    f = f0 * (f1 / f0) ** (t / dur)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / dur * decay)


def note(n):
    return 440 * 2 ** ((n - 69) / 12)


def pluck(n, dur=0.5):
    """Wooden bar: a fundamental and the fourth-harmonic ping of a marimba."""
    t = t_(dur)
    f = note(n)
    s = np.sin(2 * np.pi * f * t) * np.exp(-t * 7) + 0.42 * np.sin(2 * np.pi * f * 3.93 * t) * np.exp(-t * 24) + 0.12 * np.sin(2 * np.pi * f * 9.5 * t) * np.exp(-t * 60)
    s[:96] *= np.linspace(0, 1, 96)
    return s


def bass(n, dur):
    t = t_(dur)
    f = note(n)
    s = np.tanh(1.8 * (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(4 * np.pi * f * t) + 0.12 * np.sin(6 * np.pi * f * t)))
    env = np.minimum(1, t / 0.006) * np.exp(-t * 2.4) * np.minimum(1, (dur - t) / 0.03)
    return s * env


kick = sweep(165, 44, 0.3, 5) + 0.25 * np.pad(hiss(0.012, 800, 6000), (0, int(0.3 * SR) - int(0.012 * SR)))
clap = sum(np.pad(hiss(0.13, 900, 5200, 6), (round(d * SR), round(0.03 * SR) - round(d * SR))) for d in (0, 0.011, 0.023)) / 2
hat = hiss(0.045, 7000, 15000, 5)
shaker = hiss(0.07, 4500, 11000, 4)

BEAT = 0.5
MINOR = [57, 53, 60, 55]  # Am F C G roots
RIFF = [0, 7, 12, 7, 15, 12, 7, 10]


def chord_at(t, origin):
    return MINOR[int((t - origin) // 2) % 4]


def riff(start, end, origin, gain, step=0.25, up=12):
    for i in range(int(round((end - start) / step))):
        at = start + i * step
        root = chord_at(at + 1e-6, origin)
        third = 3 if root == 57 else 4
        steps = [0, 7, 12, 7, 12 + third, 12, 7, third + 12]
        put(music, at, pluck(root + up + steps[i % 8]), gain * (1.0 if i % 4 == 0 else 0.72), pan=0.35 * np.sin(i * 1.7))


def groove(start, end, origin, full=True):
    for i in range(int(round((end - start) / 0.25))):
        at = start + i * 0.25
        root = chord_at(at + 1e-6, origin) - 24
        if i % 2 == 0:
            put(music, at, kick, 0.75 if i % 4 == 0 else 0.62)
        if i % 4 == 2 and full:
            put(music, at, clap, 0.5)
        put(music, at + 0.125, hat, 0.13, 0.3)
        if i % 2 == 1:
            put(music, at, hat, 0.24, -0.25)
        if i % 8 in (0, 3, 6):
            put(music, at, bass(root + 12, 0.42), 0.42)


def riser(start, end, gain):
    dur = end - start
    t = t_(dur)
    k = t / dur
    noise = band(rng.standard_normal(len(t)), 500, 9000)
    noise /= np.abs(noise).max()
    tone = np.sin(2 * np.pi * np.cumsum(110 * 2 ** (k * 2)) / SR)
    s = (noise * 0.55 + tone * 0.22) * k**2.4
    s[-int(0.05 * SR) :] *= np.linspace(1, 0, int(0.05 * SR))
    put(music, start, s, gain)


def boom(at, gain=1.0):
    t = t_(1.8)
    put(music, at, np.sin(2 * np.pi * np.cumsum(36 + 60 * np.exp(-t * 16)) / SR) * np.exp(-t * 2.6), gain)
    for i, n in enumerate((45, 57, 60, 64, 69)):
        put(music, at, pluck(n, 1.4), 0.3 * gain, (i - 2) * 0.25)


m = cues["marks"]
slams = [c[0] for c in cues["events"] if c[1] == "slam"]
drop1 = slams[0]
drop2 = next(s for s in slams if s > m["verdict"])
end = m["end"]

# One: the city goes up. Two: so does the rent.
riff(0, 3, 0, 0.42)
riff(3, drop1 - 0.5, 0, 0.46)
for i in range(6):
    put(music, i * 0.5, shaker, 0.16)
for i in range(5):
    put(music, 3 + i * 0.5, kick, 0.4 + i * 0.05)
riser(3, drop1 - 0.06, 0.5)
boom(drop1, 0.95)
groove(drop1, m["type"], drop1)
# Three: small and curious while someone types.
riff(m["type"], m["verdict"], m["type"], 0.46, step=0.5)
for i in range(8):
    put(music, m["type"] + i * 0.5, shaker, 0.2, 0.2 * (-1) ** i)
# Four: hold your breath.
for i in range(int((drop2 - m["verdict"]) / 0.25) - 1):
    put(music, m["verdict"] + i * 0.25, kick, 0.26 + 0.03 * i)
riser(m["verdict"], drop2 - 0.4, 0.55)
boom(drop2, 1.0)
groove(drop2, end, drop2)
riff(drop2 + 1, end, drop2, 0.3)
# Five: out.
boom(end, 1.0)
groove(end, end + 3, end, full=True)
riff(end, end + 3, end, 0.32)
boom(end + 3, 0.7)

last_tick = -1
for at, kind, value in cues["events"]:
    if kind == "ratchet":
        if at - last_tick < 0.028:
            continue
        last_tick = at
        f = 180 * 2 ** (value * 1.25)
        put(fx, at, sweep(f, f * 0.92, 0.05) + 0.5 * np.pad(hiss(0.02, 2200, 5000), (0, int(0.05 * SR) - int(0.02 * SR))), 0.17)
    elif kind == "slam":
        big = at in (drop1, drop2, end)
        put(fx, at, sweep(150, 38, 0.42), 0.8 if big else 0.4)
        put(fx, at, hiss(0.13, 60, 1500), 0.7 if big else 0.4)
        put(fx, at + 0.13, hiss(0.07, 600, 1400), 0.22)
    elif kind == "tap":
        put(fx, at, hiss(0.035, 1500, 4200), 0.34, rng.uniform(-0.2, 0.2))
    elif kind == "rise":
        for i in range(46):
            k = i / 46
            hz = 700 + k * 1500 + rng.uniform(0, 500)
            put(fx, at + 0.05 + k * 1.7 + rng.uniform(0, 0.05), hiss(0.05, hz * 0.8, hz * 1.25), 0.26 * (1 - k * 0.6), rng.uniform(-0.7, 0.7))
    elif kind == "cash":
        for i in range(48):
            k = i / 48
            hz = rng.uniform(3000, 5800)
            put(fx, at + 0.1 + k * 2.2 + rng.uniform(0, 0.07), hiss(0.055, hz * 0.7, hz * 1.4), 0.13 * (1 - k * 0.8), rng.uniform(-0.8, 0.8))
for i in range(4):
    at = m[f"stop{i}"]
    put(fx, at, hiss(0.16, 700, 5000, 3), 0.3, (-1) ** i * 0.4)

# Slams duck the music for a moment so they read as the loudest thing in the room.
duck = np.ones(N)
for s in (drop1, drop2, end):
    i = int((s - 0.35) * SR)
    j = int(s * SR)
    duck[i:j] = np.minimum(duck[i:j], np.linspace(1, 0.12, j - i))
mix = music * duck[:, None] * 0.8 + fx * 1.15

# The voice sits in front: everything else dips while it talks.
voice = np.zeros(N)
if (BUILD / "voice.wav").exists():
    with wave.open(str(BUILD / "voice.wav")) as w:
        raw = np.frombuffer(w.readframes(w.getnframes()), "<i2") / 32768
        rate = w.getframerate()
    line = resample_poly(raw, SR // np.gcd(SR, rate), rate // np.gcd(SR, rate))
    line = np.pad(line, (0, max(0, N - len(line))))[:N]
    f = np.fft.rfft(line)
    hz = np.fft.rfftfreq(N, 1 / SR)
    f *= 1 / (1 + (85 / np.maximum(hz, 1)) ** 4) * (1 + 0.12 * np.exp(-(((hz - 3200) / 1500) ** 2)))
    voice = np.fft.irfft(f, N)
    # Level it with slow gain changes only. Driving it into a curve makes it scratchy.
    power = np.sqrt(np.maximum(0, fftconvolve(voice**2, np.hanning(int(0.12 * SR)) / np.hanning(int(0.12 * SR)).sum(), "same")))
    voice = voice * np.clip(0.15 / np.maximum(power, 0.05), 0.5, 1.5) ** 0.5
    voice *= 0.62 / np.abs(voice).max()
    dip = np.ones(N)
    for a, b in json.loads((BUILD / "voice.json").read_text()):
        i, j = int((a - 0.12) * SR), int((b + 0.22) * SR)
        i = max(0, i)
        dip[i:j] = 0.3
    ramp = int(0.1 * SR)
    dip = np.convolve(np.pad(dip, ramp, mode="edge"), np.ones(ramp) / ramp, "same")[ramp:-ramp]
    mix *= dip[:, None]
wet = np.zeros_like(mix)
for delay, g in ((0.031, 0.16), (0.047, 0.12), (0.071, 0.09), (0.103, 0.06)):
    d = int(delay * SR)
    wet[d:, 0] += mix[:-d, 1] * g
    wet[d:, 1] += mix[:-d, 0] * g
mix = np.tanh((mix + wet) * 1.7) * 0.8 + voice[:, None]
fade = int(0.9 * SR)
mix[-fade:] *= np.linspace(1, 0, fade)[:, None] ** 1.5
# Look-ahead limiter: turns the level down around a peak instead of shaving the peak off.
hold = int(0.005 * SR)
need = np.minimum(1, 0.86 / np.maximum(np.abs(mix).max(1), 1e-6))
need = minimum_filter1d(need, 2 * hold + 1)
mix *= np.convolve(np.pad(need, hold, mode="edge"), np.hanning(2 * hold + 1) / np.hanning(2 * hold + 1).sum(), "valid")[:, None]

with wave.open(str(BUILD / "score.wav"), "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((mix * 32767).astype("<i2").tobytes())

out = ROOT / "rent-scam-trailer.mp4"
subprocess.run(
    ["ffmpeg", "-v", "error", "-y", "-i", BUILD / "picture.mp4", "-i", BUILD / "score.wav",
     # Frames arrive as JPEG, which is BT.601; players expect BT.709 at this size.
     "-vf", "scale=in_color_matrix=bt601:out_color_matrix=bt709:in_range=tv:out_range=tv",
     "-c:v", "h264_videotoolbox", "-profile:v", "high", "-b:v", "16M", "-maxrate", "22M", "-bufsize", "32M", "-pix_fmt", "yuv420p",
     "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709",
     "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", "-shortest", out],
    check=True,
)
print(f"{out}  {LENGTH:.1f}s  slams at {', '.join(f'{s:.2f}' for s in (drop1, drop2, end))}")
