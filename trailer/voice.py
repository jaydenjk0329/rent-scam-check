"""Reads the trailer script with the "In this town Roblox" voice on Fish Audio.

    FISH_API_KEY=... uv run --with soundfile --with numpy trailer/voice.py

Finished takes are kept in trailer/build/takes, so a line is only generated again if its words change.
"""
import hashlib
import json
import os
import pathlib
import subprocess
import urllib.error
import urllib.request

import numpy as np
import soundfile as sf

VOICE = "6eb2ba32c27f4b7fbe149036cc973097"
MODEL = "s2.1-pro-free"
SR = 44100
# start, latest end, line
SCRIPT = [
    (0.12, 2.75, "This is your neighborhood."),
    (3.05, 5.75, "And this is your neighborhood, on your rent."),
    (6.55, 7.95, "Yeah. That's bad."),
    (8.15, 11.75, "So I made a site. You type in your ZIP code, and what you pay every month,"),
    (12.0, 14.55, "and it tells you exactly how cooked you are."),
    (15.5, 18.6, "Ninety-seven out of a hundred. My landlord bought a boat with that."),
    (18.8, 23.0, "You can drag the price, and the whole city stretches. Every one of those bills is a hundred bucks a year."),
    (23.2, 26.6, "And it works for pretty much any ZIP code in America. Even yours."),
    (27.75, 31.2, "So. Are you getting scammed on rent?"),
]

build = pathlib.Path(__file__).parent / "build"
takes = build / "takes"
takes.mkdir(parents=True, exist_ok=True)


def take(text):
    path = takes / f"{hashlib.sha1((VOICE + MODEL + text).encode()).hexdigest()[:12]}.wav"
    if not path.exists():
        body = {"text": text, "reference_id": VOICE, "format": "wav", "sample_rate": SR, "normalize": True, "latency": "normal"}
        req = urllib.request.Request(
            "https://api.fish.audio/v1/tts",
            data=json.dumps(body).encode(),
            headers={"Authorization": f"Bearer {os.environ['FISH_API_KEY'].strip()}", "Content-Type": "application/json", "model": MODEL, "User-Agent": "trailer-voice/1.0"},
        )
        try:
            with urllib.request.urlopen(req, timeout=120) as res:
                path.write_bytes(res.read())
        except urllib.error.HTTPError as err:
            raise SystemExit(f"Fish Audio said {err.code}: {err.read().decode()[:300]}")
    # Decode through ffmpeg: streamed WAV headers carry no length.
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32)
    loud = np.flatnonzero(np.abs(x) > 0.02 * np.abs(x).max())
    return x[max(0, loud[0] - 600) : loud[-1] + 2600]


def faster(x, rate):
    out = subprocess.run(["ffmpeg", "-v", "error", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", "-af", f"atempo={rate:.4f}", "-f", "f32le", "-"], input=x.astype("<f4").tobytes(), capture_output=True, check=True).stdout
    return np.frombuffer(out, np.float32)


track = np.zeros(33 * SR)
cues = []
for start, end, text in SCRIPT:
    x = take(text)
    natural = len(x) / SR
    rate = max(1.0, natural / (end - start))
    if rate > 1:
        x = faster(x, rate)
    x = x * (0.13 / np.sqrt((x[np.abs(x) > 0.02] ** 2).mean()))
    i = int(start * SR)
    track[i : i + len(x)] += x
    cues.append([start, round(start + len(x) / SR, 2)])
    print(f"{start:5.2f}-{start + len(x) / SR:5.2f}  took {natural:.2f}s, x{rate:.2f}  {text}")
sf.write(build / "voice.wav", track, SR)
(build / "voice.json").write_text(json.dumps(cues))
