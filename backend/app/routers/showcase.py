"""展示相关：多层拆分（3D 灯箱）、循环动画帧。"""

from __future__ import annotations

from fastapi import APIRouter, HTTPException

from ..core.registry import call
from ..schemas import AnimateRequest, AnimateResponse, SplitRequest, SplitResponse

router = APIRouter(tags=["showcase"])


@router.post("/layers/split", response_model=SplitResponse)
def split_layers(req: SplitRequest) -> SplitResponse:
    try:
        result, stubbed = call("layers.split", req)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    result.stubbed = stubbed
    return result


@router.post("/animate/frames", response_model=AnimateResponse)
def animate_frames(req: AnimateRequest) -> AnimateResponse:
    result, stubbed = call("animate.frames", req)
    result.stubbed = stubbed
    return result
