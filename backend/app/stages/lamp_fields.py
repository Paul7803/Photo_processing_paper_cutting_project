"""Relative nearness: 0 at the back, 1 at the front."""
import cv2
import numpy as np

WEIGHTS = {
    "balanced": (.30, .25, .15, .15, .15),
    "silhouette": (.50, .15, .10, .15, .10),
    "composition": (.15, .40, .15, .15, .15),
}


def classify(rgb):
    small = cv2.resize(rgb, (160, 160), interpolation=cv2.INTER_AREA)
    hsv = cv2.cvtColor(small, cv2.COLOR_RGB2HSV)
    hist = cv2.calcHist([hsv], [0, 1, 2], None, [12, 4, 8], [0, 180, 0, 256, 0, 256])
    p = hist[hist > 0] / hist.sum()
    gray = cv2.cvtColor(small, cv2.COLOR_RGB2GRAY)
    flat = np.hypot(cv2.Sobel(gray, 5, 1, 0), cv2.Sobel(gray, 5, 0, 1)) < 18
    return "adaptive" if flat.mean() > .52 or -(p * np.log2(p)).sum() < 2.6 else "depth"


def illustration(rgb, preset):
    h, w = rgb.shape[:2]
    scale = min(1, 512 / max(h, w))
    small = cv2.resize(rgb, (max(1, round(w*scale)), max(1, round(h*scale))))
    lab = cv2.cvtColor(cv2.bilateralFilter(small, 7, 32, 6), cv2.COLOR_RGB2LAB)
    H, W = lab.shape[:2]
    data = lab.reshape(-1, 3).astype(np.float32)
    cv2.setRNGSeed(17)
    k = min(len(data), int(np.clip(8 + lab[:, :, 0].std() / 10, 8, 14)))
    _, idx, colors = cv2.kmeans(data, k, None, (3, 15, .5), 1, cv2.KMEANS_PP_CENTERS)
    idx = cv2.medianBlur(idx.reshape(H, W).astype(np.uint8), 3)
    field = np.zeros((H, W), np.float32)
    for i, color in enumerate(colors):
        n, labels, stats, centers = cv2.connectedComponentsWithStats((idx == i).astype(np.uint8))
        if n == 1:
            continue
        x, y, dx, dy, area = stats.T
        borders = sum(b.astype(float) for b in (x == 0, y == 0, x+dx == W, y+dy == H))
        contrast = min(1., np.linalg.norm(color - data.mean(axis=0)) / 90)
        a, b, c, d, e = WEIGHTS[preset]
        scores = (a*(1-color[0]/255) + b*centers[:, 1]/H +
                  c*(1-np.sqrt(area/(H*W))) + d*contrast + e*(1-borders/4))
        scores[0] = 0
        field += scores[labels].astype(np.float32)
    return cv2.resize(cv2.medianBlur(field, 3), (w, h), interpolation=cv2.INTER_NEAREST)


def flatten_objects(field, regions):
    out = field.copy()
    for label in np.unique(regions):
        if not label:
            continue
        sel = regions == label
        low, mid, high = np.percentile(field[sel], [10, 50, 90])
        if high-low < .25 or sel.mean() < .045:
            out[sel] = mid
    return out


def structure(mask):
    h, w = mask.shape
    ink = mask.astype(np.uint8)
    distance = cv2.distanceTransform(ink, cv2.DIST_L2, 5)
    # Local stroke width stays approximately constant across each fine line.
    r = max(3, round(min(h, w)/35) | 1)
    width = cv2.dilate(distance, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (r, r)))
    width = np.minimum(1., width / max(1., np.percentile(width[mask], 94)))
    y, x = np.ogrid[:h, :w]
    radius = np.hypot(y/h-.5, x/w-.5)
    symmetric = (mask & mask[:, ::-1]).sum()/mask.sum() > .65
    layout = np.minimum(1, radius*1.8) if symmetric else y/h
    contours, tree = cv2.findContours(ink, cv2.RETR_TREE, cv2.CHAIN_APPROX_SIMPLE)
    nested = np.zeros_like(ink)
    for i, contour in enumerate(contours):
        if tree[0, i, 3] >= 0:
            cv2.drawContours(nested, [contour], -1, 1, -1)
    # Smooth the stroke descriptor across neighboring strokes; avoid treating
    # each thick patch as a separate foreground object.
    width = cv2.GaussianBlur(width, (0, 0), max(1., r*.55))
    return (.23*width + .64*layout + .13*nested).astype(np.float32)


def partition(field, mask, count):
    """1D weighted Lloyd iteration over histogram bins (weights = pixel area)."""
    bins = (np.clip(field, 0, 1)*255).astype(np.uint8)
    hist = np.bincount(bins[mask], minlength=256)
    x = np.flatnonzero(hist)
    if len(x) < count:
        return np.rint(np.searchsorted(x, bins)*(count-1)/max(1, len(x)-1)).astype(int)
    centers = x[np.linspace(0, len(x)-1, count).round().astype(int)]
    for _ in range(20):
        groups = np.argmin(abs(x[:, None]-centers), axis=1)
        new = np.array([np.average(x[groups == i], weights=hist[x[groups == i]])
                        if (groups == i).any() else c for i, c in enumerate(centers)])
        if np.allclose(new, centers):
            break
        centers = new
    return np.searchsorted((centers[1:]+centers[:-1])/2, bins)
