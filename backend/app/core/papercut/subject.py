"""Edge-seeded foreground extraction for photo drafts. All masks here are 0/1."""
from dataclasses import dataclass

import cv2
import numpy as np

from ...config import CANVAS_SIZE
from ...schemas import PhotoGuide


def disk(radius: int):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * radius + 1,) * 2)


def blur(image, sigma):
    return cv2.GaussianBlur(image, (0, 0), sigma)


def smooth(mask, sigma, threshold=.5):
    return np.uint8(blur(mask.astype(np.float32), sigma) > threshold)


def gradient(bgr):
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
    lab = blur(lab, 1.4)
    dx = cv2.Scharr(lab, -1, 1, 0, scale=1/32)
    dy = cv2.Scharr(lab, -1, 0, 1, scale=1/32)
    return np.sqrt(np.sum(dx * dx + dy * dy, axis=2))


def _main_region(mask, selected=None):
    """Keep the large central subject and any components explicitly selected."""
    count, labels, stats, centers = cv2.connectedComponentsWithStats(mask, connectivity=8)
    if count == 1:
        return mask
    h, w = mask.shape
    distance2 = np.sum((centers[1:] / [w, h] - .5) ** 2, axis=1)
    scores = stats[1:, cv2.CC_STAT_AREA] * np.exp(-3 * distance2)
    keep = np.zeros(count, np.uint8)
    if selected is not None:
        keep[labels[selected]] = 1
    keep[0] = 0
    if not keep.any():
        keep[1 + np.argmax(scores)] = 1
    return keep[labels]


def _seed(bgr, architecture):
    # Close short interruptions. If a branch runs out of the image, close its
    # cross-section on that border before flooding the external background.
    edges = np.uint8(gradient(bgr) > (6.5 if architecture else 3.5))
    edges = cv2.morphologyEx(edges, cv2.MORPH_CLOSE, disk(6))
    for side in (edges[0], edges[-1], edges[:, 0], edges[:, -1]):
        indices = np.flatnonzero(side)
        if len(indices) > 1 and indices[-1] - indices[0] < .68 * len(side):
            side[indices[0]:indices[-1]] = 1
    padded = np.pad(edges, 1)
    cv2.floodFill(padded, None, (0, 0), 2, flags=4)
    return _main_region(np.uint8(padded[1:-1, 1:-1] != 2))


def _pixels(guides, w, h):
    return [(round(g.x * (w - 1)), round(g.y * (h - 1)), g.kind) for g in guides]


def segment(bgr, architecture, guides, extraction="auto"):
    h, w = bgr.shape[:2]
    if extraction == "whole":
        return np.ones((h, w), np.uint8)
    seed = _seed(bgr, architecture)
    rectangle = extraction == "center" or (not architecture and seed.mean() > .595)
    if not rectangle and seed.mean() < .002 and not guides:
        return seed
    # Solve the cut at a bounded resolution. A wider search band lets a
    # smooth breast or tail extend beyond the strong edges of the plumage.
    scale = (380 if rectangle else 440) / max(w, h)
    size = (max(1, round(w * scale)), max(1, round(h * scale)))
    small = cv2.resize(bgr, size, interpolation=cv2.INTER_AREA)
    mask = np.uint8(cv2.resize(seed * 255, size, interpolation=cv2.INTER_AREA) > 127)
    radius = 18 if architecture else 34
    labels = np.where(mask, cv2.GC_PR_FGD, cv2.GC_PR_BGD).astype(np.uint8)
    labels[cv2.erode(mask, disk(9)) > 0] = cv2.GC_FGD
    labels[cv2.dilate(mask, disk(radius)) == 0] = cv2.GC_BGD
    if rectangle:
        # Grass or foliage can turn nearly the entire image into an edge seed.
        # Learn the background instead from a narrow band along the photo.
        small = cv2.bilateralFilter(small, 7, 42, 4)
        mx, my = max(1, round(size[0] * .09)), max(1, round(size[1] * .09))
        labels.fill(cv2.GC_BGD)
        labels[my:-my, mx:-mx] = cv2.GC_PR_FGD
    # Paint soft search bands first, then hard constraints in stroke order.
    # A later stroke can overwrite part of an earlier one.
    selected = np.zeros_like(mask)
    for soft in (True, False):
        for guide in guides:
            coords = np.array([(guide.x, guide.y), *guide.path])
            line = np.rint(coords * (np.array(size) - 1)).astype(np.int32)
            r = max(1, round(guide.radius * max(size))) if guide.radius else 5
            if soft:
                r += 19 if guide.radius is None else min(12, r + 3)
            keep = int(guide.kind == 'keep')
            def paint(target, value):
                if len(line) == 1:
                    cv2.circle(target, tuple(line[0]), r, value, -1)
                else:
                    cv2.polylines(target, [line], False, value, 2*r)
            paint(labels, keep + (2 if soft else 0))
            if not soft:
                paint(selected, keep)
    # GrabCut's colour models need at least five samples of either class.
    n = np.count_nonzero(labels % 2)
    if min(n, labels.size - n) >= 5 and np.any(labels >= 2):
        cv2.setRNGSeed(10)
        cv2.grabCut(small, labels, None, None, None, 3, cv2.GC_INIT_WITH_MASK)
    mask = _main_region(labels % 2, selected > 0)
    return np.uint8(cv2.resize(mask * 255, (w, h)) > 127)


@dataclass
class Subject:
    bgr: np.ndarray
    mask: np.ndarray
    eyes: list[tuple[int, int]]


def prepare(bgr: np.ndarray, architecture: bool, guides: list[PhotoGuide], center: bool, extraction: str):
    """Apply one shared coordinate transform to the image, mask and eye anchors."""
    corrections = [g for g in guides if g.kind != 'eye']
    mask = segment(bgr, architecture, corrections, extraction)
    if not mask.any():
        return None
    h, w = mask.shape
    x, y, cw, ch = cv2.boundingRect(mask) if center else (0, 0, w, h)
    scale = (CANVAS_SIZE - 84) / max(cw, ch)
    size = max(1, round(cw * scale)), max(1, round(ch * scale))
    roi = np.s_[y:y+ch, x:x+cw]
    photo = cv2.resize(bgr[roi], size, interpolation=cv2.INTER_LINEAR)
    foreground = cv2.resize(mask[roi] * 255, size, interpolation=cv2.INTER_LINEAR) > 127
    # The margin gives the boundary an outside even for cropped photos.
    pad = 10
    photo = cv2.copyMakeBorder(photo, pad, pad, pad, pad, cv2.BORDER_REPLICATE)
    foreground = smooth(np.pad(foreground, pad), 1.7 if architecture else 2.)
    eyes = [(round((px-x)*scale)+pad, round((py-y)*scale)+pad)
            for px, py, kind in _pixels(guides, w, h) if kind == 'eye']
    return Subject(photo, foreground, eyes)
