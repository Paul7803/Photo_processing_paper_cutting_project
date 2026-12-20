"""Connectivity analysis and bounded nearest-anchor bridging (pixel-scale heuristic)."""
import cv2
import numpy as np
from fastapi import HTTPException
from ..core.connectivity import components
from ..core.mask import decode_mask, encode_mask, encode_rgba
from ..core.stage import Stage
from ..schemas import Bridge, BridgeResponse, Report


def analyze_mask(mask, width):
    labels, regions = components(mask)
    anchor = 1 + max(range(len(regions)), key=lambda i: regions[i].area) if regions else 0
    islands = [r for i, r in enumerate(regions, 1) if i != anchor]
    # Erosion opening flags narrow features, not an exact medial-axis width measurement.
    k = max(1, int(np.ceil(width)))
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    opened = cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_OPEN, kernel, borderType=cv2.BORDER_CONSTANT, borderValue=0)
    risk = mask & ~opened.astype(bool)
    rgba = np.zeros((*mask.shape, 4), np.uint8)
    rgba[risk] = (255, 170, 0, 210)
    rgba[(labels != anchor) & mask] = (255, 40, 90, 220)
    return Report(nComponents=len(regions), islands=islands, riskMapDataUrl=encode_rgba(rgba),
                  minWidthPx=0, score=0,
                  note='四邻域连通检查；粉色为孤岛，橙色为开运算筛出的细部风险。未计算精确最小线宽或可剪性评分，不保证实物强度。')


class AnalyzeStage(Stage):
    name = 'manufact.analyze'
    owner = '输入端'
    implemented = True
    description = '四邻域连通分析与细部风险提示（线宽估计待扩展）'
    def run(self, req):
        return analyze_mask(decode_mask(req.maskDataUrl), req.minWidthPx)


class BridgeStage(Stage):
    name = 'manufact.bridge'
    owner = '输入端'
    implemented = True
    description = '将孤岛连接至最大纸块，保留原有纸区域'
    def run(self, req):
        mask = decode_mask(req.maskDataUrl)
        labels, regions = components(mask)
        if len(regions) > 128:
            raise HTTPException(422, '碎片超过 128 个，请先降低图片细节后再补桥')
        bridges = []
        if len(regions) > 1:
            anchor = 1 + max(range(len(regions)), key=lambda i: regions[i].area)
            root_mask = labels == anchor
            # Find nearest anchor pixel for every island, then connect all to the same anchor.
            distance, nearest = cv2.distanceTransformWithLabels((~root_mask).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
            ys, xs = np.nonzero(root_mask)
            lookup = np.zeros((int(nearest.max()) + 1, 2), np.int32)
            lookup[nearest[ys, xs]] = np.column_stack((xs, ys))
            out = mask.astype(np.uint8)
            for i in range(1, len(regions) + 1):
                if i == anchor:
                    continue
                yy, xx = np.nonzero(labels == i)
                idx = int(np.argmin(distance[yy, xx]))
                x, y = int(xx[idx]), int(yy[idx])
                ax, ay = map(int, lookup[nearest[y, x]])
                # At least two pixels so diagonal paths are four-connected.
                thickness = max(2, int(np.ceil(req.minWidthPx)))
                cv2.line(out, (x,y), (ax,ay), 1, thickness, cv2.LINE_8)
                bridges.append(Bridge(x1=x,y1=y,x2=ax,y2=ay,width=thickness))
            # A tie in nearest-anchor search otherwise favours the left edge.
            # Reflect only a symmetric input, never the artwork on an asymmetric one.
            if np.array_equal(mask, mask[:, ::-1]):
                out = out | out[:, ::-1]
                right = mask.shape[1] - 1
                lines = {frozenset(((b.x1, b.y1), (b.x2, b.y2))) for b in bridges}
                for b in tuple(bridges):
                    mirror = frozenset(((right - b.x1, b.y1), (right - b.x2, b.y2)))
                    if mirror not in lines:
                        bridges.append(Bridge(x1=right-b.x1, y1=b.y1,
                                              x2=right-b.x2, y2=b.y2, width=b.width))
                        lines.add(mirror)
            mask = out.astype(bool)
        report = analyze_mask(mask, req.minWidthPx)
        report.bridges = bridges
        return BridgeResponse(maskDataUrl=encode_mask(mask), report=report)
