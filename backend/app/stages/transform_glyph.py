"""Artistic calligraphy glyph masks with polarity, inner carving, frames, lattices, and MST bridging."""

from fastapi import HTTPException

from ..config import CANVAS_SIZE
from ..core.mask import encode_mask
from ..core.stage import Stage
from ..schemas import LayerModel, TransformResponse
from .glyph_art import (
    FONT_PRESET_MAP,
    compose_artistic_glyph,
    resolve_font_path,
)

_FRAME_LABEL = {
    "none": "无边框",
    "square": "方框",
    "circle": "圆框",
    "diamond": "菱形斗方",
    "petal": "莲瓣花框",
    "scallop": "锯齿团花",
}
_POLARITY_LABEL = {"relief": "阳刻", "intaglio": "阴刻"}
_CARVING_LABEL = {
    "none": "实心",
    "hollow": "双钩空心",
    "crescent": "月牙内雕",
    "dot": "珠点内雕",
}
_PATTERN_LABEL = {
    "none": "",
    "ice": "冰裂底纹",
    "lattice": "窗棂菱格",
    "rays": "放射光芒",
}


class GlyphTransformStage(Stage):
    name = "transform.glyph"
    owner = "输入端"
    implemented = True
    description = "书法字体、阴阳刻、笔画内雕、花边底纹融合与自动连通补桥"

    def run(self, req):
        text = req.text.strip()
        if not text or len(text) > 8 or any(c.isspace() for c in text):
            raise HTTPException(422, "请输入 1–8 个非空白字符")
        font_id = req.font or "default"
        if font_id not in FONT_PRESET_MAP:
            raise HTTPException(422, f"不支持的字体预设：{font_id}")

        font_path, used_fallback = resolve_font_path(text, font_id)
        if not font_path:
            raise HTTPException(
                422,
                "没有覆盖输入字符的字体，请设置 PAPERCUT_FONT 为中文 TTF/TTC 字体路径",
            )

        p = req.params
        mask, n_components, bridges = compose_artistic_glyph(
            text,
            font_path,
            CANVAS_SIZE,
            line_width=p.lineWidth,
            frame=p.frame,
            polarity=p.glyphPolarity,
            carving=p.glyphCarving,
            pattern=p.glyphPattern,
            connect=p.glyphConnect,
        )

        font_label = FONT_PRESET_MAP[font_id].label
        parts = [
            f"{font_label}（缺字回退）" if used_fallback else font_label,
            _POLARITY_LABEL.get(p.glyphPolarity, p.glyphPolarity),
        ]
        if p.frame != "none":
            parts.append(_FRAME_LABEL.get(p.frame, p.frame))
        if p.glyphCarving != "none":
            parts.append(_CARVING_LABEL.get(p.glyphCarving, p.glyphCarving))
        if p.glyphPattern != "none":
            parts.append(_PATTERN_LABEL.get(p.glyphPattern, p.glyphPattern))
        if bridges > 0:
            parts.append(f"自动连桥 {bridges} 处")
        parts.append(f"{n_components} 个连通块")
        note = " · ".join(parts)

        return TransformResponse(
            layers=[LayerModel(layerId="L0", name=text, maskDataUrl=encode_mask(mask))],
            note=note,
        )
