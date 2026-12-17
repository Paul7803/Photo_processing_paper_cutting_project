"""Clean paper masks and trace continuous fields into smooth SVG paths."""

from __future__ import annotations

import math
from typing import Tuple

import cv2
import numpy as np

RED_HEX = "#C62222"
PAPER_HEX = "#FAF8F4"


def _quadratic_loop(points: np.ndarray) -> str:
    """Join adjacent midpoints with a quadratic, keeping sharp vertices exact."""
    incoming = points - np.roll(points, 1, axis=0)
    outgoing = np.roll(points, -1, axis=0) - points
    lengths = np.linalg.norm(incoming, axis=1) * np.linalg.norm(outgoing, axis=1)
    sharp = (incoming * outgoing).sum(axis=1) < math.cos(math.radians(65)) * lengths

    # A small outward correction counteracts shrinkage on smooth convex arcs.
    controls = points + np.where(sharp[:, None], 0, 0.04 * (incoming - outgoing))
    ends = 0.5 * (controls + np.roll(controls, -1, axis=0))
    coords = np.rint(np.column_stack((controls, ends)) * 10).astype(np.int32)
    commands = [f"M{coords[-1, 2]} {coords[-1, 3]}"]
    for (x, y, ex, ey), corner in zip(coords, sharp):
        # L with two coordinate pairs goes straight through the vertex.
        commands.append(f"{'L' if corner else 'Q'}{x} {y} {ex} {ey}")
    return "".join(commands) + "Z"


def svg_from_field(field: np.ndarray, *, transparent: bool = False) -> str:
    """March the zero level, preserving nested holes in one even-odd path."""
    h, w = field.shape
    # Mirrored negative samples close shapes at the exact canvas boundary.
    padded = np.pad(field, 1, mode="edge")
    padded[[0, -1]] = -np.abs(padded[[0, -1]])
    padded[:, [0, -1]] = -np.abs(padded[:, [0, -1]])
    loops = []
    # Only SVG tracing needs scikit-image.
    from skimage.measure import find_contours

    for curve in find_contours(padded, 0, fully_connected="high"):
        xy = np.float32(curve[:, ::-1] - 0.5)
        vertices = cv2.approxPolyDP(xy, 0.3, True).reshape(-1, 2)
        if len(vertices) >= 3:
            loops.append(_quadratic_loop(vertices))
    paper = "" if transparent else f'  <rect width="{w}" height="{h}" fill="{PAPER_HEX}"/>\n'
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w*3}" height="{h*3}">\n'
        f'{paper}  <path fill="{RED_HEX}" fill-rule="evenodd" transform="scale(.1)" '
        f'd="{"".join(loops)}"/>\n</svg>\n'
    )


def clean_specks_and_holes(
    red_mask: np.ndarray,
    min_red_ratio: float = 0.00025,
    min_hole_ratio: float = 0.00020,
) -> Tuple[np.ndarray, int, int]:
    """
    Remove tiny isolated red specks and tiny white pinholes inside red regions.
    Returns (cleaned_mask_u8, removed_red_count, removed_hole_count).
    """
    H, W = red_mask.shape
    min_red = max(12, int(round(H * W * min_red_ratio)))
    min_hole = max(10, int(round(H * W * min_hole_ratio)))

    mask = (red_mask > 127).astype(np.uint8) * 255

    # 1. Remove tiny isolated red specks
    _, labels, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    # Look up a decision per label, avoiding a full image scan per speck.
    remove = stats[:, cv2.CC_STAT_AREA] < min_red
    remove[0] = False
    mask[remove[labels]] = 0

    # 2. Fill tiny white pinholes inside red blocks
    _, labels, stats, _ = cv2.connectedComponentsWithStats(255 - mask, connectivity=4)
    x, y, w, h, area = stats.T
    fill = (area < min_hole) & (x > 0) & (y > 0) & (x + w < W) & (y + h < H)
    fill[0] = False
    mask[fill[labels]] = 255
    return mask, int(remove.sum()), int(fill.sum())
