"""Architectural relief based on local contrast and straight line segments."""
import cv2
import numpy as np

from .subject import Subject, blur, disk, gradient, smooth


def _simplified(light, chroma, foreground, core, detail):
    """Work at the normalised 940 px subject scale. Preserve the silhouette."""
    # Pool tile highlights before deciding which surfaces should stay solid.
    value = blur(light, 4.6 - 3.4 * detail)
    low = blur(value, 18)
    shadow = np.clip((np.median(value[core]) - value) / 65, -1, 1)
    score = (low - value) / 34 + 1.12 * shadow
    mass = np.uint8(score > .18 - .3 * detail)
    # Fill moderate highlights surrounded by dark material, but leave
    # brighter window openings and light facades alone.
    neutral = np.linalg.norm(chroma - 128, axis=2) < 17
    mass[neutral & (value - low < 38) & (value < 144 - 24 * detail) & (low < 130 - 16 * detail)] = 1
    radius = round(7 - 5 * detail)
    mass = cv2.morphologyEx(mass, cv2.MORPH_CLOSE, disk(radius))
    mass = cv2.morphologyEx(mass, cv2.MORPH_OPEN, disk(radius - 1))

    # In pale stonework, keep aligned runs of shadow across interruptions
    # instead of drawing each highlight and each short railing separately.
    pale = (low > 178) & core
    valleys = np.uint8((low - blur(light, 2) > 16 - 10 * detail) & pale)
    beams = np.zeros_like(foreground)
    for horizontal in (True, False):
        def bar(length):
            return np.ones((1, length) if horizontal else (length, 1), np.uint8)
        run = cv2.morphologyEx(valleys, cv2.MORPH_CLOSE, bar(23))
        run = cv2.morphologyEx(run, cv2.MORPH_OPEN, bar(round(45 - 26 * detail)*2+1))
        beams |= run
    mass[pale] = beams[pale]
    segments = cv2.createLineSegmentDetector().detect(blur(light, 1.4).astype(np.uint8))[0]
    if segments is not None:
        for x, y, u, v in segments[:, 0, :]:
            if np.hypot(u-x, v-y) > 76 - 48 * detail:
                cv2.line(mass, (round(x), round(y)), (round(u), round(v)), 1, 4)
    ink = (foreground != 0) & (~core | (mass != 0))
    return smooth(ink, 2.2 - detail, .46)


def engrave(subject: Subject, detail: float, simplify=True):
    bgr, foreground = subject.bgr, subject.mask
    core = cv2.erode(foreground, disk(6)) > 0
    if not core.any():
        return foreground
    # Normalise local contrast to recover both roof tiles in shadow and light
    # façades. Keep a small global term to retain the main shadow masses.
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
    light = lab[:, :, 0]
    if simplify:
        chroma = blur(lab[:, :, 1:], 4)
        return _simplified(light, chroma, foreground, core, detail)
    light = blur(light, 2.35 - 1.6 * detail)
    low = blur(light, 12)
    deviation = np.sqrt(np.maximum(blur(light * light, 12) - low * low, 1))
    contrast = (low - light) / (deviation + 7)
    relief = (blur(light, 4) - light) / 8
    tone = np.clip((np.median(light[core]) - light) / 60, -1, 1)
    dark = .6 * contrast + .5 * relief + .32 * tone > .32 - .24 * detail

    # Favour long, straight beams or mullions over short textured edges.
    ribs = np.zeros_like(foreground)
    detector = cv2.createLineSegmentDetector(cv2.LSD_REFINE_STD, .75)
    segments = detector.detect(light.astype(np.uint8))[0]
    if segments is not None:
        for x, y, u, v in segments[:, 0, :]:
            length = np.hypot(u - x, v - y)
            if length > 36 - 28 * detail:
                cv2.line(ribs, (round(x), round(y)), (round(u), round(v)),
                         1, 3 if length > 50 else 2)
    ink = (foreground != 0) & (~core | dark | (ribs != 0))
    return smooth(ink, 1.45 - .6 * detail, .48)


def _axis(subject: Subject):
    """Horizontal position maximising mirror agreement near the building centre."""
    mask = subject.mask
    edge = np.minimum(gradient(subject.bgr) / 16, 1) * mask
    width = mask.shape[1]

    def correlation(a, pad):
        strip = np.pad(a, ((0, 0), (pad, pad)))
        scores = cv2.matchTemplate(strip, np.fliplr(a), cv2.TM_CCORR)[0]
        return scores / (np.sum(a * a) + .001)

    # A shift of two pixels in the mirrored template moves the axis by one.
    silhouette = cv2.resize(mask.astype(np.float32), (256, 256))
    edges = cv2.resize(edge, (256, 256), interpolation=cv2.INTER_AREA)
    scores = .4 * correlation(silhouette, 56) + .6 * correlation(blur(edges, 1.8), 56)
    offset = round((int(np.argmax(scores)) - 56) * width / 256)
    pad = abs(offset) + 6
    start = pad + offset - 6
    fine = correlation(blur(edge, 2), pad)[start:start+13]
    return int(np.clip((width + offset + np.argmax(fine) - 6) // 2, 1, width - 1))


def mirror(mask, subject, side):
    axis = _axis(subject)
    half = mask[:, :axis] if side == 'left' else np.fliplr(mask[:, axis:])
    return np.hstack((half, np.fliplr(half)))
