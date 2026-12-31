#!/usr/bin/env python3
"""Membuat lagu instrumental bawaan Chessify (karya sintetis sendiri). Butuh numpy + ffmpeg."""
import subprocess, numpy as np
SR = 32000
freq = lambda n: 440 * 2 ** ((n - 69) / 12)

def note(n, dur, shape="soft", vol=.2):
    t = np.arange(int(SR * dur)) / SR
    p = 2 * np.pi * freq(n) * t
    if shape == "pad":
        w = np.sin(p) + .5 * np.sin(2.003 * p) + .2 * np.sin(3 * p)
        env = np.minimum(1, t / .25) * np.minimum(1, (dur - t) / .3)
    elif shape == "bass":
        w = np.sin(p) + .3 * np.sin(2 * p)
        env = np.minimum(1, t / .01) * np.exp(-t * 2)
    else:
        w = np.sin(p + 1.2 * np.sin(2 * p) * np.exp(-t * 6))
        env = np.minimum(1, t / .005) * np.exp(-t * 3.5)
    return w * env * vol * np.minimum(1, (dur - t) / .02)

def drum(kind, rng):
    t = np.arange(int(SR * .25)) / SR
    if kind == "kick":
        return np.sin(2 * np.pi * (50 * t + 60 * (1 - np.exp(-t * 30)) / 30)) * np.exp(-t * 14) * .55
    n = rng.standard_normal(len(t))
    n = np.diff(n, prepend=0)
    return n * np.exp(-t * (22 if kind == "snare" else 70)) * (.13 if kind == "snare" else .05)

def song(seed, root, minor, bpm, prog, drums, seconds=80):
    rng = np.random.default_rng(seed)
    beat = 60 / bpm
    bar = beat * 4
    bars = int(seconds / bar)
    out = np.zeros(int(SR * (bars * bar + 2)))
    def add(at, sig, gain=1):
        i = int(at * SR)
        out[i:i + len(sig)] += sig[:len(out) - i] * gain
    scale = [0, 2, 3, 5, 7, 8, 10] if minor else [0, 2, 4, 5, 7, 9, 11]
    deg = lambda d: root + scale[d % 7] + 12 * (d // 7)
    motif = [rng.integers(0, 8, 8) for _ in range(2)]
    for b in range(bars):
        d = prog[b % len(prog)]
        chord = [deg(d), deg(d + 2), deg(d + 4), deg(d + 6)]
        t0 = b * bar
        for n in chord:
            add(t0, note(n, bar, "pad", .055))
        for k in (0, 1.5, 2, 3.5):
            add(t0 + k * beat, note(chord[0] - 24, beat * .9, "bass", .25))
        if b >= 2:
            m = motif[(b // 4) % 2]
            for i in range(8):
                if rng.random() < .68:
                    step = chord[int(m[i]) % 4] + 12 if i % 2 == 0 else deg(d + int(m[i])) + 12
                    add(t0 + i * beat / 2, note(step, beat * 1.2, "soft", .13))
        if drums and 4 <= b < bars - 2:
            for k in range(4):
                add(t0 + k * beat, drum("snare" if k % 2 else "kick", rng))
                add(t0 + (k + .5) * beat, drum("hat", rng))
    echo = int(SR * beat * .75)
    out[echo:] += out[:-echo] * .22
    fade = int(SR * 3)
    out[-fade:] *= np.linspace(1, 0, fade)
    return (out / np.max(np.abs(out)) * .85 * 32767).astype(np.int16)

SONGS = [  # judul, root, minor, bpm, progresi, drum
    ("Gambit Senja", 57, True, 78, [0, 5, 2, 6], True),
    ("Langkah Kuda", 60, False, 96, [0, 4, 5, 3], True),
    ("Benteng Malam", 50, True, 70, [0, 3, 6, 2], False),
    ("Rokade Santai", 55, False, 84, [1, 4, 0, 5], True),
    ("Menteri Ungu", 52, True, 108, [0, 6, 5, 6], True),
    ("Pion Pagi", 62, False, 90, [0, 2, 3, 4], True),
    ("Diagonal Biru", 53, False, 66, [3, 2, 1, 0], False),
    ("Skakmat Manis", 59, True, 88, [0, 3, 4, 0], True),
]
for i, (title, *cfg) in enumerate(SONGS):
    pcm = song(i + 1, *cfg)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "s16le", "-ar", str(SR), "-ac", "1", "-i", "-",
                    "-b:a", "80k", "-metadata", f"title={title}", "-metadata", "artist=Chessify",
                    f"music/Chessify - {title}.mp3"], input=pcm.tobytes(), check=True)
    print(title)
