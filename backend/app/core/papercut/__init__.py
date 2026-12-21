"""Photo specialisations. The original traditional mode remains independent."""
import cv2
import numpy as np
from fastapi import HTTPException

from ...config import CANVAS_SIZE
from ...schemas import TransformParams
from ..mask import paste_center
from . import architecture, feathers
from .finish import circular_frame, clean, join_nearby, reinforce
from .subject import prepare


def draft(bgr: np.ndarray, params: TransformParams):
    if min(bgr.shape[:2]) < 24:
        raise HTTPException(422, '图片过窄，请先裁剪主体周围的区域')
    building = params.mode == 'architecture'
    guides = [g for g in params.guides if not building or g.kind != 'eye']
    center = params.centerSubject or params.photoFrame != 'none'
    subject = prepare(bgr, building, guides, center, params.extraction)
    if subject is None:
        raise HTTPException(422, '未分出主体，请标记保留区域或改用整图')
    for x, y in subject.eyes:
        h, w = subject.mask.shape
        if not (0 <= x < w and 0 <= y < h and subject.mask[y, x]):
            raise HTTPException(422, '点睛标记在主体外，请删除后点在鸟眼中心，或先用“保留”找回鸟头')
    if building:
        ink = architecture.engrave(subject, params.detail, params.simplifyArchitecture)
        ink = clean(ink, max(30, round(ink.size * (.00025 - .00021 * params.detail))), 45)
    else:
        ink = feathers.engrave(subject, params.detail, params.ornament)
    mirrored = building and params.mirror != 'none'
    if mirrored:
        # The discarded half can contain the only connection of an arch.
        # Trace and repair the new centre seam, not the old photograph.
        ink = architecture.mirror(ink, subject, params.mirror)
        ink = clean(ink, 32, 0)
    if params.joinNearby:
        ink = join_nearby(ink)
        # Tiny remote motifs often come from sky inside a bridge arch.
        # Never discard an explicitly selected secondary subject.
        if not any(g.kind == 'keep' for g in guides):
            ink = clean(ink, max(1, round(ink.sum() * .003)), 0)
        ink = reinforce(ink)
        if mirrored:
            ink |= np.fliplr(ink)
    if not ink.any():
        raise HTTPException(422, '未找到可保留的纸块，请调整标记或提高细节层级')
    if params.photoFrame != 'none':
        ink = np.uint8(circular_frame(ink, CANVAS_SIZE, params.photoFrame == 'double'))
    elif max(ink.shape) > CANVAS_SIZE - 64:
        h, w = ink.shape
        scale = (CANVAS_SIZE - 64) / max(w, h)
        ink = cv2.resize(ink, (round(w * scale), round(h * scale)), interpolation=cv2.INTER_NEAREST_EXACT)
    else:
        return paste_center(ink > 0, CANVAS_SIZE)
    # Resampling during fitting can detach individual tip pixels. Keep the
    # post-fit repair local, including when the design has intentional gaps.
    if params.joinNearby:
        ink = join_nearby(clean(ink, 8, 0), max_gap=4, width=2)
    if mirrored:
        ink |= np.fliplr(ink)
    return paste_center(ink > 0, CANVAS_SIZE)
