"""Directional, tapered feather cuts in an edge-preserving two-tone draft."""
import math

import cv2
import numpy as np

from .finish import clean
from .subject import Subject, blur, disk, smooth


def _masses(subject, detail):
    bgr, fg = subject.bgr, subject.mask
    inside = cv2.erode(fg, disk(8)) != 0
    if not inside.any():
        return fg
    filtered = cv2.edgePreservingFilter(bgr, flags=1, sigma_s=45, sigma_r=.32)
    light = cv2.cvtColor(filtered, cv2.COLOR_BGR2LAB)[:, :, 0].astype(np.float32)
    scale = 1.6 - .9 * detail
    light = blur(light, 3 * scale)
    values = light[inside]
    otsu, _ = cv2.threshold(values.astype(np.uint8), 0, 255, cv2.THRESH_OTSU)
    # A quantile term leaves space for engraving even on light plumage.
    threshold = .45 * otsu + .55 * np.quantile(values, .65)
    solid = light - threshold < 1.8 * (blur(light, 18 * scale) - light)
    ink = (fg != 0) & (~inside | (smooth(solid, 4 * scale, .48) != 0))

    # Keep structural strokes away from the outer rim and tone transitions.
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    high = 105 - 70 * detail
    edges = cv2.Canny(blur(gray, 2 * scale), high * .43, high, L2gradient=True)
    edges = cv2.dilate(edges, disk(2))
    boundary = cv2.morphologyEx(np.uint8(ink), cv2.MORPH_GRADIENT, disk(7))
    carve = (edges != 0) & (boundary == 0) & (cv2.erode(fg, disk(13)) != 0)
    ink = smooth(ink ^ carve, 2)
    return clean(ink, int(ink.size * (.0012 - .0009 * detail)), 105)


def _round_contours(ink, tolerance):
    """Simplify pixel steps, then round bends while preserving pointed tips."""
    contours, hierarchy = cv2.findContours(ink, cv2.RETR_TREE, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return ink
    curves = []
    for contour in contours:
        points = cv2.approxPolyDP(contour, tolerance, True).reshape(-1, 2).astype(np.float32)
        if len(points) < 3:
            curves.append(contour)
            continue
        for _ in range(3):
            before = np.roll(points, 1, axis=0) - points
            after = np.roll(points, -1, axis=0) - points
            norm = np.linalg.norm(before, axis=1) * np.linalg.norm(after, axis=1)
            cosine = np.sum(before * after, axis=1) / (norm + 1e-4)
            weight = .25 * (1 - np.clip(cosine, 0, 1))[:, None]
            points = np.stack((points + weight * before,
                               points + weight * after), axis=1).reshape(-1, 2)
        curves.append(np.rint(points).astype(np.int32))
    result = np.zeros_like(ink)
    cv2.drawContours(result, curves, -1, 1, -1, hierarchy=hierarchy)
    return result


def _tensor(image, sigma, window):
    # Double angles give an unoriented tangent field: opposite directions
    # reinforce each other instead of cancelling along a feather.
    a = blur(np.float32(image), sigma)
    x = cv2.Scharr(a, -1, 1, 0, scale=1/32)
    y = cv2.Scharr(a, -1, 0, 1, scale=1/32)
    t = blur(np.dstack((y*y - x*x, -2*x*y)), window)
    return t / (np.linalg.norm(t, axis=2, keepdims=True) + .7)


def _flow(bgr, ink):
    image = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    t = _tensor(image, 2, 14) + .85 * _tensor(ink * 90, 5, 23)
    angle = .5 * np.arctan2(t[:, :, 1], t[:, :, 0])
    return np.cos(angle), np.sin(angle)


def _trace(x, y, u, v, free):
    """Follow both directions until a margin, existing cut or sharp turn."""
    halves = []
    h, w = free.shape
    for sign in (-1, 1):
        dx, dy = sign * float(u[y, x]), sign * float(v[y, x])
        px, py = float(x), float(y)
        points = []
        for _ in range(24):
            ix, iy = round(px), round(py)
            if not (0 <= ix < w and 0 <= iy < h and free[iy, ix]):
                break
            sx, sy = float(u[iy, ix]), float(v[iy, ix])
            dot = sx * dx + sy * dy
            if abs(dot) < .53:
                break
            f = math.copysign(.27, dot)
            dx, dy = .73 * dx + f * sx, .73 * dy + f * sy
            length = math.hypot(dx, dy)
            dx, dy = dx / length, dy / length
            points.append((px, py))
            px += 5 * dx
            py += 5 * dy
        halves.append(points)
    return np.array(halves[0][::-1] + halves[1][1:])


def _leaf(line, width):
    """Offset a centreline asymmetrically for a tapered, curved incision."""
    t = np.linspace(0, 1, len(line))
    tangent = np.gradient(line, axis=0)
    normal = np.column_stack((-tangent[:, 1], tangent[:, 0]))
    normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-6)
    offset = normal * (np.sin(np.pi * t) ** .85)[:, None] * width
    loop = np.vstack((line + 1.55 * offset, (line - .45 * offset)[::-1]))
    return np.int32(np.rint(loop))


