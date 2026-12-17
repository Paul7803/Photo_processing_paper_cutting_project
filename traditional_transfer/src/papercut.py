"""Single-colour paper cuts from tone masses and reversible engraving lines."""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np

if __package__:
    from .vectorize_papercut import clean_specks_and_holes, svg_from_field
else:
    from vectorize_papercut import clean_specks_and_holes, svg_from_field


def load_bgr(path: Path) -> np.ndarray:
    """Read grayscale, RGB or RGBA, including paths outside the system code page."""
    raw = np.fromfile(path, np.uint8)
    im = cv2.imdecode(raw, cv2.IMREAD_UNCHANGED) if raw.size else None
    if im is None:
        raise ValueError(f"Cannot decode {path}")
    if im.dtype == np.uint16:
        im = (im // 257).astype(np.uint8)
    if im.dtype != np.uint8:
        raise ValueError(f"Unsupported pixel type {im.dtype}")
    if im.ndim == 2:
        return cv2.cvtColor(im, cv2.COLOR_GRAY2BGR)
    if im.shape[2] == 4:
        alpha = im[:, :, 3:4].astype(np.float32) / 255
        return np.rint(255 + (im[:, :, :3].astype(np.float32) - 255) * alpha).astype(np.uint8)
    return im


def _disk(radius):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * round(radius) + 1,) * 2)


def _blur(a, sigma):
    return cv2.GaussianBlur(a, (0, 0), sigma)


