#!/usr/bin/env python3
"""Render the README demo GIF from the live page.

Every frame is a headless-Chrome screenshot of the real page at ?seed=1&tr=32&t=..
(plus &kick=1e-3 for the last act), so every pixel and number in the GIF is a
deterministic state of the simulation. Needs Google Chrome and Pillow.
Adapted from builds/uv-catastrophe/scripts/make_gif.py.

    python3 scripts/make_gif.py --base http://localhost:8080/loschmidts-button/ --out demo.gif
"""

import argparse
import os
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor

from PIL import Image

CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
WINDOW = (1280, 1080)
OUT_WIDTH = 960
STEP_MS = 110
SEED = 1
T_R = 32.0
KICK = "1e-3"
GRID = 0.25  # the page's snapshot grid


def ease(t: float) -> float:
    """Cubic ease-in-out on [0, 1]."""
    return 4 * t**3 if t < 0.5 else 1 - (-2 * t + 2) ** 3 / 2


def ramp(a: float, b: float, n: int) -> list[float]:
    """n eased times from a to b, snapped to the snapshot grid."""
    return [round((a + (b - a) * ease(i / (n - 1))) / GRID) * GRID for i in range(n)]


def sequence() -> list[tuple[str, int]]:
    """(query, duration ms) per frame: spread, un-mix home, then the nudged reversal."""
    frames: list[tuple[str, int]] = []
    q = lambda t, kick=None: f"seed={SEED}&tr={T_R:g}&t={t:g}" + (f"&kick={kick}" if kick else "")

    # Act 1: the blob spreads and S climbs to its plateau.
    for i, t in enumerate(ramp(0, T_R, 18)):
        frames.append((q(t), 700 if i == 0 else STEP_MS))
    frames[-1] = (frames[-1][0], 800)
    # Act 2: Reverse. S runs down its mirror image and the lattice re-forms.
    for t in ramp(T_R, 2 * T_R, 19)[1:]:
        frames.append((q(t), STEP_MS))
    frames[-1] = (frames[-1][0], 1500)
    # Act 3: the same reversal with a 1e-3 sigma nudge: it never comes home.
    for t in ramp(T_R, 2 * T_R, 19):
        frames.append((q(t, KICK), STEP_MS))
    frames[-1] = (frames[-1][0], 1900)
    return frames


def shoot(args: tuple[int, str, str, str]) -> str:
    i, base, outdir, query = args
    path = os.path.join(outdir, f"f{i:03d}.png")
    with tempfile.TemporaryDirectory() as profile:
        subprocess.run(
            [
                CHROME,
                "--headless=new",
                "--disable-gpu",
                "--hide-scrollbars",
                "--no-first-run",
                "--no-default-browser-check",
                f"--user-data-dir={profile}",
                f"--window-size={WINDOW[0]},{WINDOW[1]}",
                "--force-device-scale-factor=1",
                "--blink-settings=preferredColorScheme=1",  # light
                "--virtual-time-budget=4000",
                f"--screenshot={path}",
                f"{base}?{query}",
            ],
            check=True,
            capture_output=True,
            timeout=60,
        )
    return path


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True, help="page URL without query, e.g. http://localhost:8080/loschmidts-button/")
    ap.add_argument("--out", required=True)
    ap.add_argument("--workers", type=int, default=4)
    a = ap.parse_args()

    seq = sequence()
    with tempfile.TemporaryDirectory() as outdir:
        jobs = [(i, a.base, outdir, query) for i, (query, _) in enumerate(seq)]
        with ThreadPoolExecutor(a.workers) as pool:
            paths = list(pool.map(shoot, jobs))

        frames = []
        for p in paths:
            im = Image.open(p).convert("RGB")
            h = round(im.height * OUT_WIDTH / im.width)
            frames.append(im.resize((OUT_WIDTH, h), Image.LANCZOS))

    # One shared palette from a strip of sampled frames, no dithering (flat UI colours).
    picks = frames[:: max(1, len(frames) // 8)]
    strip = Image.new("RGB", (OUT_WIDTH, frames[0].height * len(picks)))
    for k, im in enumerate(picks):
        strip.paste(im, (0, k * im.height))
    palette = strip.quantize(colors=255, method=Image.Quantize.MEDIANCUT)
    pal_frames = [im.quantize(palette=palette, dither=Image.Dither.NONE) for im in frames]

    pal_frames[0].save(
        a.out,
        save_all=True,
        append_images=pal_frames[1:],
        duration=[d for _, d in seq],
        loop=0,
        optimize=True,
    )
    total = sum(d for _, d in seq) / 1000
    size = os.path.getsize(a.out) / 1e6
    print(f"{len(seq)} frames, {total:.1f} s, {OUT_WIDTH}x{frames[0].height}, {size:.2f} MB -> {a.out}")


if __name__ == "__main__":
    main()
