"""Lamp layers are ordered from the diffuser to the viewer."""
import logging
from time import perf_counter

import cv2
import numpy as np

from ..core.mask import decode_image, decode_mask, encode_mask
from ..core.stage import Stage
from ..schemas import LayerModel, SplitRequest, SplitResponse
from . import lamp_fields as fields, lamp_models as models

log = logging.getLogger(__name__)


def _read(url, mask=False):
    if not url:
        raise ValueError("缺少剪纸或原图")
    try:
        return (decode_mask if mask else decode_image)(url)
    except (OSError, ValueError, SyntaxError) as exc:
        raise ValueError("无法读取图片") from exc


def _paper(rgb, field):
    """Keep open sky and highlights; carve long, high-contrast internal lines."""
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    gray = cv2.bilateralFilter(gray, 7, 28, 5)
    lo, hi = np.percentile(field, [1, 99])
    near = (field-lo)/max(.001, hi-lo)
    # Distant peaks often occupy the bottom few percent of inverse depth.
    # Separate them from flat sky with local luminance and depth together.
    skyline = np.percentile(gray[:max(1, len(gray)//6)], 55)
    ink = (near > .075) | ((near > .012) & (gray < skyline-12)) | (gray < np.percentile(gray, 15))
    edges = cv2.Canny(gray, 68, 150)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(edges)
    keep = stats[:, -1] > max(6, min(gray.shape)*.04)
    keep[0] = False
    lines = cv2.dilate(keep[labels].astype(np.uint8), np.ones((2, 2), np.uint8))
    ink &= ~((lines > 0) & (near > .23))
    ink &= gray < max(195, np.percentile(gray, 95))
    return cv2.medianBlur(ink.astype(np.uint8), 3) > 0


def _align(field, rgb, mask):
    """Compare full-frame and foreground-box registration against cut edges."""
    h, w = mask.shape
    edges = cv2.Canny(cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY), 60, 140)
    outline = cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8))
    aligned = [np.eye(2, 3, dtype=np.float32)]
    x, y, a, b = cv2.boundingRect((field > np.percentile(field, 65)).astype(np.uint8))
    u, v, c, d = cv2.boundingRect(mask.astype(np.uint8))
    if a and b and .6 < c/a < 1.7 and .6 < d/b < 1.7:
        aligned.append(np.float32([[c/a, 0, u-x*c/a], [0, d/b, v-y*d/b]]))

    def score(matrix):
        warped = cv2.warpAffine(edges, matrix, (w, h))
        band = cv2.dilate(warped, np.ones((5, 5), np.uint8)) > 0
        return band[outline > 0].mean() - band.mean()

    best = max(aligned, key=score)
    return cv2.warpAffine(field, best, (w, h), borderMode=cv2.BORDER_REPLICATE), score(best)


def candidates(field, mask, count):
    ids = fields.partition(field, mask, count)
    base = [mask & (ids == i) for i in range(count)]
    yield base
    # Never fill cutouts, even when backing an occluded shape.
    radius = max(1, round(min(mask.shape)/420))
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2*radius+1,)*2)
    for full in (False, True):
        layers = base.copy()
        for i in reversed(range(count-1)):
            support = cv2.erode(layers[i+1].astype(np.uint8), kernel) > 0
            if not full:
                support &= (ids == i+1)
                # Back adjacent occlusion seams, not the entire silhouette.
                span = 10*radius+1
                support &= cv2.dilate(base[i].astype(np.uint8), np.ones((span, span), np.uint8)) > 0
            layers[i] = base[i] | (support & mask)
        yield layers