def _foreground(lab, unit):
    """Flood the paper or sky up to a colour edge. Leave busy borders unsegmented."""
    h, w = lab.shape[:2]
    soft = _blur(lab, 1.4 * unit)
    border = np.vstack((soft[0], soft[:h // 2, 0], soft[:h // 2, -1]))
    background = np.median(border, axis=0)
    spread = np.median(np.linalg.norm(border - background, axis=1))
    if spread > 20:
        return np.full((h, w), 255, np.uint8)

    disk = _disk(2 * unit)
    distance = np.linalg.norm(soft - background, axis=2)
    grad = cv2.morphologyEx(soft, cv2.MORPH_GRADIENT, disk)
    gentle = np.linalg.norm(grad, axis=2) < 16
    # Ignore sub-quantisation noise on flat borders. A varied sky can drift
    # further in colour, provided it remains locally smooth.
    paper = (distance < 12) | (gentle & (distance < 24 * max(1, spread)))

    count, labels = cv2.connectedComponents(paper.astype(np.uint8), connectivity=4)
    exterior = np.zeros(count, bool)
    exterior[np.concatenate((labels[0], labels[:h // 2, 0], labels[:h // 2, -1]))] = True
    exterior[0] = False
    fg = cv2.morphologyEx(np.uint8(~exterior[labels]), cv2.MORPH_CLOSE, disk)
    _, labels, stats, _ = cv2.connectedComponentsWithStats(fg)
    keep = stats[:, cv2.CC_STAT_AREA] >= 0.001 * h * w
    keep[0] = False
    return np.uint8(keep[labels]) * 255


def _tone(light, inside, unit):
    # Self-guided smoothing: average flat paper, retain high-variance boundaries.
    mean = _blur(light, 3 * unit)
    variance = _blur(light * light, 3 * unit) - mean * mean
    weight = variance / (variance + 30**2)
    base = _blur(weight, 3 * unit) * light + _blur((1 - weight) * mean, 3 * unit)

    # Use the interior only. A light halo around a silhouette skews global Otsu.
    values = base[inside]
    threshold = 127.5
    if values.size and values.std() > 2:
        threshold = cv2.threshold(values.astype(np.uint8), 0, 255, cv2.THRESH_OTSU)[0] + 0.5
    local = _blur(base, 10 * unit) - base
    return np.clip(threshold - base, -60, 60) + 1.4 * local > 0


def _engrave(lab, inside, unit):
    light = lab[:, :, 0]
    solid = _tone(light, inside, unit)
    # Narrow ridges and valleys give a single stroke. Colour edges also reveal
    # contours between two surfaces of the same luminance.
    tool = _disk(4 * unit)
    ridges = cv2.morphologyEx(light, cv2.MORPH_TOPHAT, tool)
    valleys = cv2.morphologyEx(light, cv2.MORPH_BLACKHAT, tool)
    soft = _blur(lab, 0.65 * unit)
    dx = cv2.Scharr(soft, -1, 1, 0)
    dy = cv2.Scharr(soft, -1, 0, 1)
    edge = np.sqrt(np.sum(dx * dx + dy * dy, axis=2)) * (unit / 32)

    # Reserve the boundary of each mass. Cut into red, retain ribs in white.
    margin = _disk(3 * unit)
    interior = cv2.erode(np.uint8(solid), margin) != 0
    negative = cv2.erode(np.uint8(~solid), margin) != 0
    stroke = np.maximum(valleys, edge) > 14
    solid[interior & (stroke | (ridges > 14))] = False
    solid[negative & stroke] = True
    return solid


def _crescents(level, unit):
    """Taper short parallel cuts where the boundary turns away from the light."""
    radius = 9 * unit
    ink = np.uint8(level > 0) * 255
    depth = (cv2.distanceTransform(ink, cv2.DIST_L2, 5)
             + cv2.distanceTransform(255 - ink, cv2.DIST_L2, 5))
    smooth = _blur(depth, radius)
    dx = cv2.Scharr(smooth, -1, 1, 0, scale=1 / 32)
    dy = cv2.Scharr(smooth, -1, 0, 1, scale=1 / 32)
    width = radius * (0.6 * dx + 0.8 * dy - 0.5)
    band = width - np.abs(_blur(depth, 0.7 * radius) - 1.5 * radius)

    # Keep all marks inside the silhouette, including its enclosed white spaces.
    count, labels = cv2.connectedComponents(255 - ink, connectivity=4)
    exterior = np.zeros(count, bool)
    exterior[np.r_[labels[0], labels[-1], labels[:, 0], labels[:, -1]]] = True
    exterior[0] = False
    zone = (depth > radius / 2) & ~exterior[labels]
    # Signed intersection with the complement of the band on either side.
    level[zone] = np.where(ink[zone] != 0, -band[zone], band[zone])


def paper_field(bgr: np.ndarray, *, crescents: bool = True) -> np.ndarray:
    """Positive on retained paper. Keep subpixel information until SVG tracing."""
    h, w = bgr.shape[:2]
    unit = max(0.6, min(h, w) / 500)
    # OpenCV releases the GIL. Foreground and colour smoothing share only the input.
    with ThreadPoolExecutor(max_workers=1) as pool:
        filtered = pool.submit(cv2.edgePreservingFilter, bgr, flags=1, sigma_s=18 * unit, sigma_r=0.30)
        fg = _foreground(cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32), unit)
        inside = cv2.erode(fg, _disk(5 * unit)) != 0
        smooth = filtered.result()
    solid = _engrave(cv2.cvtColor(smooth, cv2.COLOR_BGR2LAB).astype(np.float32), inside, unit)
    # Only the silhouette gets a rim. Cropping the photo leaves no artificial frame.
    red = (fg != 0) & (~inside | solid)
    # The slope of a blurred step at its midpoint is 1 / (sigma * sqrt(2*pi)).
    level = (_blur(red.astype(np.float32), 1.4 * unit) - 0.38) * (3.5 * unit)
    if crescents and level.min() < 0 < level.max():
        _crescents(level, unit)
    cleaned, _, _ = clean_specks_and_holes(np.uint8(level > 0) * 255, 0.00016, 0.00009)
    # The mask sets the sign. Keep the zero crossing away from pixel centres.
    return np.copysign(np.clip(np.abs(level), 0.2, 1), cleaned.astype(np.float32) - 127)


def paper_mask(bgr: np.ndarray, *, crescents: bool = True) -> np.ndarray:
    """Return the binary draft at input resolution. 255 means paper retained."""
    return np.uint8(paper_field(bgr, crescents=crescents) > 0) * 255


def convert(source: Path, destination: Path, *, crescents=True, transparent=False) -> None:
    if destination.suffix.lower() != ".svg" or source.resolve() == destination.resolve():
        raise ValueError("Choose a separate .svg output file")
    field = paper_field(load_bgr(source), crescents=crescents)
    svg = svg_from_field(field, transparent=transparent)
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(svg, encoding="utf-8", newline="\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--plain", action="store_true", help="omit decorative crescent cuts")
    parser.add_argument("--transparent", action="store_true", help="omit the paper background")
    args = parser.parse_args()
    convert(args.source, args.destination, crescents=not args.plain, transparent=args.transparent)
