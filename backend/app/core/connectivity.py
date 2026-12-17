"""Hand-written four-connected run-length labelling; diagonal contact is not a bridge."""
import numpy as np
from ..schemas import Region


def components(mask):
    parent = [0]
    runs = []
    previous = []
    def root(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x
    for y, row in enumerate(mask):
        changes = np.diff(np.r_[False, row, False].astype(np.int8))
        current = []
        j = 0
        for start, end in zip(np.flatnonzero(changes == 1), np.flatnonzero(changes == -1)):
            label = len(parent)
            parent.append(label)
            while j < len(previous) and previous[j][1] <= start:
                j += 1
            k = j
            while k < len(previous) and previous[k][0] < end:
                parent[root(previous[k][2])] = root(label)
                k += 1
            current.append((start, end, label))
            runs.append((y, start, end, label))
        previous = current
    labels = np.zeros(mask.shape, np.int32)
    ids, stats = {}, []
    for y, start, end, label in runs:
        r = root(label)
        if r not in ids:
            ids[r] = len(ids) + 1
            stats.append([int(start), y, int(end), y + 1, 0])
        i = ids[r]
        labels[y, start:end] = i
        s = stats[i - 1]
        s[0], s[1] = min(s[0], int(start)), min(s[1], y)
        s[2], s[3] = max(s[2], int(end)), max(s[3], y + 1)
        s[4] += int(end - start)
    regions = [Region(x=x, y=y, w=r-x, h=b-y, area=a) for x,y,r,b,a in stats]
    return labels, regions