def quality(layers, mask):
    # Proxy for backlit contrast and excess opacity, evaluated at preview scale.
    step = max(1, max(mask.shape)//280)
    sample = np.array([m[::step, ::step] for m in layers])
    ink = mask[::step, ::step]
    union = sample.any(axis=0)
    fidelity = 1 - (union ^ ink).mean()
    contrast = np.prod(np.where(sample, np.linspace(.80, .34, len(sample))[:, None, None], 1), axis=0)
    exposure = 1 - abs(contrast[ink].mean() - .43) if ink.any() else 0
    coverage = sample.mean(axis=(1, 2))
    balance = np.minimum(1, coverage * len(sample)/max(.01, ink.mean())).mean()
    seams = sum(cv2.connectedComponents(m.astype(np.uint8))[0]-1 for m in sample)
    smooth = 1/(1+seams/200)
    dark = (contrast < .14).mean()
    overlap = (sample.sum(axis=0) > 1).sum()/max(1, ink.sum())
    return .3*fidelity + .25*balance + .2*exposure + .15*smooth + .1*(1-dark) - .19*abs(overlap-.18)


class SplitStage(Stage):
    name = "layers.split"
    implemented = True
    description = "景深、色块与剪纸结构分层"

    def run(self, req: SplitRequest) -> SplitResponse:
        start = perf_counter()
        warnings = []
        kind = req.inputType or ("papercut" if req.maskDataUrl else "image")
        mask = None if kind == "image" else _read(req.maskDataUrl, True)
        rgb = None if kind == "papercut" else _read(req.originalDataUrl)
        if mask is not None and (not mask.any() or mask.all()):
            raise ValueError("剪纸需要同时包含纸面和镂空")
        h, w = mask.shape if mask is not None else rgb.shape[:2]
        scale = min(1, 960/max(h, w))
        size = max(1, round(w*scale)), max(1, round(h*scale))
        if mask is not None:
            mask = cv2.resize(mask.astype(np.uint8), size, interpolation=cv2.INTER_NEAREST) > 0
            if not mask.any():
                raise ValueError("剪纸内容过细")
        if rgb is not None:
            rgb = cv2.resize(rgb, size, interpolation=cv2.INTER_AREA)
            if np.ptp(rgb.reshape(-1, 3), axis=0).max() < 2:
                raise ValueError("原图没有可分层的内容")
        field = None
        method = "剪纸结构"
        if req.depthMapDataUrl and req.mode != "adaptive":
            depth = cv2.cvtColor(_read(req.depthMapDataUrl), cv2.COLOR_RGB2GRAY)
            if np.ptp(depth) == 0:
                raise ValueError("深度图缺少明暗变化")
            field = cv2.resize(depth.astype(np.float32)/255, size)
            method = "自定义深度"
        elif rgb is not None:
            mode = fields.classify(rgb) if req.mode == "auto" else req.mode
            if mode == "depth":
                args = rgb.tobytes(), rgb.shape
                with models.inference_lock:
                    try:
                        field = models.depth(*args)
                        method = "Depth Anything V2"
                    except Exception:
                        log.warning("Depth unavailable", exc_info=True)
                        warnings.append("深度模型不可用，改用色块分析")
                    if field is not None:
                        try:
                            field = fields.flatten_objects(field, models.regions(*args))
                            method += " + FastSAM"
                        except Exception:
                            log.warning("FastSAM unavailable", exc_info=True)
                            warnings.append("分割模型不可用，保留连续深度")
            if field is None:
                field = fields.illustration(rgb, req.preset)
                method = "LAB 色块"
            if mask is not None:
                field, confidence = _align(field, rgb, mask)
                if confidence < .04:
                    warnings.append("配准置信度低，以剪纸结构为主")
                    field = .2*field + .8*fields.structure(mask)
                elif np.std(field[mask]) < .09 or np.percentile(field[mask], 80)-np.percentile(field[mask], 20) < .055:
                    # Flat vector line art often maps to a single foreground plane.
                    field = .8*fields.structure(mask) + .2*field
                    method += " + 线稿结构"
                method += " · 配对剪纸"
        else:
            if req.mode == "depth":
                warnings.append("暂无原图或深度图，按剪纸结构拆分")
            field = fields.structure(mask)
        if mask is None:
            mask = _paper(rgb, field)
            if not mask.any() or mask.all():
                raise ValueError("未找到有效剪影，请换图或附加剪纸")
        layers = max(candidates(field, mask, req.nLayers), key=lambda v: quality(v, mask))
        result = []
        for i, layer in enumerate(layers):
            if not layer.any():
                continue
            name = ("远景", "中景", "近景")[i] if req.nLayers == 3 else f"第 {i+1} 层"
            result.append(LayerModel(layerId=f"L{i}", name=name, zDepth=float(i),
                                     maskDataUrl=encode_mask(layer)))
        if len(result) < req.nLayers:
            warnings.append(f"有效景别较少，保留 {len(result)} 层")
        elapsed = round((perf_counter()-start)*1000)
        note = " · ".join([method, f"{elapsed} ms", *warnings])
        return SplitResponse(layers=result, note=note, algorithm=method,
                             warnings=warnings, elapsedMs=elapsed)
