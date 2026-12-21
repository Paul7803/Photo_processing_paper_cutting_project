"""数据契约（pydantic 模型）。

与前端 web/src/types/project.ts 一一对应，改动时两边必须同步。
字段命名沿用团队文档中的约定：maskDataUrl / layerId / zDepth ...
"""

from __future__ import annotations

from typing import Annotated, Literal, Optional

from pydantic import BaseModel, Field


# ---------- 通用 ----------

class LayerModel(BaseModel):
    """单层纸。maskDataUrl 为 PNG data URL，255=纸，0=镂空。"""

    layerId: str
    name: str = ""
    zDepth: float = 0.0
    paperColor: str = "#c8102e"
    lightIntensity: float = 1.0
    maskDataUrl: str
    visible: bool = True


Unit = Annotated[float, Field(ge=0, le=1)]


class PhotoGuide(BaseModel):
    """位置按原图宽高归一化，避免预览缩放影响分割。"""

    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    kind: Literal["keep", "remove", "eye"]
    radius: float | None = Field(None, gt=0, le=.1)  # fraction of longer side
    path: list[tuple[Unit, Unit]] = Field(default_factory=list, max_length=512)


class TransformParams(BaseModel):
    """生成/变换参数。前端滑块直接映射到这些字段。"""

    frame: Literal["none", "square", "circle", "diamond", "petal", "scallop"] = "none"
    glyphPolarity: Literal["relief", "intaglio"] = "relief"
    glyphCarving: Literal["none", "hollow", "crescent", "dot"] = "none"
    glyphPattern: Literal["none", "ice", "lattice", "rays"] = "none"
    glyphConnect: bool = True
    mode: Literal["silhouette", "lineart", "traditional", "feather", "architecture"] = "silhouette"
    crescents: bool = True
    guides: list[PhotoGuide] = Field(default_factory=list, max_length=64)
    centerSubject: bool = True
    extraction: Literal["auto", "center", "whole"] = "auto"
    ornament: float = Field(.55, ge=0, le=1)
    mirror: Literal["none", "left", "right"] = "none"
    simplifyArchitecture: bool = True
    joinNearby: bool = True
    photoFrame: Literal["none", "circle", "double"] = "none"
    detail: float = Field(0.5, ge=0.0, le=1.0, description="细节层级")
    lineWidth: float = Field(1.0, ge=0.1, le=5.0, description="线条粗细倍率")
    backgroundTolerance: float = Field(0.3, ge=0.0, le=1.0)
    fillHoles: bool = True
    hollowRatio: float = Field(0.3, ge=0.0, le=1.0, description="旧参数，保留兼容；剪影改用 backgroundTolerance")
    nLayers: int = Field(1, ge=1, le=8, description="输出层数（>1 时用于纸雕灯箱）")


class Region(BaseModel):
    x: int
    y: int
    w: int
    h: int
    area: int


class Bridge(BaseModel):
    x1: float
    y1: float
    x2: float
    y2: float
    width: float


class Report(BaseModel):
    """可制造性报告。"""

    nComponents: int = 1
    islands: list[Region] = Field(default_factory=list)
    bridges: list[Bridge] = Field(default_factory=list)
    minWidthPx: float = 0.0
    riskMapDataUrl: Optional[str] = None
    score: float = 0.0
    stubbed: bool = False
    note: str = ""


# ---------- 变换 ----------

class PhotoTransformRequest(BaseModel):
    imageDataUrl: str
    params: TransformParams = TransformParams()


class TextTransformRequest(BaseModel):
    prompt: str
    params: TransformParams = TransformParams()


class GlyphTransformRequest(BaseModel):
    text: str
    font: str = "default"
    params: TransformParams = TransformParams()


class TransformResponse(BaseModel):
    layers: list[LayerModel]
    stubbed: bool = False
    note: str = ""


# ---------- 工作台 ----------

class FoldUnfoldRequest(BaseModel):
    sectorMaskDataUrl: str
    n: int = Field(8, ge=2, le=16, description="折叠数（2 的幂：2/4/8/16）")
    size: int = 1024


class FoldUnfoldResponse(BaseModel):
    maskDataUrl: str
    stubbed: bool = False
    note: str = ""


class AnalyzeRequest(BaseModel):
    maskDataUrl: str
    minWidthPx: float = Field(6.0, ge=1, le=40)


class BridgeRequest(BaseModel):
    maskDataUrl: str
    minWidthPx: float = Field(6.0, ge=1, le=40)


class BridgeResponse(BaseModel):
    maskDataUrl: str
    report: Report


# ---------- 展示 ----------

class SplitRequest(BaseModel):
    maskDataUrl: str | None = None
    originalDataUrl: str | None = None
    depthMapDataUrl: str | None = None
    inputType: Literal["image", "papercut", "paired"] | None = None
    mode: Literal["auto", "depth", "adaptive"] = "auto"
    preset: Literal["balanced", "silhouette", "composition"] = "balanced"
    nLayers: int = Field(4, ge=2, le=8)


class SplitResponse(BaseModel):
    algorithm: str = ""
    elapsedMs: int = 0
    warnings: list[str] = Field(default_factory=list)
    layers: list[LayerModel]
    stubbed: bool = False
    note: str = ""


class Point(BaseModel):
    x: float
    y: float


class SwingTarget(BaseModel):
    """摆动目标点：图钉之外的点，按振幅与相位做周期摆动。"""

    point: Point
    amplitude: float = 8.0
    phase: float = 0.0


class AnimateRequest(BaseModel):
    maskDataUrl: str
    pins: list[Point] = Field(default_factory=list, description="图钉：锁定不动的点")
    targets: list[SwingTarget] = Field(default_factory=list)
    nFrames: int = Field(6, ge=2, le=24)
    fps: int = Field(6, ge=1, le=30)


class AnimateResponse(BaseModel):
    frames: list[str]
    fps: int
    stubbed: bool = False
    note: str = ""


# ---------- 导出 ----------

class SvgExportRequest(BaseModel):
    maskDataUrl: str
    pxPerMm: float = 4.0
    paperColor: str = "#c8102e"


class SvgExportResponse(BaseModel):
    svg: str
    filename: str
    stubbed: bool = False
    note: str = ""


class PngExportRequest(BaseModel):
    maskDataUrl: str
    paperColor: str = "#c8102e"
    scale: int = Field(2, ge=1, le=4)
    withPaperTexture: bool = False


class PngExportResponse(BaseModel):
    dataUrl: str
    filename: str
    stubbed: bool = False
    note: str = ""
