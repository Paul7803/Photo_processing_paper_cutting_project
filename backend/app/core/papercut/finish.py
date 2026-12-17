"""Small feature cleanup and local joining for 0/1 paper masks."""
import cv2
import numpy as np


def clean(ink, min_paper, min_hole):
    """Use complementary connectivity. Diagonal red contact is not a bridge."""
    _, labels, stats, _ = cv2.connectedComponentsWithStats(np.uint8(ink), connectivity=4)
    keep = stats[:, 4] >= min_paper
    keep[0] = False
    ink = np.uint8(keep[labels])
    if min_hole <= 0:
        return ink
    _, labels, stats, _ = cv2.connectedComponentsWithStats(1 - ink, connectivity=8)
    x, y, w, h, area = stats.T
    holes = ((area < min_hole) & (x > 0) & (y > 0)
             & (x+w < ink.shape[1]) & (y+h < ink.shape[0]))
    holes[0] = False
    ink[holes[labels]] = 1
    return ink


def join_nearby(ink, max_gap=23, width=4, support=None):
    """Kruskal forest of neighbouring paper regions, bounded in pixel length.

    A multi-source distance transform gives each empty pixel its nearest
    paper pixel. Only inspect transitions between different owners, avoiding
    a full distance transform per island. Distant parts remain separate.
    """
    count, labels = cv2.connectedComponents(ink, connectivity=4)
    if count <= 2:
        return ink
    _, nearest = cv2.distanceTransformWithLabels(
        1 - ink, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    ys, xs = np.nonzero(ink)
    lookup = np.zeros((int(nearest.max()) + 1, 2), np.int32)
    lookup[nearest[ys, xs]] = np.column_stack((xs, ys))
    ids = np.zeros(len(lookup), np.int32)
    ids[nearest[ys, xs]] = labels[ys, xs]
    owners = ids[nearest]
    edges = []
    for axis in (0, 1):
        y, x = np.nonzero(np.diff(owners, axis=axis))
        one = nearest[y, x]
        two = nearest[y + (axis == 0), x + (axis == 1)]
        dist2 = np.sum((lookup[one] - lookup[two]) ** 2, axis=1)
        use = dist2 <= max_gap ** 2
        a, b = one[use], two[use]
        distances = dist2[use]
        if support is not None:
            # During reinforcement, never add a shortcut across a real hole.
            # A straight run must already be supported by the original paper.
            valid = np.ones(len(a), bool)
            start, delta = lookup[a], lookup[b] - lookup[a]
            for step in range(1, max_gap):
                x, y = (start + np.rint(delta * (step / max_gap)).astype(np.int32)).T
                valid &= support[y, x] != 0
            distances, a, b = distances[valid], a[valid], b[valid]
        edges.append(np.column_stack((distances, a, b)))
    edges = np.vstack(edges)
    parent = np.arange(count)

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    result = ink.copy()
    for _, a, b in edges[np.argsort(edges[:, 0], kind='stable')]:
        first, second = find(ids[a]), find(ids[b])
        if first == second:
            continue
        parent[first] = second
        cv2.line(result, tuple(lookup[a]), tuple(lookup[b]), 1, width)
        count -= 1
        if count == 2:
            break
    return result


def reinforce(ink):
    """Repair short weak necks revealed by a one-pixel erosion.

    Re-expand only the new links. Dilating the whole design would close
    small window openings and erase the pointed ends of feather cuts.
    """
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    core = clean(cv2.erode(ink, kernel), 18, 0)
    links = join_nearby(core, max_gap=12, width=2, support=ink)
    return ink | cv2.dilate(links & (1 - core), kernel)


def circular_frame(ink, size, double):
    """Fit the silhouette to the inner ring. The furthest tips touch the rim."""
    contours, _ = cv2.findContours(ink, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    (cx, cy), radius = cv2.minEnclosingCircle(np.vstack(contours))
    centre = (size - 1) / 2
    outer = size // 2 - 32
    inner = outer - (28 if double else 12)
    scale = inner / max(radius, 1.)
    transform = np.array([[scale, 0, centre - cx * scale], [0, scale, centre - cy * scale]])
    subject = cv2.warpAffine(ink * 255, transform, (size, size)) > 115
    y, x = np.ogrid[:size, :size]
    squared = (x - centre) ** 2 + (y - centre) ** 2
    framed = (subject & (squared <= inner ** 2)) | (
        (squared >= (inner - 5) ** 2) & (squared <= (inner + 12) ** 2))
    if double:
        framed |= (squared >= (outer - 5) ** 2) & (squared <= outer ** 2)
        # Diamond ties join both rings instead of leaving a floating outer ring.
        ties = np.zeros((size, size), np.uint8)
        diamond = np.array([[0, -10], [10, 0], [0, 10], [-10, 0]], np.int32)
        for angle in np.linspace(0, 2 * np.pi, 24, endpoint=False):
            point = centre + (inner + 17.5) * np.array([np.cos(angle), np.sin(angle)])
            cv2.fillConvexPoly(ties, diamond + np.rint(point).astype(np.int32), 1)
        framed |= ties > 0
    return framed