def _root(line, ink):
    """Find a short continuation of a feather tip that meets existing paper."""
    h, w = ink.shape
    candidates = []
    for points in (line, line[::-1]):
        dx, dy = (points[0] - points[3]) / 3
        for turn in (0, .36, -.36, .7, -.7):
            vx, vy = dx - turn * dy, dy + turn * dx
            for step in range(1, 10):
                x = round(points[0, 0] + step * vx)
                y = round(points[0, 1] + step * vy)
                if not (0 <= x < w and 0 <= y < h):
                    break
                if ink[y, x]:
                    penalty = step * (1 + abs(turn))
                    candidates.append((penalty, (x, y), tuple(points[1].astype(np.int32))))
                    break
    return min(candidates) if candidates else None


def _ornaments(area, flow, amount, anchor=None):
    width = 5 + 2 * amount
    spacing = round(38 - 20 * amount)
    depth = cv2.distanceTransform(area, cv2.DIST_L2, 5)
    free = np.uint8(depth > 1.8 * width + 2)
    marks = np.zeros_like(area)
    # Start in wide areas. A fixed grid with stable ordering keeps regeneration
    # deterministic without baking in any particular subject or orientation.
    ys, xs = np.mgrid[7:area.shape[0]:11, 7:area.shape[1]:11]
    for k in np.argsort(-depth[ys, xs].ravel(), kind='stable'):
        y, x = int(ys.flat[k]), int(xs.flat[k])
        if depth[y, x] < 2.4 * width:
            break
        if not free[y, x]:
            continue
        line = _trace(x, y, *flow, free)
        if len(line) < round(14 - 7 * amount):
            continue
        if anchor is not None:
            root = _root(line, anchor)
            if root is None:
                continue
            cv2.line(marks, root[1], root[2], 1, 5)
        cv2.fillPoly(marks, [_leaf(line, min(width, len(line) * .32))], 1)
        cv2.polylines(free, [np.int32(line)], False, 0, spacing * 2)
    return marks & area


def engrave(subject: Subject, detail: float, ornament: float):
    ink = _round_contours(_masses(subject, detail ** 1.4), 6 - 4.8 * detail)
    # Suppress slivers left by the difference between rounded and raw edges.
    ink = clean(ink, 35, 30)
    if ornament > 0:
        flow = _flow(subject.bgr, ink)
        paper = ink.copy()
        void = subject.mask & (1 - ink)
        for xy in subject.eyes:
            cv2.circle(paper, xy, 25, 0, -1)
            cv2.circle(void, xy, 25, 0, -1)
        cuts = _ornaments(paper, flow, ornament)
        ribs = _ornaments(void, flow, ornament, anchor=ink)
        ink = (ink & (1 - cuts)) | ribs
    for xy in subject.eyes:
        # A crescent instead of a closed ring keeps the pupil attached.
        eye = np.zeros_like(ink)
        cv2.circle(eye, xy, 20, 1, -1)
        ink |= eye & subject.mask
        cv2.ellipse(ink, xy, (14, 11), -12, 24, 327, 0, 5)
        cv2.circle(ink, (xy[0] - 3, xy[1] - 3), 3, 0, -1)
    return ink
