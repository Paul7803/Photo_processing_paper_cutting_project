"""输入 → 变换：照片 / 自然语言 / 汉字。"""

from __future__ import annotations

import cv2
from fastapi import APIRouter, HTTPException

from ..core.mask import encode_rgba, paper_rgba
from ..core.papercut.subject import segment
from ..stages.transform_photo import photo_input

from ..core.registry import call
from ..stages.glyph_art import list_available_fonts
from ..schemas import (
    GlyphTransformRequest,
    PhotoTransformRequest,
    TextTransformRequest,
    TransformResponse,
)

router = APIRouter(tags=["transform"])


@router.get("/fonts")
def list_fonts() -> list[dict[str, str]]:
    return list_available_fonts()


@router.post("/photo", response_model=TransformResponse)
def transform_photo(req: PhotoTransformRequest) -> TransformResponse:
    result, stubbed = call("transform.photo", req)
    result.stubbed = stubbed
    return result


@router.post("/photo/subject")
def preview_subject(req: PhotoTransformRequest):
    p = req.params
    rgb = photo_input(req.imageDataUrl)
    if min(rgb.shape[:2]) < 24 or p.mode not in ('architecture', 'feather'):
        raise HTTPException(422, '请使用花鸟或建筑照片并检查宽高比')
    guides = [g for g in p.guides if g.kind != 'eye']
    mask = segment(cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), p.mode == 'architecture', guides, p.extraction)
    return {"overlay": encode_rgba(paper_rgba(mask > 0, '#14b8a6')), "empty": not bool(mask.any())}


@router.post("/text", response_model=TransformResponse)
def transform_text(req: TextTransformRequest) -> TransformResponse:
    result, stubbed = call("transform.text", req)
    result.stubbed = stubbed
    return result


@router.post("/glyph", response_model=TransformResponse)
def transform_glyph(req: GlyphTransformRequest) -> TransformResponse:
    result, stubbed = call("transform.glyph", req)
    result.stubbed = stubbed
    return result
