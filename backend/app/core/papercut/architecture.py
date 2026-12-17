"""Architectural relief based on local contrast and straight line segments."""
import cv2
import numpy as np

from .subject import Subject, blur, disk, gradient, smooth


def engrave(subject: Subject, detail: float):
    bgr, foreground = subject.bgr, subject.mask
    core = cv2.erode(foreground, disk(6)) > 0
    if not core.any():
        return foreground
    # Normalise local contrast to recover both roof tiles in shadow and light
    # façades. Keep a small global term to retain the main shadow masses.
    light = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB)[:, :, 0].astype(np.float32)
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
